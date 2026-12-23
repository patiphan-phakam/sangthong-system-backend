import { Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Actor, Can, CurrentActor, InternalKeyGuard, Public } from './common/auth';
import { audit } from './common/audit';
import { n, need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { movingAverage, normBarcode, removeFromAverage } from './rules';

const MAIN = 'MAIN';
const METHODS = ['moving_average', 'fifo', 'lot'];

// movement ที่เป็นของบิลหน้าร้าน: ตอนขาย (POS) + แก้ไขบิล ตัดเพิ่ม (POS_EDIT) / คืน (POS_EDIT_BACK, qty บวก)
const POS_SOLD = ['POS', 'POS_EDIT', 'POS_EDIT_BACK'];

@Controller()
export class InventoryController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  // บาร์โค้ดเก็บที่ข้อมูลหลักที่เดียว (VAL-0011 P-04) — ตั้ง master ใน PEER_URLS แล้ว เพิ่ม/ลบ/ค้นผ่าน master-data
  // ตาราง barcode ของคลังเหลือไว้เก็บ "จุดวางประจำในคลัง" (default_location) ต่อบาร์โค้ด · ไม่ตั้ง master = ทำงานแบบเดิม
  private async master<T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T | null> {
    const base = this.config.peers.master;
    if (!base) return null;
    const res = await fetch(`${base}/api/master/internal${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (res.status === 409) throw new ConflictException(data?.message || 'บาร์โค้ดซ้ำในข้อมูลหลัก');
    if (!res.ok) throw new ConflictException(`ข้อมูลหลัก: ${Array.isArray(data?.message) ? data.message.join(', ') : data?.message || `HTTP ${res.status}`}`);
    return data;
  }

  // ---------- เหตุการณ์จาก service อื่น ----------
  // goods.received → ล็อต + ledger + ยอดคงเหลือ + ต้นทุน (กันทำซ้ำด้วย eventId)
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/events')
  async event(@Body() b: any) {
    need(b && b.eventId && b.type, 'event ไม่ครบ');
    if (b.type === 'return.stock') return this.returnStock(b);
    if (b.type === 'sale.completed') return this.saleCompleted(b);
    if (b.type === 'order.synced') return this.orderSynced(b);
    if (b.type === 'sale.voided') return this.saleVoided(b);
    if (b.type === 'sale.revised') return this.saleRevised(b);
    if (b.type === 'sale.returned') return this.saleReturned(b);
    if (b.type === 'sale.return_voided') return this.saleReturnVoided(b);
    if (b.type === 'goods.adjusted') return this.goodsAdjusted(b);
    // claim.received = รับของเคลมคืนจากโปร (purchasing ใบเบิก CL, ไม่มี PO) — payload รูปเดียวกับใบรับ ต้นทุน 0
    if (b.type !== 'goods.received' && b.type !== 'claim.received') return { ok: true, ignored: b.type };
    const refType = b.type === 'claim.received' ? 'CLR' : 'GRN';
    return this.prisma.$transaction(async (tx) => {
      const done = await tx.processedEvent.findUnique({ where: { eventId: b.eventId } });
      if (done) return { ok: true, duplicate: true };
      const p = b.payload;
      const wh = await tx.warehouse.findUnique({ where: { code: MAIN } });
      need(wh, 'ยังไม่มีคลังหลัก');
      for (const l of p.lines) {
        const loc = await this.location(tx, wh.id, l.locationCode);
        const lot = await tx.lot.upsert({
          where: { proId_lotNo_expDate: { proId: l.proId, lotNo: l.lotNo, expDate: new Date(`${l.expDate}T00:00:00Z`) } },
          create: { proId: l.proId, lotNo: l.lotNo, expDate: new Date(`${l.expDate}T00:00:00Z`) },
          update: {},
        });
        await tx.stockMovement.create({
          data: { type: 'receive', proId: l.proId, lotId: lot.id, locationId: loc.id, qtyBase: l.qtyBase, unitCost: l.unitCost, refType, refNo: p.grnNo, by: p.receivedBy || 'system' },
        });
        await addBalance(tx, l.proId, lot.id, loc.id, l.qtyBase);
        const avg = await tx.productAvgCost.findUnique({ where: { proId: l.proId } });
        const newAvg = movingAverage(n(avg?.qtyBase), n(avg?.avgCost), l.qtyBase, l.unitCost);
        await tx.productAvgCost.upsert({
          where: { proId: l.proId },
          create: { proId: l.proId, qtyBase: l.qtyBase, avgCost: newAvg },
          update: { qtyBase: { increment: l.qtyBase }, avgCost: newAvg },
        });
        await tx.costLayer.create({ data: { proId: l.proId, lotId: lot.id, receivedAt: new Date(p.receivedAt), qtyIn: l.qtyBase, qtyRemaining: l.qtyBase, unitCost: l.unitCost, refNo: p.grnNo } });
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, 'system', 'STOCK', p.grnNo, refType === 'CLR' ? `รับของเคลมคืนจากโปร (${p.claimNo})` : 'รับเข้าสต๊อกจากใบรับ', { lines: p.lines.length });
      return { ok: true };
    });
  }

  // แก้ใบรับก่อนตรวจ (purchasing): ล็อต/จุดวางเดิมยังมีของขายได้พอให้ลดไหม — purchasing ถามก่อนบันทึก
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/receipt-reversible')
  async receiptReversible(@Body() b: any) {
    const want = new Map<string, { proId: string; lotNo: string; expDate: string; locationCode: string; need: number }>();
    for (const l of Array.isArray(b?.lines) ? b.lines.slice(0, 500) : []) {
      const key = [l.proId, l.lotNo, l.expDate, String(l.locationCode).toUpperCase()].join('|');
      const w = want.get(key) || { proId: String(l.proId), lotNo: String(l.lotNo), expDate: String(l.expDate).slice(0, 10), locationCode: String(l.locationCode).toUpperCase(), need: 0 };
      w.need += n(l.qtyBase);
      want.set(key, w);
    }
    const short = [];
    for (const w of want.values()) {
      const lot = await this.prisma.lot.findUnique({ where: { proId_lotNo_expDate: { proId: w.proId, lotNo: w.lotNo, expDate: new Date(`${w.expDate}T00:00:00Z`) } } });
      const loc = await this.prisma.location.findFirst({ where: { code: w.locationCode, warehouse: { code: MAIN } } });
      const bal = lot && loc ? await this.prisma.stockBalance.findUnique({ where: { proId_lotId_locationId_status: { proId: w.proId, lotId: lot.id, locationId: loc.id, status: 'sellable' } } }) : null;
      const have = n(bal?.qtyBase);
      if (have < w.need - 0.0005) short.push({ proId: w.proId, lotNo: w.lotNo, locationCode: w.locationCode, have, need: w.need });
    }
    return { short };
  }

  // goods.adjusted (แก้ใบรับ): บรรทัดเดิม→ใหม่ จับคู่ตามลำดับ · ล็อต/จุดวางเดิม = ปรับเฉพาะส่วนต่าง · เปลี่ยนล็อต/จุดวาง = ถอนของเดิม แล้วรับเข้าใหม่
  // ต้นทุน: ถอนค่าเดิมออกจากต้นทุนเฉลี่ยแล้วใส่ค่าใหม่ · ชั้นต้นทุนของใบนี้แก้เป็นค่าใหม่ (ส่วนที่ขายไปแล้วคงไว้)
  private goodsAdjusted(b: any) {
    const p = b.payload || {};
    need(p.grnNo && p.before?.lines && p.after?.lines && p.before.lines.length === p.after.lines.length, 'goods.adjusted ไม่ครบ');
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      const wh = await tx.warehouse.findUnique({ where: { code: MAIN } });
      need(wh, 'ยังไม่มีคลังหลัก');
      const by = p.by || 'system';
      const ref = { refType: 'GRN_EDIT', refNo: p.grnNo, by };
      for (let i = 0; i < p.after.lines.length; i++) {
        const o = p.before.lines[i], x = p.after.lines[i];
        const oLot = await tx.lot.upsert({ where: { proId_lotNo_expDate: { proId: o.proId, lotNo: o.lotNo, expDate: new Date(`${o.expDate}T00:00:00Z`) } }, create: { proId: o.proId, lotNo: o.lotNo, expDate: new Date(`${o.expDate}T00:00:00Z`) }, update: {} });
        const xLot = await tx.lot.upsert({ where: { proId_lotNo_expDate: { proId: x.proId, lotNo: x.lotNo, expDate: new Date(`${x.expDate}T00:00:00Z`) } }, create: { proId: x.proId, lotNo: x.lotNo, expDate: new Date(`${x.expDate}T00:00:00Z`) }, update: {} });
        const oLoc = await this.location(tx, wh.id, o.locationCode);
        const xLoc = await this.location(tx, wh.id, x.locationCode);
        if (oLot.id === xLot.id && oLoc.id === xLoc.id) {
          const d = n(x.qtyBase) - n(o.qtyBase);
          if (Math.abs(d) > 1e-9) {
            await tx.stockMovement.create({ data: { type: 'adjust', proId: x.proId, lotId: xLot.id, locationId: xLoc.id, qtyBase: d, unitCost: x.unitCost, ...ref } });
            await addBalance(tx, x.proId, xLot.id, xLoc.id, d);
          }
        } else {
          await tx.stockMovement.create({ data: { type: 'adjust', proId: o.proId, lotId: oLot.id, locationId: oLoc.id, qtyBase: -n(o.qtyBase), unitCost: o.unitCost, ...ref } });
          await addBalance(tx, o.proId, oLot.id, oLoc.id, -n(o.qtyBase));
          await tx.stockMovement.create({ data: { type: 'receive', proId: x.proId, lotId: xLot.id, locationId: xLoc.id, qtyBase: n(x.qtyBase), unitCost: x.unitCost, ...ref } });
          await addBalance(tx, x.proId, xLot.id, xLoc.id, n(x.qtyBase));
        }
        const avg = await tx.productAvgCost.findUnique({ where: { proId: x.proId } });
        if (avg) {
          const q0 = n(avg.qtyBase);
          const without = removeFromAverage(q0, n(avg.avgCost), n(o.qtyBase), n(o.unitCost));
          const left = Math.max(0, q0 - n(o.qtyBase));
          await tx.productAvgCost.update({ where: { proId: x.proId }, data: { qtyBase: left + n(x.qtyBase), avgCost: movingAverage(left, without, n(x.qtyBase), n(x.unitCost)) } });
        }
        const layer = await tx.costLayer.findFirst({ where: { proId: o.proId, lotId: oLot.id, refNo: p.grnNo }, orderBy: { id: 'asc' } });
        if (layer) {
          const used = Math.max(0, n(layer.qtyIn) - n(layer.qtyRemaining));
          await tx.costLayer.update({ where: { id: layer.id }, data: { lotId: xLot.id, qtyIn: n(x.qtyBase), qtyRemaining: Math.max(0, n(x.qtyBase) - used), unitCost: n(x.unitCost) } });
        }
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, by, 'STOCK', p.grnNo, `แก้ใบรับ ครั้งที่ ${p.editNo ?? '-'}`, { reason: p.reason, lines: p.after.lines.length });
      return { ok: true };
    });
  }

  // ยอดขายได้/ทั้งหมดต่อสินค้า — ให้ purchasing คิดจุดสั่งซื้อ (proIds ว่าง = ทุกสินค้าที่มีสต๊อก)
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/stock-summary')
  async stockSummary(@Body() b: any) {
    const ids: string[] | undefined = Array.isArray(b?.proIds) ? b.proIds.map(String).slice(0, 20000) : undefined;
    const rows = await this.prisma.stockBalance.groupBy({
      by: ['proId', 'status'],
      where: ids ? { proId: { in: ids } } : {},
      _sum: { qtyBase: true },
    });
    const out: Record<string, { sellable: number; total: number }> = {};
    for (const r of rows) {
      const o = (out[r.proId] = out[r.proId] || { sellable: 0, total: 0 });
      const q = n(r._sum.qtyBase);
      o.total += q;
      if (r.status === 'sellable') o.sellable += q;
    }
    return out;
  }

  // ต้นทุนเฉลี่ยต่อหน่วยฐาน (ก่อน VAT) — ให้ master-data เตือนเมื่อตั้งราคา/ขายต่ำกว่าทุน
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/avg-costs')
  async avgCosts(@Body() b: any) {
    const ids: string[] = Array.isArray(b?.proIds) ? b.proIds.map(String).slice(0, 20000) : [];
    if (!ids.length) return {};
    const rows = await this.prisma.productAvgCost.findMany({ where: { proId: { in: ids } } });
    return Object.fromEntries(rows.map((r) => [r.proId, n(r.avgCost)]));
  }

  // return.stock (service returns — spec returns-cn ข้อ 7): ทุกการย้ายสถานะของคืนเป็น stock movement อ้าง RT/SR
  // ops: in (รับของคืนเข้า/ของชดเชยเข้า) · move (เปลี่ยนสถานะ/ที่วาง) · out (ส่งบริษัท/ตัดทิ้ง/ส่งคืนลูกค้า)
  private async returnStock(b: any) {
    const p = b.payload || {};
    need(Array.isArray(p.ops) && p.ops.length > 0, 'return.stock ไม่มี ops');
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      const wh = await tx.warehouse.findUnique({ where: { code: MAIN } });
      need(wh, 'ยังไม่มีคลังหลัก');
      const STATUSES = ['sellable', 'hold', 'awaiting_return', 'expired', 'awaiting_customer'];
      for (const op of p.ops) {
        need(['in', 'move', 'out'].includes(op.op), 'op ต้องเป็น in / move / out');
        const qty = n(op.qtyBase);
        need(qty > 0, 'จำนวนต้องมากกว่า 0');
        // ล็อตที่อ่านไม่ได้ → ล็อตแทนของเอกสารนั้น (ติดตามได้)
        const lotNo = String(op.lotNo || `NOLOT-${p.ref}`).slice(0, 60);
        const exp = op.expDate ? new Date(`${String(op.expDate).slice(0, 10)}T00:00:00Z`) : new Date('2099-12-31T00:00:00Z');
        const lot = await tx.lot.upsert({ where: { proId_lotNo_expDate: { proId: op.proId, lotNo, expDate: exp } }, create: { proId: op.proId, lotNo, expDate: exp }, update: {} });
        const fromLoc = op.fromLocation ? await this.location(tx, wh.id, op.fromLocation) : await this.location(tx, wh.id, 'RETURNS');
        const toLoc = op.toLocation ? await this.location(tx, wh.id, op.toLocation) : fromLoc;
        const type = op.movementType || (op.op === 'in' ? 'customer_return' : op.op === 'out' ? 'supplier_return' : 'move');
        const base = { proId: op.proId, lotId: lot.id, unitCost: null as any, refType: p.refType || 'RT', refNo: p.ref, by: p.actor || 'system' }; // กันซ้ำด้วย processedEvent (event_id ของ movement เป็น unique ใช้ไม่ได้เมื่อ 1 เหตุการณ์มีหลาย movement)
        if (op.op === 'in') {
          need(STATUSES.includes(op.to), 'สถานะปลายทางไม่ถูกต้อง');
          await tx.stockMovement.create({ data: { ...base, type, locationId: toLoc.id, status: op.to, qtyBase: qty } as any });
          await adjust(tx, op.proId, lot.id, toLoc.id, op.to, qty);
        } else {
          need(STATUSES.includes(op.from), 'สถานะต้นทางไม่ถูกต้อง');
          const have = await (tx as any).stockBalance.findUnique({ where: { proId_lotId_locationId_status: { proId: op.proId, lotId: lot.id, locationId: fromLoc.id, status: op.from } } });
          need(have && n(have.qtyBase) >= qty - 0.0005, `${op.proId} ล็อต ${lotNo}: ยอดสถานะ ${op.from} ไม่พอ`);
          await tx.stockMovement.create({ data: { ...base, type, locationId: fromLoc.id, status: op.from, qtyBase: -qty } as any });
          await adjust(tx, op.proId, lot.id, fromLoc.id, op.from, -qty);
          if (op.op === 'move') {
            need(STATUSES.includes(op.to), 'สถานะปลายทางไม่ถูกต้อง');
            await tx.stockMovement.create({ data: { ...base, type, locationId: toLoc.id, status: op.to, qtyBase: qty } as any });
            await adjust(tx, op.proId, lot.id, toLoc.id, op.to, qty);
          }
        }
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, p.actor || 'system', 'STOCK', p.ref, 'สต๊อกของคืน', { ops: p.ops.length });
      return { ok: true };
    });
  }

  // ขายหน้าร้าน (service sales) → ตัดสต๊อกทีละล็อต
  // ล็อตที่ระบุมา (เลือกเอง/ยิง GS1) ก่อน → ที่เหลือตามโหมด fefo (หมดอายุก่อนออกก่อน, ค่าเริ่ม) | fifo (รับก่อนออกก่อน)
  // สต๊อกไม่พอไม่บล็อกการขาย (ขายไปแล้วหน้าร้าน) → ตัดเกินที่ล็อต UNKNOWN ให้ยอดติดลบ + log ให้คลังตามแก้
  private async saleCompleted(b: any) {
    const p = b.payload || {};
    need(p.ref && Array.isArray(p.lines) && p.lines.length > 0, 'sale.completed ไม่ครบ');
    const mode = ['fefo', 'fifo'].includes(p.pickMode) ? p.pickMode : 'fefo';
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      const wh = await tx.warehouse.findUnique({ where: { code: MAIN } });
      need(wh, 'ยังไม่มีคลังหลัก');
      const short: any[] = [];
      for (const l of p.lines) {
        let left = n(l.qtyBase);
        need(l.proId && left > 0, 'บรรทัดขายไม่ครบ');
        const avg = await tx.productAvgCost.findUnique({ where: { proId: l.proId } });
        const cost = avg ? n(avg.avgCost) : null;
        const bal: any[] = await (tx as any).stockBalance.findMany({ where: { proId: l.proId, status: 'sellable', qtyBase: { gt: 0 } } });
        const lots: any[] = bal.length ? await tx.lot.findMany({ where: { id: { in: bal.map((x) => x.lotId) } } }) : [];
        const lotOf = (id: string) => lots.find((x) => x.id === id);
        const far = new Date('9999-12-31').getTime();
        bal.sort((x, y) => {
          const a = lotOf(x.lotId), c = lotOf(y.lotId);
          const wanted = (lot: any) => (l.lotNo && lot?.lotNo === l.lotNo ? 0 : 1);
          if (wanted(a) !== wanted(c)) return wanted(a) - wanted(c);
          if (mode === 'fefo') return (a?.expDate?.getTime() ?? far) - (c?.expDate?.getTime() ?? far) || a.createdAt - c.createdAt;
          return a.createdAt - c.createdAt;
        });
        for (const x of bal) {
          if (left <= 0.0005) break;
          const take = Math.min(left, n(x.qtyBase));
          await tx.stockMovement.create({ data: { type: 'sale', proId: l.proId, lotId: x.lotId, locationId: x.locationId, status: 'sellable', qtyBase: -take, unitCost: cost, refType: 'POS', refNo: p.ref, by: p.actor || 'system' } as any });
          await adjust(tx, l.proId, x.lotId, x.locationId, 'sellable', -take);
          left = Math.round((left - take) * 1000) / 1000;
        }
        if (left > 0.0005) {
          const lot = await tx.lot.upsert({ where: { proId_lotNo_expDate: { proId: l.proId, lotNo: 'UNKNOWN', expDate: new Date('2099-12-31T00:00:00Z') } }, create: { proId: l.proId, lotNo: 'UNKNOWN', expDate: new Date('2099-12-31T00:00:00Z') }, update: {} });
          const loc = await this.location(tx, wh.id, 'UNASSIGNED');
          await tx.stockMovement.create({ data: { type: 'sale', proId: l.proId, lotId: lot.id, locationId: loc.id, status: 'sellable', qtyBase: -left, unitCost: cost, refType: 'POS', refNo: p.ref, by: p.actor || 'system' } as any });
          await adjust(tx, l.proId, lot.id, loc.id, 'sellable', -left);
          short.push({ proId: l.proId, qtyBase: left });
        }
        if (avg) await tx.productAvgCost.update({ where: { proId: l.proId }, data: { qtyBase: { decrement: n(l.qtyBase) } } });
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, p.actor || 'system', 'STOCK', p.ref, 'ตัดสต๊อกขายหน้าร้าน', { lines: p.lines.length, mode, ...(short.length ? { short } : {}) });
      return { ok: true, short };
    });
  }

  // บิลส่งของจาก core (ecommerce เปิดบิล → /bill/vender, แก้จำนวนตอนเบิก, ยกเลิก/ลบ) — SRC-0075 / VAL-0006: ตัดจริงตั้งแต่บิลเข้ามา ไม่ใช่การจอง
  // payload = สภาพบิลล่าสุดทั้งใบ {ref, channel, lines:[{proId, qtyBase}]} (ยกเลิก/ลบ = lines ว่าง)
  // เทียบกับยอดที่บิลนี้ตัดไปแล้ว (movement refType ECOM/ECOM_BACK) → ตัดเพิ่มเฉพาะส่วนต่าง (fefo, ไม่พอ = ล็อต UNKNOWN ติดลบ ไม่บล็อก)
  // หรือคืนเข้าล็อต/จุดวางที่บิลนี้ตัดไป (ตัดล่าสุดคืนก่อน) — ส่งซ้ำ/สลับลำดับได้ เพราะคิดจากสภาพสุดท้ายเสมอ
  private async orderSynced(b: any) {
    const p = b.payload || {};
    need(p.ref && Array.isArray(p.lines), 'order.synced ไม่ครบ');
    const want = new Map<string, number>();
    for (const l of p.lines) {
      need(l && l.proId && n(l.qtyBase) >= 0, 'บรรทัดบิลไม่ครบ');
      want.set(l.proId, Math.round((n(want.get(l.proId)) + n(l.qtyBase)) * 1000) / 1000);
    }
    const actor = p.actor || 'system';
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      // กันสองเหตุการณ์ของบิลเดียวกันคิดส่วนต่างพร้อมกัน (ตัดซ้ำ)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'order:' + p.ref}))`;
      const wh = await tx.warehouse.findUnique({ where: { code: MAIN } });
      need(wh, 'ยังไม่มีคลังหลัก');
      const moves = await tx.stockMovement.findMany({ where: { refNo: p.ref, refType: { in: ['ECOM', 'ECOM_BACK'] } }, orderBy: { id: 'asc' } });
      // ยอดที่บิลนี้ยังตัดค้างอยู่ ต่อ สินค้า และต่อ ล็อต×จุดวาง×สถานะ
      const slots = new Map<string, { m: any; qty: number }>();
      const have = new Map<string, number>();
      for (const m of moves) {
        const k = `${m.proId}|${m.lotId}|${m.locationId}|${m.status}`;
        const x = slots.get(k) || { m, qty: 0 };
        x.qty = Math.round((x.qty - n(m.qtyBase)) * 1000) / 1000;
        slots.set(k, x);
        have.set(m.proId, Math.round((n(have.get(m.proId)) - n(m.qtyBase)) * 1000) / 1000);
      }
      const products = new Set<string>([...want.keys(), ...have.keys()]);
      const short: any[] = [];
      let out = 0, back = 0;
      for (const proId of products) {
        const delta = Math.round((n(want.get(proId)) - n(have.get(proId))) * 1000) / 1000;
        if (Math.abs(delta) <= 0.0005) continue;
        const avg = await tx.productAvgCost.findUnique({ where: { proId } });
        if (delta > 0) {
          let left = delta;
          const cost = avg ? n(avg.avgCost) : null;
          const bal: any[] = await (tx as any).stockBalance.findMany({ where: { proId, status: 'sellable', qtyBase: { gt: 0 } } });
          const lots: any[] = bal.length ? await tx.lot.findMany({ where: { id: { in: bal.map((x) => x.lotId) } } }) : [];
          const lotOf = (id: string) => lots.find((x) => x.id === id);
          const far = new Date('9999-12-31').getTime();
          bal.sort((x, y) => (lotOf(x.lotId)?.expDate?.getTime() ?? far) - (lotOf(y.lotId)?.expDate?.getTime() ?? far) || x.createdAt - y.createdAt);
          for (const x of bal) {
            if (left <= 0.0005) break;
            const take = Math.min(left, n(x.qtyBase));
            await tx.stockMovement.create({ data: { type: 'sale', proId, lotId: x.lotId, locationId: x.locationId, status: 'sellable', qtyBase: -take, unitCost: cost, refType: 'ECOM', refNo: p.ref, by: actor } as any });
            await adjust(tx, proId, x.lotId, x.locationId, 'sellable', -take);
            left = Math.round((left - take) * 1000) / 1000;
          }
          if (left > 0.0005) {
            const lot = await tx.lot.upsert({ where: { proId_lotNo_expDate: { proId, lotNo: 'UNKNOWN', expDate: new Date('2099-12-31T00:00:00Z') } }, create: { proId, lotNo: 'UNKNOWN', expDate: new Date('2099-12-31T00:00:00Z') }, update: {} });
            const loc = await this.location(tx, wh.id, 'UNASSIGNED');
            await tx.stockMovement.create({ data: { type: 'sale', proId, lotId: lot.id, locationId: loc.id, status: 'sellable', qtyBase: -left, unitCost: cost, refType: 'ECOM', refNo: p.ref, by: actor } as any });
            await adjust(tx, proId, lot.id, loc.id, 'sellable', -left);
            short.push({ proId, qtyBase: left });
          }
          out++;
        } else {
          let left = -delta;
          const mine = Array.from(slots.values()).filter((x) => x.m.proId === proId && x.qty > 0.0005).reverse();
          for (const x of mine) {
            if (left <= 0.0005) break;
            const give = Math.min(left, x.qty);
            await tx.stockMovement.create({ data: { type: 'sale', proId, lotId: x.m.lotId, locationId: x.m.locationId, status: x.m.status, qtyBase: give, unitCost: x.m.unitCost, refType: 'ECOM_BACK', refNo: p.ref, by: actor } as any });
            await adjust(tx, proId, x.m.lotId, x.m.locationId, x.m.status, give);
            x.qty = Math.round((x.qty - give) * 1000) / 1000;
            left = Math.round((left - give) * 1000) / 1000;
          }
          back++;
        }
        if (avg) await tx.productAvgCost.update({ where: { proId }, data: { qtyBase: { decrement: delta } } });
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      if (out || back) await audit(tx, actor, 'STOCK', p.ref, 'ตัด/คืนสต๊อกตามบิลส่งของ', { channel: p.channel || 'ECOM', out, back, ...(short.length ? { short } : {}) });
      return { ok: true, out, back, short };
    });
  }

  // แก้ไขบิลหน้าร้าน (VAL-0025 R23-E1) — payload = สภาพบิลล่าสุดทั้งใบ {ref: เลขที่บิล, revision, actor, pickMode, lines:[{proId, qtyBase, lotNo?}]}
  // เทียบกับยอดที่บิลนี้ตัดไปแล้ว (POS − / POS_EDIT − / POS_EDIT_BACK +) → ตัดเพิ่มส่วนต่าง (ล็อตที่ระบุก่อน แล้ว fefo/fifo; ไม่พอ = ล็อต UNKNOWN ติดลบ ไม่บล็อก)
  // หรือคืนเข้าล็อต/จุดวางที่บิลตัดไป (ตัดล่าสุดคืนก่อน) · ส่งซ้ำได้ (processed_event) · ล็อกต่อบิล
  private async saleRevised(b: any) {
    const p = b.payload || {};
    need(p.ref && Array.isArray(p.lines), 'sale.revised ไม่ครบ');
    const mode = ['fefo', 'fifo'].includes(p.pickMode) ? p.pickMode : 'fefo';
    const want = new Map<string, number>(), lotWanted = new Map<string, string>();
    for (const l of p.lines) {
      need(l && l.proId && n(l.qtyBase) >= 0, 'บรรทัดบิลไม่ครบ');
      want.set(l.proId, Math.round((n(want.get(l.proId)) + n(l.qtyBase)) * 1000) / 1000);
      if (l.lotNo) lotWanted.set(l.proId, String(l.lotNo));
    }
    const actor = p.actor || 'system';
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'pos:' + p.ref}))`;
      const wh = await tx.warehouse.findUnique({ where: { code: MAIN } });
      need(wh, 'ยังไม่มีคลังหลัก');
      const moves = await tx.stockMovement.findMany({ where: { refNo: p.ref, refType: { in: POS_SOLD }, type: 'sale' }, orderBy: { id: 'asc' } });
      const slots = new Map<string, { m: any; qty: number }>();
      const have = new Map<string, number>();
      for (const m of moves) {
        const k = `${m.proId}|${m.lotId}|${m.locationId}|${m.status}`;
        const x = slots.get(k) || { m, qty: 0 };
        x.qty = Math.round((x.qty - n(m.qtyBase)) * 1000) / 1000;
        slots.set(k, x);
        have.set(m.proId, Math.round((n(have.get(m.proId)) - n(m.qtyBase)) * 1000) / 1000);
      }
      const short: any[] = [];
      let out = 0, back = 0;
      for (const proId of new Set<string>([...want.keys(), ...have.keys()])) {
        const delta = Math.round((n(want.get(proId)) - n(have.get(proId))) * 1000) / 1000;
        if (Math.abs(delta) <= 0.0005) continue;
        const avg = await tx.productAvgCost.findUnique({ where: { proId } });
        if (delta > 0) {
          let left = delta;
          const cost = avg ? n(avg.avgCost) : null;
          const bal: any[] = await (tx as any).stockBalance.findMany({ where: { proId, status: 'sellable', qtyBase: { gt: 0 } } });
          const lots: any[] = bal.length ? await tx.lot.findMany({ where: { id: { in: bal.map((x) => x.lotId) } } }) : [];
          const lotOf = (id: string) => lots.find((x) => x.id === id);
          const far = new Date('9999-12-31').getTime();
          const wanted = (lot: any) => (lotWanted.get(proId) && lot?.lotNo === lotWanted.get(proId) ? 0 : 1);
          bal.sort((x, y) => {
            const a = lotOf(x.lotId), c = lotOf(y.lotId);
            if (wanted(a) !== wanted(c)) return wanted(a) - wanted(c);
            if (mode === 'fefo') return (a?.expDate?.getTime() ?? far) - (c?.expDate?.getTime() ?? far) || a.createdAt - c.createdAt;
            return a.createdAt - c.createdAt;
          });
          for (const x of bal) {
            if (left <= 0.0005) break;
            const take = Math.min(left, n(x.qtyBase));
            await tx.stockMovement.create({ data: { type: 'sale', proId, lotId: x.lotId, locationId: x.locationId, status: 'sellable', qtyBase: -take, unitCost: cost, refType: 'POS_EDIT', refNo: p.ref, by: actor } as any });
            await adjust(tx, proId, x.lotId, x.locationId, 'sellable', -take);
            left = Math.round((left - take) * 1000) / 1000;
          }
          if (left > 0.0005) {
            const lot = await tx.lot.upsert({ where: { proId_lotNo_expDate: { proId, lotNo: 'UNKNOWN', expDate: new Date('2099-12-31T00:00:00Z') } }, create: { proId, lotNo: 'UNKNOWN', expDate: new Date('2099-12-31T00:00:00Z') }, update: {} });
            const loc = await this.location(tx, wh.id, 'UNASSIGNED');
            await tx.stockMovement.create({ data: { type: 'sale', proId, lotId: lot.id, locationId: loc.id, status: 'sellable', qtyBase: -left, unitCost: cost, refType: 'POS_EDIT', refNo: p.ref, by: actor } as any });
            await adjust(tx, proId, lot.id, loc.id, 'sellable', -left);
            short.push({ proId, qtyBase: left });
          }
          out++;
        } else {
          let left = -delta;
          for (const x of Array.from(slots.values()).filter((s) => s.m.proId === proId && s.qty > 0.0005).reverse()) {
            if (left <= 0.0005) break;
            const give = Math.min(left, x.qty);
            await tx.stockMovement.create({ data: { type: 'sale', proId, lotId: x.m.lotId, locationId: x.m.locationId, status: x.m.status, qtyBase: give, unitCost: x.m.unitCost, refType: 'POS_EDIT_BACK', refNo: p.ref, by: actor } as any });
            await adjust(tx, proId, x.m.lotId, x.m.locationId, x.m.status, give);
            x.qty = Math.round((x.qty - give) * 1000) / 1000;
            left = Math.round((left - give) * 1000) / 1000;
          }
          back++;
        }
        if (avg) await tx.productAvgCost.update({ where: { proId }, data: { qtyBase: { decrement: delta } } });
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, actor, 'STOCK', p.ref, 'ตัด/คืนสต๊อกตามการแก้ไขบิลหน้าร้าน', { revision: p.revision, out, back, ...(short.length ? { short } : {}) });
      return { ok: true, out, back, short };
    });
  }

  // ยกเลิกบิลหน้าร้าน → คืนเข้าล็อต/จุดวางเดิมทุกรายการที่ตัดไป
  private async saleVoided(b: any) {
    const p = b.payload || {};
    need(p.ref, 'sale.voided ไม่ครบ');
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      const moves = await tx.stockMovement.findMany({ where: { refType: { in: POS_SOLD }, refNo: p.ref, type: 'sale' } });
      for (const m of moves) {
        const q = -n(m.qtyBase);
        await tx.stockMovement.create({ data: { type: 'sale', proId: m.proId, lotId: m.lotId, locationId: m.locationId, status: m.status, qtyBase: q, unitCost: m.unitCost, refType: 'POS_VOID', refNo: p.voidRef || p.ref, by: p.actor || 'system' } as any });
        await adjust(tx, m.proId, m.lotId, m.locationId, m.status, q);
        const avg = await tx.productAvgCost.findUnique({ where: { proId: m.proId } });
        if (avg) await tx.productAvgCost.update({ where: { proId: m.proId }, data: { qtyBase: { increment: q } } });
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, p.actor || 'system', 'STOCK', p.ref, 'คืนสต๊อกบิลหน้าร้านที่ยกเลิก', { movements: moves.length, voidRef: p.voidRef });
      return { ok: true, reversed: moves.length };
    });
  }

  // รับคืนบางรายการจากบิลหน้าร้าน → คืนเข้าล็อต/จุดวางที่บิลนั้นตัดไป (หักส่วนที่ใบคืนก่อน ๆ คืนไปแล้ว)
  // restock = true → สถานะขายได้, false → พักตรวจ (hold) ที่ล็อต/จุดวางเดิม; ล็อตเดิมไม่พอ (เคยตัด UNKNOWN) → ลงล็อต UNKNOWN
  private async saleReturned(b: any) {
    const p = b.payload || {};
    need(p.ref && p.returnRef && Array.isArray(p.lines) && p.lines.length > 0, 'sale.returned ไม่ครบ');
    const prior: string[] = Array.isArray(p.priorReturnRefs) ? p.priorReturnRefs.map(String) : [];
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      const sold = await tx.stockMovement.findMany({ where: { refType: { in: POS_SOLD }, refNo: p.ref, type: 'sale' }, orderBy: { id: 'asc' } });
      const back = prior.length ? await tx.stockMovement.findMany({ where: { refType: 'POS_RETURN', refNo: { in: prior } } }) : [];
      const key = (m: any) => `${m.proId}|${m.lotId}|${m.locationId}`;
      // ยอดที่ยังคืนได้ต่อ ล็อต×จุดวาง = ที่ตัดไป − ที่คืนแล้ว
      const left = new Map<string, { m: any; qty: number }>();
      for (const m of sold) {
        const x = left.get(key(m)) || { m, qty: 0 };
        x.qty = Math.round((x.qty - n(m.qtyBase)) * 1000) / 1000;
        left.set(key(m), x);
      }
      for (const m of back) {
        const x = left.get(key(m));
        if (x) x.qty = Math.round((x.qty - n(m.qtyBase)) * 1000) / 1000;
      }
      let moved = 0;
      for (const l of p.lines) {
        let qty = n(l.qtyBase);
        need(l.proId && qty > 0, 'บรรทัดคืนไม่ครบ');
        const status = l.restock === false ? 'hold' : 'sellable';
        // คืนล็อตหมดอายุช้าก่อน (ตอนขายตัดล็อตใกล้หมดอายุก่อน)
        const slots = Array.from(left.values()).filter((x) => x.m.proId === l.proId && x.qty > 0.0005).reverse();
        for (const x of slots) {
          if (qty <= 0.0005) break;
          const take = Math.min(qty, x.qty);
          await tx.stockMovement.create({ data: { type: 'customer_return', proId: l.proId, lotId: x.m.lotId, locationId: x.m.locationId, status, qtyBase: take, unitCost: x.m.unitCost, refType: 'POS_RETURN', refNo: p.returnRef, by: p.actor || 'system' } as any });
          await adjust(tx, l.proId, x.m.lotId, x.m.locationId, status, take);
          x.qty = Math.round((x.qty - take) * 1000) / 1000;
          qty = Math.round((qty - take) * 1000) / 1000;
          moved++;
        }
        if (qty > 0.0005) {
          const wh = await tx.warehouse.findUnique({ where: { code: MAIN } });
          const lot = await tx.lot.upsert({ where: { proId_lotNo_expDate: { proId: l.proId, lotNo: 'UNKNOWN', expDate: new Date('2099-12-31T00:00:00Z') } }, create: { proId: l.proId, lotNo: 'UNKNOWN', expDate: new Date('2099-12-31T00:00:00Z') }, update: {} });
          const loc = await this.location(tx, wh!.id, 'UNASSIGNED');
          await tx.stockMovement.create({ data: { type: 'customer_return', proId: l.proId, lotId: lot.id, locationId: loc.id, status, qtyBase: qty, refType: 'POS_RETURN', refNo: p.returnRef, by: p.actor || 'system' } as any });
          await adjust(tx, l.proId, lot.id, loc.id, status, qty);
          moved++;
        }
        const avg = await tx.productAvgCost.findUnique({ where: { proId: l.proId } });
        if (avg) await tx.productAvgCost.update({ where: { proId: l.proId }, data: { qtyBase: { increment: n(l.qtyBase) } } });
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, p.actor || 'system', 'STOCK', p.returnRef, 'รับคืนสินค้าหน้าร้าน', { sale: p.ref, lines: p.lines.length, movements: moved, hold: p.lines.filter((l: any) => l.restock === false).length || undefined });
      return { ok: true, movements: moved };
    });
  }

  // ยกเลิกใบรับคืนหน้าร้าน → ตัดทุก movement ที่ใบคืนนั้นรับเข้ากลับออก (ล็อต/จุดวาง/สถานะเดิม, refType POS_RETURN_VOID)
  private async saleReturnVoided(b: any) {
    const p = b.payload || {};
    need(p.returnRef, 'sale.return_voided ไม่ครบ');
    return this.prisma.$transaction(async (tx) => {
      if (await tx.processedEvent.findUnique({ where: { eventId: b.eventId } })) return { ok: true, duplicate: true };
      const moves = await tx.stockMovement.findMany({ where: { refType: 'POS_RETURN', refNo: p.returnRef, type: 'customer_return' } });
      for (const m of moves) {
        const q = -n(m.qtyBase);
        await tx.stockMovement.create({ data: { type: 'customer_return', proId: m.proId, lotId: m.lotId, locationId: m.locationId, status: m.status, qtyBase: q, unitCost: m.unitCost, refType: 'POS_RETURN_VOID', refNo: p.returnRef, by: p.actor || 'system' } as any });
        await adjust(tx, m.proId, m.lotId, m.locationId, m.status, q);
        const avg = await tx.productAvgCost.findUnique({ where: { proId: m.proId } });
        if (avg) await tx.productAvgCost.update({ where: { proId: m.proId }, data: { qtyBase: { increment: q } } });
      }
      await tx.processedEvent.create({ data: { eventId: b.eventId, type: b.type } });
      await audit(tx, p.actor || 'system', 'STOCK', p.returnRef, 'ยกเลิกใบรับคืนหน้าร้าน', { sale: p.ref, movements: moves.length });
      return { ok: true, reversed: moves.length };
    });
  }

  // จุดวางที่ยังไม่มีในระบบ สร้างให้ (ผู้รับเลือกจากรายการ หรือพิมพ์ใหม่ได้)
  private async location(tx: Tx, warehouseId: string, code: string) {
    const c = String(code || 'UNASSIGNED').trim().toUpperCase();
    return (tx as any).location.upsert({ where: { warehouseId_code: { warehouseId, code: c } }, create: { warehouseId, code: c }, update: {} });
  }

  // ---------- จุดวาง ----------
  @Get('locations')
  locations() {
    return this.prisma.location.findMany({ where: { active: true }, orderBy: { code: 'asc' } });
  }

  @Can('location.manage')
  @Post('locations')
  async addLocation(@Body() b: any, @CurrentActor() a: Actor) {
    const wh = await this.prisma.warehouse.findUnique({ where: { code: MAIN } });
    const code = str(b.code, 'รหัสจุดวาง', 40).toUpperCase();
    return this.prisma.$transaction(async (tx) => {
      const loc = await tx.location.create({ data: { warehouseId: wh.id, code, zone: optStr(b.zone, 20), shelf: optStr(b.shelf, 20), slot: optStr(b.slot, 20) } });
      await audit(tx, a.username, 'LOCATION', code, 'เพิ่มจุดวาง');
      return loc;
    });
  }

  // ---------- สต๊อก ----------
  // ยอดตามล็อต/จุดวาง เรียงหมดอายุก่อน (เสนอล็อตที่ควรหยิบก่อน — Q-0179)
  @Get('stock/:proId')
  async stock(@Param('proId') proId: string) {
    const rows = await this.prisma.stockBalance.findMany({ where: { proId, qtyBase: { not: 0 } } });
    const lots = await this.prisma.lot.findMany({ where: { id: { in: rows.map((r) => r.lotId) } } });
    const locs = await this.prisma.location.findMany({ where: { id: { in: rows.map((r) => r.locationId) } } });
    const avg = await this.prisma.productAvgCost.findUnique({ where: { proId } });
    const method = (await this.prisma.productCostSetting.findUnique({ where: { proId } }))?.method || (await this.defaultMethod());
    const list = rows
      .map((r) => {
        const lot = lots.find((x) => x.id === r.lotId);
        return { lotNo: lot.lotNo, expDate: lot.expDate, location: locs.find((x) => x.id === r.locationId).code, status: r.status, qtyBase: n(r.qtyBase) };
      })
      .sort((x, y) => (x.expDate?.getTime() ?? Infinity) - (y.expDate?.getTime() ?? Infinity));
    return {
      proId,
      sellable: list.filter((r) => r.status === 'sellable').reduce((s, r) => s + r.qtyBase, 0),
      total: list.reduce((s, r) => s + r.qtyBase, 0),
      avgCost: avg ? n(avg.avgCost) : null,
      costMethod: method,
      lots: list,
    };
  }

  @Get('stock/:proId/movements')
  movements(@Param('proId') proId: string, @Query('limit') limit?: string) {
    return this.prisma.stockMovement.findMany({ where: { proId }, orderBy: { id: 'desc' }, take: Math.min(500, Number(limit) || 100) });
  }

  // ---------- วิธีคิดต้นทุน (ตัดสิน 2026-11-04: เลือกได้หลายแบบ) ----------
  @Can('cost.manage')
  @Put('cost-settings/:proId')
  async costSetting(@Param('proId') proId: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(METHODS.includes(b.method), 'method ต้องเป็น ' + METHODS.join(' / '));
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.productCostSetting.upsert({ where: { proId }, create: { proId, method: b.method, updatedBy: a.username }, update: { method: b.method, updatedBy: a.username } });
      await audit(tx, a.username, 'COST', proId, 'ตั้งวิธีคิดต้นทุน', { method: b.method });
      return s;
    });
  }

  private async defaultMethod(): Promise<string> {
    const s = await this.prisma.appSetting.findUnique({ where: { key: 'cost_method_default' } });
    return (s?.value as string) || 'moving_average';
  }

  // ---------- บาร์โค้ด (1 บาร์โค้ด = 1 สินค้า) ----------
  @Get('barcodes')
  barcodes(@Query('proId') proId?: string) {
    return this.prisma.barcode.findMany({ where: proId ? { proId } : {}, orderBy: { createdAt: 'desc' }, take: 500 });
  }

  @Get('barcodes/:code')
  async barcode(@Param('code') raw: string) {
    const code = normBarcode(raw);
    const b = await this.prisma.barcode.findUnique({ where: { code } });
    const m: any = await this.master('GET', `/barcodes/${encodeURIComponent(code)}`);
    if (m?.found) return { ...(b || {}), code: m.code, proId: m.proId, unitName: m.unitName, source: 'master', defaultLocationId: b?.proId === m.proId ? b.defaultLocationId : null };
    if (!b || m) throw new NotFoundException('ไม่รู้จักบาร์โค้ดนี้');
    return b;
  }

  // เพิ่มได้ทุกคน (SRC-0062) — บาร์โค้ดที่เป็นของสินค้าอื่นอยู่แล้วเพิ่มไม่ได้
  @Can('barcode.add')
  @Post('barcodes')
  async addBarcode(@Body() b: any, @CurrentActor() a: Actor) {
    const code = normBarcode(str(b.code, 'บาร์โค้ด', 60));
    const proId = str(b.proId, 'สินค้า', 100);
    const wh = await this.prisma.warehouse.findUnique({ where: { code: MAIN } });
    await this.master('POST', '/barcodes', { code, proId, unitName: str(b.unitName, 'หน่วย', 100), by: a.username });
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.barcode.findUnique({ where: { code } });
      if (old && old.proId !== proId && !this.config.peers.master) throw new ConflictException(`บาร์โค้ดนี้เป็นของสินค้า ${old.proId} อยู่แล้ว — ลบอันเดิมก่อน`);
      const loc = b.defaultLocationCode ? await this.location(tx, wh.id, b.defaultLocationCode) : null;
      const data = { proId, unitName: str(b.unitName, 'หน่วย', 100), warehouseId: wh.id, defaultLocationId: loc?.id || null };
      const row = old
        ? await tx.barcode.update({ where: { code }, data: { ...data, updatedBy: a.username } })
        : await tx.barcode.create({ data: { code, ...data, createdBy: a.username } });
      await audit(tx, a.username, 'BARCODE', code, old ? 'แก้บาร์โค้ด' : 'เพิ่มบาร์โค้ด', data);
      return row;
    });
  }

  @Can('barcode.edit')
  @Patch('barcodes/:code')
  async editBarcode(@Param('code') raw: string, @Body() b: any, @CurrentActor() a: Actor) {
    const code = normBarcode(raw);
    const wh = await this.prisma.warehouse.findUnique({ where: { code: MAIN } });
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.barcode.findUnique({ where: { code } });
      if (!old) throw new NotFoundException('ไม่รู้จักบาร์โค้ดนี้');
      need(b.proId === undefined || b.proId === old.proId, 'เปลี่ยนสินค้าของบาร์โค้ดไม่ได้ — ลบแล้วเพิ่มใหม่');
      const data: any = { updatedBy: a.username };
      if (b.unitName !== undefined) data.unitName = str(b.unitName, 'หน่วย', 100);
      if (b.defaultLocationCode !== undefined) data.defaultLocationId = b.defaultLocationCode ? (await this.location(tx, wh.id, b.defaultLocationCode)).id : null;
      const row = await tx.barcode.update({ where: { code }, data });
      await audit(tx, a.username, 'BARCODE', code, 'แก้บาร์โค้ด', data);
      return row;
    });
  }

  // ย้ายบาร์โค้ดที่เคยเพิ่มในคลังไปข้อมูลหลัก (ครั้งเดียวตอนเปิดใช้ — รันซ้ำได้) · ผิดรายตัว = รายงาน ไม่หยุด
  @Can('barcode.delete')
  @Post('barcodes/push-master')
  async pushMaster(@CurrentActor() a: Actor) {
    need(this.config.peers.master, 'ยังไม่ได้ตั้ง master ใน PEER_URLS');
    const rows = await this.prisma.barcode.findMany({ orderBy: { createdAt: 'asc' } });
    let ok = 0, existed = 0;
    const errors: { code: string; proId: string; error: string }[] = [];
    for (const r of rows) {
      try {
        const res: any = await this.master('POST', '/barcodes', { code: r.code, proId: r.proId, unitName: r.unitName, by: r.createdBy || a.username });
        res?.existed ? existed++ : ok++;
      } catch (e) {
        errors.push({ code: r.code, proId: r.proId, error: (e as Error).message });
      }
    }
    await this.prisma.$transaction((tx) => audit(tx, a.username, 'BARCODE', '-', 'ย้ายบาร์โค้ดคลังไปข้อมูลหลัก', { total: rows.length, ok, existed, errors: errors.length }));
    return { total: rows.length, added: ok, existed, errors };
  }

  // ลบได้เฉพาะบทบาท barcode_delete (ค่าเริ่ม สุ/พี่แจ็ค — SRC-0062) พร้อมเหตุผล
  @Can('barcode.delete')
  @Delete('barcodes/:code')
  async deleteBarcode(@Param('code') raw: string, @Body() b: any, @CurrentActor() a: Actor) {
    const code = normBarcode(raw);
    const reason = str(b?.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.barcode.findUnique({ where: { code } });
      const m: any = await this.master('POST', '/barcodes/deactivate', { code, reason, by: a.username });
      if (!old && !m?.closed) throw new NotFoundException('ไม่รู้จักบาร์โค้ดนี้');
      if (old) await tx.barcode.delete({ where: { code } });
      await audit(tx, a.username, 'BARCODE', code, 'ลบบาร์โค้ด', { proId: old?.proId ?? null, reason, master: m?.closed ?? null });
      return { ok: true };
    });
  }
}

async function addBalance(tx: Tx, proId: string, lotId: string, locationId: string, qty: number) {
  await (tx as any).stockBalance.upsert({
    where: { proId_lotId_locationId_status: { proId, lotId, locationId, status: 'sellable' } },
    create: { proId, lotId, locationId, status: 'sellable', qtyBase: qty },
    update: { qtyBase: { increment: qty } },
  });
}

async function adjust(tx: Tx, proId: string, lotId: string, locationId: string, status: string, qty: number) {
  await (tx as any).stockBalance.upsert({
    where: { proId_lotId_locationId_status: { proId, lotId, locationId, status } },
    create: { proId, lotId, locationId, status, qtyBase: qty },
    update: { qtyBase: { increment: qty } },
  });
}
