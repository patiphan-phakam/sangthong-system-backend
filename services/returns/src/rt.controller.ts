// ใบรับคืนจากลูกค้า (RT) — spec returns-cn 5.1 รับคืน, 5.2 รับเข้าคลังและตรวจ
import { Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Actor, CurrentActor, Roles } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { COMPS, outOfWindow, overReturn, routeError, ROUTES, statusAfterInspect, lotCheck, lotNeedsApprover } from './rules';
import { bridgeStockMovement, iso, loadSettings, peerGet, stockEvent, timeline, soldLots } from './support';

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 20) : []);

// ปิดบรรทัด/ใบเมื่อทุกอย่างจบ (spec 5.6 ข้อ 3)
export async function settleRt(tx: Tx, rtId: string, actor: string) {
  const t: any = tx;
  const rt = await t.customerReturn.findUnique({ where: { id: rtId }, include: { lines: true } });
  if (!rt) return;
  for (const l of rt.lines) {
    if (l.status === 'closed') continue;
    const final = ['restocked', 'written_off', 'customer_received'].includes(l.status);
    let srDone = false;
    if (l.status === 'supplier_decided') {
      const sl = await t.supplierReturnLine.findUnique({ where: { rtLineId: l.id } });
      srDone = !!sl && n(sl.rejectedBase) === 0 && (n(sl.approvedBase) === 0 || n(sl.compReceivedBase) >= n(sl.approvedBase) - 0.0005 || !!sl.cnNo);
    }
    if ((final || srDone) && l.compStatus !== 'pending') {
      await t.customerReturnLine.update({ where: { id: l.id }, data: { status: 'closed' } });
      await timeline(tx, actor, { rtId, lineId: l.id }, `ปิดบรรทัด ${l.lineNo}`);
    }
  }
  const fresh = await t.customerReturnLine.findMany({ where: { rtId } });
  if (!rt.closedAt && fresh.length && fresh.every((l: any) => l.status === 'closed')) {
    await t.customerReturn.update({ where: { id: rtId }, data: { closedAt: new Date() } });
    await timeline(tx, actor, { rtId }, 'ปิดใบรับคืน (ทุกบรรทัดจบ)');
  }
}

