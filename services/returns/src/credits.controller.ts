// CN ลูกค้า (spec returns-cn 5.3 + 5.1 SRC-0071/0072) และงานส่งของให้ลูกค้า (5.6)
import { Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { approvalWhy, cnAmount, cnNumber } from './rules';
import { settleRt } from './rt.controller';
import { bridgeCredit, loadSettings, peerGet, stockEvent, timeline } from './support';
import { enqueue } from './outbox';

// ลูกหนี้เป็นเจ้าของการหัก CN ลูกค้า (AR-DESIGN-v1 §4, VAL-0016 R16-A5) — เปิดเมื่อ AR_OWNS_CN=true และมี finance ใน PEER_URLS
export const arOwnsCn = (cfg: ServiceConfig) => process.env.AR_OWNS_CN === 'true' && !!cfg.peers.finance;
const arCredit = (c: any, amount: number, by: string) => ({ source: 'returns_cn', sourceRef: c.id, docNo: c.no, coreCusId: c.cusId, customerName: c.cusName, date: new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), amount: Math.round(amount * 100) / 100, settle: c.settle, by });

const TOPICS = ['return', 'price_fix', 'retro_discount', 'special_price', 'other'];
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 50) : []);

// เลขที่ออกจริง: แยกชุดภาษี/ทั่วไป ปี พ.ศ. 5 หลัก ไม่ข้าม ไม่ใช้ซ้ำ (ใบยกเลิกคงเลขไว้)
async function issueNo(tx: Tx, vatDoc: boolean) {
  const year = new Date().getFullYear();
  const t: any = tx;
  const docType = vatDoc ? 'CNV' : 'CN';
  const row = await t.docSequence.upsert({ where: { docType_year: { docType, year } }, create: { docType, year, lastNo: 1 }, update: { lastNo: { increment: 1 } } });
  return cnNumber(vatDoc, year, row.lastNo);
}

