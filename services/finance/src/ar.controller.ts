// ลูกหนี้ช่วงที่ 1 (AR-DESIGN-v1 §2–3, §10): ยอดยกมา · หนี้ต่อร้าน · รับเงิน 2 ขั้น (บันทึก → พี่เจี๊ยบยืนยัน) · ตัดบิลเก่าสุดก่อน · ใบเสร็จ
import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { n, need, num, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { appliedBy, ArService, day0, isYmd, lockCustomer, refreshInvoices, todayTh, ymd } from './ar.service';
import { ADVANCE_SOURCE, BOUNCE_SOURCE } from './ar.service';
import { ageIndex, ageLabels, checkArPlan, daysBetween, planOldestFirst, round2 } from './rules';
import { arSettings } from './ar-settle.controller';

const METHODS = ['cash_driver', 'transfer', 'cheque', 'cash_counter'];
const DAY = 864e5;
const daysOver = (due: Date, today: Date) => Math.floor((+today - +due) / DAY);
// ช่องทางที่เกิดหนี้ (VAL-0021 R20-P3 รายงานลูกหนี้กรอง "หน้าร้าน"): pos = บิลขายเชื่อหน้าร้าน + ใบรับคืนหน้าร้าน · other = ที่เหลือ
const POS_SOURCES = ['pos', 'pos_return', 'pos_edit'];
const channelWhere = (ch?: string) => (ch === 'pos' ? { source: { in: POS_SOURCES } } : ch === 'other' ? { source: { notIn: POS_SOURCES } } : {});

// หลักฐานที่ต้องมีก่อนยืนยันเงินเข้า (R16-A3)
const PROOF: Record<string, string | null> = { transfer: 'slip', cheque: 'cheque', cash_driver: null, cash_counter: null };

@Controller('ar')
export class ArController {
  constructor(private prisma: PrismaService, private ar: ArService) {}

  // ---------- หนี้ต่อร้าน ----------
  // ร้านที่มียอดค้าง: บิลค้าง, ยอดค้าง, เกินกำหนด, ใบลดหนี้ยกมาที่ยังไม่หัก, เงินรอยืนยัน
  @Can('ar.view')
  @Get('summary')
  async summary(@Query('q') q?: string, @Query('salesRep') salesRep?: string, @Query('overdue') overdueOnly?: string, @Query('channel') channel?: string) {
    const today = day0(todayTh());
    const where: any = { status: { in: ['open', 'partial'] }, ...channelWhere(channel) };
    if (salesRep) where.salesRep = salesRep === '-' ? null : salesRep;
    if (q?.trim()) where.OR = [{ customerName: { contains: q.trim(), mode: 'insensitive' } }, { customerCode: { startsWith: q.trim() } }, { legacyCode: { startsWith: q.trim() } }, { docNo: { startsWith: q.trim() } }];
    const rows = await this.prisma.arInvoice.findMany({ where });
    const applied = await appliedBy(this.prisma, rows.map((r) => r.id));
    const pending = await this.prisma.arReceipt.groupBy({ by: ['customerCode'], where: { status: 'recorded' }, _sum: { amount: true }, _count: true });
    const by = new Map<string, any>();
    for (const r of rows) {
      const left = round2(n(r.amount) - (applied.get(r.id) || 0));
      if (left <= 0.005) continue;
      if (!by.has(r.customerCode))
        by.set(r.customerCode, { customerCode: r.customerCode, legacyCode: r.legacyCode, customerId: r.customerId, customerName: r.customerName, salesRep: r.salesRep, bills: 0, balance: 0, overdue: 0, overdueBills: 0, credit: 0, oldestDue: null as string | null, maxDaysOver: 0 });
      const c = by.get(r.customerCode);
      if (r.kind === 'credit') { c.credit += left; continue; }
      c.bills++;
      c.balance += left;
      const over = daysOver(r.dueDate, today);
      if (over > 0) { c.overdue += left; c.overdueBills++; c.maxDaysOver = Math.max(c.maxDaysOver, over); }
      if (!c.oldestDue || ymd(r.dueDate) < c.oldestDue) c.oldestDue = ymd(r.dueDate);
    }
    let out = Array.from(by.values()).map((c) => {
      const p = pending.find((x) => x.customerCode === c.customerCode);
      return { ...c, balance: round2(c.balance), overdue: round2(c.overdue), credit: round2(c.credit), net: round2(c.balance - c.credit), pending: round2(n(p?._sum.amount)), pendingCount: p?._count || 0 };
    });
    if (overdueOnly === '1') out = out.filter((c) => c.overdue > 0);
    out.sort((a, b) => b.overdue - a.overdue || b.balance - a.balance);
    const sum = (k: string) => round2(out.reduce((s, c) => s + c[k], 0));
    return { asOf: ymd(today), rows: out, totals: { customers: out.length, bills: out.reduce((s, c) => s + c.bills, 0), balance: sum('balance'), overdue: sum('overdue'), credit: sum('credit'), net: sum('net'), pending: sum('pending') } };
  }

  // ---------- อายุหนี้ (R17-A9, VAL-0021 R20-A1) ----------
  // ต่อร้าน: ยอดค้างแยกช่องตามอายุบิล (นับจากวันที่บิล — ช่วงตั้งได้ที่ตั้งค่าลูกหนี้) + ยอดเกินกำหนด (สีแดงในหน้าเว็บ) + ใบลดหนี้ที่ยังไม่หัก
  @Can('ar.view')
  @Get('reports/aging')
  async aging(@Query('salesRep') salesRep?: string, @Query('channel') channel?: string) {
    // ณ วันนี้เท่านั้น — ยอดตัดไม่มีประวัติรายวัน จึงดูย้อนหลังให้ถูกไม่ได้
    const asOf = day0(todayTh());
    const edges = (await arSettings(this.prisma)).agingEdges;
    const where: any = { status: { in: ['open', 'partial'] }, ...channelWhere(channel) };
    if (salesRep) where.salesRep = salesRep === '-' ? null : salesRep;
    const rows = await this.prisma.arInvoice.findMany({ where });
    const applied = await appliedBy(this.prisma, rows.map((r) => r.id));
    const by = new Map<string, any>();
    for (const r of rows) {
      const left = round2(n(r.amount) - (applied.get(r.id) || 0));
      if (left <= 0.005) continue;
      if (!by.has(r.customerCode))
        by.set(r.customerCode, { customerCode: r.customerCode, legacyCode: r.legacyCode, customerName: r.customerName, salesRep: r.salesRep, buckets: Array(edges.length + 1).fill(0), total: 0, bills: 0, overdue: 0, overdueBills: 0, maxDaysOver: 0, oldestBill: null as string | null, credit: 0 });
      const c = by.get(r.customerCode);
      if (r.kind === 'credit') { c.credit += left; continue; }
      c.buckets[ageIndex(daysBetween(r.billDate, asOf), edges)] += left;
      c.total += left;
      c.bills++;
      const over = daysBetween(r.dueDate, asOf);
      if (over > 0) { c.overdue += left; c.overdueBills++; c.maxDaysOver = Math.max(c.maxDaysOver, over); }
      if (!c.oldestBill || ymd(r.billDate) < c.oldestBill) c.oldestBill = ymd(r.billDate);
    }
    const out = Array.from(by.values())
      .filter((c) => c.total > 0.005 || c.credit > 0.005)
      .map((c) => ({ ...c, buckets: c.buckets.map(round2), total: round2(c.total), overdue: round2(c.overdue), credit: round2(c.credit), net: round2(c.total - c.credit) }))
      .sort((a, b) => b.overdue - a.overdue || b.total - a.total);
    const sum = (k: string) => round2(out.reduce((s, c) => s + c[k], 0));
    return {
      asOf: ymd(asOf),
      edges,
      labels: ageLabels(edges),
      rows: out,
      totals: { customers: out.length, bills: out.reduce((s, c) => s + c.bills, 0), buckets: edges.concat([0]).map((_, i) => round2(out.reduce((s, c) => s + c.buckets[i], 0))), total: sum('total'), overdue: sum('overdue'), credit: sum('credit'), net: sum('net') },
    };
  }

  // ---------- ลูกหนี้ค้างชำระ แบบ Membersoft "รายละเอียดลูกหนี้" (VAL-0025 R23-A1) ----------
  // จัดกลุ่มตามรหัสลูกค้า → รายบิล: ยอดค้าง แยก ในกำหนด / เกินกำหนด (นับจากวันครบกำหนด ตาม overdueEdges) + รวมต่อร้าน + รวมทั้งรายงาน
  // เครดิตที่ยังไม่หัก (CN/ล่วงหน้า/ใบลดหนี้) = บรรทัดติดลบ ช่องในกำหนด (แบบหน้ารับเงิน Membersoft) · ณ วันนี้เท่านั้น
  // กรอง: q รหัสลูกค้า/ชื่อ, customerType (รหัสประเภท), province, district, line (รหัสสายส่ง), salesRep, channel, overdue=1 เฉพาะร้านที่มีเกินกำหนด
  @Can('ar.view')
  @Get('reports/outstanding')
  async outstanding(@Query() qy: any) {
    const asOf = day0(todayTh());
    const edges = (await arSettings(this.prisma)).overdueEdges;
    const where: any = { status: { in: ['open', 'partial'] }, ...channelWhere(qy.channel) };
    if (qy.salesRep) where.salesRep = qy.salesRep === '-' ? null : String(qy.salesRep);
    const q = typeof qy.q === 'string' ? qy.q.trim().slice(0, 60) : '';
    if (q) where.OR = [{ customerCode: { startsWith: q } }, { legacyCode: { startsWith: q } }, { customerName: { contains: q, mode: 'insensitive' } }];
    const rows = await this.prisma.arInvoice.findMany({ where, orderBy: [{ customerCode: 'asc' }, { billDate: 'asc' }, { docNo: 'asc' }] });
    const applied = await appliedBy(this.prisma, rows.map((r) => r.id));
    const open = rows.map((r) => ({ r, left: round2(n(r.amount) - (applied.get(r.id) || 0)) })).filter((x) => x.left > 0.005);
    // ข้อมูลหลัก: ประเภท / เขต / สาย — ข้อมูลหลักล่ม = ยังออกรายงานได้ แต่กรอง 3 อย่างนี้ไม่ได้ (warning)
    const ids = Array.from(new Set(open.map((x) => x.r.customerId).filter(Boolean))) as string[];
    let master = new Map<string, any>(), warning: string | null = null;
    try {
      const list: any[] = [];
      for (let i = 0; i < ids.length; i += 2000) list.push(...((await this.ar.masterCustomers({ ids: ids.slice(i, i + 2000) })) || [])); // master รับ ≤ 2,000 id ต่อครั้ง
      master = new Map(list.map((c) => [c.id, c]));
    } catch (e: any) {
      warning = `ข้อมูลหลักไม่ตอบ — ไม่แสดงประเภท/เขต/สาย (${String(e?.message || e).slice(0, 100)})`;
    }
    const f = (k: string) => (typeof qy[k] === 'string' && qy[k].trim() ? qy[k].trim() : null);
    const fType = f('customerType'), fProv = f('province'), fDist = f('district'), fLine = f('line');
    if ((fType || fProv || fDist || fLine) && warning) need(false, warning);
    const by = new Map<string, any>();
    for (const { r, left } of open) {
      const m = r.customerId ? master.get(r.customerId) : null;
      if (fType && m?.typeCode !== fType) continue;
      if (fProv && m?.area?.province !== fProv) continue;
      if (fDist && m?.area?.district !== fDist) continue;
      if (fLine && m?.area?.transportLineRef !== fLine) continue;
      if (!by.has(r.customerCode))
        by.set(r.customerCode, {
          customerCode: r.customerCode, legacyCode: r.legacyCode, customerName: m?.displayName || r.customerName, salesRep: r.salesRep,
          typeCode: m?.typeCode ?? null, typeName: m?.typeName ?? null, province: m?.area?.province ?? null, district: m?.area?.district ?? null, line: m?.area?.transportLineRef ?? null,
          bills: [] as any[], total: 0, notDue: 0, buckets: Array(edges.length + 1).fill(0), overdue: 0,
        });
      const c = by.get(r.customerCode);
      const credit = r.kind === 'credit';
      const over = credit ? 0 : daysBetween(r.dueDate, asOf);
      const amt = credit ? -left : left;
      const b: any = { id: r.id, docNo: r.docNo, kind: r.kind, source: r.source, billDate: ymd(r.billDate), dueDate: ymd(r.dueDate), amount: credit ? -n(r.amount) : n(r.amount), remaining: amt, daysOver: Math.max(0, over), bucket: over > 0 ? ageIndex(over, edges) : null, note: r.note };
      c.bills.push(b);
      c.total += amt;
      if (over > 0) { c.buckets[b.bucket] += amt; c.overdue += amt; } else c.notDue += amt;
    }
    let out = Array.from(by.values()).map((c) => ({ ...c, total: round2(c.total), notDue: round2(c.notDue), overdue: round2(c.overdue), buckets: c.buckets.map(round2) }));
    if (qy.overdue === '1') out = out.filter((c) => c.overdue > 0.005);
    const sum = (k: string) => round2(out.reduce((s, c) => s + c[k], 0));
    return {
      asOf: ymd(asOf), edges, labels: ageLabels(edges), warning,
      rows: out,
      totals: { customers: out.length, bills: out.reduce((s, c) => s + c.bills.length, 0), total: sum('total'), notDue: sum('notDue'), overdue: sum('overdue'), buckets: edges.concat([0]).map((_, i) => round2(out.reduce((s, c) => s + c.buckets[i], 0))) },
      // ตัวเลือกตัวกรองจากร้านที่มียอดค้าง (ก่อนกรอง)
      options: {
        types: uniq(Array.from(master.values()).map((m) => m.typeCode && { value: m.typeCode, label: m.typeName || m.typeCode })),
        provinces: uniq(Array.from(master.values()).map((m) => m.area?.province && { value: m.area.province, label: m.area.province })),
        districts: uniq(Array.from(master.values()).filter((m) => !fProv || m.area?.province === fProv).map((m) => m.area?.district && { value: m.area.district, label: m.area.district })),
        lines: uniq(Array.from(master.values()).map((m) => m.area?.transportLineRef && { value: m.area.transportLineRef, label: m.area.transportLineRef })),
      },
    };
  }

  // ร้านเดียว: หนี้ทุกบิล (ค้างก่อน) + การรับเงินล่าสุด + เครดิตจากข้อมูลหลัก (ถ้าเชื่อมได้)
  @Can('ar.view')
  @Get('customers/:code')
  async customer(@Param('code') code: string, @Query('all') all?: string) {
    const today = day0(todayTh());
    const invoices = await this.prisma.arInvoice.findMany({
      where: { customerCode: code, ...(all === '1' ? {} : { status: { in: ['open', 'partial'] } }) },
      orderBy: [{ dueDate: 'asc' }, { billDate: 'asc' }], take: 1000,
    });
    if (!invoices.length && !(await this.prisma.arReceipt.findFirst({ where: { customerCode: code } }))) throw new NotFoundException('ไม่พบหนี้ของลูกค้านี้');
    const applied = await appliedBy(this.prisma, invoices.map((r) => r.id));
    const receipts = await this.prisma.arReceipt.findMany({ where: { customerCode: code }, orderBy: { recordedAt: 'desc' }, take: 100, include: { allocations: { include: { invoice: { select: { docNo: true } } } } } });
    const settlements = await this.prisma.arSettlement.findMany({ where: { customerCode: code }, orderBy: { requestedAt: 'desc' }, take: 100 });
    const head = invoices[0] || (receipts[0] as any);
    let master: any = null;
    try {
      master = (await this.ar.masterCustomers({ codes: [code], legacyCodes: [code] }))?.[0] ?? null;
    } catch {
      master = null; // ข้อมูลหลักล่ม — หน้าลูกหนี้ยังใช้ได้
    }
    const rows = invoices.map((r) => {
      const paid = applied.get(r.id) || 0;
      return { ...r, paid, remaining: round2(n(r.amount) - paid), daysOver: r.kind === 'credit' || r.status === 'paid' || r.status === 'void' ? 0 : Math.max(0, daysOver(r.dueDate, today)) };
    });
    const open = rows.filter((r) => r.kind === 'bill' && r.remaining > 0.005);
    return {
      customer: { customerCode: code, customerName: head.customerName, legacyCode: head.legacyCode ?? null, customerId: head.customerId ?? null, salesRep: head.salesRep ?? null, credit: master?.credit ?? null, masterName: master?.displayName ?? null },
      totals: {
        balance: round2(open.reduce((s, r) => s + r.remaining, 0)), overdue: round2(open.filter((r) => r.daysOver > 0).reduce((s, r) => s + r.remaining, 0)),
        credit: round2(rows.filter((r) => r.kind === 'credit').reduce((s, r) => s + r.remaining, 0)),
        pending: round2(receipts.filter((r) => r.status === 'recorded').reduce((s, r) => s + n(r.amount), 0)),
      },
      invoices: rows,
      receipts,
      settlements,
    };
  }

  // ค้นบิลจากเลขที่ (ทุกร้าน)
  @Can('ar.view')
  @Get('invoices')
  async invoices(@Query('docNo') docNo: string) {
    need(docNo?.trim()?.length >= 2, 'พิมพ์เลขที่บิลอย่างน้อย 2 ตัว');
    const rows = await this.prisma.arInvoice.findMany({ where: { docNo: { contains: docNo.trim() } }, orderBy: { billDate: 'desc' }, take: 50 });
    const applied = await appliedBy(this.prisma, rows.map((r) => r.id));
    return rows.map((r) => ({ ...r, paid: applied.get(r.id) || 0, remaining: round2(n(r.amount) - (applied.get(r.id) || 0)) }));
  }

  // ---------- ยอดยกมาจาก MemberSoft (VAL-0012 D-02 รายใบ ณ วันก่อนเปิดใช้) ----------
  // rows = แถวของ ar-open.csv (เครื่องมือ import-membersoft ของ master-data): { type, no, customer, ref?, date, due?, billAmt?, cnAmt?, balance, salesRep? }
  // apply ไม่ใส่ = ดูผลก่อน · ซ้ำ (ชนิด+เลขที่เดิม) = ข้าม · ค้างติดลบ = ใบลดหนี้ยกมา (kind credit)
  @Can('ar.import')
  @Post('opening')
  async opening(@Body() b: any, @CurrentActor() a: Actor) {
    const rows: any[] = Array.isArray(b?.rows) ? b.rows : [];
    need(rows.length > 0 && rows.length <= 3000, 'ส่งแถวได้ 1–3,000 แถวต่อครั้ง');
    const apply = b?.apply === true;
    const legacy = Array.from(new Set(rows.map((r) => String(r.customer ?? '').trim()).filter(Boolean)));
    const master = await this.ar.masterCustomers({ legacyCodes: legacy, codes: legacy });
    need(master, 'ต้องตั้ง master= ใน PEER_URLS ก่อนนำเข้ายอดยกมา (ใช้หาลูกค้าในข้อมูลหลัก)');
    const byLegacy = new Map<string, any>();
    for (const c of master) { if (c.legacyCode) byLegacy.set(c.legacyCode, c); if (!byLegacy.has(c.code)) byLegacy.set(c.code, c); }
    const refs = rows.map((r) => `${String(r.type ?? '').trim()}:${String(r.no ?? '').trim()}`);
    const existing = new Set((await this.prisma.arInvoice.findMany({ where: { source: 'opening', sourceRef: { in: refs } }, select: { sourceRef: true } })).map((x) => x.sourceRef));
    const seen = new Set<string>();
    const issues: { row: number; ref: string; issue: string }[] = [];
    const plan: any[] = [];
    rows.forEach((r, i) => {
      const ref = refs[i], code = String(r.customer ?? '').trim();
      const bal = round2(Number(String(r.balance ?? '').replace(/,/g, '')));
      const bad = (issue: string) => issues.push({ row: i + 1, ref, issue });
      if (!String(r.no ?? '').trim() || !code) return bad('ไม่มีเลขที่หรือรหัสลูกค้า');
      if (seen.has(ref)) return bad('ซ้ำในไฟล์');
      seen.add(ref);
      if (existing.has(ref)) return bad('นำเข้าแล้ว (ข้าม)');
      if (!Number.isFinite(bal) || Math.abs(bal) < 0.005) return bad('ยอดค้าง 0');
      if (!isYmd(String(r.date ?? ''))) return bad('วันที่เอกสารเพี้ยน');
      const c = byLegacy.get(code);
      const billDate = day0(String(r.date));
      let due = isYmd(String(r.due ?? '')) ? day0(String(r.due)) : billDate;
      if (due < billDate) due = billDate;
      if (!c) bad('ไม่พบลูกค้าในข้อมูลหลัก (นำเข้าด้วยรหัส MemberSoft)');
      plan.push({
        source: 'opening', sourceRef: ref, kind: bal < 0 || /-CN$/i.test(String(r.type ?? '').trim()) ? 'credit' : 'bill', docNo: String(r.no).trim().slice(0, 60), customerId: c?.id ?? null, customerCode: c?.code ?? code.slice(0, 30), legacyCode: c?.legacyCode ?? code.slice(0, 30),
        customerName: String(c?.displayName ?? `(MemberSoft ${code})`).slice(0, 250), salesRep: c?.salesRepUser ?? (String(r.salesRep ?? '').trim() || null), billDate, dueDate: due,
        amount: Math.abs(bal), originalAmount: Number.isFinite(Number(r.billAmt)) && r.billAmt !== '' && r.billAmt !== undefined ? round2(Math.abs(Number(r.billAmt))) : null,
        note: String(r.ref ?? '').trim() ? `อ้างอิง ${String(r.ref).trim()}`.slice(0, 200) : null, createdBy: a.username,
      });
    });
    const sum = (k: string) => round2(plan.filter((p) => p.kind === k).reduce((s, p) => s + p.amount, 0));
    const result = { apply, rows: rows.length, toImport: plan.length, bills: plan.filter((p) => p.kind === 'bill').length, billAmount: sum('bill'), credits: plan.filter((p) => p.kind === 'credit').length, creditAmount: sum('credit'), noMaster: plan.filter((p) => !p.customerId).length, issues };
    if (!apply || !plan.length) return result;
    await this.prisma.$transaction(async (tx) => {
      await tx.arInvoice.createMany({ data: plan, skipDuplicates: true });
      await audit(tx, a.username, 'AR_OPENING', todayTh(), 'นำเข้ายอดยกมาลูกหนี้', { rows: plan.length, billAmount: result.billAmount, creditAmount: result.creditAmount, cutoff: optStr(b.cutoff, 10) });
    }, { timeout: 60000 });
    return result;
  }

  // ---------- รับเงิน ----------
  @Can('ar.view')
  @Get('receipts')
  async receipts(@Query('status') status?: string, @Query('customerCode') customerCode?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('method') method?: string) {
    const where: any = {};
    if (status) where.status = { in: status.split(',') };
    if (customerCode) where.customerCode = customerCode;
    if (method) where.method = method;
    if (from || to) where.receivedAt = { ...(isYmd(from) ? { gte: new Date(day0(from!).getTime() - 7 * 3600e3) } : {}), ...(isYmd(to) ? { lt: new Date(day0(to!).getTime() + DAY - 7 * 3600e3) } : {}) };
    const rows = await this.prisma.arReceipt.findMany({ where, orderBy: { recordedAt: 'desc' }, take: 300, include: { allocations: { include: { invoice: { select: { docNo: true } } } } } });
    const files = await this.prisma.attachment.groupBy({ by: ['entityId'], where: { entityType: 'ar_receipt', entityId: { in: rows.map((r) => r.id) } }, _count: true });
    return rows.map((r) => ({ ...r, attachments: files.find((f) => f.entityId === r.id)?._count || 0 }));
  }

  // ใบเดียว + บิลในแผน (ยอดค้างตอนนี้) + ไฟล์แนบ — ใช้หน้ายืนยันและหน้าพิมพ์ใบเสร็จ
  @Can('ar.view')
  @Get('receipts/:id')
  async receipt(@Param('id') id: string) {
    const r = await this.prisma.arReceipt.findUnique({ where: { id }, include: { allocations: { include: { invoice: true } } } });
    if (!r) throw new NotFoundException('ไม่พบรายการรับเงิน');
    const plan = (r.plan as any[]) || [];
    const invs = await this.prisma.arInvoice.findMany({ where: { id: { in: plan.map((p) => p.invoiceId) } } });
    const applied = await appliedBy(this.prisma, invs.map((x) => x.id));
    const attachments = await this.prisma.attachment.findMany({ where: { entityType: 'ar_receipt', entityId: id }, orderBy: { uploadedAt: 'asc' } });
    return {
      ...r, attachments,
      planDetail: plan.map((p) => {
        const inv = invs.find((x) => x.id === p.invoiceId);
        return { ...p, docNo: inv?.docNo, billDate: inv?.billDate, dueDate: inv?.dueDate, invoiceAmount: inv ? n(inv.amount) : null, remaining: inv ? round2(n(inv.amount) - (applied.get(inv.id) || 0)) : null, status: inv?.status };
      }),
    };
  }

  // บันทึกรับเงิน (สถานะ recorded) — ไม่ส่ง plan = ระบบเลือกบิลเก่าสุดก่อน (R16-A4) · หนี้ยังไม่ถูกตัดจนกว่าจะยืนยัน
  @Can('ar.receipt.create')
  @Post('receipts')
  async record(@Body() b: any, @CurrentActor() a: Actor) {
    const customerCode = str(b?.customerCode, 'ลูกค้า', 30);
    need(METHODS.includes(b?.method), 'ช่องทางต้องเป็น เงินสดคนขับ / โอน / เช็ค / เงินสดหน้าร้าน');
    const amount = round2(num(b.amount, 'ยอดรับ', { min: 0.01 }));
    const wht = round2(b.whtAmount === undefined || b.whtAmount === null || b.whtAmount === '' ? 0 : num(b.whtAmount, 'หัก ณ ที่จ่าย', { min: 0 }));
    need(wht < amount, 'หัก ณ ที่จ่ายต้องน้อยกว่ายอดรับ');
    const total = round2(amount + wht); // ยอดตัดหนี้ (R17-A4)
    const receivedAt = b.receivedAt ? new Date(b.receivedAt) : new Date();
    need(!isNaN(receivedAt.getTime()) && receivedAt.getTime() <= Date.now() + 3600e3, 'วันเวลารับเงินไม่ถูกต้อง');
    need(Date.now() - receivedAt.getTime() <= 400 * DAY, 'วันรับเงินย้อนหลังเกิน 400 วัน');
    const cheque = b.method === 'cheque';
    if (cheque) need(b.chequeNo && b.chequeBank && isYmd(b.chequeDate), 'เช็คต้องมีธนาคาร เลขที่ และวันที่เช็ค');
    const invoices = await this.prisma.arInvoice.findMany({ where: { customerCode, kind: 'bill', status: { in: ['open', 'partial'] } } });
    // ไม่มีบิลค้าง = รับเงินล่วงหน้าทั้งก้อน (R16-A4) — ต้องรู้จักร้านนี้ (เคยมีหนี้ หรืออยู่ในข้อมูลหลัก)
    const known = invoices[0] ?? (await this.prisma.arInvoice.findFirst({ where: { customerCode }, orderBy: { createdAt: 'desc' } }));
    let head: { customerId: string | null; customerName: string } | null = known ? { customerId: known.customerId, customerName: known.customerName } : null;
    if (!head) {
      const m = (await this.ar.masterCustomers({ codes: [customerCode] }).catch(() => null))?.[0];
      need(m, 'ไม่พบลูกค้านี้ในลูกหนี้หรือข้อมูลหลัก');
      head = { customerId: m!.id, customerName: m!.displayName };
    }
    const applied = await appliedBy(this.prisma, invoices.map((x) => x.id));
    const withLeft = invoices.map((x) => ({ id: x.id, docNo: x.docNo, dueDate: x.dueDate, billDate: x.billDate, remaining: round2(n(x.amount) - (applied.get(x.id) || 0)) }));
    const plan: { invoiceId: string; amount: number }[] = Array.isArray(b.plan) && b.plan.length
      ? b.plan.map((p: any) => ({ invoiceId: String(p.invoiceId), amount: round2(Number(p.amount)) }))
      : planOldestFirst(total, withLeft);
    const err = checkArPlan(total, plan.map((p) => ({ ...p, remaining: withLeft.find((x) => x.id === p.invoiceId)?.remaining ?? -1 })), { allowExcess: true });
    need(!err, plan.some((p) => !withLeft.find((x) => x.id === p.invoiceId)) ? 'บิลที่เลือกไม่ใช่บิลค้างของลูกค้านี้' : err!);
    const advance = round2(total - plan.reduce((s, p) => s + p.amount, 0));
    return this.prisma.$transaction(async (tx) => {
      const draftNo = await nextDocNo(tx, 'RR');
      const r = await tx.arReceipt.create({
        data: {
          draftNo, customerId: head.customerId, customerCode, customerName: head.customerName, method: b.method, amount, receivedAt, ref: optStr(b.ref, 100),
          chequeBank: cheque ? optStr(b.chequeBank, 100) : null, chequeNo: cheque ? optStr(b.chequeNo, 30) : null, chequeDate: cheque ? day0(b.chequeDate) : null,
          note: optStr(b.note, 500), plan, whtAmount: wht, recordedBy: a.username,
        },
      });
      await audit(tx, a.username, 'AR_RECEIPT', draftNo, 'บันทึกรับเงิน', { customerCode, method: b.method, amount, wht, advance, bills: plan.length });
      // เงินสดหน้าร้าน (VAL-0017 R17-A3): ออกใบเสร็จ + ตัดหนี้ทันที ไม่รอผู้ยืนยัน — ผู้ยืนยันตรวจทีหลังในตรวจเงินรายวัน
      // (มีหัก ณ ที่จ่าย = รอยืนยันตามปกติ เพราะต้องแนบหนังสือรับรอง)
      if (b.method === 'cash_counter' && wht === 0) {
        await lockCustomer(tx, customerCode);
        const row = await settle(tx, r, COUNTER_CONFIRMER, a.username, 'เงินสดหน้าร้าน ออกใบเสร็จทันที');
        return { ...row, advance, overlap: [] as string[] };
      }
      // รายการอื่นที่รอยืนยันและจะตัดบิลเดียวกัน — เตือนไว้ (ตรวจจริงตอนยืนยัน)
      const others = await tx.arReceipt.findMany({ where: { customerCode, status: 'recorded', id: { not: r.id } }, select: { draftNo: true, plan: true } });
      const overlap = others.filter((o) => ((o.plan as any[]) || []).some((p) => plan.some((q) => q.invoiceId === p.invoiceId))).map((o) => o.draftNo);
      return { ...r, advance, overlap };
    });
  }

  // ยืนยันเงินเข้า (R16-A3): คนละคนกับคนบันทึก · โอน/เช็คต้องแนบหลักฐานก่อน · ตรวจยอดค้างซ้ำภายใต้ล็อกของร้าน → ตัดหนี้ + ออกเลขใบเสร็จ RC
  @Can('ar.receipt.confirm')
  @Post('receipts/:id/confirm')
  async confirm(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const r0 = await tx.arReceipt.findUnique({ where: { id } });
      if (!r0) throw new NotFoundException('ไม่พบรายการรับเงิน');
      await lockCustomer(tx, r0.customerCode);
      const r = (await tx.arReceipt.findUnique({ where: { id } }))!;
      need(r.status === 'recorded', 'ยืนยันได้เฉพาะรายการที่รอยืนยัน');
      if (r.recordedBy === a.username) throw new ForbiddenException('คนบันทึกยืนยันรายการของตัวเองไม่ได้ — ให้อีกคนยืนยัน');
      const kind = PROOF[r.method];
      if (kind) need(await tx.attachment.count({ where: { entityType: 'ar_receipt', entityId: id, kind } }), r.method === 'transfer' ? 'ต้องแนบสลิปโอนก่อนยืนยัน' : 'ต้องแนบรูปเช็คก่อนยืนยัน');
      if (n(r.whtAmount) > 0) need(await tx.attachment.count({ where: { entityType: 'ar_receipt', entityId: id, kind: 'wht_cert' } }), 'มีหัก ณ ที่จ่าย — ต้องแนบหนังสือรับรองก่อนยืนยัน');
      return settle(tx, r, a.username, a.username, 'ยืนยันเงินเข้า ตัดหนี้');
    });
  }

  // ไม่ผ่าน (เงินไม่เข้า / ยอดไม่ตรง) — ต้องมีเหตุผล
  @Can('ar.receipt.confirm')
  @Post('receipts/:id/reject')
  async reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b?.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.arReceipt.findUnique({ where: { id } });
      need(r && r.status === 'recorded', 'ทำได้เฉพาะรายการที่รอยืนยัน');
      if (r.recordedBy === a.username) throw new ForbiddenException('คนบันทึกตัดสินรายการของตัวเองไม่ได้ (ใช้ยกเลิกแทน)');
      const row = await tx.arReceipt.update({ where: { id }, data: { status: 'rejected', rejectReason: reason, confirmedAt: new Date() } });
      await audit(tx, a.username, 'AR_RECEIPT', r.draftNo, 'ไม่ผ่าน (เงินไม่เข้า/ยอดไม่ตรง)', { reason });
      return row;
    });
  }

  // คนบันทึกยกเลิกเองก่อนยืนยัน (ผู้ยืนยันยกเลิกแทนได้)
  @Can('ar.receipt.create', 'ar.receipt.confirm')
  @Post('receipts/:id/cancel')
  async cancel(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.arReceipt.findUnique({ where: { id } });
      need(r && r.status === 'recorded', 'ยกเลิกได้เฉพาะรายการที่รอยืนยัน');
      if (r.recordedBy !== a.username && !can(a, 'ar.receipt.confirm')) throw new ForbiddenException('ยกเลิกได้เฉพาะรายการที่ตัวเองบันทึก');
      const row = await tx.arReceipt.update({ where: { id }, data: { status: 'cancelled', voidReason: optStr(b?.reason, 500) } });
      await audit(tx, a.username, 'AR_RECEIPT', r.draftNo, 'ยกเลิกรายการรับเงิน (ก่อนยืนยัน)', { reason: optStr(b?.reason, 500) });
      return row;
    });
  }

  // ยกเลิกใบเสร็จหลังยืนยัน = หนี้กลับ (แถวยอดตัดติดลบอ้างแถวเดิม — ไม่ลบ/แก้ของเดิม)
  @Can('ar.receipt.void')
  @Post('receipts/:id/void')
  async void(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b?.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const r0 = await tx.arReceipt.findUnique({ where: { id } });
      need(r0, 'ไม่พบรายการรับเงิน');
      await lockCustomer(tx, r0.customerCode);
      const r = (await tx.arReceipt.findUnique({ where: { id }, include: { allocations: true } }))!;
      need(r.status === 'confirmed', 'ยกเลิกได้เฉพาะใบเสร็จที่ยืนยันแล้ว');
      await dropAdvance(tx, r, a.username, reason, 'void');
      const originals = r.allocations.filter((x) => !x.reversesId);
      await tx.arAllocation.createMany({ data: originals.map((x) => ({ receiptId: id, invoiceId: x.invoiceId, amount: -n(x.amount), reversesId: x.id, by: a.username })) });
      const row = await tx.arReceipt.update({ where: { id }, data: { status: 'void', voidReason: reason, voidedBy: a.username, voidedAt: new Date() } });
      await refreshInvoices(tx, originals.map((x) => x.invoiceId));
      await audit(tx, a.username, 'AR_RECEIPT', r.no!, 'ยกเลิกใบเสร็จ หนี้กลับ', { reason, amount: n(r.amount) });
      return row;
    });
  }

  // เช็คคืน (VAL-0017 R17-A1): บิลเดิมคงจ่ายแล้ว → ตั้ง "หนี้เช็คคืน" แยก (ยอด = เช็ค − เงินล่วงหน้าจากเช็คนี้ที่ยังไม่ใช้) + พักร้าน (งดรับออเดอร์) · ไม่เก็บค่าธรรมเนียม
  @Can('ar.receipt.void')
  @Post('receipts/:id/bounce')
  async bounce(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b?.reason, 'เหตุผล', 500);
    const out = await this.prisma.$transaction(async (tx) => {
      const r0 = await tx.arReceipt.findUnique({ where: { id } });
      need(r0, 'ไม่พบรายการรับเงิน');
      await lockCustomer(tx, r0!.customerCode);
      const r = (await tx.arReceipt.findUnique({ where: { id } }))!;
      need(r.status === 'confirmed' && r.method === 'cheque', 'บันทึกเช็คคืนได้เฉพาะใบเสร็จเช็คที่ยืนยันแล้ว');
      const unused = await dropAdvance(tx, r, a.username, reason, 'bounce');
      const debt = round2(n(r.amount) - unused);
      let invoice: any = null;
      if (debt > 0.005) {
        const today = day0(todayTh());
        invoice = await tx.arInvoice.create({
          data: {
            source: BOUNCE_SOURCE, sourceRef: r.id, kind: 'bill', docNo: `${r.no}-เช็คคืน`.slice(0, 60), customerId: r.customerId, customerCode: r.customerCode, customerName: r.customerName,
            billDate: today, dueDate: today, amount: debt, note: `เช็ค ${r.chequeBank ?? ''} ${r.chequeNo ?? ''} คืน: ${reason}`.slice(0, 500), createdBy: a.username,
          },
        });
      }
      const row = await tx.arReceipt.update({ where: { id }, data: { status: 'bounced', bounceReason: reason, bouncedBy: a.username, bouncedAt: new Date() } });
      await audit(tx, a.username, 'AR_RECEIPT', r.no!, 'เช็คคืน ตั้งหนี้เช็คคืน + พักร้าน', { reason, amount: n(r.amount), debt, unusedAdvance: unused });
      return { row, invoice, customerId: r.customerId };
    });
    const hold = out.customerId ? await this.ar.holdCustomer(out.customerId, true, `เช็คคืน ${out.row.no}`, a.username) : { ok: false, error: 'ร้านนี้ไม่อยู่ในข้อมูลหลัก' };
    return { ...out.row, chequeDebt: out.invoice, hold };
  }

  // ---------- ตรวจเงินรายวัน (ยอดตามช่องทาง × คนบันทึก × สถานะ) — รายงานเต็มอยู่ช่วงที่ 4 ----------
  @Can('ar.view')
  @Get('daily')
  async daily(@Query('date') d?: string) {
    const day = isYmd(d) ? d!.slice(0, 10) : todayTh();
    const from = new Date(day0(day).getTime() - 7 * 3600e3);
    const rows = await this.prisma.arReceipt.findMany({ where: { receivedAt: { gte: from, lt: new Date(from.getTime() + DAY) } }, orderBy: { receivedAt: 'asc' } });
    const groups = new Map<string, any>();
    for (const r of rows) {
      const k = `${r.method}|${r.recordedBy}`;
      if (!groups.has(k)) groups.set(k, { method: r.method, recordedBy: r.recordedBy, recorded: 0, confirmed: 0, rejected: 0, count: 0 });
      const g = groups.get(k);
      g.count++;
      if (r.status === 'recorded') g.recorded += n(r.amount);
      if (r.status === 'confirmed') g.confirmed += n(r.amount);
      if (r.status === 'rejected') g.rejected += n(r.amount);
    }
    const out = Array.from(groups.values()).map((g) => ({ ...g, recorded: round2(g.recorded), confirmed: round2(g.confirmed), rejected: round2(g.rejected) }));
    return { date: day, rows: out, totals: { recorded: round2(out.reduce((s, g) => s + g.recorded, 0)), confirmed: round2(out.reduce((s, g) => s + g.confirmed, 0)), rejected: round2(out.reduce((s, g) => s + g.rejected, 0)), count: rows.length } };
  }
}

