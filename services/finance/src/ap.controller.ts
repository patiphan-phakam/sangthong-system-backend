// เจ้าหนี้รอบ 2 (2026-12-15): รายงาน (อายุหนี้ / statement / แผนเงินจ่าย), คาดการณ์จาก PO, ใบวางบิลจากผู้ขาย, หลักฐานการจ่าย
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { remaining } from './finance.controller';
import { AGING_BUCKETS, AP_MONTH_EDGES, ageIndex, ageLabels, agingBucket, daysBetween, dueDate, forecastAmount, noteMatch, round2 } from './rules';

const ymd = (d: Date | string) => (typeof d === 'string' ? d : d.toISOString().slice(0, 10));
const todayTh = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const day0 = (s: string) => new Date(s + 'T00:00:00Z');

// ---------- ไฟล์แนบ ----------
const MAX = 8 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const ENTITY = ['payment', 'billing_note', 'supplier_credit', 'payable', 'ar_receipt', 'ar_settlement'];
// ไฟล์ของลูกหนี้ใช้สิทธิ์ลูกหนี้ · ของเจ้าหนี้ใช้สิทธิ์เจ้าหนี้
const viewPerm = (entityType: string) => (entityType.startsWith('ar_') ? 'ar.view' : 'payment.view');
// เอกสารตัดหนี้ (คืนเงิน — หลักฐานการโอนคืน) แนบได้โดยผู้ขอคืนเงินหรือผู้อนุมัติ
const uploadPerm = (entityType: string) => (entityType === 'ar_settlement' ? 'ar.refund.request' : entityType.startsWith('ar_') ? 'ar.receipt.create' : 'attachment.upload');
const KINDS = ['slip', 'cheque', 'receipt', 'billing_note', 'cn_doc', 'wht_cert', 'refund_slip', 'signature', 'other']; // signature = ผู้แทนเซ็นรับเงินบนจอ (SRC-0101 B4)
const RETAIN_YEARS = 5; // เอกสารประกอบการจ่าย/ภาษี เก็บ 5 ปี
function sniff(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}
const uploadDir = () => resolve(process.env.UPLOAD_DIR || './uploads');

