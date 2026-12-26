// ค่าเชียร์ (คอมมิชชั่นคนขาย): ตั้งอัตรา + รายงานรายเดือนต่อคนเปิดบิล — กฎที่ src/commission.ts
// อัตราคิดตามวันชำระของบิล (เวลาไทย) · ใบรับคืนหักในวันที่ออกใบคืน ด้วยอัตรา ณ วันขายเดิม · บิลยกเลิก/ใบคืนที่ยกเลิก ไม่นับ
import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '../generated/prisma';
import { audit } from './common/audit';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { addShares, checkRate, emptyTotals, lineShares, overlaps, RateRow, Share, Totals } from './commission';
import { r2 } from './rules';
import { isUuid, MasterClient } from './support';

const TZ = 'Asia/Bangkok';
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const d10 = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const ymd = (v: unknown, field: string) => {
  need(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v), `${field} ต้องเป็น YYYY-MM-DD`);
  return v as string;
};
const monthRange = (m: string) => ({ from: `${m}-01`, to: new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10) });
const sumTotals = (rows: Totals[]): Totals => rows.reduce((t, r) => ({ shop: r2(t.shop + r.shop), repSeller: r2(t.repSeller + r.repSeller), repShop: r2(t.repShop + r.repShop), returnSeller: r2(t.returnSeller + r.returnSeller), net: r2(t.net + r.net) }), emptyTotals());
const toRow = (r: any): RateRow => ({ id: r.id, productId: r.productId, unitName: r.unitName, factor: Number(r.factor), amount: Number(r.amount), kind: r.kind, supplierId: r.supplierId, sellerPct: Number(r.sellerPct), startDate: d10(r.startDate)!, endDate: d10(r.endDate) });
const stateOf = (r: RateRow, day = today()) => (r.startDate > day ? 'future' : r.endDate && r.endDate < day ? 'ended' : 'active');
const out = (r: any) => {
  const row = toRow(r);
  return { ...r, factor: row.factor, amount: row.amount, sellerPct: row.sellerPct, startDate: row.startDate, endDate: row.endDate, state: stateOf(row) };
};

@Controller()
export class CommissionController {
  constructor(private prisma: PrismaService, private master: MasterClient) {}

  // GET /commission-rates?q=&productId=&state=active|future|ended|all&kind=shop|rep&source=membersoft|manual
  @Get('commission-rates')
  @Can('pos.sell')
  async list(@Query() q: any) {
    const where: Prisma.CommissionRateWhereInput = {};
    if (isUuid(q.productId)) where.productId = q.productId;
    if (q.kind === 'shop' || q.kind === 'rep') where.kind = q.kind;
    if (q.source === 'membersoft') where.source = 'membersoft';
    if (q.source === 'manual') where.source = null;
    const text = String(q.q || '').trim();
    if (text) where.OR = [{ productCode: { contains: text, mode: 'insensitive' } }, { productName: { contains: text, mode: 'insensitive' } }, { supplierName: { contains: text, mode: 'insensitive' } }];
    const rows = (await this.prisma.commissionRate.findMany({ where, orderBy: [{ productName: 'asc' }, { startDate: 'desc' }], take: 2000 })).map(out);
    const state = String(q.state || 'current');
    // current = ใช้อยู่ + ตั้งล่วงหน้า (ค่าเริ่ม)
    return rows.filter((r) => (state === 'all' ? true : state === 'current' ? r.state !== 'ended' : r.state === state));
  }

