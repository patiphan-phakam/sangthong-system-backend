// ลูกหนี้ช่วงที่ 2 (AR-DESIGN-v1 §4): เอกสารตัดหนี้ที่ไม่ใช่เงินเข้า — `AJ-ปี-เลข`
// credit_apply หักเงินรับล่วงหน้า/CN กับบิล (R16-A4/A5) · refund คืนเงิน ขอ → พี่แจ็คอนุมัติ (R17-A5) · writeoff หนี้สูญ / rounding ปัดเศษ (R16-A10, R17-A4)
// ยอดตัดทั้งหมดเป็นแถวใน ar_allocation (settlement_id) — ฝั่งบิล (+ ลดหนี้) และฝั่งเครดิต (+ ใช้เครดิต) · ยกเลิก = แถวติดลบกลับรายการ
import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { appliedBy, lockCustomer, refreshInvoices } from './ar.service';
import { planCreditsFirst, planOldestFirst, round2, checkEdges } from './rules';

type Line = { invoiceId: string; amount: number };
const SETTINGS_KEY = 'ar_settings';
const DEFAULTS = { roundingMax: 50, agingEdges: [7, 14, 21, 30], creditGraceDays: 0, overdueEdges: [7, 14, 21] }; // overdueEdges = ช่องเกินกำหนดของรายงานลูกหนี้ค้างชำระ (นับจากวันครบกำหนด) 1–7/8–14/15–21/22+ แบบ Membersoft (VAL-0025 R23-A1) // creditGraceDays = วันผ่อนผันก่อนนับว่าค้างเกินกำหนด (AR-DESIGN §5 ค่าเริ่ม 0) // ปัดเศษ ≤ 50 บาท (R17-A4) · อายุหนี้ 1–7/8–14/15–21/22–30/>30 วัน นับจากวันที่บิล (R20-A1)
const REFUND_METHODS = ['transfer', 'cash', 'cheque'];

export async function arSettings(db: Tx | PrismaService) {
  const row = await (db as any).appSetting.findUnique({ where: { key: SETTINGS_KEY } });
  return { ...DEFAULTS, ...((row?.value as object) || {}) } as typeof DEFAULTS;
}

// บิล/เครดิตที่ยังเหลือของร้าน + ยอดคงเหลือ
async function openRows(tx: Tx, customerCode: string, kind: 'bill' | 'credit') {
  const rows = await (tx as any).arInvoice.findMany({ where: { customerCode, kind, status: { in: ['open', 'partial'] } } });
  const applied = await appliedBy(tx, rows.map((r: any) => r.id));
  return rows.map((r: any) => ({ ...r, remaining: round2(n(r.amount) - (applied.get(r.id) || 0)) })).filter((r: any) => r.remaining > 0.005);
}

// ตรวจแผน: แต่ละบรรทัดอยู่ในรายการที่เปิด, > 0, ไม่เกินยอดเหลือ, ไม่ซ้ำ, รวม = amount
function checkLines(lines: Line[], open: any[], amount: number, what: string) {
  need(lines.length, `เลือก${what}อย่างน้อย 1 รายการ`);
  need(new Set(lines.map((l) => l.invoiceId)).size === lines.length, `เลือก${what}ซ้ำ`);
  for (const l of lines) {
    const r = open.find((x) => x.id === l.invoiceId);
    need(r, `${what}ที่เลือกไม่ใช่รายการที่ยังเหลือของร้านนี้`);
    need(l.amount > 0 && l.amount <= r.remaining + 0.005, `ยอดของ ${r.docNo} ต้องมากกว่า 0 และไม่เกิน ${r.remaining}`);
  }
  const sum = round2(lines.reduce((s, l) => s + l.amount, 0));
  need(Math.abs(sum - amount) <= 0.005, `ยอด${what}รวม ${sum} ไม่เท่ากับ ${amount}`);
}

const parseLines = (v: any): Line[] | null => (Array.isArray(v) && v.length ? v.map((p: any) => ({ invoiceId: String(p.invoiceId), amount: round2(Number(p.amount)) })) : null);
const sumOf = (rows: any[]) => round2(rows.reduce((s, r) => s + r.remaining, 0));

async function post(tx: Tx, st: any, lines: Line[], by: string) {
  await (tx as any).arAllocation.createMany({ data: lines.map((l) => ({ settlementId: st.id, invoiceId: l.invoiceId, amount: l.amount, by })) });
  await refreshInvoices(tx, lines.map((l) => l.invoiceId));
}

@Controller('ar')
export class ArSettleController {
  constructor(private prisma: PrismaService) {}

