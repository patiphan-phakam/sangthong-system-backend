// ลูกหนี้ช่วงที่ 3: ตรวจเครดิตก่อนเปิดบิลขายเชื่อ + อนุมัติเมื่อร้านติดปัญหา (AR-DESIGN-v1 §5, BR-AR-001/002, VAL-0021 R20-P3)
// ปัญหา: ไม่มีเครดิต (ห้ามขายเชื่อ — อนุมัติไม่ได้ ต้องเปิดเครดิตที่ข้อมูลหลัก) · ถูกพัก (เช็คคืน ฯลฯ) · ค้างเกินกำหนด (เกินวันผ่อนผัน) · เกินวงเงิน
// 3 ข้อหลัง "เตือน" — จะเปิดบิลเครดิตต่อได้ต้องมีการอนุมัติที่ยังใช้ได้ (ครั้งเดียว ยอดไม่เกิน / ถึงวันที่)
import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Actor, Can, CurrentActor, InternalKeyGuard, Public } from './common/auth';
import { audit } from './common/audit';
import { n, need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { appliedBy, ArService, day0, isYmd, MasterCustomer, todayTh, ymd } from './ar.service';
import { arSettings } from './ar-settle.controller';
import { round2 } from './rules';

const DAY = 864e5;
const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export interface CreditProblem { code: 'no_credit' | 'on_hold' | 'overdue' | 'over_limit'; text: string; approvable: boolean }

// สถานะเครดิตของร้าน ณ วันนี้ เทียบบิลใหม่ยอด amount
export async function creditStatus(db: Tx | PrismaService, ar: ArService, customerId: string, amount: number) {
  need(isUuid(customerId), 'customerId ไม่ถูกต้อง');
  need(Number.isFinite(amount) && amount >= 0, 'ยอดไม่ถูกต้อง');
  const c: MasterCustomer | undefined = (await ar.masterCustomers({ ids: [customerId] }))?.[0];
  need(c, 'ไม่พบลูกค้าในข้อมูลหลัก (หรือยังไม่ได้เชื่อม master=)');
  const cr = c.credit;
  const settings = await arSettings(db);
  const grace = Number((settings as any).creditGraceDays) || 0;
  const today = day0(todayTh());
  const rows = await (db as any).arInvoice.findMany({ where: { OR: [{ customerId }, { customerCode: c.code }], status: { in: ['open', 'partial'] } }, select: { id: true, kind: true, amount: true, dueDate: true, docNo: true } });
  const applied = await appliedBy(db, rows.map((r: any) => r.id));
  let bills = 0, credits = 0, overdueAmt = 0, overdueBills = 0, maxDaysOver = 0;
  for (const r of rows) {
    const left = round2(n(r.amount) - (applied.get(r.id) || 0));
    if (left <= 0.005) continue;
    if (r.kind === 'credit') { credits += left; continue; }
    bills += left;
    const over = Math.floor((+today - +r.dueDate) / DAY);
    if (over > grace) { overdueAmt += left; overdueBills++; maxDaysOver = Math.max(maxDaysOver, over); }
  }
  const balance = round2(Math.max(0, bills - credits));
  const after = round2(balance + amount);
  const eligible = !!cr && cr.paymentTerm === 'credit' && (cr.creditDays ?? 0) > 0;
  const problems: CreditProblem[] = [];
  if (!eligible) problems.push({ code: 'no_credit', text: 'ร้านนี้ไม่มีเครดิต (เงินสด) — เปิดเครดิตที่ข้อมูลหลักก่อน', approvable: false });
  if (cr?.onHold) problems.push({ code: 'on_hold', text: 'ร้านถูกพักการสั่ง (เช่น เช็คคืน)', approvable: true });
  if (overdueBills) problems.push({ code: 'overdue', text: `ค้างเกินกำหนด ${overdueBills} บิล ${round2(overdueAmt).toLocaleString('th-TH')} บาท (เกินสูงสุด ${maxDaysOver} วัน)`, approvable: true });
  if (cr?.creditLimit != null && after > Number(cr.creditLimit) + 0.005) problems.push({ code: 'over_limit', text: `เกินวงเงิน — ค้าง ${balance.toLocaleString('th-TH')} + บิลนี้ ${amount.toLocaleString('th-TH')} = ${after.toLocaleString('th-TH')} / วงเงิน ${Number(cr.creditLimit).toLocaleString('th-TH')}`, approvable: true });
  // การอนุมัติที่ยังใช้ได้: ถึงวันที่ ≥ วันนี้ หรือ ครั้งเดียวที่ยอด ≥ บิลนี้ (ใช้ก้อนเล็กสุดที่พอ)
  const aps = await (db as any).arCreditApproval.findMany({ where: { customerId, status: 'approved' }, orderBy: { decidedAt: 'asc' } });
  const until = aps.filter((x: any) => x.kind === 'until' && x.untilDate && +x.untilDate >= +today).sort((a: any, b: any) => +b.untilDate - +a.untilDate)[0];
  const once = aps.filter((x: any) => x.kind === 'once' && n(x.amount) + 0.005 >= amount).sort((a: any, b: any) => n(a.amount) - n(b.amount))[0];
  const approval = until || once || null;
  const blocking = problems.filter((p) => p.approvable);
  const pending = await (db as any).arCreditApproval.findFirst({ where: { customerId, status: 'requested' }, orderBy: { requestedAt: 'desc' } });
  return {
    customer: { id: c.id, code: c.code, name: c.displayName },
    credit: cr ? { paymentTerm: cr.paymentTerm, creditLimit: cr.creditLimit, creditDays: cr.creditDays, onHold: cr.onHold } : null,
    eligible, balance, credits: round2(credits), amount, after,
    available: cr?.creditLimit != null ? round2(Number(cr.creditLimit) - balance) : null,
    overdue: { bills: overdueBills, amount: round2(overdueAmt), maxDaysOver, graceDays: grace },
    problems,
    approval: approval && blocking.length ? shapeApproval(approval) : null,
    pending: pending ? shapeApproval(pending) : null,
    // ok = ขายเชื่อได้เลย: มีเครดิต และ (ไม่มีปัญหา หรือมีการอนุมัติที่ใช้ได้)
    ok: eligible && (!blocking.length || !!approval),
  };
}

const shapeApproval = (x: any) => ({ ...x, amount: x.amount == null ? null : n(x.amount), untilDate: x.untilDate ? ymd(x.untilDate) : null });

@Controller()
export class ArCreditController {
  constructor(private prisma: PrismaService, private ar: ArService) {}

  @Can('ar.view')
  @Get('ar/credit-check')
  check(@Query('customerId') customerId: string, @Query('amount') amount?: string) {
    return creditStatus(this.prisma, this.ar, customerId, round2(Number(amount) || 0));
  }

  // หน้าร้าน (sales) ถามก่อนรับชำระแบบลงบัญชี
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/credit-check')
  internalCheck(@Body() b: any) {
    return creditStatus(this.prisma, this.ar, String(b?.customerId || ''), round2(Number(b?.amount) || 0));
  }

  // หน้าร้านขออนุมัติ (กระดิ่งผู้อนุมัติ) — คำขอที่ยังรอของร้านเดียวกันจากคนเดิม = อัปเดตยอดแทนสร้างใหม่
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/credit-requests')
  async internalRequest(@Body() b: any) {
    const by = str(b?.by, 'ผู้ขอ', 100);
    const amount = round2(Number(b?.amount));
    need(amount > 0, 'ยอดต้องมากกว่า 0');
    const st = await creditStatus(this.prisma, this.ar, String(b?.customerId || ''), amount);
    need(st.eligible, 'ร้านนี้ไม่มีเครดิต — ขออนุมัติไม่ได้ ต้องเปิดเครดิตที่ข้อมูลหลักก่อน');
    need(!st.ok, 'ร้านนี้ขายเชื่อได้อยู่แล้ว ไม่ต้องขออนุมัติ');
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.arCreditApproval.findFirst({ where: { customerId: st.customer.id, status: 'requested', requestedBy: by } });
      const data = { amount, problems: st.problems as any, reason: optStr(b?.note, 500), source: String(b?.source || 'pos').slice(0, 20), sourceRef: optStr(b?.sourceRef, 100), requestedAt: new Date() };
      const row = old
        ? await tx.arCreditApproval.update({ where: { id: old.id }, data })
        : await tx.arCreditApproval.create({ data: { ...data, customerId: st.customer.id, customerCode: st.customer.code, customerName: st.customer.name.slice(0, 250), kind: 'once', status: 'requested', requestedBy: by } });
      await audit(tx, by, 'AR_CREDIT', st.customer.code, old ? 'แก้คำขออนุมัติเครดิต' : 'ขออนุมัติเปิดบิลเครดิต', { amount, problems: st.problems.map((p) => p.code), source: data.source });
      return shapeApproval(row);
    });
  }

  @Can('ar.view')
  @Get('ar/credit-approvals')
  async list(@Query('status') status?: string, @Query('customerId') customerId?: string) {
    const where: any = {};
    if (status) where.status = { in: String(status).split(',') };
    if (isUuid(customerId)) where.customerId = customerId;
    const rows = await this.prisma.arCreditApproval.findMany({ where, orderBy: [{ createdAt: 'desc' }], take: 300 });
    return rows.map(shapeApproval);
  }

  // ผู้อนุมัติเปิดให้เองเลย (ไม่ต้องมีคำขอ) — ครั้งเดียว (ยอด) หรือถึงวันที่
  @Can('ar.credit.approve')
  @Post('ar/credit-approvals')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.customerId), 'เลือกร้าน');
    const reason = str(b?.reason, 'เหตุผล', 500);
    const shape = this.terms(b);
    const st = await creditStatus(this.prisma, this.ar, b.customerId, shape.amount ?? 0);
    need(st.eligible, 'ร้านนี้ไม่มีเครดิต — อนุมัติไม่ได้ ต้องเปิดเครดิตที่ข้อมูลหลักก่อน');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.arCreditApproval.create({
        data: { customerId: st.customer.id, customerCode: st.customer.code, customerName: st.customer.name.slice(0, 250), ...shape, status: 'approved', problems: st.problems as any, reason, source: 'manual', decidedBy: a.username, decidedAt: new Date() },
      });
      await audit(tx, a.username, 'AR_CREDIT', st.customer.code, 'อนุมัติเปิดบิลเครดิต', { kind: row.kind, amount: shape.amount, untilDate: b.untilDate, reason });
      return shapeApproval(row);
    });
  }

  @Can('ar.credit.approve')
  @Post('ar/credit-approvals/:id/approve')
  async approve(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.arCreditApproval.findUnique({ where: { id } });
      need(r && r.status === 'requested', 'อนุมัติได้เฉพาะคำขอที่รออยู่');
      // อนุมัติตามยอดที่ขอ หรือเปลี่ยนเป็น "ถึงวันที่" ได้
      const shape = b?.kind ? this.terms(b) : { kind: 'once', amount: n(r.amount), untilDate: null };
      const row = await tx.arCreditApproval.update({ where: { id }, data: { ...shape, status: 'approved', decidedBy: a.username, decidedAt: new Date(), decisionNote: optStr(b?.note, 500) } });
      await audit(tx, a.username, 'AR_CREDIT', r.customerCode, 'อนุมัติคำขอเปิดบิลเครดิต', { requestedBy: r.requestedBy, ...shape, untilDate: shape.untilDate ? ymd(shape.untilDate) : undefined });
      return shapeApproval(row);
    });
  }

  @Can('ar.credit.approve')
  @Post('ar/credit-approvals/:id/reject')
  async reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const note = str(b?.note, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.arCreditApproval.findUnique({ where: { id } });
      need(r && r.status === 'requested', 'ไม่อนุมัติได้เฉพาะคำขอที่รออยู่');
      const row = await tx.arCreditApproval.update({ where: { id }, data: { status: 'rejected', decidedBy: a.username, decidedAt: new Date(), decisionNote: note } });
      await audit(tx, a.username, 'AR_CREDIT', r.customerCode, 'ไม่อนุมัติเปิดบิลเครดิต', { requestedBy: r.requestedBy, note });
      return shapeApproval(row);
    });
  }

  // ยกเลิกการอนุมัติที่ยังไม่ได้ใช้ (เช่น ถึงวันที่ แล้วร้านยังไม่จ่าย)
  @Can('ar.credit.approve')
  @Post('ar/credit-approvals/:id/revoke')
  async revoke(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const note = str(b?.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.arCreditApproval.findUnique({ where: { id } });
      need(r && r.status === 'approved', 'ยกเลิกได้เฉพาะการอนุมัติที่ยังไม่ได้ใช้');
      const row = await tx.arCreditApproval.update({ where: { id }, data: { status: 'revoked', decisionNote: note, decidedBy: a.username, decidedAt: new Date() } });
      await audit(tx, a.username, 'AR_CREDIT', r.customerCode, 'ยกเลิกการอนุมัติเครดิต', { kind: r.kind, note });
      return shapeApproval(row);
    });
  }

  private terms(b: any): { kind: string; amount: number | null; untilDate: Date | null } {
    if (b?.kind === 'until') {
      need(isYmd(b.untilDate), 'ถึงวันที่ต้องเป็น YYYY-MM-DD');
      const d = day0(b.untilDate);
      need(+d >= +day0(todayTh()), 'ถึงวันที่ต้องไม่ก่อนวันนี้');
      need(+d - +day0(todayTh()) <= 92 * DAY, 'อนุมัติได้ไม่เกิน 3 เดือน');
      return { kind: 'until', amount: null, untilDate: d };
    }
    need(b?.kind === 'once', 'เลือกแบบ ครั้งเดียว หรือ ถึงวันที่');
    const amount = round2(Number(b.amount));
    need(amount > 0, 'ยอดที่อนุมัติต้องมากกว่า 0');
    return { kind: 'once', amount, untilDate: null };
  }
}