@Controller()
export class CreditsController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  // ต้นทุนเฉลี่ยต่อหน่วยย่อย (inventory) — ใช้กันราคาขายหลังแก้ต่ำกว่าทุน
  private async cost(proId: string): Promise<number | null> {
    try {
      const s = await peerGet<any>(this.config, 'inventory', `/stock/${encodeURIComponent(proId)}`);
      return s.avgCost === null || s.avgCost === undefined ? null : Number(s.avgCost);
    } catch {
      return null;
    }
  }

  private async parseLines(topic: string, b: any, rtLines: any[]) {
    if (topic === 'return') {
      return rtLines.map((l) => {
        const o = (b.lines || []).find((x: any) => x.rtLineId === l.id) || {};
        return { rtLineId: l.id, proId: l.proId, qtyBase: n(l.countedBase), priceBase: o.priceBase !== undefined ? num(o.priceBase, 'ราคา', { min: 0 }) : n(l.priceBase), promoDeduct: o.promoDeduct ? num(o.promoDeduct, 'หักของแถม', { min: 0 }) : 0 };
      });
    }
    // CN ไม่มีของคืน: แก้ราคา/ส่วนลดย้อนหลัง/ราคาพิเศษ — รายบรรทัด ราคาเดิม → ราคาใหม่ (ห้ามต่ำกว่าทุน)
    need(Array.isArray(b.lines) && b.lines.length, 'ใส่รายการ');
    const out = [];
    for (const [i, x] of (b.lines as any[]).entries()) {
      const proId = str(x.proId, `รายการ ${i + 1} สินค้า`, 100);
      const qtyBase = num(x.qtyBase, `รายการ ${i + 1} จำนวน`, { min: 0.001 });
      const oldPrice = num(x.oldPriceBase, `รายการ ${i + 1} ราคาเดิม`, { min: 0 });
      const newPrice = num(x.newPriceBase, `รายการ ${i + 1} ราคาใหม่`, { min: 0 });
      need(newPrice < oldPrice, `รายการ ${i + 1}: ราคาใหม่ต้องต่ำกว่าราคาเดิม`);
      const c = await this.cost(proId);
      need(c === null || newPrice >= c - 0.0001, `รายการ ${i + 1}: ราคาขายใหม่ ${newPrice} ต่ำกว่าทุน ${c?.toFixed(2)} ไม่ได้`);
      out.push({ proId, qtyBase, priceBase: oldPrice - newPrice, oldPriceBase: oldPrice, newPriceBase: newPrice, promoDeduct: 0 });
    }
    return out;
  }

  // สร้าง CN (รอผู้ตรวจ CN) — จากของคืน: เลือกบรรทัด RT ที่ชดเชยแบบ CN; ไม่มีของคืน: ใส่ราคาเดิม/ใหม่
  @Can('credit.create')
  @Post('credits')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    need(TOPICS.includes(b.topic), 'เลือกประเภท CN');
    const s = await loadSettings(this.prisma);
    let rt: any = null;
    let rtLines: any[] = [];
    if (b.topic === 'return') {
      rt = await this.prisma.customerReturn.findUnique({ where: { id: str(b.rtId, 'ใบรับคืน', 60) } });
      need(rt, 'ไม่พบใบรับคืน');
      rtLines = await this.prisma.customerReturnLine.findMany({ where: { id: { in: ids(b.lineIds) }, rtId: rt.id } });
      need(rtLines.length && rtLines.length === ids(b.lineIds).length, 'เลือกบรรทัดของใบรับคืนนี้');
      need(rtLines.every((l) => ['cn', 'cn_pct', 'wait'].includes(l.comp || '') && l.compStatus === 'pending' && l.ours !== false), 'บรรทัดที่เลือกต้องเป็นของเราและรอชดเชยด้วย CN');
      need(rtLines.every((l) => l.priceBase !== null || (b.lines || []).some((x: any) => x.rtLineId === l.id && x.priceBase !== undefined)), 'บรรทัดที่ไม่มีราคาซื้อ ต้องใส่ราคา');
      const open = await this.prisma.customerCredit.findMany({ where: { rtId: rt.id, status: { in: ['pending_check', 'pending_approval'] } } });
      need(!open.some((c) => (c.lines as any[]).some((l) => rtLines.some((r) => r.id === l.rtLineId))), 'บรรทัดนี้มี CN รอตรวจอยู่แล้ว');
    }
    const lines = await this.parseLines(b.topic, b, rtLines);
    const deductPct = rtLines.some((l) => l.comp === 'cn_pct') ? s.cn_deduct_pct : 0;
    const { gross, amount } = cnAmount(lines, deductPct);
    need(amount > 0, 'ยอด CN ต้องมากกว่า 0');
    const why = approvalWhy({ topic: b.topic, amount, deductPct, outOfPolicy: rtLines.some((l) => l.outOfPolicy) }, s);
    return this.prisma.$transaction(async (tx) => {
      const draftNo = await nextDocNo(tx, 'CNC');
      const c = await tx.customerCredit.create({
        data: {
          draftNo, cusId: rt?.cusId || str(b.cusId, 'ลูกค้า', 100), cusName: rt?.cusName || str(b.cusName, 'ชื่อลูกค้า', 200), topic: b.topic,
          vatDoc: !!b.vatDoc, billId: optStr(b.billId, 100) || rtLines[0]?.billId || null, rtId: rt?.id || null, lines: lines as any,
          grossAmount: gross, deductPct, amount, settle: ['next_bill', 'collect', 'goods'].includes(b.settle) ? b.settle : 'next_bill',
          approvalWhy: why, note: optStr(b.note), createdBy: a.username,
        },
      });
      await timeline(tx, a.username, { rtId: rt?.id, creditId: c.id }, `สร้าง CN ${draftNo} ${amount.toLocaleString()} บาท — รอผู้ตรวจ CN`, { deductPct, why });
      return c;
    });
  }

  @Get('credits')
  list(@Query('status') status?: string, @Query('cusId') cusId?: string) {
    return this.prisma.customerCredit.findMany({
      where: { ...(status ? { status: { in: status.split(',') } } : {}), ...(cusId ? { cusId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: { allocations: true },
    });
  }

  // ยอด CN คงเหลือต่อร้าน (ไม่มีวันหมดอายุ) + อายุ CN ค้าง
  @Get('credit-balances')
  async balances() {
    const rows = await this.prisma.customerCredit.findMany({ where: { status: 'issued' }, include: { allocations: true } });
    const by = new Map<string, any>();
    for (const c of rows) {
      const left = Math.round((n(c.amount) - c.allocations.reduce((s, x) => s + n(x.amount), 0)) * 100) / 100;
      if (left <= 0.005) continue;
      const o = by.get(c.cusId) || { cusId: c.cusId, cusName: c.cusName, left: 0, credits: 0, oldest: c.issuedAt };
      o.left = Math.round((o.left + left) * 100) / 100;
      o.credits += 1;
      if (c.issuedAt && c.issuedAt < o.oldest) o.oldest = c.issuedAt;
      by.set(c.cusId, o);
    }
    return Array.from(by.values()).map((o) => ({ ...o, oldestDays: o.oldest ? Math.floor((Date.now() - new Date(o.oldest).getTime()) / 864e5) : null })).sort((x, y) => y.left - x.left);
  }

  private async issue(tx: Tx, c: any, actor: string) {
    const no = await issueNo(tx, c.vatDoc);
    await (tx as any).customerCredit.update({ where: { id: c.id }, data: { status: 'issued', no, issuedAt: new Date() } });
    const lineIds = (c.lines as any[]).map((l) => l.rtLineId).filter(Boolean);
    if (lineIds.length) await (tx as any).customerReturnLine.updateMany({ where: { id: { in: lineIds } }, data: { compStatus: 'done' } });
    await timeline(tx, actor, { rtId: c.rtId || undefined, creditId: c.id }, `ออก CN ${no} ${n(c.amount).toLocaleString()} บาท`);
    await audit(tx, actor, 'CNC', no, 'ออก CN ลูกค้า', { draftNo: c.draftNo, amount: n(c.amount), cusId: c.cusId });
    await bridgeCredit(tx, this.config, { ...c, no });
    if (arOwnsCn(this.config)) await enqueue(tx, 'ar.credit', arCredit({ ...c, no }, n(c.amount), actor));
    if (c.rtId) await settleRt(tx, c.rtId, actor);
    return no;
  }

  // ผู้ตรวจ CN (อิ๋ม): ตรวจของคืนตรงรายการ + ยอดตรงราคาที่ซื้อ แก้ราคาได้ (BR-RETURNS-001)
  @Can('credit.check')
  @Post('credits/:id/check')
  async check(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const s = await loadSettings(this.prisma);
    const c0 = await this.prisma.customerCredit.findUnique({ where: { id } });
    need(c0 && c0.status === 'pending_check', 'CN นี้ไม่ได้รอตรวจ');
    let lines = c0.lines as any[];
    let gross = n(c0.grossAmount), amount = n(c0.amount);
    if (Array.isArray(b.lines) && b.lines.length) {
      // แก้ราคา/หักของแถมรายบรรทัด — ราคาต่อหน่วยห้ามต่ำกว่าทุน (CN ไม่มีของคืน) / ห้ามเกินราคาที่ซื้อ (CN ของคืน)
      lines = await Promise.all(lines.map(async (l, i) => {
        const e = b.lines.find((x: any) => x.i === i);
        if (!e) return l;
        const priceBase = e.priceBase === undefined ? l.priceBase : num(e.priceBase, 'ราคา', { min: 0 });
        if (c0.topic === 'return' && l.rtLineId) {
          const rl = await this.prisma.customerReturnLine.findUnique({ where: { id: l.rtLineId } });
          need(rl?.priceBase === null || priceBase <= n(rl?.priceBase) + 0.0001, 'ราคาใน CN สูงกว่าราคาที่ลูกค้าซื้อไม่ได้');
        }
        return { ...l, priceBase, promoDeduct: e.promoDeduct === undefined ? l.promoDeduct : num(e.promoDeduct, 'หักของแถม', { min: 0 }) };
      }));
      ({ gross, amount } = cnAmount(lines, n(c0.deductPct)));
      need(amount > 0, 'ยอด CN ต้องมากกว่า 0');
    }
    const why = approvalWhy({ topic: c0.topic, amount, deductPct: n(c0.deductPct), outOfPolicy: (c0.approvalWhy as string[]).includes('out_of_policy') }, s);
    return this.prisma.$transaction(async (tx) => {
      const changed = amount !== n(c0.amount);
      await tx.customerCredit.update({
        where: { id },
        data: {
          lines: lines as any, grossAmount: gross, amount, approvalWhy: why, checkedBy: a.username, checkedAt: new Date(),
          status: why.length ? 'pending_approval' : 'pending_check',
          history: changed ? [...(c0.history as any[]), { at: new Date(), by: a.username, before: n(c0.amount), after: amount }] : (c0.history as any),
        },
      });
      await timeline(tx, a.username, { rtId: c0.rtId || undefined, creditId: id }, `ผู้ตรวจ CN ตรวจแล้ว${changed ? ` (แก้ยอด ${n(c0.amount)} → ${amount})` : ''}${why.length ? ' — ส่งพี่แจ็คอนุมัติ' : ''}`, { why, note: b.note });
      if (!why.length) return { status: 'issued', no: await this.issue(tx, { ...c0, amount, lines }, a.username) };
      return { status: 'pending_approval' };
    });
  }

  @Can('credit.approve')
  @Post('credits/:id/approve')
  async approve(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.customerCredit.findUnique({ where: { id } });
      need(c && c.status === 'pending_approval', 'CN นี้ไม่ได้รออนุมัติ (ต้องผ่านผู้ตรวจ CN ก่อน)');
      await tx.customerCredit.update({ where: { id }, data: { approvedBy: a.username } });
      return { status: 'issued', no: await this.issue(tx, c, a.username) };
    });
  }

  @Can('credit.check', 'credit.approve')
  @Post('credits/:id/reject')
  async reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.customerCredit.findUnique({ where: { id } });
      need(c && ['pending_check', 'pending_approval'].includes(c.status), 'CN นี้ไม่ได้รอตรวจ/อนุมัติ');
      need(can(a, c.status === 'pending_approval' ? 'credit.approve' : 'credit.check'), c.status === 'pending_approval' ? 'รอผู้อนุมัติ CN' : 'ไม่มีสิทธิ์ตรวจ CN');
      await tx.customerCredit.update({ where: { id }, data: { status: 'rejected', rejectReason: reason } });
      await timeline(tx, a.username, { rtId: c.rtId || undefined, creditId: id }, `ไม่ผ่าน CN ${c.draftNo}`, { reason });
      return { ok: true };
    });
  }

  // ยกเลิก CN ที่ออกแล้ว (เหตุผลบังคับ) — เลขเดิมคงไว้ ออกใบใหม่แทน; ใช้หักไปแล้วยกเลิกไม่ได้
  @Can('credit.cancel')
  @Post('credits/:id/cancel')
  async cancel(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.customerCredit.findUnique({ where: { id }, include: { allocations: true } });
      need(c && c.status === 'issued', 'ยกเลิกได้เฉพาะ CN ที่ออกแล้ว');
      need(!c.allocations.length, 'CN นี้ถูกใช้หักบิลแล้ว ยกเลิกไม่ได้');
      if (arOwnsCn(this.config)) {
        const used = await this.arCreditUsed(id);
        need(!used, `CN นี้ถูกหักในระบบลูกหนี้แล้ว ${used} บาท — ยกเลิกการหักที่ลูกหนี้ก่อน`);
        await enqueue(tx, 'ar.credit.void', { source: 'returns_cn', sourceRef: id, reason, by: a.username });
      }
      await tx.customerCredit.update({ where: { id }, data: { status: 'cancelled', cancelReason: reason } });
      const lineIds = (c.lines as any[]).map((l) => l.rtLineId).filter(Boolean);
      if (lineIds.length) await tx.customerReturnLine.updateMany({ where: { id: { in: lineIds }, status: { not: 'closed' } }, data: { compStatus: 'pending' } });
      await timeline(tx, a.username, { rtId: c.rtId || undefined, creditId: id }, `ยกเลิก CN ${c.no}`, { reason });
      await audit(tx, a.username, 'CNC', c.no!, 'ยกเลิก CN ลูกค้า', { reason });
      return { ok: true };
    });
  }

  // หัก CN ออกจากยอดซื้อ (หักบิลถัดไป / หักตอนเก็บเงิน) — 1 ใบหักหลายบิลได้จนหมด
  @Can('credit.allocate')
  @Post('credits/:id/allocate')
  async allocate(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const amount = num(b.amount, 'ยอดที่หัก', { min: 0.01 });
    need(!arOwnsCn(this.config), 'หัก CN ลูกค้าที่หน้าลูกหนี้ (ระบบลูกหนี้เป็นเจ้าของการหักแล้ว)');
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.customerCredit.findUnique({ where: { id }, include: { allocations: true } });
      need(c && c.status === 'issued', 'หักได้เฉพาะ CN ที่ออกแล้ว');
      const left = n(c.amount) - c.allocations.reduce((s, x) => s + n(x.amount), 0);
      need(amount <= left + 0.005, `CN เหลือ ${left.toFixed(2)}`);
      await tx.customerCreditAllocation.create({ data: { creditId: id, billRef: str(b.billRef, 'บิลที่หัก / เลขที่เก็บเงิน', 100), amount, by: a.username, note: optStr(b.note) } });
      await timeline(tx, a.username, { creditId: id, rtId: c.rtId || undefined }, `หัก CN ${c.no} กับ ${b.billRef} ${amount.toLocaleString()} บาท`);
      return { ok: true, left: Math.round((left - amount) * 100) / 100 };
    });
  }

  // ส่ง CN ที่ออกแล้วและยังเหลือ เข้าลูกหนี้ครั้งเดียวตอนเปิด AR_OWNS_CN (ซ้ำ = ลูกหนี้ข้าม) — ยอด = ที่เหลือหลังหักในระบบคืน
  @Can('credit.allocate')
  @Post('credits/sync-ar')
  async syncAr(@CurrentActor() a: Actor) {
    need(arOwnsCn(this.config), 'ยังไม่เปิดให้ลูกหนี้เป็นเจ้าของ CN (ตั้ง AR_OWNS_CN=true และ finance ใน PEER_URLS)');
    const rows = await this.prisma.customerCredit.findMany({ where: { status: 'issued' }, include: { allocations: true } });
    let sent = 0, amount = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const c of rows) {
        const left = Math.round((n(c.amount) - c.allocations.reduce((s, x) => s + n(x.amount), 0)) * 100) / 100;
        if (left <= 0.005) continue;
        await enqueue(tx, 'ar.credit', arCredit(c, left, a.username));
        sent++; amount += left;
      }
      await audit(tx, a.username, 'CNC', 'sync-ar', 'ส่ง CN คงเหลือเข้าลูกหนี้', { sent, amount: Math.round(amount * 100) / 100 });
    }, { timeout: 60000 });
    return { sent, amount: Math.round(amount * 100) / 100 };
  }

  // ยอดที่ลูกหนี้หัก CN ใบนี้ไปแล้ว (0 = ยังไม่ใช้ / ไม่พบ) — ลูกหนี้ไม่ตอบ = ยกเลิกไม่ได้
  private async arCreditUsed(id: string): Promise<number> {
    const r = await fetch(`${this.config.peers.finance}/api/finance/internal/ar-credit-used`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify({ source: 'returns_cn', sourceRef: id }), signal: AbortSignal.timeout(15000) }).catch(() => null);
    need(r?.ok, 'ติดต่อระบบลูกหนี้ไม่ได้ — ลองใหม่');
    return Number((await r!.json()).used) || 0;
  }

  // ---------- งานส่งของให้ลูกค้า (คืนของ / ของใหม่) ----------
  @Get('deliveries')
  async deliveries(@Query('status') status = 'pending') {
    const rows = await this.prisma.fulfillment.findMany({ where: { status }, orderBy: { createdAt: 'asc' }, take: 300 });
    const rts = await this.prisma.customerReturn.findMany({ where: { id: { in: rows.map((r) => r.rtId) } } });
    return rows.map((f) => ({ ...f, rt: rts.find((r) => r.id === f.rtId) && { no: rts.find((r) => r.id === f.rtId)!.no, cusId: rts.find((r) => r.id === f.rtId)!.cusId, cusName: rts.find((r) => r.id === f.rtId)!.cusName } }));
  }

  // คนขับส่งถึงลูกค้า: ลายเซ็นบังคับ (BR-RETURNS-007)
  @Can('delivery.deliver')
  @Post('fulfillments/:id/deliver')
  async deliver(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const signatureId = ids([b.signatureId])[0];
    need(signatureId, 'ต้องมีลายเซ็นลูกค้า');
    return this.prisma.$transaction(async (tx) => {
      const f = await tx.fulfillment.findUnique({ where: { id } });
      need(f && f.status === 'pending', 'งานนี้ส่งแล้วหรือยกเลิก');
      const rt = await tx.customerReturn.findUnique({ where: { id: f.rtId } });
      await tx.fulfillment.update({ where: { id }, data: { status: 'delivered', deliveredAt: new Date(), deliveredBy: a.username, receiverName: str(b.receiverName, 'ชื่อผู้รับ', 120), signatureId, photoIds: ids(b.photoIds) } });
      const items = f.items as any[];
      // ตัดสต๊อกเฉพาะของที่พักไว้ให้ลูกค้า (ของใหม่จากสต๊อกขาย ช่วงเปลี่ยนผ่านตัดผ่านบิล MemberSoft)
      await stockEvent(tx, rt!.no, 'RT', a.username, items.filter((x) => x.from === 'awaiting_customer' && n(x.qtyBase) > 0).map((x) => ({ op: 'out' as const, proId: x.proId, qtyBase: n(x.qtyBase), lotNo: x.lotNo, expDate: x.expDate, from: 'awaiting_customer', movementType: 'customer_return' })));
      for (const lineId of f.lineIds as string[]) {
        if (f.kind === 'return_goods') await tx.customerReturnLine.update({ where: { id: lineId }, data: { status: 'customer_received' } });
        else await tx.customerReturnLine.update({ where: { id: lineId }, data: { compStatus: 'done' } });
      }
      await timeline(tx, a.username, { rtId: f.rtId }, f.kind === 'return_goods' ? 'ส่งของคืนลูกค้าแล้ว' : 'ส่งของใหม่ให้ลูกค้าแล้ว', { receiverName: b.receiverName }, [signatureId, ...ids(b.photoIds)]);
      await settleRt(tx, f.rtId, a.username);
      return { ok: true };
    });
  }
}
