// ใบส่งคืนบริษัท (SR) — spec returns-cn 5.4 ส่งคืนบริษัท, 5.5 ผลจากบริษัทและการรับชดเชย
import { Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Actor, CurrentActor, Roles } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { enqueue } from './outbox';
import { claimDeadline, srOverdue } from './rules';
import { settleRt } from './rt.controller';
import { bridgeStockMovement, iso, peerGet, stockEvent, timeline } from './support';

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 20) : []);

export async function currentPolicy(db: any, supplierId: string) {
  return db.supplierReturnPolicy.findFirst({ where: { supplierId, validTo: null }, orderBy: { version: 'desc' } });
}

// สถานะ SR จากบรรทัด
async function refreshSr(tx: Tx, srId: string) {
  const t: any = tx;
  const sr = await t.supplierReturn.findUnique({ where: { id: srId }, include: { lines: true } });
  if (!sr || ['draft', 'cancelled', 'closed'].includes(sr.status)) return;
  const decided = sr.lines.filter((l: any) => l.decided).length;
  let status = sr.ackNo ? 'ack' : 'sent';
  if (decided > 0) status = decided === sr.lines.length ? 'decided' : 'partial';
  if (decided === sr.lines.length) {
    const compDone = sr.lines.every((l: any) => n(l.approvedBase) === 0 || !!l.cnNo || n(l.compReceivedBase) >= n(l.approvedBase) - 0.0005);
    if (compDone) status = 'compensated';
  }
  if (status !== sr.status) await t.supplierReturn.update({ where: { id: srId }, data: { status } });
}