  @Can('ar.view')
  @Get('settlements')
  async list(@Query('customerCode') customerCode?: string, @Query('status') status?: string, @Query('kind') kind?: string) {
    const where: any = {};
    if (customerCode) where.customerCode = customerCode;
    if (status) where.status = { in: status.split(',') };
    if (kind) where.kind = { in: kind.split(',') };
    const rows = await this.prisma.arSettlement.findMany({ where, orderBy: { requestedAt: 'desc' }, take: 300, include: { allocations: { include: { invoice: { select: { docNo: true, kind: true } } } } } });
    const files = await this.prisma.attachment.groupBy({ by: ['entityId'], where: { entityType: 'ar_settlement', entityId: { in: rows.map((r) => r.id) } }, _count: true });
    return rows.map((r) => ({ ...r, attachments: files.find((f) => f.entityId === r.id)?._count || 0 }));
  }

  @Can('ar.view')
  @Get('settlements/:id')
  async one(@Param('id') id: string) {
    const r = await this.prisma.arSettlement.findUnique({ where: { id }, include: { allocations: { include: { invoice: true } } } });
    if (!r) throw new NotFoundException('ไม่พบเอกสาร');
    const plan = (r.plan as any) || {};
    const ids = [...(plan.bills || []), ...(plan.credits || [])].map((l: Line) => l.invoiceId);
    const invs = await this.prisma.arInvoice.findMany({ where: { id: { in: ids } } });
    const attachments = await this.prisma.attachment.findMany({ where: { entityType: 'ar_settlement', entityId: id }, orderBy: { uploadedAt: 'asc' } });
    const detail = (ls: Line[] = []) => ls.map((l) => ({ ...l, docNo: invs.find((x) => x.id === l.invoiceId)?.docNo, kind: invs.find((x) => x.id === l.invoiceId)?.kind }));
    return { ...r, attachments, billsDetail: detail(plan.bills), creditsDetail: detail(plan.credits) };
  }