  // POST /commission-rates {productId, unitId, amount, kind?, supplierId?, supplierName?, sellerPct?, startDate?, endDate?, note?}
  @Post('commission-rates')
  @Can('commission.manage')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    const base = await this.fromMaster(b);
    const input = { ...base, amount: Number(b.amount), kind: b.kind ?? 'shop', supplierId: b.kind === 'rep' ? b.supplierId : null, sellerPct: b.kind === 'rep' ? Number(b.sellerPct ?? 100) : 100, startDate: b.startDate || today(), endDate: b.endDate || null };
    const err = checkRate(input);
    need(!err, err!);
    need(input.startDate >= today(), 'วันเริ่มย้อนหลังไม่ได้ (ยอดเดือนที่ผ่านมาจะเปลี่ยน)');
    need(!input.supplierId || isUuid(input.supplierId), 'บริษัทไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      await this.assertNoOverlap(tx, input);
      const row = await tx.commissionRate.create({
        data: {
          productId: input.productId, productCode: base.productCode, productName: base.productName, unitName: input.unitName, factor: input.factor, amount: input.amount,
          kind: input.kind, supplierId: input.supplierId, supplierName: input.kind === 'rep' ? String(b.supplierName || '').slice(0, 250) || null : null, sellerPct: input.sellerPct,
          startDate: new Date(input.startDate), endDate: input.endDate ? new Date(input.endDate) : null, note: b.note ? String(b.note).slice(0, 300) : null, createdBy: a.username,
        },
      });
      await audit(tx, a.username, 'COMMISSION_RATE', row.id, 'ตั้งค่าเชียร์', { product: base.productCode, unit: input.unitName, amount: input.amount, kind: input.kind, sellerPct: input.sellerPct, startDate: input.startDate, endDate: input.endDate });
      return out(row);
    });
  }

  // PUT /commission-rates/:id — ยังไม่เริ่ม: แก้ได้ทุกช่อง · เริ่มแล้ว: แก้ได้แค่ endDate / note (ฐานข้อมูลบังคับซ้ำ)
  @Put('commission-rates/:id')
  @Can('commission.manage')
  async update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'ไม่พบอัตรา');
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.commissionRate.findUnique({ where: { id } });
      need(old, 'ไม่พบอัตรา');
      const prev = toRow(old);
      const started = prev.startDate <= today();
      let data: Prisma.CommissionRateUpdateInput;
      const endDate = b.endDate === undefined ? prev.endDate : b.endDate || null;
      if (endDate) ymd(endDate, 'endDate');
      if (started) {
        need(b.amount === undefined || Number(b.amount) === prev.amount, 'อัตราที่เริ่มมีผลแล้วแก้ยอดไม่ได้ — ปิดอัตรานี้แล้วตั้งใหม่');
        need(!endDate || endDate >= prev.startDate, 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
        need(!endDate || endDate >= new Date(Date.parse(today()) - 864e5).toISOString().slice(0, 10), 'วันสิ้นสุดย้อนหลังได้ไม่เกินเมื่อวาน');
        data = { endDate: endDate ? new Date(endDate) : null, note: b.note === undefined ? old.note : b.note ? String(b.note).slice(0, 300) : null };
        if (endDate !== prev.endDate) await this.assertNoOverlap(tx, { ...prev, endDate }, id);
      } else {
        const base = b.unitId || b.productId ? await this.fromMaster({ productId: b.productId ?? prev.productId, unitId: b.unitId }) : { productId: prev.productId, productCode: old.productCode, productName: old.productName, unitName: prev.unitName, factor: prev.factor };
        const kind = b.kind ?? prev.kind;
        const input = { ...base, amount: b.amount === undefined ? prev.amount : Number(b.amount), kind, supplierId: kind === 'rep' ? (b.supplierId ?? prev.supplierId) : null, sellerPct: kind === 'rep' ? Number(b.sellerPct ?? prev.sellerPct) : 100, startDate: b.startDate ?? prev.startDate, endDate };
        const err = checkRate(input);
        need(!err, err!);
        need(input.startDate >= today(), 'วันเริ่มย้อนหลังไม่ได้');
        await this.assertNoOverlap(tx, input, id);
        data = {
          productId: input.productId, productCode: base.productCode, productName: base.productName, unitName: input.unitName, factor: input.factor, amount: input.amount, kind, supplierId: input.supplierId,
          supplierName: kind === 'rep' ? String(b.supplierName ?? old.supplierName ?? '').slice(0, 250) || null : null, sellerPct: input.sellerPct, startDate: new Date(input.startDate), endDate: endDate ? new Date(endDate) : null,
          note: b.note === undefined ? old.note : b.note ? String(b.note).slice(0, 300) : null,
        };
      }
      const row = await tx.commissionRate.update({ where: { id }, data: { ...data, updatedBy: a.username, updatedAt: new Date() } });
      const after = toRow(row);
      const changes = (['amount', 'unitName', 'factor', 'kind', 'supplierId', 'sellerPct', 'startDate', 'endDate'] as const).filter((k) => (prev as any)[k] !== (after as any)[k]).map((k) => ({ field: k, from: (prev as any)[k], to: (after as any)[k] }));
      if (old.note !== row.note) changes.push({ field: 'note' as any, from: old.note, to: row.note });
      await audit(tx, a.username, 'COMMISSION_RATE', id, started ? 'ปิด/แก้วันสิ้นสุดค่าเชียร์' : 'แก้ค่าเชียร์ (ยังไม่เริ่ม)', { product: old.productCode, changes });
      return out(row);
    });
  }

  // GET /commissions/report?from=&to=&seller=&docKind=pos|delivery — ไม่มี commission.report = เห็นของตัวเองเท่านั้น
  @Get('commissions/report')
  @Can('pos.sell')
  async report(@Query() q: any, @CurrentActor() a: Actor) {
    const { from, to, seller, docKind, month } = this.range(q, a);
    const ownOnly = !can(a, 'commission.report');
    const live = await this.compute(from, to, seller, docKind);
    const lk = month ? await this.lockOf(month) : null;
    if (lk?.action === 'lock') {
      // เดือนที่ล็อก (จ่ายแล้ว) = ยอด ณ ตอนล็อก ทุกชนิดเอกสาร — ยอดคิดใหม่ (live) ส่งไปเทียบเท่านั้น
      const snap = lk.snapshot as any;
      const liveAll = docKind ? await this.compute(from, to, seller, null) : live;
      const pick = (rows: any[]) => (seller ? rows.filter((r) => r.seller === seller) : rows);
      const rows = pick(snap.sellers || []);
      const totals = sumTotals(rows);
      return {
        from, to, seller, docKind: null, sellers: rows, products: pick(snap.products || []), totals, ratesCount: live.ratesCount, ownOnly,
        lock: { month, by: lk.byUser, at: lk.at, note: lk.note, net: totals.net, liveNet: liveAll.totals.net, changed: r2(liveAll.totals.net - totals.net) !== 0 },
      };
    }
    return { from, to, seller, docKind, ...live, ownOnly, lock: null };
  }

  private async compute(from: string, to: string, seller: string | null, docKind: string | null) {
    const { sold, returned, rates } = await this.load(from, to, seller, docKind);
    const sellers = new Map<string, { seller: string; bills: Set<string>; totals: Totals }>();
    const products = new Map<string, any>();
    const bump = (who: string, l: any, shares: Share[], isReturn: boolean) => {
      if (!shares.length) return;
      const s = sellers.get(who) || { seller: who, bills: new Set<string>(), totals: emptyTotals() };
      if (!isReturn) s.bills.add(l.sale_id);
      addShares(s.totals, shares, isReturn);
      sellers.set(who, s);
      const key = `${who}|${l.product_id}`;
      const p = products.get(key) || { seller: who, productId: l.product_id, productCode: l.product_code, name: l.name, unitName: shares[0].unitName, qtySold: 0, qtyReturned: 0, ...emptyTotals() };
      // จำนวนในหน่วยของอัตรา (ใช้อัตราร้านเป็นหลัก ไม่มี = อัตราผู้แทนตัวแรก) — ใบคืน qtyInRateUnit ติดลบ
      const ref = shares.find((x) => x.kind === 'shop') || shares[0];
      if (isReturn) p.qtyReturned = Math.round((p.qtyReturned - ref.qtyInRateUnit) * 1000) / 1000;
      else p.qtySold = Math.round((p.qtySold + ref.qtyInRateUnit) * 1000) / 1000;
      addShares(p, shares, isReturn);
      products.set(key, p);
    };
    for (const l of sold) bump(l.seller, l, lineShares(rates, { productId: l.product_id, factor: Number(l.factor_to_base), qtyBase: Number(l.qty_base), day: l.day }), false);
    for (const l of returned) bump(l.seller, l, lineShares(rates, { productId: l.product_id, factor: Number(l.factor_to_base), qtyBase: Number(l.qty_base), day: l.sale_day }, -1), true);
    const rows = [...sellers.values()].map((s) => ({ seller: s.seller, bills: s.bills.size, ...s.totals })).sort((x, y) => y.net - x.net || x.seller.localeCompare(y.seller));
    return { sellers: rows, products: [...products.values()].sort((x, y) => x.seller.localeCompare(y.seller) || y.net - x.net), totals: sumTotals(rows), ratesCount: rates.length };
  }

  // GET /commissions/periods?year=YYYY — สถานะล็อกรายเดือน (commission.report)
  @Get('commissions/periods')
  @Can('commission.report')
  async periods(@Query() q: any) {
    const year = /^\d{4}$/.test(String(q.year || '')) ? String(q.year) : today().slice(0, 4);
    const rows = await this.prisma.commissionLock.findMany({ where: { month: { startsWith: `${year}-` } }, orderBy: { at: 'asc' }, select: { id: true, month: true, action: true, net: true, note: true, byUser: true, at: true } });
    const cur = today().slice(0, 7);
    return {
      year,
      months: Array.from({ length: 12 }, (_, i) => {
        const month = `${year}-${String(i + 1).padStart(2, '0')}`;
        const hist = rows.filter((r) => r.month === month);
        const last = hist[hist.length - 1];
        return {
          month, locked: last?.action === 'lock', canLock: month < cur && last?.action !== 'lock',
          by: last?.byUser ?? null, at: last?.at ?? null, note: last?.note ?? null, net: last?.action === 'lock' ? Number(last.net) : null,
          history: hist.map((h) => ({ action: h.action, by: h.byUser, at: h.at, note: h.note, net: h.net === null ? null : Number(h.net) })).reverse(),
        };
      }),
    };
  }

  // POST /commissions/periods/:month/lock {note?} — ล็อกได้เฉพาะเดือนที่จบแล้ว · เก็บรายงานทั้งเดือน ณ ตอนนี้
  @Post('commissions/periods/:month/lock')
  @Can('commission.manage')
  async lock(@Param('month') month: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(month), 'เดือนต้องเป็น YYYY-MM');
    need(month < today().slice(0, 7), 'ล็อกได้เฉพาะเดือนที่จบแล้ว');
    const { from, to } = monthRange(month);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'commission-lock:' + month}))`;
      const last = await tx.commissionLock.findFirst({ where: { month }, orderBy: { at: 'desc' } });
      need(last?.action !== 'lock', 'เดือนนี้ล็อกอยู่แล้ว');
      const snap = await this.compute(from, to, null, null);
      const note = b?.note ? String(b.note).trim().slice(0, 300) || null : null;
      const row = await tx.commissionLock.create({ data: { month, action: 'lock', snapshot: { sellers: snap.sellers, products: snap.products, totals: snap.totals } as any, net: snap.totals.net, note, byUser: a.username } });
      await audit(tx, a.username, 'COMMISSION_LOCK', month, 'ล็อกยอดค่าเชียร์ (จ่ายแล้ว)', { net: snap.totals.net, sellers: snap.sellers.length, note });
      return { month, locked: true, by: row.byUser, at: row.at, net: snap.totals.net, sellers: snap.sellers.length };
    });
  }

  // POST /commissions/periods/:month/unlock {reason} — ปลดล็อก (ต้องมีเหตุผล) · ประวัติเดิมยังอยู่
  @Post('commissions/periods/:month/unlock')
  @Can('commission.manage')
  async unlock(@Param('month') month: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(month), 'เดือนต้องเป็น YYYY-MM');
    const reason = String(b?.reason || '').trim().slice(0, 300);
    need(reason, 'ใส่เหตุผลที่ปลดล็อก');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'commission-lock:' + month}))`;
      const last = await tx.commissionLock.findFirst({ where: { month }, orderBy: { at: 'desc' } });
      need(last?.action === 'lock', 'เดือนนี้ยังไม่ได้ล็อก');
      const row = await tx.commissionLock.create({ data: { month, action: 'unlock', note: reason, byUser: a.username } });
      await audit(tx, a.username, 'COMMISSION_LOCK', month, 'ปลดล็อกยอดค่าเชียร์', { reason, lockedNet: Number(last!.net), lockedBy: last!.byUser });
      return { month, locked: false, by: row.byUser, at: row.at };
    });
  }

  private lockOf(month: string) {
    return this.prisma.commissionLock.findFirst({ where: { month }, orderBy: { at: 'desc' } });
  }

  // GET /commissions/lines?from=&to=&seller=&docKind= — รายบรรทัดของคนเดียว (ขาย + หักคืน)
  @Get('commissions/lines')
  @Can('pos.sell')
  async lines(@Query() q: any, @CurrentActor() a: Actor) {
    const { from, to, seller, docKind } = this.range(q, a);
    need(seller, 'เลือกพนักงาน');
    const { sold, returned, rates } = await this.load(from, to, seller, docKind);
    const shape = (l: any, shares: Share[], isReturn: boolean) => ({
      kind: isReturn ? 'return' : 'sale', day: isReturn ? l.ret_day : l.day, docNo: l.doc_no, returnNo: l.ret_no ?? null, saleId: l.sale_id, productCode: l.product_code, name: l.name,
      unitName: l.unit_name, qty: Number(l.qty), shop: r2(shares.filter((s) => s.kind === 'shop').reduce((t, s) => t + s.seller, 0)), repSeller: r2(shares.filter((s) => s.kind === 'rep').reduce((t, s) => t + s.seller, 0)),
      net: r2(shares.reduce((t, s) => t + s.seller, 0)),
    });
    const rows = [
      ...sold.map((l) => shape(l, lineShares(rates, { productId: l.product_id, factor: Number(l.factor_to_base), qtyBase: Number(l.qty_base), day: l.day }), false)),
      ...returned.map((l) => shape(l, lineShares(rates, { productId: l.product_id, factor: Number(l.factor_to_base), qtyBase: Number(l.qty_base), day: l.sale_day }, -1), true)),
    ].filter((r) => r.net !== 0 || r.shop !== 0 || r.repSeller !== 0);
    const lk = q.month && /^\d{4}-\d{2}$/.test(q.month) ? await this.lockOf(String(q.month)) : null;
    return { from, to, seller, locked: lk?.action === 'lock', rows: rows.sort((x, y) => x.day.localeCompare(y.day) || String(x.docNo).localeCompare(String(y.docNo))).slice(0, 5000), total: rows.length };
  }

  private range(q: any, a: Actor) {
    const t = today();
    const month = q.month && /^\d{4}-\d{2}$/.test(q.month) ? String(q.month) : null;
    const from = month ? `${month}-01` : q.from ? ymd(q.from, 'from') : `${t.slice(0, 7)}-01`;
    const to = month ? monthRange(month).to : q.to ? ymd(q.to, 'to') : t;
    need(from <= to, 'วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด');
    need(Date.parse(to) - Date.parse(from) <= 400 * 864e5, 'ช่วงวันที่ยาวสุด 400 วัน');
    const seller = can(a, 'commission.report') ? (q.seller ? String(q.seller).slice(0, 100) : null) : a.username;
    const docKind = q.docKind === 'pos' || q.docKind === 'delivery' ? q.docKind : null;
    return { from, to, seller, docKind, month };
  }

  private async load(from: string, to: string, seller: string | null, docKind: string | null) {
    const rates = (await this.prisma.commissionRate.findMany()).map(toRow);
    if (!rates.length) return { sold: [] as any[], returned: [] as any[], rates };
    const productIds = [...new Set(rates.map((r) => r.productId))];
    const bySeller = seller ? Prisma.sql`AND s.seller = ${seller}` : Prisma.empty;
    const byKind = docKind ? Prisma.sql`AND s.doc_kind = ${docKind}` : Prisma.empty;
    const [sold, returned] = await Promise.all([
      this.prisma.$queryRaw<any[]>`
        SELECT s.id::text AS sale_id, s.doc_no, s.seller, to_char(s.paid_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS day,
               l.product_id::text AS product_id, l.product_code, l.name, l.unit_name, l.factor_to_base, l.qty, l.qty_base
        FROM sale_line l JOIN sale s ON s.id = l.sale_id
        WHERE s.status = 'paid' AND l.line_type = 'normal' AND l.product_id = ANY(${productIds}::uuid[])
          AND (s.paid_at AT TIME ZONE ${TZ})::date BETWEEN ${from}::date AND ${to}::date ${bySeller} ${byKind}
        ORDER BY s.paid_at, l.idx LIMIT 200000`,
      this.prisma.$queryRaw<any[]>`
        SELECT s.id::text AS sale_id, s.doc_no, r.doc_no AS ret_no, s.seller, to_char(s.paid_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS sale_day,
               to_char(r.created_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS ret_day,
               rl.product_id::text AS product_id, rl.product_code, rl.name, rl.unit_name, sl.factor_to_base, rl.qty, rl.qty_base
        FROM sale_return_line rl JOIN sale_return r ON r.id = rl.return_id JOIN sale s ON s.id = r.sale_id JOIN sale_line sl ON sl.id = rl.sale_line_id
        WHERE sl.line_type = 'normal' AND rl.product_id = ANY(${productIds}::uuid[]) AND NOT EXISTS (SELECT 1 FROM sale_return_void v WHERE v.return_id = r.id)
          AND (r.created_at AT TIME ZONE ${TZ})::date BETWEEN ${from}::date AND ${to}::date ${bySeller} ${byKind}
        ORDER BY r.created_at LIMIT 200000`,
    ]);
    return { sold, returned, rates };
  }

  // ชื่อ/รหัส/หน่วย/ตัวคูณ จากข้อมูลหลัก (ไม่เชื่อค่าที่หน้าเว็บส่งมา)
  private async fromMaster(b: any) {
    need(isUuid(b?.productId), 'เลือกสินค้า');
    need(isUuid(b?.unitId), 'เลือกหน่วย');
    const rows: any[] = await this.master.products([b.productId]);
    const p = Array.isArray(rows) ? rows.find((x) => x.id === b.productId) : null;
    need(p, 'ไม่พบสินค้าในข้อมูลหลัก');
    const u = (p.units || []).find((x: any) => x.id === b.unitId);
    need(u, 'ไม่พบหน่วยนี้ของสินค้า');
    return { productId: p.id as string, productCode: String(p.code), productName: String(p.nameTh || p.name || p.code).slice(0, 250), unitName: String(u.name).slice(0, 60), factor: Number(u.factorToBase) };
  }

  private async assertNoOverlap(tx: Prisma.TransactionClient, r: Pick<RateRow, 'productId' | 'factor' | 'kind' | 'supplierId' | 'startDate' | 'endDate'>, selfId?: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'commission:' + r.productId}))`;
    const same = (await tx.commissionRate.findMany({ where: { productId: r.productId, ...(selfId ? { id: { not: selfId } } : {}) } })).map(toRow);
    const hit = same.find((x) => overlaps(r, x));
    need(!hit, hit ? `ช่วงวันชนกับอัตราเดิม (${hit.unitName} ${hit.amount} บาท ${hit.startDate} – ${hit.endDate || 'ไม่มีวันหมด'}) — ปิดอัตราเดิมก่อน` : '');
  }
}