@Controller()
export class SrController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  // ---------- policy ผู้ขาย (มี version) ----------
  @Get('policies')
  async policies(@Query('supplierId') supplierId?: string) {
    return this.prisma.supplierReturnPolicy.findMany({ where: supplierId ? { supplierId } : { validTo: null }, orderBy: [{ supplierId: 'asc' }, { version: 'desc' }] });
  }

  // แก้ policy = ออก version ใหม่; ใบส่งคืนเก่ายังอ้าง version เดิม (acceptance 8)
  @Roles('approver', 'handler')
  @Post('policies')
  async savePolicy(@Body() b: any, @CurrentActor() a: Actor) {
    const supplierId = str(b.supplierId, 'ผู้ขาย', 60);
    const comps = (Array.isArray(b.compTypes) ? b.compTypes : []).filter((x: string) => ['same', 'other', 'cn', 'deduct_bill', 'deduct_next'].includes(x));
    return this.prisma.$transaction(async (tx) => {
      const cur = await currentPolicy(tx, supplierId);
      if (cur) await tx.supplierReturnPolicy.update({ where: { id: cur.id }, data: { validTo: new Date() } });
      const p = await tx.supplierReturnPolicy.create({
        data: {
          supplierId, version: (cur?.version || 0) + 1, repName: optStr(b.repName, 120), contact: optStr(b.contact, 200),
          beforeExpiryMonths: Math.floor(num(b.beforeExpiryMonths ?? 6, 'ก่อนหมดอายุ (เดือน)', { min: 0 })),
          afterExpiryMonths: Math.floor(num(b.afterExpiryMonths ?? 0, 'หลังหมดอายุ (เดือน)', { min: 0 })),
          openedOk: !!b.openedOk, lotMatch: b.lotMatch !== false, ratePct: num(b.ratePct ?? 100, 'อัตราชดเชย %', { min: 0 }),
          compTypes: comps.length ? comps : ['cn'], mode: b.mode === 'all' ? 'all' : 'strict', slaDays: Math.floor(num(b.slaDays ?? 14, 'SLA (วัน)', { min: 1 })),
          docs: optStr(b.docs), note: optStr(b.note), createdBy: a.username,
        },
      });
      await audit(tx, a.username, 'RETURN_POLICY', supplierId, `ตั้ง policy คืนสินค้า v${p.version}`, b);
      return p;
    });
  }

  // ---------- คิวรอส่งบริษัท: จัดกลุ่มตามผู้ขาย ใกล้หมดสิทธิ์ขึ้นก่อน ----------
  @Get('supplier-queue')
  async queue() {
    const lines = await this.prisma.customerReturnLine.findMany({ where: { status: 'wait_supplier' }, include: { rt: true }, orderBy: { expDate: 'asc' } });
    const supplierIds = Array.from(new Set(lines.map((l) => l.supplierId).filter(Boolean))) as string[];
    const policies = await this.prisma.supplierReturnPolicy.findMany({ where: { supplierId: { in: supplierIds }, validTo: null } });
    return supplierIds.map((sid) => {
      const p = policies.find((x) => x.supplierId === sid);
      const ls = lines.filter((l) => l.supplierId === sid).map((l) => {
        const deadline = claimDeadline(l.expDate, p?.afterExpiryMonths ?? 0);
        return { ...l, rtNo: l.rt.no, cusName: l.rt.cusName, deadline, daysToDeadline: deadline ? Math.floor((deadline.getTime() - Date.now()) / 864e5) : null };
      });
      ls.sort((x, y) => (x.daysToDeadline ?? 1e9) - (y.daysToDeadline ?? 1e9));
      return { supplierId: sid, policy: p || null, lines: ls };
    });
  }

  @Roles('handler', 'approver')
  @Post('srs')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    const supplierId = str(b.supplierId, 'ผู้ขาย', 60);
    const lineIds = ids(b.lineIds);
    need(lineIds.length, 'เลือกรายการ');
    const sup = await peerGet<any[]>(this.config, 'purchasing', '/suppliers').then((l) => l.find((s) => s.id === supplierId)).catch(() => null);
    return this.prisma.$transaction(async (tx) => {
      const lines = await tx.customerReturnLine.findMany({ where: { id: { in: lineIds } }, include: { rt: true } });
      need(lines.length === lineIds.length && lines.every((l) => l.status === 'wait_supplier' && l.supplierId === supplierId), 'มีรายการที่ไม่ได้รอส่งบริษัทนี้');
      const policy = await currentPolicy(tx, supplierId);
      const no = await nextDocNo(tx, 'SR');
      const sr = await tx.supplierReturn.create({
        data: {
          no, supplierId, supplierName: sup?.name || optStr(b.supplierName, 200) || supplierId, policyId: policy?.id || null, createdBy: a.username,
          lines: { create: lines.map((l) => ({ rtLineId: l.id, proId: l.proId!, qtyBase: n(l.countedBase), lotNo: l.lotNo, expDate: l.expDate })) },
        },
      });
      await timeline(tx, a.username, { srId: sr.id }, `สร้างใบส่งคืนบริษัท ${no}`, { lines: lines.length, policyVersion: policy?.version || null });
      for (const l of lines) await timeline(tx, a.username, { rtId: l.rtId, lineId: l.id }, `ใส่ในใบส่งคืนบริษัท ${no}`);
      return sr;
    });
  }

  @Get('srs')
  async list(@Query('status') status?: string) {
    const rows = await this.prisma.supplierReturn.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 300, include: { lines: true } });
    const policies = await this.prisma.supplierReturnPolicy.findMany({ where: { id: { in: rows.map((r) => r.policyId).filter(Boolean) as string[] } } });
    return rows.map((r) => {
      const p = policies.find((x) => x.id === r.policyId);
      return { ...r, policy: p || null, overdue: srOverdue(r.sentAt, p?.slaDays ?? 14, ['decided', 'compensated', 'closed'].includes(r.status)) };
    });
  }

  @Get('srs/:id')
  async get(@Param('id') id: string) {
    const sr = await this.prisma.supplierReturn.findUnique({ where: { id }, include: { lines: true } });
    if (!sr) throw new NotFoundException('ไม่พบใบส่งคืน');
    const [policy, rtLines, events] = await Promise.all([
      sr.policyId ? this.prisma.supplierReturnPolicy.findUnique({ where: { id: sr.policyId } }) : null,
      this.prisma.customerReturnLine.findMany({ where: { id: { in: sr.lines.map((l) => l.rtLineId) } }, include: { rt: true } }),
      this.prisma.returnEvent.findMany({ where: { srId: id }, orderBy: { id: 'asc' } }),
    ]);
    return {
      ...sr,
      policy,
      overdue: srOverdue(sr.sentAt, policy?.slaDays ?? 14, ['decided', 'compensated', 'closed'].includes(sr.status)),
      lines: sr.lines.map((l) => {
        const r = rtLines.find((x) => x.id === l.rtLineId);
        return { ...l, rtId: r?.rtId, rtNo: r?.rt.no, cusName: r?.rt.cusName, reason: r?.reason, lineStatus: r?.status, comp: r?.comp, compStatus: r?.compStatus, unitNum: r?.unitNum ?? 1, unitName: r?.unitName };
      }),
      timeline: events,
    };
  }

  // ส่งให้ผู้แทน (5.4 ข้อ 3): ของออกจากคลัง → "อยู่กับบริษัท"
  @Roles('handler', 'approver')
  @Post('srs/:id/send')
  async send(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const sr = await tx.supplierReturn.findUnique({ where: { id }, include: { lines: true } });
      need(sr && sr.status === 'draft', 'ส่งได้เฉพาะใบร่าง');
      await tx.supplierReturn.update({ where: { id }, data: { status: 'sent', sentAt: new Date(), sentBy: a.username, receiverName: str(b.receiverName, 'ผู้แทนที่รับของ', 120) } });
      await tx.customerReturnLine.updateMany({ where: { id: { in: sr.lines.map((l) => l.rtLineId) } }, data: { status: 'at_supplier' } });
      await stockEvent(tx, sr.no, 'SR', a.username, sr.lines.filter((l) => n(l.qtyBase) > 0).map((l) => ({ op: 'out' as const, proId: l.proId, qtyBase: n(l.qtyBase), lotNo: l.lotNo, expDate: l.expDate, from: 'awaiting_return', movementType: 'supplier_return' })));
      await timeline(tx, a.username, { srId: id }, `ส่งบริษัทแล้ว — ผู้แทน ${b.receiverName}`, {}, ids(b.photoIds));
      for (const l of sr.lines) await timeline(tx, a.username, { lineId: l.rtLineId }, `ส่งบริษัทแล้ว (${sr.no})`);
      return { ok: true };
    });
  }

  @Roles('handler', 'approver')
  @Post('srs/:id/cancel')
  async cancel(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const sr = await tx.supplierReturn.findUnique({ where: { id }, include: { lines: true } });
      need(sr && sr.status === 'draft', 'ยกเลิกได้เฉพาะใบร่าง (ส่งแล้วให้ปิดพร้อมเหตุผล)');
      await tx.supplierReturn.update({ where: { id }, data: { status: 'cancelled', closeReason: reason, closedAt: new Date() } });
      await tx.supplierReturnLine.deleteMany({ where: { srId: id } });
      await timeline(tx, a.username, { srId: id }, 'ยกเลิกใบส่งคืน', { reason });
      return { ok: true };
    });
  }

  // บริษัทรับเรื่อง + เลขที่รับเรื่อง (ค้นหาได้)
  @Roles('handler', 'approver')
  @Post('srs/:id/ack')
  async ack(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const ackNo = str(b.ackNo, 'เลขที่รับเรื่องของบริษัท', 80);
    return this.prisma.$transaction(async (tx) => {
      const sr = await tx.supplierReturn.findUnique({ where: { id }, include: { lines: true } });
      need(sr && sr.status === 'sent', 'บันทึกรับเรื่องได้หลังส่งบริษัท');
      await tx.supplierReturn.update({ where: { id }, data: { ackNo, ackAt: new Date(), status: 'ack' } });
      await tx.customerReturnLine.updateMany({ where: { id: { in: sr.lines.map((l) => l.rtLineId) }, status: 'at_supplier' }, data: { status: 'supplier_ack' } });
      await timeline(tx, a.username, { srId: id }, `บริษัทรับเรื่อง เลขที่ ${ackNo}`);
      return { ok: true };
    });
  }

  // บันทึกการติดต่อผู้แทน (5.4 ข้อ 5)
  @Roles('handler', 'approver')
  @Post('srs/:id/contact')
  async contact(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const text = str(b.text, 'ข้อความ', 1000);
    await this.prisma.$transaction((tx) => timeline(tx, a.username, { srId: id }, `ติดต่อผู้แทน (${optStr(b.channel, 30) || 'โทร'})`, { text }, ids(b.photoIds)));
    return { ok: true };
  }

  // ผลจากบริษัทรายบรรทัด: ส่ง = อนุมัติ + ไม่อนุมัติ (บางส่วนได้) — ไม่อนุมัติ ต้องมีเหตุผล → ลูกค้าเลือก
  @Roles('handler', 'approver')
  @Post('srs/:id/result')
  async result(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.lines) && b.lines.length, 'ใส่ผลอย่างน้อย 1 บรรทัด');
    return this.prisma.$transaction(async (tx) => {
      const sr = await tx.supplierReturn.findUnique({ where: { id }, include: { lines: true } });
      need(sr && ['sent', 'ack', 'partial'].includes(sr.status), 'บันทึกผลได้หลังส่งบริษัท');
      for (const x of b.lines as any[]) {
        const l = sr.lines.find((y) => y.id === x.id);
        need(l && !l.decided, 'บรรทัดไม่อยู่ในใบ หรือมีผลแล้ว');
        const rt = await tx.customerReturnLine.findUnique({ where: { id: l.rtLineId } });
        const u = rt!.unitNum;
        const approved = num(x.approvedQty ?? 0, 'จำนวนอนุมัติ', { min: 0 }) * u;
        const rejected = num(x.rejectedQty ?? 0, 'จำนวนไม่อนุมัติ', { min: 0 }) * u;
        need(Math.abs(approved + rejected - n(l.qtyBase)) < 0.0005, `อนุมัติ + ไม่อนุมัติ ต้องเท่ากับที่ส่ง (${n(l.qtyBase) / u})`);
        if (rejected > 0) need(optStr(x.rejectReason), 'ไม่อนุมัติ ต้องใส่เหตุผล');
        if (approved > 0) need(['same', 'other', 'cn', 'deduct_bill', 'deduct_next'].includes(x.compType), 'เลือกรูปแบบชดเชย');
        await tx.supplierReturnLine.update({
          where: { id: l.id },
          data: { decided: true, approvedBase: approved, rejectedBase: rejected, approvedValue: num(x.approvedValue ?? 0, 'มูลค่าอนุมัติ', { min: 0 }), compType: approved > 0 ? x.compType : null, rejectReason: optStr(x.rejectReason) },
        });
        // มีส่วนที่ไม่อนุมัติ → ผู้ดูแลลูกค้าแจ้ง แล้วลูกค้าเลือก (ส่วนที่อนุมัติยังติดตามชดเชยในใบ SR)
        const next = rejected > 0 ? 'wait_customer_choice' : 'supplier_decided';
        await tx.customerReturnLine.update({ where: { id: l.rtLineId }, data: { status: next as any } });
        await timeline(tx, a.username, { srId: id, lineId: l.rtLineId }, `ผลบริษัท: อนุมัติ ${approved / u} ไม่อนุมัติ ${rejected / u}`, { compType: x.compType, rejectReason: x.rejectReason });
        await settleRt(tx, rt!.rtId, a.username);
      }
      await refreshSr(tx, id);
      return { ok: true };
    });
  }

  // รับของชดเชย (ของเดิม/ของอื่น): เข้าคลังแบบ GRN แต่ไม่ตั้งหนี้ — ลูกค้ายังรอผล → จองไว้ส่งลูกค้า; ได้ CN ไปแล้ว → สต๊อกขาย
  @Roles('handler', 'approver')
  @Post('srs/:id/goods')
  async goods(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.lines) && b.lines.length, 'ใส่รายการที่รับ');
    return this.prisma.$transaction(async (tx) => {
      const sr = await tx.supplierReturn.findUnique({ where: { id }, include: { lines: true } });
      need(sr, 'ไม่พบใบส่งคืน');
      for (const x of b.lines as any[]) {
        const l = sr.lines.find((y) => y.id === x.id);
        need(l && l.decided && ['same', 'other'].includes(l.compType || ''), 'บรรทัดนี้ไม่ได้รอของชดเชย');
        const rt = await tx.customerReturnLine.findUnique({ where: { id: l.rtLineId } });
        const qty = num(x.qty, 'จำนวนที่รับ', { min: 0.001 }) * rt!.unitNum;
        need(n(l.compReceivedBase) + qty <= n(l.approvedBase) + 0.0005, 'รับเกินที่อนุมัติ');
        const proId = optStr(x.proId, 100) || l.proId;
        const forCustomer = rt!.comp === 'wait' && rt!.compStatus === 'pending';
        await tx.supplierReturnLine.update({ where: { id: l.id }, data: { compReceivedBase: { increment: qty } } });
        await stockEvent(tx, sr.no, 'SR', a.username, [
          { op: 'in', proId, qtyBase: qty, lotNo: str(x.lotNo, 'ล็อต', 60), expDate: date(x.expDate, 'วันหมดอายุ'), to: forCustomer ? 'awaiting_customer' : 'sellable', toLocation: optStr(x.locationCode, 40) || undefined, movementType: 'claim_receive' },
        ]);
        if (!forCustomer) await bridgeStockMovement(tx, sr.no, 'SUPPLIER_REPLACEMENT', [{ proId, qtyBase: qty, unitName: rt!.unitName, unitNum: rt!.unitNum, lotNo: x.lotNo, expDate: x.expDate }]);
        if (forCustomer) {
          const f = await tx.fulfillment.findFirst({ where: { rtId: rt!.rtId, kind: 'replacement', status: 'pending' } });
          const item = { lineId: rt!.id, proId, qtyBase: qty, unitName: rt!.unitName, unitNum: rt!.unitNum, lotNo: x.lotNo, expDate: x.expDate, from: 'awaiting_customer' };
          if (f) await tx.fulfillment.update({ where: { id: f.id }, data: { items: [...(f.items as any[]), item], lineIds: Array.from(new Set([...(f.lineIds as string[]), rt!.id])) } });
          else await tx.fulfillment.create({ data: { rtId: rt!.rtId, kind: 'replacement', items: [item], lineIds: [rt!.id], createdBy: a.username } });
        }
        await timeline(tx, a.username, { srId: id, lineId: l.rtLineId }, `รับของชดเชยจากบริษัท ${qty / rt!.unitNum} ${rt!.unitName || ''}`, { forCustomer }, ids(x.photoIds));
        await settleRt(tx, rt!.rtId, a.username);
      }
      await refreshSr(tx, id);
      return { ok: true };
    });
  }

  // CN จากบริษัท → finance (หักเจ้าหนี้ได้) — การเงินเลือกใบที่หักในหน้า CN บริษัท (BR-AP-002)
  @Roles('finance', 'handler', 'approver')
  @Post('srs/:id/credit')
  async credit(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const lineIds = ids(b.lineIds);
    need(lineIds.length, 'เลือกบรรทัดที่ CN นี้ครอบคลุม');
    const cnNo = str(b.cnNo, 'เลขที่ CN ของบริษัท', 60);
    const amount = num(b.amount, 'มูลค่า CN', { min: 0.01 });
    return this.prisma.$transaction(async (tx) => {
      const sr = await tx.supplierReturn.findUnique({ where: { id }, include: { lines: true } });
      need(sr, 'ไม่พบใบส่งคืน');
      const lines = sr.lines.filter((l) => lineIds.includes(l.id));
      need(lines.length === lineIds.length && lines.every((l) => l.decided && ['cn', 'deduct_bill', 'deduct_next'].includes(l.compType || '') && !l.cnNo), 'บรรทัดต้องมีผลอนุมัติแบบ CN และยังไม่ได้รับ CN');
      await tx.supplierReturnLine.updateMany({ where: { id: { in: lineIds } }, data: { cnNo } });
      const expected = lines.reduce((s, l) => s + n(l.approvedValue), 0);
      await enqueue(tx, 'supplier_return.credit', { supplierId: sr.supplierId, srNo: sr.no, cnNo, cnDate: b.cnDate ? date(b.cnDate, 'วันที่ CN').toISOString() : new Date().toISOString(), amount, vat: Number(b.vat) || 0, expected, actor: a.username });
      await timeline(tx, a.username, { srId: id }, `รับ CN บริษัท ${cnNo} ${amount.toLocaleString()} บาท → การเงิน`, { lines: lineIds.length, expected }, ids(b.photoIds));
      for (const l of lines) {
        const rt = await tx.customerReturnLine.findUnique({ where: { id: l.rtLineId } });
        await settleRt(tx, rt!.rtId, a.username);
      }
      await refreshSr(tx, id);
      return { ok: true };
    });
  }

  // ปิดใบส่งคืน: มีผลครบและรับชดเชยครบ — หรือผู้อนุมัติปิดพร้อมเหตุผล (ยอดไม่ครบ)
  @Roles('handler', 'approver')
  @Post('srs/:id/close')
  async close(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const sr = await tx.supplierReturn.findUnique({ where: { id } });
      need(sr && !['draft', 'cancelled', 'closed'].includes(sr.status), 'ปิดใบนี้ไม่ได้');
      if (sr.status !== 'compensated') {
        need(a.roles.includes('approver'), 'ยังรับชดเชยไม่ครบ — ให้พี่แจ็คปิดพร้อมเหตุผล');
        str(b.reason, 'เหตุผลที่ปิดโดยยอดไม่ครบ', 500);
      }
      await tx.supplierReturn.update({ where: { id }, data: { status: 'closed', closedAt: new Date(), closeReason: optStr(b.reason) } });
      await timeline(tx, a.username, { srId: id }, 'ปิดใบส่งคืนบริษัท', { reason: b.reason });
      return { ok: true };
    });
  }
}

export { iso };