  // หักเครดิตของร้าน (เงินรับล่วงหน้า/CN/ใบลดหนี้ยกมา) กับบิลค้าง — ระบบเสนอเก่าสุดก่อนทั้งสองฝั่ง คนเลือกเองได้ (R16-A4 "ระบบเสนอ ไม่ตัดเอง")
  // { customerCode, amount?, bills?, credits?, note? } · ไม่ส่ง amount = เท่าที่หักได้ (min เครดิต, หนี้)
  @Can('ar.credit.apply')
  @Post('credit-apply')
  async apply(@Body() b: any, @CurrentActor() a: Actor) {
    const customerCode = str(b?.customerCode, 'ลูกค้า', 30);
    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerCode);
      const bills = await openRows(tx, customerCode, 'bill'), credits = await openRows(tx, customerCode, 'credit');
      need(bills.length && credits.length, 'ร้านนี้ไม่มีทั้งบิลค้างและเครดิตคงเหลือ');
      const amount = round2(b?.amount !== undefined && b?.amount !== null && b?.amount !== '' ? num(b.amount, 'ยอดที่หัก', { min: 0.01 }) : Math.min(sumOf(bills), sumOf(credits)));
      const billLines = parseLines(b?.bills) ?? planOldestFirst(amount, bills);
      const creditLines = parseLines(b?.credits) ?? planCreditsFirst(amount, credits);
      checkLines(billLines, bills, amount, 'บิล');
      checkLines(creditLines, credits, amount, 'เครดิต');
      const head = bills[0];
      const no = await nextDocNo(tx, 'AJ');
      const st = await tx.arSettlement.create({ data: { no, kind: 'credit_apply', customerId: head.customerId, customerCode, customerName: head.customerName, amount, reason: optStr(b?.note, 500), plan: { bills: billLines, credits: creditLines }, status: 'done', requestedBy: a.username, decidedBy: a.username, decidedAt: new Date() } });
      await post(tx, st, [...billLines, ...creditLines], a.username);
      await audit(tx, a.username, 'AR_SETTLEMENT', no, 'หักเครดิตกับบิล', { customerCode, amount, bills: billLines.length, credits: creditLines.length });
      return st;
    });
  }

  // ขอคืนเงินจากเครดิตของร้าน (เงินจ่ายเกิน / CN ที่ร้านขอรับเงิน) → รอพี่แจ็คอนุมัติ — ยังไม่ตัดเครดิตจนกว่าอนุมัติ
  // { customerCode, amount, reason, method: transfer|cash|cheque, credits? }
  @Can('ar.refund.request')
  @Post('refunds')
  async refund(@Body() b: any, @CurrentActor() a: Actor) {
    const customerCode = str(b?.customerCode, 'ลูกค้า', 30);
    const amount = round2(num(b?.amount, 'ยอดคืน', { min: 0.01 }));
    const reason = str(b?.reason, 'เหตุผล', 500);
    need(REFUND_METHODS.includes(b?.method), 'วิธีคืนเงินต้องเป็น โอน / เงินสด / เช็ค');
    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerCode);
      const credits = await openRows(tx, customerCode, 'credit');
      need(credits.length, 'ร้านนี้ไม่มีเครดิตคงเหลือ');
      const lines = parseLines(b?.credits) ?? planCreditsFirst(amount, credits);
      checkLines(lines, credits, amount, 'เครดิต');
      const head = credits[0];
      const no = await nextDocNo(tx, 'AJ');
      const st = await tx.arSettlement.create({ data: { no, kind: 'refund', customerId: head.customerId, customerCode, customerName: head.customerName, amount, reason, plan: { bills: [], credits: lines }, status: 'requested', refundMethod: b.method, refundRef: optStr(b?.refundRef, 100), requestedBy: a.username } });
      await audit(tx, a.username, 'AR_SETTLEMENT', no, 'ขอคืนเงินลูกค้า', { customerCode, amount, method: b.method, reason });
      return st;
    });
  }

  // อนุมัติคืนเงิน (R17-A5 พี่แจ็คเท่านั้น): คนละคนกับผู้ขอ · ต้องแนบหลักฐานการโอนคืน (refund_slip) · ตรวจเครดิตซ้ำใต้ล็อก แล้วตัดเครดิต
  @Can('ar.refund.approve')
  @Post('settlements/:id/approve')
  async approve(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const s0 = await tx.arSettlement.findUnique({ where: { id } });
      if (!s0) throw new NotFoundException('ไม่พบเอกสาร');
      await lockCustomer(tx, s0.customerCode);
      const st = (await tx.arSettlement.findUnique({ where: { id } }))!;
      need(st.kind === 'refund' && st.status === 'requested', 'อนุมัติได้เฉพาะคำขอคืนเงินที่รออนุมัติ');
      if (st.requestedBy === a.username) throw new ForbiddenException('ผู้ขอคืนเงินอนุมัติเองไม่ได้');
      need(await tx.attachment.count({ where: { entityType: 'ar_settlement', entityId: id, kind: 'refund_slip' } }), 'ต้องแนบหลักฐานการคืนเงิน (สลิปโอนคืน / ใบรับเงินของร้าน) ก่อนอนุมัติ');
      const lines = ((st.plan as any)?.credits || []) as Line[];
      checkLines(lines, await openRows(tx, st.customerCode, 'credit'), n(st.amount), 'เครดิต');
      await post(tx, st, lines, a.username);
      const row = await tx.arSettlement.update({ where: { id }, data: { status: 'done', decidedBy: a.username, decidedAt: new Date(), refundRef: optStr(b?.refundRef, 100) ?? st.refundRef } });
      await audit(tx, a.username, 'AR_SETTLEMENT', st.no, 'อนุมัติคืนเงินลูกค้า', { amount: n(st.amount) });
      return row;
    });
  }

  // ไม่อนุมัติ (ผู้อนุมัติ) / ยกเลิกคำขอ (ผู้ขอเอง) — ต้องมีเหตุผล
  @Can('ar.refund.approve', 'ar.refund.request')
  @Post('settlements/:id/reject')
  async reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b?.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const st = await tx.arSettlement.findUnique({ where: { id } });
      need(st && st.kind === 'refund' && st.status === 'requested', 'ทำได้เฉพาะคำขอคืนเงินที่รออนุมัติ');
      if (!can(a, 'ar.refund.approve') && st!.requestedBy !== a.username) throw new ForbiddenException('ยกเลิกได้เฉพาะคำขอของตัวเอง');
      const row = await tx.arSettlement.update({ where: { id }, data: { status: 'rejected', rejectReason: reason, decidedAt: new Date(), ...(st!.requestedBy === a.username ? {} : { decidedBy: a.username }) } });
      await audit(tx, a.username, 'AR_SETTLEMENT', st!.no, st!.requestedBy === a.username ? 'ยกเลิกคำขอคืนเงิน' : 'ไม่อนุมัติคืนเงิน', { reason });
      return row;
    });
  }

  // หนี้สูญ / ปัดเศษ (R16-A10, R17-A4): สิทธิ์ ar.writeoff (พี่แจ็ค) + เหตุผลบังคับ · ปัดเศษ ≤ เพดาน (ค่าตั้ง 50 บาท)
  // { customerCode, kind: writeoff|rounding, amount, reason, bills? }
  @Can('ar.writeoff')
  @Post('writeoffs')
  async writeoff(@Body() b: any, @CurrentActor() a: Actor) {
    const customerCode = str(b?.customerCode, 'ลูกค้า', 30);
    need(['writeoff', 'rounding'].includes(b?.kind), 'ชนิดต้องเป็น writeoff (หนี้สูญ) / rounding (ปัดเศษ)');
    const amount = round2(num(b?.amount, 'ยอด', { min: 0.01 }));
    const reason = str(b?.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      if (b.kind === 'rounding') {
        const max = (await arSettings(tx)).roundingMax;
        need(amount <= max + 0.005, `ปัดเศษได้ไม่เกิน ${max} บาท (เกินกว่านี้ใช้หนี้สูญ)`);
      }
      await lockCustomer(tx, customerCode);
      const bills = await openRows(tx, customerCode, 'bill');
      need(bills.length, 'ร้านนี้ไม่มีบิลค้าง');
      const lines = parseLines(b?.bills) ?? planOldestFirst(amount, bills);
      checkLines(lines, bills, amount, 'บิล');
      const head = bills[0];
      const no = await nextDocNo(tx, 'AJ');
      const st = await tx.arSettlement.create({ data: { no, kind: b.kind, customerId: head.customerId, customerCode, customerName: head.customerName, amount, reason, plan: { bills: lines, credits: [] }, status: 'done', requestedBy: a.username, decidedBy: a.username, decidedAt: new Date() } });
      await post(tx, st, lines, a.username);
      await audit(tx, a.username, 'AR_SETTLEMENT', no, b.kind === 'rounding' ? 'ปัดเศษส่วนขาด' : 'ตัดหนี้สูญ', { customerCode, amount, reason });
      return st;
    });
  }

  // ยกเลิกเอกสารที่ทำแล้ว (หักเครดิต / หนี้สูญ / ปัดเศษ) = หนี้และเครดิตกลับ · คืนเงินที่อนุมัติแล้วยกเลิกไม่ได้ (เงินออกไปแล้ว) · เช็คคืนยกเลิกไม่ได้
  @Can('ar.credit.apply', 'ar.writeoff')
  @Post('settlements/:id/void')
  async void(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b?.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const s0 = await tx.arSettlement.findUnique({ where: { id } });
      if (!s0) throw new NotFoundException('ไม่พบเอกสาร');
      await lockCustomer(tx, s0.customerCode);
      const st = (await tx.arSettlement.findUnique({ where: { id }, include: { allocations: true } }))!;
      need(st.status === 'done' && ['credit_apply', 'writeoff', 'rounding'].includes(st.kind), 'ยกเลิกได้เฉพาะ หักเครดิต / หนี้สูญ / ปัดเศษ ที่ทำแล้ว');
      if (!can(a, st.kind === 'credit_apply' ? 'ar.credit.apply' : 'ar.writeoff')) throw new ForbiddenException('ไม่มีสิทธิ์ยกเลิกเอกสารชนิดนี้');
      const originals = st.allocations.filter((x) => !x.reversesId);
      await tx.arAllocation.createMany({ data: originals.map((x) => ({ settlementId: id, invoiceId: x.invoiceId, amount: -n(x.amount), reversesId: x.id, by: a.username })) });
      const row = await tx.arSettlement.update({ where: { id }, data: { status: 'void', voidReason: reason, voidedBy: a.username, voidedAt: new Date() } });
      await refreshInvoices(tx, originals.map((x) => x.invoiceId));
      await audit(tx, a.username, 'AR_SETTLEMENT', st.no, 'ยกเลิกเอกสารตัดหนี้', { reason, kind: st.kind, amount: n(st.amount) });
      return row;
    });
  }

  @Can('ar.view')
  @Get('settings')
  settings() {
    return arSettings(this.prisma);
  }

  @Can('ar.settings')
  @Put('settings')
  async saveSettings(@Body() b: any, @CurrentActor() a: Actor) {
    const patch: any = {};
    if (b?.roundingMax !== undefined) {
      patch.roundingMax = round2(num(b.roundingMax, 'เพดานปัดเศษ', { min: 0, allowZero: true }));
      need(patch.roundingMax <= 1000, 'เพดานปัดเศษไม่เกิน 1,000 บาท');
    }
    if (b?.agingEdges !== undefined) {
      const e = checkEdges(b.agingEdges);
      need(typeof e !== 'string', e as string);
      patch.agingEdges = e;
    }
    if (b?.overdueEdges !== undefined) {
      const e = checkEdges(b.overdueEdges);
      need(typeof e !== 'string', e as string);
      patch.overdueEdges = e;
    }
    if (b?.creditGraceDays !== undefined) {
      const g = Number(b.creditGraceDays);
      need(Number.isInteger(g) && g >= 0 && g <= 90, 'วันผ่อนผัน 0–90 วัน');
      patch.creditGraceDays = g;
    }
    need(Object.keys(patch).length, 'ไม่มีค่าที่จะบันทึก');
    return this.prisma.$transaction(async (tx) => {
      const value = { ...(await arSettings(tx)), ...patch };
      await tx.appSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value, updatedBy: a.username }, update: { value, updatedBy: a.username } });
      await audit(tx, a.username, 'AR_SETTINGS', SETTINGS_KEY, 'ตั้งค่าลูกหนี้', value);
      return value;
    });
  }
}