@Controller()
export class ApController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  // ---------- รายงานอายุหนี้ ----------
  // ยอดค้างต่อผู้ขาย แยกตามวันเกินกำหนด + CN ที่ยังไม่หัก
  // + months: อายุบิลนับจากวันที่บิล 1 / 2 / 3 / เกิน 3 เดือน (1 เดือน = 30 วัน — VAL-0021 R20-B1)
  @Can('payable.view')
  @Get('reports/aging')
  async aging(@Query('asOf') asOfQ?: string) {
    const asOf = day0(asOfQ ? ymd(date(asOfQ, 'วันที่')) : todayTh());
    const rows = await this.prisma.payable.findMany({ where: { status: { in: ['open', 'partial'] } }, include: { allocations: true, credits: true } });
    const credits = await this.prisma.supplierCredit.findMany({ where: { status: { in: ['received', 'partially_used'] } }, include: { allocations: true } });
    const by = new Map<string, any>();
    const get = (id: string) => {
      if (!by.has(id)) by.set(id, { supplierId: id, notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0, months: Array(AP_MONTH_EDGES.length + 1).fill(0), total: 0, invoices: 0, oldestDue: null as string | null, creditLeft: 0 });
      return by.get(id);
    };
    for (const p of rows) {
      const left = remaining(p);
      if (left <= 0.005) continue;
      const r = get(p.supplierId);
      r[agingBucket(p.dueDate, asOf)] += left;
      r.months[ageIndex(Math.max(0, daysBetween(p.invoiceDate, asOf)), AP_MONTH_EDGES)] += left;
      r.total += left;
      r.invoices++;
      const d = ymd(p.dueDate);
      if (!r.oldestDue || d < r.oldestDue) r.oldestDue = d;
    }
    for (const c of credits) {
      const left = n(c.amount) - c.allocations.reduce((s, x) => s + n(x.amount), 0);
      if (left > 0.005) get(c.supplierId).creditLeft += left;
    }
    const out = Array.from(by.values()).map((r) => {
      for (const k of [...AGING_BUCKETS, 'total', 'creditLeft']) r[k] = round2(r[k]);
      return { ...r, months: r.months.map(round2), net: round2(r.total - r.creditLeft) };
    }).sort((a, b) => b.total - a.total);
    const totals: any = {};
    for (const k of [...AGING_BUCKETS, 'total', 'creditLeft', 'net', 'invoices']) totals[k] = round2(out.reduce((s, r) => s + r[k], 0));
    totals.months = AP_MONTH_EDGES.concat([0]).map((_, i) => round2(out.reduce((s, r) => s + r.months[i], 0)));
    return { asOf: ymd(asOf), rows: out, totals, monthLabels: ageLabels(AP_MONTH_EDGES, 'month') };
  }

  // ---------- Statement รายผู้ขาย ----------
  // ยอดยกมา + ตั้งหนี้ (+) / จ่าย (−) / CN ที่ได้รับ (−) เรียงตามวันที่ → คงเหลือ (= ที่ร้านค้างผู้ขายสุทธิหลังหัก CN ทั้งหมด)
  @Can('payable.view')
  @Get('reports/statement')
  async statement(@Query('supplierId') supplierId: string, @Query('from') fromQ?: string, @Query('to') toQ?: string) {
    need(supplierId, 'เลือกผู้ขาย');
    const to = toQ ? ymd(date(toQ, 'ถึงวันที่')) : todayTh();
    const from = fromQ ? ymd(date(fromQ, 'จากวันที่')) : ymd(new Date(Date.parse(to) - 89 * 864e5));
    need(from <= to, 'วันเริ่มต้องไม่หลังวันสิ้นสุด');
    const endExcl = new Date(Date.parse(to) + 864e5 - 7 * 3600e3); // ถึงสิ้นวัน to เวลาไทย (สำหรับ timestamptz)
    const [inv, pays, cns] = await Promise.all([
      this.prisma.payable.findMany({ where: { supplierId, status: { not: 'void' }, invoiceDate: { lte: day0(to) } }, orderBy: { invoiceDate: 'asc' } }),
      this.prisma.payment.findMany({ where: { supplierId, paidAt: { lt: endExcl } }, orderBy: { paidAt: 'asc' }, include: { allocations: { include: { payable: { select: { invoiceNo: true } } } } } }),
      this.prisma.supplierCredit.findMany({ where: { supplierId, cnDate: { lte: day0(to) } }, orderBy: { cnDate: 'asc' } }),
    ]);
    const thDay = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
    const all = [
      ...inv.map((p) => ({ date: ymd(p.invoiceDate), type: 'invoice', ref: p.invoiceNo, detail: [p.poNo, ...(p.grnNos || [])].filter(Boolean).join(' · '), debit: n(p.total), credit: 0, dueDate: ymd(p.dueDate), id: p.id })),
      ...pays.map((x) => ({ date: thDay(x.paidAt), type: 'payment', ref: x.no, detail: `${x.method}${x.allocations.length ? ' · ' + x.allocations.map((a) => a.payable.invoiceNo).join(', ') : ''}`, debit: 0, credit: n(x.amount), id: x.id })),
      ...cns.map((c) => ({ date: ymd(c.cnDate), type: 'credit', ref: c.supplierCnNo || c.refNo || 'CN', detail: c.topic, debit: 0, credit: n(c.amount), id: c.id })),
    ].sort((a, b) => a.date.localeCompare(b.date) || (a.type === 'invoice' ? -1 : 1));
    let bal = 0;
    const opening = round2(all.filter((e) => e.date < from).reduce((s, e) => s + e.debit - e.credit, 0));
    bal = opening;
    const entries = all.filter((e) => e.date >= from).map((e) => ({ ...e, balance: (bal = round2(bal + e.debit - e.credit)) }));
    return { supplierId, from, to, opening, debit: round2(entries.reduce((s, e) => s + e.debit, 0)), credit: round2(entries.reduce((s, e) => s + e.credit, 0)), closing: bal, entries };
  }

  // ---------- ยอดยกมาเจ้าหนี้จาก MemberSoft (VAL-0026 R24-M1: รายบิล ณ สิ้นวันตัดยอด) ----------
  // rows = แถวของ ap-open.csv (เครื่องมือ import-membersoft ของ master-data): { type, no, supplier, ref?, date, due?, billAmt?, cnAmt?, balance }
  // ผู้ขาย = รหัส MemberSoft = purchasing.supplier.code · ตั้งเป็น Payable ยอด = ยอดค้าง (รวม VAT แล้ว ไม่แยก) poNo = OPENING
  // apply ไม่ใส่ = ดูผลก่อน · ซ้ำ (ผู้ขาย + เลขที่เดิม) = ข้าม · ค้างติดลบ = ไม่นำเข้า (บันทึก CN บริษัทเอง) · ไม่พบผู้ขาย = ไม่นำเข้า
  @Can('ap.import')
  @Post('ap/opening')
  async apOpening(@Body() b: any, @CurrentActor() a: Actor) {
    const rows: any[] = Array.isArray(b?.rows) ? b.rows : [];
    need(rows.length > 0 && rows.length <= 3000, 'ส่งแถวได้ 1–3,000 แถวต่อครั้ง');
    const apply = b?.apply === true;
    const base = this.config.peers.purchasing;
    need(base, 'ต้องตั้ง purchasing= ใน PEER_URLS ก่อนนำเข้ายอดยกมา (ใช้หาผู้ขาย)');
    const codes = Array.from(new Set(rows.map((r) => String(r.supplier ?? '').trim()).filter(Boolean)));
    const r = await fetch(`${base}/api/purchasing/internal/suppliers/resolve`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify({ codes }), signal: AbortSignal.timeout(20000),
    });
    need(r.ok, `ถามผู้ขายจาก purchasing ไม่ได้ (${r.status})`);
    const byCode = new Map<string, { id: string; code: string; name: string }>(((await r.json()) as any[]).map((s) => [s.code, s]));
    const keys = rows.map((x) => `${String(x.supplier ?? '').trim()}|${String(x.no ?? '').trim()}`);
    const sids = Array.from(new Set(Array.from(byCode.values()).map((s) => s.id)));
    const existing = new Set((await this.prisma.payable.findMany({ where: { supplierId: { in: sids } }, select: { supplierId: true, invoiceNo: true } })).map((p) => `${p.supplierId}|${p.invoiceNo}`));
    const seen = new Set<string>();
    const issues: { row: number; ref: string; issue: string }[] = [];
    const plan: any[] = [];
    rows.forEach((x, i) => {
      const code = String(x.supplier ?? '').trim(), no = String(x.no ?? '').trim().slice(0, 60);
      const ref = `${String(x.type ?? '').trim()}:${no}`;
      const bal = round2(Number(String(x.balance ?? '').replace(/,/g, '')));
      const bad = (issue: string) => issues.push({ row: i + 1, ref, issue });
      if (!no || !code) return bad('ไม่มีเลขที่หรือรหัสผู้ขาย');
      if (seen.has(keys[i])) return bad('ซ้ำในไฟล์');
      seen.add(keys[i]);
      if (!Number.isFinite(bal) || Math.abs(bal) < 0.005) return bad('ยอดค้าง 0');
      if (bal < 0) return bad('ยอดค้างติดลบ — ไม่นำเข้า (บันทึกเป็น CN บริษัทเอง)');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x.date ?? ''))) return bad('วันที่เอกสารเพี้ยน');
      const s = byCode.get(code);
      if (!s) return bad(`ไม่พบผู้ขายรหัส ${code} ในระบบจัดซื้อ — นำเข้าผู้ขายก่อน`);
      if (existing.has(`${s.id}|${no}`)) return bad('นำเข้าแล้ว (ข้าม)');
      const invoiceDate = day0(String(x.date));
      let due = /^\d{4}-\d{2}-\d{2}$/.test(String(x.due ?? '')) ? day0(String(x.due)) : invoiceDate;
      if (due < invoiceDate) due = invoiceDate;
      plan.push({ supplierId: s.id, invoiceNo: no, invoiceDate, dueDate: due, poNo: 'OPENING', grnNos: [], subtotal: bal, vat: 0, total: bal });
    });
    const amount = round2(plan.reduce((t, p) => t + p.total, 0));
    const result = { apply, rows: rows.length, toImport: plan.length, amount, suppliers: new Set(plan.map((p) => p.supplierId)).size, issues };
    if (!apply || !plan.length) return result;
    await this.prisma.$transaction(async (tx) => {
      await tx.payable.createMany({ data: plan, skipDuplicates: true });
      await audit(tx, a.username, 'AP_OPENING', todayTh(), 'นำเข้ายอดยกมาเจ้าหนี้', { rows: plan.length, amount, cutoff: optStr(b.cutoff, 10) });
    }, { timeout: 60000 });
    return result;
  }

  // ---------- คาดการณ์จาก PO ----------
  private async poForecast(supplierId?: string): Promise<{ rows: any[]; error?: string }> {
    const base = this.config.peers.purchasing;
    if (!base) return { rows: [], error: 'ไม่ได้ตั้ง purchasing= ใน PEER_URLS' };
    try {
      const r = await fetch(`${base}/api/purchasing/internal/po-forecast`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify({ supplierId }), signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) return { rows: [], error: `purchasing ${r.status}` };
      const list: any[] = await r.json();
      return {
        rows: list.map((p) => ({ ...p, amount: forecastAmount(p.openSubtotal, p.vat !== false, !!p.payCash, p.cashDiscPct), dueDate: ymd(dueDate(day0(p.eta), p.creditDays || 0, p.payMode)) })),
      };
    } catch (e: any) {
      return { rows: [], error: `purchasing: ${e.message}` };
    }
  }

  @Can('payable.view')
  @Get('reports/po-forecast')
  async forecast(@Query('supplierId') supplierId?: string) {
    const f = await this.poForecast(supplierId);
    return { rows: f.rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate)), total: round2(f.rows.reduce((s, r) => s + r.amount, 0)), error: f.error || null };
  }

  // ---------- แผนเงินจ่าย ----------
  // ต่อวัน/สัปดาห์/เดือน: หนี้ที่ครบกำหนด (ยอดค้าง) + หนี้ที่คาดว่าจะเกิดจาก PO ค้างรับ; เกินกำหนดแล้วรวมเป็นแถว "ค้างจ่าย"
  @Can('payable.view')
  @Get('reports/cash-plan')
  async cashPlan(@Query('from') fromQ?: string, @Query('to') toQ?: string, @Query('group') groupQ?: string, @Query('supplierId') supplierId?: string) {
    const group = groupQ === 'day' || groupQ === 'month' ? groupQ : 'week';
    const from = fromQ ? ymd(date(fromQ, 'จากวันที่')) : todayTh();
    const to = toQ ? ymd(date(toQ, 'ถึงวันที่')) : ymd(new Date(Date.parse(from) + 55 * 864e5));
    need(from <= to, 'วันเริ่มต้องไม่หลังวันสิ้นสุด');
    need(Date.parse(to) - Date.parse(from) <= 400 * 864e5, 'ช่วงยาวสุด 400 วัน');
    const keyOf = (d: string) => {
      if (group === 'day') return d;
      if (group === 'month') return d.slice(0, 7);
      const t = day0(d); const wd = (t.getUTCDay() + 6) % 7; // สัปดาห์เริ่มวันจันทร์
      return ymd(new Date(t.getTime() - wd * 864e5));
    };
    const [rows, f] = await Promise.all([
      this.prisma.payable.findMany({ where: { status: { in: ['open', 'partial'] }, dueDate: { lte: day0(to) }, ...(supplierId ? { supplierId } : {}) }, include: { allocations: true, credits: true } }),
      this.poForecast(supplierId),
    ]);
    const buckets = new Map<string, any>();
    const get = (k: string) => {
      if (!buckets.has(k)) buckets.set(k, { period: k, due: 0, forecast: 0, invoices: 0, pos: 0, bySupplier: {} as Record<string, { due: number; forecast: number }> });
      return buckets.get(k);
    };
    const add = (k: string, sup: string, kind: 'due' | 'forecast', amt: number) => {
      const b = get(k);
      b[kind] += amt;
      b[kind === 'due' ? 'invoices' : 'pos']++;
      b.bySupplier[sup] = b.bySupplier[sup] || { due: 0, forecast: 0 };
      b.bySupplier[sup][kind] += amt;
    };
    for (const p of rows) {
      const left = remaining(p);
      if (left <= 0.005) continue;
      const d = ymd(p.dueDate);
      add(d < from ? 'overdue' : keyOf(d), p.supplierId, 'due', left);
    }
    for (const p of f.rows) {
      if (p.dueDate > to) continue;
      add(p.dueDate < from ? 'overdue' : keyOf(p.dueDate), p.supplierId, 'forecast', p.amount);
    }
    const out = Array.from(buckets.values())
      .map((b) => ({ ...b, due: round2(b.due), forecast: round2(b.forecast), total: round2(b.due + b.forecast), bySupplier: Object.entries(b.bySupplier).map(([id, v]: any) => ({ supplierId: id, due: round2(v.due), forecast: round2(v.forecast) })).sort((a, b) => b.due + b.forecast - (a.due + a.forecast)) }))
      .sort((a, b) => (a.period === 'overdue' ? -1 : b.period === 'overdue' ? 1 : a.period.localeCompare(b.period)));
    return { from, to, group, rows: out, totals: { due: round2(out.reduce((s, r) => s + r.due, 0)), forecast: round2(out.reduce((s, r) => s + r.forecast, 0)) }, forecastError: f.error || null };
  }

  // ---------- ใบวางบิล ----------
  private async withMatch(note: any) {
    const pays = await this.prisma.payable.findMany({ where: { supplierId: note.supplierId, invoiceNo: { in: note.lines.map((l: any) => l.invoiceNo) } }, include: { allocations: true, credits: true } });
    const lines = note.lines.map((l: any) => {
      const p = pays.find((x) => x.invoiceNo === l.invoiceNo);
      const sys = p ? { remaining: remaining(p), status: p.status } : null;
      return { ...l, claimed: n(l.claimed), payableId: p?.id || null, system: p ? { total: n(p.total), remaining: sys!.remaining, status: p.status, dueDate: ymd(p.dueDate), invoiceDate: ymd(p.invoiceDate) } : null, match: noteMatch(n(l.claimed), sys) };
    });
    // หนี้ในระบบที่ครบกำหนดภายในวันวางบิล แต่ไม่อยู่ในใบ (ให้ถามผู้แทน)
    const listed = new Set(note.lines.map((l: any) => l.invoiceNo));
    const missing = (await this.prisma.payable.findMany({ where: { supplierId: note.supplierId, status: { in: ['open', 'partial'] }, dueDate: { lte: note.noteDate } }, include: { allocations: true, credits: true }, orderBy: { dueDate: 'asc' } }))
      .filter((p) => !listed.has(p.invoiceNo))
      .map((p) => ({ payableId: p.id, invoiceNo: p.invoiceNo, remaining: remaining(p), dueDate: ymd(p.dueDate) }));
    const payable = lines.filter((l: any) => l.match === 'match' || l.match === 'diff');
    return {
      ...note, claimedTotal: n(note.claimedTotal), lines, missing,
      summary: {
        claimed: round2(lines.reduce((s: number, l: any) => s + l.claimed, 0)),
        system: round2(payable.reduce((s: number, l: any) => s + l.system.remaining, 0)), // ยอดที่ควรจ่ายตามระบบ
        match: lines.filter((l: any) => l.match === 'match').length,
        diff: lines.filter((l: any) => l.match === 'diff').length,
        paid: lines.filter((l: any) => l.match === 'paid').length,
        notFound: lines.filter((l: any) => l.match === 'not_found').length,
      },
    };
  }

  @Can('payable.view')
  @Get('billing-notes')
  async notes(@Query('supplierId') supplierId?: string, @Query('status') status?: string) {
    const rows = await this.prisma.billingNote.findMany({
      where: { ...(supplierId ? { supplierId } : {}), ...(status ? { status: status as any } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { lines: true },
    });
    return Promise.all(rows.map((r) => this.withMatch(r)));
  }

  @Can('payable.view')
  @Get('billing-notes/:id')
  async note(@Param('id') id: string) {
    const r = await this.prisma.billingNote.findUnique({ where: { id }, include: { lines: true } });
    if (!r) throw new NotFoundException('ไม่พบใบวางบิล');
    const files = await this.prisma.attachment.findMany({ where: { entityType: 'billing_note', entityId: id }, orderBy: { uploadedAt: 'asc' } });
    return { ...(await this.withMatch(r)), attachments: files };
  }

  // { supplierId, supplierNoteNo?, noteDate, collector?, note?, lines: [{invoiceNo, claimed}] } — ยอดในใบ = ผลรวมบรรทัด
  @Can('billing_note.manage')
  @Post('billing-notes')
  createNote(@Body() b: any, @CurrentActor() a: Actor) {
    const supplierId = str(b.supplierId, 'ผู้ขาย', 60);
    need(Array.isArray(b.lines) && b.lines.length > 0 && b.lines.length <= 300, 'ใส่รายการ Invoice 1–300 รายการ');
    const lines = b.lines.map((l: any) => ({ invoiceNo: str(l.invoiceNo, 'เลข Invoice', 60).trim(), claimed: num(l.claimed, `ยอดของ ${l.invoiceNo}`, { min: 0.01 }) }));
    need(new Set(lines.map((l: any) => l.invoiceNo)).size === lines.length, 'เลข Invoice ซ้ำในใบ');
    return this.prisma.$transaction(async (tx) => {
      const no = await nextDocNo(tx, 'BN');
      const pays = await tx.payable.findMany({ where: { supplierId, invoiceNo: { in: lines.map((l: any) => l.invoiceNo) } }, select: { id: true, invoiceNo: true } });
      const r = await tx.billingNote.create({
        data: {
          no, supplierId, supplierNoteNo: optStr(b.supplierNoteNo, 60), noteDate: date(b.noteDate || todayTh(), 'วันที่วางบิล'), collector: optStr(b.collector, 120), note: optStr(b.note, 1000),
          claimedTotal: round2(lines.reduce((s: number, l: any) => s + l.claimed, 0)), createdBy: a.username,
          lines: { create: lines.map((l: any) => ({ ...l, payableId: pays.find((p) => p.invoiceNo === l.invoiceNo)?.id || null })) },
        },
        include: { lines: true },
      });
      await audit(tx, a.username, 'BILLING_NOTE', no, 'รับใบวางบิล', { supplierNoteNo: r.supplierNoteNo, lines: lines.length, claimed: n(r.claimedTotal) });
      return r;
    });
  }

  @Can('billing_note.manage')
  @Post('billing-notes/:id/void')
  voidNote(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b?.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.billingNote.findUnique({ where: { id } });
      need(r && r.status === 'open', 'ยกเลิกได้เฉพาะใบที่ยังไม่จ่าย');
      await tx.billingNote.update({ where: { id }, data: { status: 'void', voidReason: reason } });
      await audit(tx, a.username, 'BILLING_NOTE', r.no, 'ยกเลิกใบวางบิล', { reason });
      return { ok: true };
    });
  }

  // ---------- ไฟล์แนบ (สลิป / เช็ค / ใบเสร็จ / ใบวางบิล / CN) ----------
  @Can('payment.view', 'ar.view')
  @Get('attachments')
  attachments(@Query('entityType') entityType: string, @Query('entityId') entityId: string, @CurrentActor() a: Actor) {
    need(ENTITY.includes(entityType) && entityId, 'ระบุ entityType และ entityId');
    if (!can(a, viewPerm(entityType))) throw new ForbiddenException('ไม่มีสิทธิ์ดูไฟล์นี้');
    return this.prisma.attachment.findMany({ where: { entityType, entityId }, orderBy: { uploadedAt: 'asc' } });
  }

  // multipart: file + entityType + entityId + kind
  @Can('attachment.upload', 'ar.receipt.create', 'ar.refund.request', 'ar.refund.approve')
  @Post('attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX, files: 1 } }))
  async upload(@UploadedFile() file: any, @Body() b: any, @CurrentActor() a: Actor) {
    if (!file?.buffer) throw new BadRequestException('ไม่พบไฟล์');
    const entityType = String(b?.entityType || ''), entityId = String(b?.entityId || ''), kind = String(b?.kind || 'other');
    const label = optStr(b?.label, 100);
    need(kind !== 'signature' || label, 'ลายเซ็นต้องมีชื่อผู้เซ็น');
    need(kind !== 'signature' || entityType === 'payment', 'ลายเซ็นแนบได้เฉพาะการจ่าย');
    need(ENTITY.includes(entityType), 'entityType ต้องเป็น ' + ENTITY.join(' / '));
    need(/^[0-9a-f-]{36}$/.test(entityId), 'entityId ไม่ถูกต้อง');
    need(KINDS.includes(kind), 'kind ต้องเป็น ' + KINDS.join(' / '));
    if (!can(a, uploadPerm(entityType)) && !(entityType === 'ar_settlement' && can(a, 'ar.refund.approve'))) throw new ForbiddenException('ไม่มีสิทธิ์แนบไฟล์นี้');
    if (entityType === 'ar_receipt') {
      const r = await this.prisma.arReceipt.findUnique({ where: { id: entityId } });
      need(r, 'ไม่พบเอกสารที่จะแนบ');
      need(r.status === 'recorded' || r.status === 'confirmed', 'รายการรับเงินนี้ปิดแล้ว แนบไฟล์ไม่ได้');
    }
    if (entityType === 'ar_settlement') {
      const st = await this.prisma.arSettlement.findUnique({ where: { id: entityId } });
      need(st && st.kind === 'refund' && st.status === 'requested', 'แนบได้เฉพาะคำขอคืนเงินที่รออนุมัติ');
    }
    const exists =
      entityType === 'ar_receipt' || entityType === 'ar_settlement' ? true
      : entityType === 'payment' ? await this.prisma.payment.findUnique({ where: { id: entityId } })
      : entityType === 'billing_note' ? await this.prisma.billingNote.findUnique({ where: { id: entityId } })
      : entityType === 'supplier_credit' ? await this.prisma.supplierCredit.findUnique({ where: { id: entityId } })
      : await this.prisma.payable.findUnique({ where: { id: entityId } });
    need(exists, 'ไม่พบเอกสารที่จะแนบ');
    const mime = sniff(file.buffer);
    if (!mime) throw new BadRequestException('รับเฉพาะรูป (JPG/PNG/WEBP) หรือ PDF');
    const id = randomUUID();
    const month = new Date().toISOString().slice(0, 7);
    mkdirSync(join(uploadDir(), month), { recursive: true });
    const rel = `${month}/${id}.${TYPES[mime]}`;
    writeFileSync(join(uploadDir(), rel), file.buffer, { mode: 0o640 });
    const now = new Date();
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.attachment.create({
        data: { id, entityType, entityId, kind, label, storageKey: rel, contentType: mime, uploadedBy: a.username, retainUntil: new Date(Date.UTC(now.getUTCFullYear() + RETAIN_YEARS, now.getUTCMonth(), now.getUTCDate())) },
      });
      await audit(tx, a.username, 'ATTACHMENT', id, 'แนบไฟล์', { entityType, entityId, kind, label, size: file.size });
      return r;
    });
    return row;
  }

  @Can('payment.view', 'ar.view')
  @Get('attachments/:id/file')
  async file(@Param('id') id: string, @Res() res: any, @CurrentActor() a: Actor) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new NotFoundException();
    const f = await this.prisma.attachment.findUnique({ where: { id } });
    if (f && !can(a, viewPerm(f.entityType))) throw new ForbiddenException('ไม่มีสิทธิ์ดูไฟล์นี้');
    const full = f && resolve(uploadDir(), f.storageKey);
    if (!f || !full!.startsWith(uploadDir()) || !existsSync(full!)) throw new NotFoundException('ไม่พบไฟล์');
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    createReadStream(full!).pipe(res);
  }
}