@Controller()
export class RtController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  @Get('reasons')
  reasons() {
    return this.prisma.returnReason.findMany({ where: { active: true }, orderBy: { sort: 'asc' } });
  }

  // ประวัติซื้อของลูกค้า (จาก core) + จำนวนที่คืนไปแล้วต่อบิล/สินค้า — ให้คนขับเลือกบิล และผู้ตรวจดูหลักฐาน
  @Get('customers/:cusId/purchases')
  async purchases(@Param('cusId') cusId: string, @Query('proId') proId?: string, @Query('months') months?: string) {
    const s = await loadSettings(this.prisma);
    const q = new URLSearchParams({ cusId, months: String(Number(months) || s.history_months) });
    if (proId) q.set('proId', proId);
    const lines: any[] = await peerGet(this.config, 'core', `/report/customer-purchases?${q}`);
    const returned = await this.prisma.customerReturnLine.groupBy({
      by: ['billId', 'proId'],
      where: { rt: { cusId }, billId: { in: Array.from(new Set(lines.map((l) => l.billId))) }, ours: { not: false } },
      _sum: { qtyBase: true },
    });
    return lines.map((l) => ({ ...l, returnedBase: n(returned.find((r) => r.billId === l.billId && r.proId === l.proId)?._sum.qtyBase) }));
  }

  // ---------- รับคืนหน้างาน (คนขับ/หน้าร้าน) ----------
  @Roles('driver', 'handler', 'approver')
  @Post('rts')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.lines) && b.lines.length > 0 && b.lines.length <= 50, 'ต้องมี 1–50 รายการ');
    const s = await loadSettings(this.prisma);
    const reasons = (await this.prisma.returnReason.findMany()).map((r) => r.code);
    const receivedAt = new Date();
    const lines = (b.lines as any[]).map((l, i) => {
      const reason = str(l.reason, `รายการ ${i + 1} สาเหตุ`, 30);
      need(reasons.includes(reason), `รายการ ${i + 1}: สาเหตุไม่ถูกต้อง`);
      need(reason !== 'other' || optStr(l.reasonNote), `รายการ ${i + 1}: เลือก "อื่น ๆ" ต้องระบุรายละเอียด`);
      const photoIds = ids(l.photoIds);
      need(photoIds.length > 0, `รายการ ${i + 1}: ต้องมีรูปสินค้าอย่างน้อย 1 รูป`);
      const proId = optStr(l.proId, 100);
      const unitNum = Math.max(1, Math.floor(Number(l.unitNum) || 1));
      const billDate = l.billDate ? new Date(l.billDate) : null;
      const w = outOfWindow(reason, billDate, receivedAt, s);
      return {
        lineNo: i + 1,
        proId,
        unitName: optStr(l.unitName, 100),
        unitNum,
        qtyBase: proId ? num(l.qty, `รายการ ${i + 1} จำนวน`, { min: 0.001 }) * unitNum : 0,
        reason,
        reasonNote: optStr(l.reasonNote) || w.why,
        billId: optStr(l.billId, 100),
        billDate,
        priceBase: l.priceBase === undefined || l.priceBase === null ? null : num(l.priceBase, `รายการ ${i + 1} ราคา`, { min: 0 }),
        lotNo: optStr(l.lotNo, 60),
        expDate: l.expDate ? date(l.expDate, `รายการ ${i + 1} วันหมดอายุ`) : null,
        photoIds,
        status: (proId ? 'received' : 'need_items') as any,
        outOfPolicy: w.out,
      };
    });
    return this.prisma.$transaction(async (tx) => {
      const no = await nextDocNo(tx, 'RT');
      const rt = await tx.customerReturn.create({
        data: {
          no,
          cusId: str(b.cusId, 'ลูกค้า', 100),
          cusName: str(b.cusName, 'ชื่อลูกค้า', 200),
          channel: b.channel === 'store' ? 'store' : 'driver',
          receivedBy: a.username,
          routeName: optStr(b.routeName, 120),
          returnerName: optStr(b.returnerName, 120),
          signatureId: ids([b.signatureId])[0] || null,
          shipCostBy: ['customer', 'warehouse', 'other'].includes(b.shipCostBy) ? b.shipCostBy : null,
          note: optStr(b.note),
          lines: { create: lines },
        },
        include: { lines: true },
      });
      await timeline(tx, a.username, { rtId: rt.id }, `รับของคืนจากลูกค้า (${rt.channel === 'driver' ? 'คนขับ' : 'หน้าร้าน'})`, { lines: lines.length, outOfPolicy: lines.filter((l) => l.outOfPolicy).length }, lines.flatMap((l) => l.photoIds));
      await audit(tx, a.username, 'RT', no, 'สร้างใบรับคืน', { cusId: rt.cusId, lines: lines.length });
      return rt;
    });
  }

  @Get('rts')
  list(@Query('status') status?: string, @Query('cusId') cusId?: string, @Query('open') open?: string, @Query('lineStatus') lineStatus?: string) {
    return this.prisma.customerReturn.findMany({
      where: {
        ...(cusId ? { cusId } : {}),
        ...(open ? { closedAt: null } : {}),
        ...(lineStatus ? { lines: { some: { status: { in: lineStatus.split(',') as any } } } } : {}),
      },
      orderBy: { receivedAt: 'desc' },
      take: 300,
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
  }

  @Get('rts/:id')
  async get(@Param('id') id: string) {
    const rt = await this.prisma.customerReturn.findUnique({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!rt) throw new NotFoundException('ไม่พบใบรับคืน');
    const lineIds = rt.lines.map((l) => l.id);
    const [events, srLines, credits, fulfillments] = await Promise.all([
      this.prisma.returnEvent.findMany({ where: { OR: [{ rtId: id }, { lineId: { in: lineIds } }] }, orderBy: { id: 'asc' } }),
      this.prisma.supplierReturnLine.findMany({ where: { rtLineId: { in: lineIds } }, include: { sr: true } }),
      this.prisma.customerCredit.findMany({ where: { rtId: id }, include: { allocations: true } }),
      this.prisma.fulfillment.findMany({ where: { rtId: id }, orderBy: { createdAt: 'asc' } }),
    ]);
    const srEvents = srLines.length ? await this.prisma.returnEvent.findMany({ where: { srId: { in: srLines.map((x) => x.srId) } }, orderBy: { id: 'asc' } }) : [];
    const timelineAll = [...events, ...srEvents.filter((e) => !events.some((x) => x.id === e.id))].sort((a, b) => Number(a.id - b.id));
    return { ...rt, srLines, credits, fulfillments, timeline: timelineAll };
  }

  // คนขับไม่ทราบสินค้า → ผู้รับผิดชอบงานคืนกรอกต่อที่คลัง (5.1 ข้อ 6)
  @Roles('handler', 'approver')
  @Post('rts/:id/lines/:lineId/items')
  async fillItems(@Param('id') id: string, @Param('lineId') lineId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const unitNum = Math.max(1, Math.floor(Number(b.unitNum) || 1));
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.customerReturnLine.findUnique({ where: { id: lineId } });
      need(l && l.rtId === id && l.status === 'need_items', 'บรรทัดนี้ไม่ได้รอระบุรายการ');
      const rt = await tx.customerReturn.findUnique({ where: { id } });
      await tx.customerReturnLine.update({
        where: { id: lineId },
        data: {
          proId: str(b.proId, 'สินค้า', 100), unitName: str(b.unitName, 'หน่วย', 100), unitNum, qtyBase: num(b.qty, 'จำนวน', { min: 0.001 }) * unitNum,
          billId: optStr(b.billId, 100), billDate: b.billDate ? new Date(b.billDate) : null,
          priceBase: b.priceBase === undefined || b.priceBase === null ? null : num(b.priceBase, 'ราคา', { min: 0 }),
          status: rt!.arrivedAt ? 'arrived' : 'received',
        },
      });
      await timeline(tx, a.username, { rtId: id, lineId }, `ระบุรายการบรรทัด ${l.lineNo}`, { proId: b.proId });
      return { ok: true };
    });
  }

  // ของถึงคลัง (5.2 ข้อ 1) — บรรทัดที่รับแล้วเป็น "รอตรวจ"
  @Roles('handler', 'approver')
  @Post('rts/:id/arrive')
  async arrive(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const rt = await tx.customerReturn.findUnique({ where: { id } });
      if (!rt) throw new NotFoundException('ไม่พบใบรับคืน');
      need(!rt.arrivedAt, 'บันทึกถึงคลังแล้ว');
      await tx.customerReturn.update({ where: { id }, data: { arrivedAt: new Date() } });
      await tx.customerReturnLine.updateMany({ where: { rtId: id, status: 'received' }, data: { status: 'arrived' } });
      await timeline(tx, a.username, { rtId: id }, 'ของคืนถึงคลัง รอตรวจ');
      return { ok: true };
    });
  }

  // ผลเทียบล็อตก่อนบันทึกตรวจ
  @Get('rts/:id/lines/:lineId/lot-check')
  async checkLot(@Param('id') id: string, @Param('lineId') lineId: string, @Query('lotNo') lotNo?: string) {
    const l = await this.prisma.customerReturnLine.findUnique({ where: { id: lineId } });
    need(l && l.rtId === id && l.proId, 'ไม่พบบรรทัด');
    const enabled = (await loadSettings(this.prisma)).lot_check === 1;
    const sold = await soldLots(this.config, l.billId);
    return { enabled, check: lotCheck(sold, l.proId!, String(lotNo || '')), soldLots: Array.from(new Set(sold.filter((x) => x.proId.trim() === l.proId).map((x) => x.lot))) };
  }

  // ตรวจรายบรรทัด (5.2 ข้อ 1–4): นับจริง, ของเรา, สภาพ, ล็อต (บังคับ), เส้นทาง, การชดเชย
  @Roles('handler', 'approver')
  @Post('rts/:id/lines/:lineId/inspect')
  async inspect(@Param('id') id: string, @Param('lineId') lineId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const route = b.route as any;
    need(ROUTES.includes(route), 'เลือกเส้นทาง');
    const comp = b.comp as any;
    need(COMPS.includes(comp), 'เลือกการชดเชยลูกค้า');
    const condition = b.condition === 'sellable' ? 'sellable' : 'unsellable';
    const ours = b.ours === true ? true : b.ours === false ? false : null;
    need(ours !== null, 'ระบุว่าเป็นของเราหรือไม่');
    const lotNo = str(b.lotNo, 'ล็อต', 60);
    const isApprover = a.roles.includes('approver');
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.customerReturnLine.findUnique({ where: { id: lineId }, include: { rt: true } });
      need(l && l.rtId === id, 'ไม่พบบรรทัด');
      need(l.status === 'arrived', 'บรรทัดนี้ไม่ได้รอตรวจ (บันทึกถึงคลังก่อน)');
      need(l.proId, 'ระบุรายการสินค้าก่อน');
      const counted = num(b.countedQty, 'จำนวนนับจริง', { min: 0 }) * l.unitNum;
      if (Math.abs(counted - n(l.qtyBase)) > 0.0005) need(optStr(b.countNote), 'นับจริงไม่ตรงกับที่คนขับบันทึก — ใส่เหตุผล');
      const rErr = routeError(l.reason, route, condition, ours);
      need(!rErr, rErr!);
      if (route === 'supplier') need(optStr(b.supplierId, 60), 'เลือกผู้ขายที่จะส่งคืน');
      if (route === 'restock') need(optStr(b.locationCode, 40), 'เลือกจุดวางที่จะกลับเข้าสต๊อก');
      if (comp === 'cn_pct') need(l.reason === 'expired', 'CN ทันทีหัก % ใช้กับของหมดอายุเท่านั้น');
      // คืนเกินที่ซื้อจากบิลเดิมไม่ได้ (นับรวมที่คืนไปแล้ว) — ยกเว้นไม่ใช่ของเรา
      if (ours && l.billId) {
        const hist: any[] = await peerGet(this.config, 'core', `/report/customer-purchases?${new URLSearchParams({ cusId: l.rt.cusId, proId: l.proId!, months: '36' })}`);
        const bought = hist.filter((h) => h.billId === l.billId).reduce((s, h) => s + h.qtyBase, 0);
        const before = await tx.customerReturnLine.aggregate({ where: { billId: l.billId, proId: l.proId, id: { not: l.id }, ours: true, rt: { cusId: l.rt.cusId } }, _sum: { countedBase: true } });
        const over = overReturn(bought, n(before._sum.countedBase), counted, ours);
        need(!over, over!);
      }
      // นอกเงื่อนไข / ไม่ใช่ของเราแต่จะชดเชย → ต้องพี่แจ็ค
      if (l.outOfPolicy && ['cn', 'cn_pct', 'replace'].includes(comp)) need(isApprover, 'นอกเงื่อนไข — ต้องให้พี่แจ็คตัดสิน');
      if (ours === false) need(['return_goods', 'none'].includes(comp) || isApprover, 'ไม่ใช่ของเรา ชดเชยได้เฉพาะคืนของ (หรือพี่แจ็คตัดสิน)');
      let lot: string | null = null;
      if ((await loadSettings(tx)).lot_check === 1) {
        lot = lotCheck(await soldLots(this.config, l.billId), l.proId!, lotNo);
        need(isApprover || !lotNeedsApprover(lot as any, route, comp), `${lot === 'mismatch' ? 'ล็อตไม่ตรงกับที่ขาย' : 'ไม่มีข้อมูลล็อตที่ขาย'} — ปฏิเสธรับคืน (เลือกคืนของให้ลูกค้า) หรือให้พี่แจ็คเป็นผู้อนุมัติ`);
      }
      const status = statusAfterInspect(route, isApprover, l.outOfPolicy) as any;
      await tx.customerReturnLine.update({
        where: { id: lineId },
        data: {
          countedBase: counted, countNote: optStr(b.countNote), ours, condition, route, routeNote: optStr(b.routeNote), lotNo,
          expDate: b.expDate ? date(b.expDate, 'วันหมดอายุ') : l.expDate, supplierId: route === 'supplier' ? b.supplierId : null,
          locationCode: optStr(b.locationCode, 40), inspectedBy: a.username, inspectedAt: new Date(), status, comp,
          compStatus: ['none', 'return_goods'].includes(comp) ? 'na' : 'pending', approvedBy: isApprover && ['restocked', 'written_off'].includes(status) ? a.username : null,
        },
      });
      // สต๊อก: รับเข้าพักตรวจ แล้วย้ายตามเส้นทาง (กลับสต๊อก/ตัดทิ้ง รออนุมัติก็ยังพักไว้)
      const exp = b.expDate || iso(l.expDate);
      const ops: any[] = [{ op: 'in', proId: l.proId, qtyBase: counted, lotNo, expDate: exp, to: 'hold' }];
      if (counted > 0) {
        if (route === 'supplier') ops.push({ op: 'move', proId: l.proId, qtyBase: counted, lotNo, expDate: exp, from: 'hold', to: 'awaiting_return' });
        if (route === 'customer') ops.push({ op: 'move', proId: l.proId, qtyBase: counted, lotNo, expDate: exp, from: 'hold', to: 'awaiting_customer' });
        if (status === 'restocked') ops.push({ op: 'move', proId: l.proId, qtyBase: counted, lotNo, expDate: exp, from: 'hold', to: 'sellable', toLocation: b.locationCode });
        if (status === 'written_off') ops.push({ op: 'out', proId: l.proId, qtyBase: counted, lotNo, expDate: exp, from: 'hold', movementType: 'adjust' });
      }
      if (counted > 0) await stockEvent(tx, l.rt.no, 'RT', a.username, ops);
      if (counted > 0 && status === 'restocked') await bridgeStockMovement(tx, l.rt.no, 'RETURN_RESTOCK', [{ proId: l.proId!, qtyBase: counted, unitName: l.unitName, unitNum: l.unitNum, lotNo, expDate: exp }]);
      // ใช้ค่าหลังตรวจ (ล็อต/วันหมดอายุ/จำนวนนับจริง) — ตอนส่งคืนต้องตัดสต๊อกล็อตเดียวกับที่รับเข้า
      if (route === 'customer') await this.ensureFulfillment(tx, id, 'return_goods', [{ ...l, lotNo, expDate: exp ? new Date(exp) : null, countedBase: counted }], a.username);
      await timeline(tx, a.username, { rtId: id, lineId }, `ตรวจบรรทัด ${l.lineNo}: ${{ restock: 'กลับสต๊อกขาย', supplier: 'ส่งคืนบริษัท', customer: 'คืนของให้ลูกค้า', writeoff: 'ตัดทิ้ง' }[route as string]}`, {
        counted, ours, condition, comp, status, routeNote: b.routeNote, lotNo, lotCheck: lot,
      }, ids(b.photoIds));
      await settleRt(tx, id, a.username);
      return { ok: true, status };
    });
  }

  // พี่แจ็คอนุมัติ/ไม่อนุมัติ กลับสต๊อกขาย หรือ ตัดทิ้ง (BR-RETURNS-009)
  @Roles('approver')
  @Post('rts/:id/lines/:lineId/decide')
  async decide(@Param('id') id: string, @Param('lineId') lineId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const ok = b.approve === true;
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.customerReturnLine.findUnique({ where: { id: lineId }, include: { rt: true } });
      need(l && l.rtId === id && ['pending_restock', 'pending_writeoff'].includes(l.status), 'บรรทัดนี้ไม่ได้รออนุมัติ');
      if (!ok) {
        const reason = str(b.reason, 'เหตุผล', 500);
        await tx.customerReturnLine.update({ where: { id: lineId }, data: { status: 'arrived', route: null } });
        // ของยังอยู่ในสถานะพักตรวจ → ตรวจใหม่จะรับเข้าซ้ำ จึงเอาออกก่อน
        await stockEvent(tx, l.rt.no, 'RT', a.username, [{ op: 'out', proId: l.proId!, qtyBase: n(l.countedBase), lotNo: l.lotNo, expDate: l.expDate, from: 'hold', movementType: 'adjust' }]);
        await timeline(tx, a.username, { rtId: id, lineId }, `ไม่อนุมัติ${l.status === 'pending_restock' ? 'กลับสต๊อกขาย' : 'ตัดทิ้ง'} — ให้ตรวจใหม่`, { reason });
        return { ok: true };
      }
      const restock = l.status === 'pending_restock';
      await tx.customerReturnLine.update({ where: { id: lineId }, data: { status: restock ? 'restocked' : 'written_off', approvedBy: a.username } });
      await stockEvent(tx, l.rt.no, 'RT', a.username, [
        restock
          ? { op: 'move', proId: l.proId!, qtyBase: n(l.countedBase), lotNo: l.lotNo, expDate: l.expDate, from: 'hold', to: 'sellable', toLocation: l.locationCode || undefined }
          : { op: 'out', proId: l.proId!, qtyBase: n(l.countedBase), lotNo: l.lotNo, expDate: l.expDate, from: 'hold', movementType: 'adjust' },
      ]);
      if (restock) await bridgeStockMovement(tx, l.rt.no, 'RETURN_RESTOCK', [{ proId: l.proId!, qtyBase: n(l.countedBase), unitName: l.unitName, unitNum: l.unitNum, lotNo: l.lotNo, expDate: l.expDate }]);
      await timeline(tx, a.username, { rtId: id, lineId }, restock ? 'อนุมัติกลับสต๊อกขาย' : 'อนุมัติตัดทิ้ง/ทำลาย', {}, ids(b.photoIds));
      await settleRt(tx, id, a.username);
      return { ok: true };
    });
  }

  // บริษัทไม่อนุมัติ → ผู้ดูแลลูกค้าแจ้งลูกค้า แล้วบันทึกสิ่งที่ลูกค้าเลือก (BR-RETURNS-006)
  @Roles('cs', 'handler', 'approver')
  @Post('rts/:id/lines/:lineId/choice')
  async choice(@Param('id') id: string, @Param('lineId') lineId: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(b.choice === 'return' || b.choice === 'destroy', 'เลือก เอาของคืน หรือ ให้ทำลาย');
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.customerReturnLine.findUnique({ where: { id: lineId } });
      need(l && l.rtId === id && l.status === 'wait_customer_choice', 'บรรทัดนี้ไม่ได้รอลูกค้าเลือก');
      if (b.choice === 'return') {
        await tx.customerReturnLine.update({ where: { id: lineId }, data: { customerChoice: 'return', status: 'wait_return_customer', compStatus: 'na' } });
        await this.ensureFulfillment(tx, id, 'return_goods', [l], a.username);
      } else {
        await tx.customerReturnLine.update({ where: { id: lineId }, data: { customerChoice: 'destroy', status: 'written_off', compStatus: 'na' } });
      }
      await timeline(tx, a.username, { rtId: id, lineId }, b.choice === 'return' ? 'ลูกค้าเลือกเอาของคืน' : 'ลูกค้าเลือกให้ทำลาย', { note: b.note });
      await settleRt(tx, id, a.username);
      return { ok: true };
    });
  }

  // ชดเชยด้วยการส่งของใหม่จากสต๊อก (replace) — สร้างงานส่ง แล้วนับว่าชดเชยแล้วเมื่อส่งถึง
  @Roles('handler', 'approver')
  @Post('rts/:id/lines/:lineId/replace')
  async replace(@Param('id') id: string, @Param('lineId') lineId: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.customerReturnLine.findUnique({ where: { id: lineId } });
      need(l && l.rtId === id && l.comp === 'replace' && l.compStatus === 'pending', 'บรรทัดนี้ไม่ได้รอส่งของใหม่');
      await this.ensureFulfillment(tx, id, 'replacement', [l], a.username);
      await timeline(tx, a.username, { rtId: id, lineId }, 'สร้างงานส่งของใหม่ให้ลูกค้า');
      return { ok: true };
    });
  }

  async ensureFulfillment(tx: Tx, rtId: string, kind: 'return_goods' | 'replacement', lines: any[], actor: string) {
    const t: any = tx;
    const open = await t.fulfillment.findFirst({ where: { rtId, kind, status: 'pending' } });
    // from = สถานะสต๊อกที่จะตัดตอนส่งถึง: คืนของ = ของคืนที่พักไว้, ของใหม่ = สต๊อกขาย
    const items = lines.map((l) => ({ lineId: l.id, proId: l.proId, qtyBase: n(l.countedBase ?? l.qtyBase), unitName: l.unitName, unitNum: l.unitNum, lotNo: kind === 'return_goods' ? l.lotNo : null, expDate: kind === 'return_goods' ? l.expDate : null, from: kind === 'return_goods' ? 'awaiting_customer' : 'sellable' }));
    if (open) {
      const keep = (open.items as any[]).filter((x) => !items.some((y) => y.lineId === x.lineId));
      await t.fulfillment.update({ where: { id: open.id }, data: { items: [...keep, ...items], lineIds: Array.from(new Set([...(open.lineIds as string[]), ...items.map((x) => x.lineId)])) } });
    } else {
      await t.fulfillment.create({ data: { rtId, kind, items, lineIds: items.map((x) => x.lineId), createdBy: actor } });
    }
  }
}