// ผู้ยืนยันของเงินสดหน้าร้าน (ตัดทันที — R17-A3) · ไม่ใช่ชื่อผู้ใช้จริง จึงไม่ชนกฎ คนยืนยัน ≠ คนบันทึก
export const COUNTER_CONFIRMER = 'auto:cash_counter';

// ตัดหนี้ตาม plan + ออก RC (ต้องถือ lockCustomer อยู่) — ตรวจยอดค้างซ้ำ
async function settle(tx: any, r: any, confirmedBy: string, actor: string, what: string) {
  const plan = (r.plan as any[]) || [];
  const invs = await tx.arInvoice.findMany({ where: { id: { in: plan.map((p) => p.invoiceId) } } });
  const applied = await appliedBy(tx, invs.map((x: any) => x.id));
  const total = round2(n(r.amount) + n(r.whtAmount));
  const err = checkArPlan(total, plan.map((p) => {
    const inv = invs.find((x: any) => x.id === p.invoiceId);
    return { invoiceId: p.invoiceId, amount: Number(p.amount), remaining: inv && inv.status !== 'void' ? round2(n(inv.amount) - (applied.get(inv.id) || 0)) : -1 };
  }), { allowExcess: true });
  need(!err, `ยอดค้างเปลี่ยนไปแล้ว (${err}) — ไม่ผ่านแล้วให้คนบันทึกบันทึกใหม่`);
  const no = await nextDocNo(tx, 'RC');
  const advance = round2(total - plan.reduce((s: number, p: any) => s + Number(p.amount), 0));
  if (plan.length) await tx.arAllocation.createMany({ data: plan.map((p) => ({ receiptId: r.id, invoiceId: p.invoiceId, amount: Number(p.amount), by: actor })) });
  // ส่วนเกินบิล = เงินรับล่วงหน้า (R16-A4): เครดิตของร้าน ใช้หักบิลถัดไป หรือขอคืนเงิน
  if (advance > 0.005) {
    const today = day0(todayTh());
    await tx.arInvoice.create({ data: { source: ADVANCE_SOURCE, sourceRef: r.id, kind: 'credit', docNo: no, customerId: r.customerId, customerCode: r.customerCode, customerName: r.customerName, billDate: today, dueDate: today, amount: advance, note: 'เงินรับล่วงหน้า (รับเกินยอดค้าง)', createdBy: actor } });
  }
  const row = await tx.arReceipt.update({ where: { id: r.id }, data: { status: 'confirmed', no, confirmedBy, confirmedAt: new Date(), advanceAmount: advance > 0.005 ? advance : 0 } });
  await refreshInvoices(tx, plan.map((p) => p.invoiceId));
  await audit(tx, actor, 'AR_RECEIPT', no, what, { draftNo: r.draftNo, amount: n(r.amount), wht: n(r.whtAmount), advance, bills: plan.map((p) => ({ docNo: invs.find((x: any) => x.id === p.invoiceId)?.docNo, amount: Number(p.amount) })) });
  return row;
}

// เงินรับล่วงหน้าที่เกิดจากใบเสร็จนี้: ยกเลิกใบเสร็จ = ต้องยังไม่ถูกใช้ (ยกเลิกเครดิตทั้งก้อน) · เช็คคืน = ส่วนที่ยังไม่ใช้ถูกตัดทิ้ง (เอกสาร bounce) ส่วนที่ใช้แล้วรวมในหนี้เช็คคืน
// คืนยอดที่ยังไม่ใช้ (ต้องถือ lockCustomer อยู่)
async function dropAdvance(tx: any, r: any, actor: string, reason: string, why: 'void' | 'bounce'): Promise<number> {
  if (!(n(r.advanceAmount) > 0)) return 0;
  const adv = await tx.arInvoice.findUnique({ where: { source_sourceRef: { source: ADVANCE_SOURCE, sourceRef: r.id } } });
  if (!adv || adv.status === 'void') return 0;
  const used = (await appliedBy(tx, [adv.id])).get(adv.id) || 0;
  const unused = round2(n(adv.amount) - used);
  if (why === 'void') {
    need(used <= 0.005, `เงินรับล่วงหน้าจากใบเสร็จนี้ถูกใช้ไปแล้ว ${used} — ยกเลิกการหัก/คืนเงินก่อน`);
    await tx.arInvoice.update({ where: { id: adv.id }, data: { status: 'void', voidReason: `ยกเลิกใบเสร็จ ${r.no}: ${reason}`.slice(0, 500) } });
    return unused;
  }
  if (unused <= 0.005) return 0;
  const no = await nextDocNo(tx, 'AJ');
  const st = await tx.arSettlement.create({ data: { no, kind: 'bounce', customerId: r.customerId, customerCode: r.customerCode, customerName: r.customerName, amount: unused, reason, plan: { bills: [], credits: [{ invoiceId: adv.id, amount: unused }] }, status: 'done', receiptId: r.id, requestedBy: actor, decidedBy: actor, decidedAt: new Date() } });
  await tx.arAllocation.create({ data: { settlementId: st.id, invoiceId: adv.id, amount: unused, by: actor } });
  await refreshInvoices(tx, [adv.id]);
  return unused;
}

function uniq(a: any[]) {
  const m = new Map<string, any>();
  for (const x of a) if (x && !m.has(x.value)) m.set(x.value, x);
  return Array.from(m.values()).sort((x, y) => String(x.label).localeCompare(String(y.label), 'th'));
}
