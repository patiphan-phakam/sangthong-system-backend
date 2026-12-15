// สินค้าถึงจุดสั่งซื้อ (spec 3.1–3.7, 4.1, 7.2)
// ยอดขาย: สำเนาจาก core (GET /api/report/sales-monthly) · สต๊อก: inventory (internal) · ค้างรับ: PO ของ purchasing เอง
import { Body, Controller, Get, Injectable, Logger, OnModuleDestroy, OnModuleInit, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { applyDeals } from './deals';
import { Catalog, serviceToken } from './catalog';
import { lastMonths, reorderCalc } from './reorder-calc';
import { followUpsOf } from './po-thread';
import { parseOrderReason } from './pos.controller';
import { OPEN } from './rules';
import { loadSettings, reorderConfig } from './settings.controller';


function groupBy<T extends { proId: string }>(rows: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) (m.get(r.proId) || m.set(r.proId, []).get(r.proId)!).push(r);
  return m;
}

// คอลัมน์ที่เรียงได้ในหน้าจุดสั่งซื้อ (null = ไม่มีข้อมูล)
const SORTS: Record<string, (r: any) => number | string | null> = {
  name: (r) => r.name || r.proId,
  stock: (r) => r.sellable,
  level: (r) => (r.sellable <= 0 ? 0 : r.stockPct),
  daysLeft: (r) => r.daysLeft,
  avgMonthly: (r) => r.avgMonthly,
  lastQty: (r) => r.lastBuy?.qtyBase ?? null,
  lastAt: (r) => { const at = r.lastBuy?.at || r.lastPrice?.at; return at ? new Date(at).getTime() : null; },
  suggested: (r) => r.suggestedUnits * (r.purchaseUnit?.num || 1),
};

@Injectable()
export class SalesSync implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private log = new Logger('SalesSync');
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  onModuleInit() {
    if (process.env.SALES_SYNC_DISABLED === 'true' || !this.config.peers.core) return;
    setTimeout(() => this.run().catch((e) => this.log.warn(e.message)), 10_000);
    this.timer = setInterval(() => this.run().catch((e) => this.log.warn(e.message)), 6 * 3600_000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ดึง 25 เดือนเต็มล่าสุด (12 เดือน + ปีก่อน สำหรับแนวโน้ม) แล้วแทนที่สำเนาเดิมของช่วงนั้น
  private running = false;

  // กันซิงก์ซ้อน (รีสตาร์ต/กดปุ่มซ้ำตอนรอบก่อนยังไม่จบ ทำให้คิวรีหนักค้างซ้อนกันใน DB ของ core) + มีเวลาสูงสุด + log ตอนเริ่ม/จบ
  async run(): Promise<{ rows: number; from: string; to: string }> {
    need(!this.running, 'กำลังดึงยอดขายอยู่ — รอให้รอบก่อนจบก่อน (ดู log SalesSync)');
    this.running = true;
    const t0 = Date.now();
    try {
      return await this.runOnce();
    } finally {
      this.running = false;
      this.log.log(`ซิงก์ยอดขายใช้เวลา ${Math.round((Date.now() - t0) / 1000)} วินาที`);
    }
  }

  private async runOnce(): Promise<{ rows: number; from: string; to: string }> {
    const base = this.config.peers.core;
    need(base, 'ยังไม่ได้ตั้ง PEER_URLS ของ core');
    const months = lastMonths(25);
    const from = months[0], to = months[months.length - 1];
    this.log.log(`เริ่มดึงยอดขายจาก core ${from}–${to}`);
    const res = await fetch(`${base}/api/report/sales-monthly?from=${from}&to=${to}`, {
      headers: { authorization: `Bearer ${serviceToken(this.config.jwtSecret)}` },
      signal: AbortSignal.timeout(20 * 60_000),
    });
    if (!res.ok) throw new Error(`core sales-monthly HTTP ${res.status}`);
    // core ตัดช่วงด้วยเวลา UTC แต่จัดเดือนตามเวลาไทย บิลเที่ยงคืน–07:00 ของวันที่ 1 จึงหลุดมาเป็นเดือนถัดไป (ไม่ครบเดือน) — เก็บเฉพาะเดือนที่ขอ
    const all: { proId: string; month: string; qtyBase: number; amount: number }[] = await res.json();
    const rows = all.filter((r) => r.month >= from && r.month <= to);
    await this.prisma.$transaction(async (tx) => {
      // SQL ตรง — deleteMany ของ Prisma กับคีย์คู่ลบทีละคีย์ (ข้อมูลจริง ~100,000 แถวใช้หลายนาทีจนหมดเวลา)
      await tx.$executeRaw`DELETE FROM sales_monthly WHERE month >= ${from}`;
      for (let i = 0; i < rows.length; i += 20_000) {
        const part = rows.slice(i, i + 20_000);
        await tx.$executeRaw`
          INSERT INTO sales_monthly (pro_id, month, qty_base, amount)
          SELECT * FROM unnest(${part.map((r) => r.proId)}::text[], ${part.map((r) => r.month)}::text[], ${part.map((r) => String(r.qtyBase))}::text[]::numeric[], ${part.map((r) => String(r.amount))}::text[]::numeric[])`;
      }
    }, { timeout: 120_000 });
    this.log.log(`ยอดขาย ${rows.length} แถว (${from}–${to})`);
    return { rows: rows.length, from, to };
  }
}

@Controller('reorder')
export class ReorderController {
  constructor(private prisma: PrismaService, private config: ServiceConfig, private sync: SalesSync, private catalog: Catalog) {}

  @Can('reorder.sync_sales')
  @Post('sync-sales')
  async syncSales(@CurrentActor() a: Actor) {
    const r = await this.sync.run();
    await audit(this.prisma as any, a.username, 'SALES', `${r.from}..${r.to}`, 'ดึงยอดขายจาก core', r);
    return r;
  }

  private async stock(proIds: string[]): Promise<Record<string, { sellable: number; total: number }>> {
    const base = this.config.peers.inventory;
    if (!base || !proIds.length) return {};
    const res = await fetch(`${base}/api/inventory/internal/stock-summary`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey },
      body: JSON.stringify({ proIds }),
    });
    if (!res.ok) throw new Error(`inventory stock-summary HTTP ${res.status}`);
    return res.json();
  }

  // proIds = เฉพาะสินค้าเหล่านี้; ไม่ใส่ = สินค้าที่ตั้งค่าแล้ว + ที่มียอดขาย 6 เดือน
  // status = all | suggest (แนะนำให้สั่ง) | out | last_over (เคยสั่งเกินแนะนำ) | low (ทุกระดับเตือน) | low:<ลำดับ> | ok | over | no_sales · q = ชื่อ/รหัส/บาร์โค้ด/หมวด
  // by + dir = คอลัมน์ที่เรียง (ดู SORTS)
  // page/pageSize = แบ่งหน้า (ไม่ใส่ = ทั้งหมด เหมือนเดิม) · sort=group = เรียงตามหมวดก่อน · counts นับก่อนกรอง status
  @Get()
  async list(
    @Query('proIds') proIdsQ?: string, @Query('supplierId') supplierId?: string, @Query('departmentId') departmentId?: string, @Query('alertOnly') alertOnly?: string,
    @Query('status') status?: string, @Query('q') q?: string, @Query('page') pageQ?: string, @Query('pageSize') sizeQ?: string, @Query('sort') sort?: string,
    @Query('by') by?: string, @Query('dir') dir?: string,
  ) {
    const six = lastMonths(6);
    const products = await this.catalog.all();
    const text = (q || '').trim().toLowerCase();
    let proIds: string[];
    if (proIdsQ) proIds = proIdsQ.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 500);
    else {
      const set = await this.prisma.productPurchaseSetting.findMany({ where: { ...(supplierId ? { supplierId } : {}), ...(departmentId ? { departmentId } : {}) }, select: { proId: true } });
      const sold = supplierId || departmentId ? [] : await this.prisma.salesMonthly.findMany({ where: { month: { in: six } }, distinct: ['proId'], select: { proId: true } });
      const ids = new Set([...set.map((s) => s.proId), ...sold.map((s) => s.proId)]);
      const hit = (id: string) => {
        const p = products.get(id);
        return [id, p?.name, p?.barcode, p?.group].some((v) => v && v.toLowerCase().includes(text));
      };
      if (text) {
        // ค้นเจอสินค้าที่ยังไม่ตั้งผู้ขาย/ไม่มียอดขายด้วย (เดิมค้นจากสินค้าทั้งหมด) — จำกัด 200 ตัวแรก
        if (!supplierId && !departmentId) for (const id of Array.from(products.keys()).filter(hit).slice(0, 200)) ids.add(id);
        proIds = Array.from(ids).filter(hit);
      } else proIds = Array.from(ids);
    }
    const config = reorderConfig(await loadSettings(this.prisma));
    const none: Record<string, number> = { all: 0, suggest: 0, last_over: 0, out: 0, ok: 0, over: 0, no_sales: 0 };
    config.levels.forEach((_, i) => (none[`low:${i}`] = 0));
    if (!proIds.length) return { rows: [], total: 0, counts: none, groups: {}, config, syncedAt: null };

    const [settings, sales, stock, openLines, lastPrices, dealCounts, synced, lastBuys, buySuppliers, lastOvers] = await Promise.all([
      this.prisma.productPurchaseSetting.findMany({ where: { proId: { in: proIds } } }),
      this.prisma.salesMonthly.findMany({ where: { proId: { in: proIds }, month: { in: lastMonths(24) } } }),
      this.stock(proIds).catch(() => ({} as Record<string, { sellable: number; total: number }>)),
      this.prisma.poLine.findMany({ where: { proId: { in: proIds }, closed: false, po: { status: { in: OPEN as any } } }, include: { po: { select: { no: true, approvedAt: true, status: true, id: true, createdAt: true, sentAt: true } } } }),
      this.prisma.lastPurchase.findMany({ where: { proId: { in: proIds } } }),
      this.prisma.deal.groupBy({ by: ['proId'], where: { proId: { in: proIds }, active: true }, _count: { _all: true } }),
      this.prisma.salesMonthly.aggregate({ _max: { syncedAt: true } }),
      // จำนวนที่สั่งครั้งล่าสุด = บรรทัดของ PO ล่าสุดที่รับของแล้ว (ไม่นับของแถม)
      this.prisma.$queryRaw<{ pro_id: string; qty_base: any; unit_name: string; unit_num: number; at: Date; no: string; po_id: string; deal: string | null }[]>`
        SELECT DISTINCT ON (l.pro_id) l.pro_id, l.qty_base, l.unit_name, l.unit_num, p.no,
          COALESCE((SELECT max(g.received_at) FROM goods_receipt g WHERE g.po_id = p.id), p.created_at) AS at, p.id AS po_id, l.deal_snapshot->>'name' AS deal
        FROM po_line l JOIN purchase_order p ON p.id = l.po_id
        WHERE l.received_base > 0 AND l.qty_base > 0 AND l.free_of_line_id IS NULL AND l.pro_id = ANY(${proIds}::text[])
        ORDER BY l.pro_id, p.created_at DESC`,
      this.prisma.$queryRaw<{ pro_id: string; supplier_id: string }[]>`
        SELECT DISTINCT l.pro_id, p.supplier_id::text AS supplier_id FROM po_line l JOIN purchase_order p ON p.id = l.po_id
        WHERE l.received_base > 0 AND l.pro_id = ANY(${proIds}::text[])`,
      // ครั้งล่าสุดที่สั่งเกินจำนวนแนะนำ + เหตุผล (รวม PO ที่ยังไม่รับของ ไม่นับร่าง รออนุมัติ และใบที่ยกเลิก)
      this.prisma.$queryRaw<{ pro_id: string; qty_base: any; suggested_base: any; cover_after: any; unit_name: string; unit_num: number; order_reason: string; no: string; po_id: string; at: Date; by: string }[]>`
        SELECT DISTINCT ON (l.pro_id) l.pro_id, l.qty_base, l.suggested_base, l.cover_after, l.unit_name, l.unit_num, l.order_reason, p.no, p.id AS po_id, p.created_at AS at, p.created_by AS by
        FROM po_line l JOIN purchase_order p ON p.id = l.po_id
        WHERE l.order_reason IS NOT NULL AND l.qty_base > l.suggested_base AND p.status::text NOT IN ('draft', 'pending_approval', 'cancelled') AND l.pro_id = ANY(${proIds}::text[])
        ORDER BY l.pro_id, p.created_at DESC`,
    ]);
    const suppliers = new Map((await this.prisma.supplier.findMany({ where: { id: { in: Array.from(new Set(settings.map((s) => s.supplierId))) } }, include: { departments: true } })).map((s) => [s.id, s]));
    const settingOf = new Map(settings.map((s) => [s.proId, s]));
    const follow = await followUpsOf(this.prisma, openLines.map((l) => l.po.id));
    const salesOf = groupBy(sales), openOf = groupBy(openLines), buySupOf = groupBy(buySuppliers.map((b) => ({ ...b, proId: b.pro_id })));
    const priceOf = new Map(lastPrices.map((x) => [x.proId, x]));
    const dealOf = new Map(dealCounts.map((d) => [d.proId, d._count._all]));
    const overOf = new Map(lastOvers.map((x) => [x.pro_id, x]));
    const buyOf = new Map(lastBuys.map((x) => [x.pro_id, x]));

    const rows = proIds.map((proId) => {
      const s = settingOf.get(proId);
      const monthly: Record<string, number> = {};
      const amountByMonth: Record<string, number> = {};
      for (const r of salesOf.get(proId) || []) {
        monthly[r.month] = n(r.qtyBase);
        amountByMonth[r.month] = n(r.amount);
      }
      const open = openOf.get(proId) || [];
      const onOrder = open.reduce((t, l) => t + Math.max(0, n(l.qtyBase) + n(l.freeBase) - n(l.receivedBase)), 0);
      const approvedAt = open.map((l) => l.po.approvedAt).filter(Boolean).sort((x, y) => x!.getTime() - y!.getTime()).pop() || null;
      const unitNum = s?.purchaseUnitNum || 1;
      const calc = reorderCalc({
        monthly,
        sellable: stock[proId]?.sellable ?? 0,
        onOrder,
        purchaseUnitNum: unitNum,
        ropFactor: s?.ropFactor === null || s?.ropFactor === undefined ? null : n(s.ropFactor),
        coverMonths: s?.coverMonths === null || s?.coverMonths === undefined ? null : n(s.coverMonths),
        approvedPoAt: approvedAt,
        config,
      });
      const sup = s && suppliers.get(s.supplierId);
      const lp = priceOf.get(proId);
      const buy = buyOf.get(proId);
      const product = products.get(proId);
      const ov = overOf.get(proId);
      const allSup = new Set([...(buySupOf.get(proId) || []).map((x) => x.supplier_id), ...(s ? [s.supplierId] : []), ...(lp ? [lp.supplierId] : [])]);
      return {
        proId,
        name: product?.name || null,
        group: product?.group || null,
        barcode: product?.barcode || null,
        setting: s || null,
        supplier: sup ? { id: sup.id, code: sup.code, name: sup.name } : null,
        supplierCount: allSup.size,
        department: sup && s?.departmentId ? sup.departments.find((d) => d.id === s.departmentId)?.name || null : null,
        departmentId: sup && s?.departmentId ? s.departmentId : null,
        purchaseUnit: s ? { name: s.purchaseUnitName, num: s.purchaseUnitNum } : null,
        lastPrice: lp ? { unitName: lp.unitName, unitNum: lp.unitNum, price: n(lp.unitPrice), at: lp.purchasedAt, perBase: n(lp.unitPrice) / lp.unitNum } : null,
        // ข้อมูลที่นำเข้าจาก MemberSoft มีแต่ราคา ไม่มีจำนวน → null จนกว่าจะเคยรับของผ่าน PO ในระบบนี้
        lastBuy: buy ? { qtyBase: n(buy.qty_base), qty: n(buy.qty_base) / buy.unit_num, unitName: buy.unit_name, units: Math.ceil(n(buy.qty_base) / unitNum - 1e-9), at: buy.at, poNo: buy.no, poId: buy.po_id, deal: buy.deal } : null,
        lastOver: ov ? { qty: n(ov.qty_base) / ov.unit_num, suggested: n(ov.suggested_base) / ov.unit_num, unitName: ov.unit_name, coverAfter: ov.cover_after === null ? null : n(ov.cover_after), reason: ov.order_reason, at: ov.at, by: ov.by, poNo: ov.no, poId: ov.po_id } : null,
        stockTotal: stock[proId]?.total ?? 0,
        deals: dealOf.get(proId) || 0,
        // PO ที่ยังค้างของสินค้านี้ เก่าสุดก่อน — ตาม/ยกเลิก/ปิดยอดได้จากหน้านี้
        openPos: Array.from(groupBy(open.map((l) => ({ ...l, proId: l.po.id }))).values()).map((ls) => {
          const p = ls[0].po;
          const left = ls.filter((l) => n(l.qtyBase) + n(l.freeBase) > n(l.receivedBase));
          return {
            id: p.id, no: p.no, status: p.status, createdAt: p.createdAt, sentAt: p.sentAt, unitName: ls[0].unitName,
            remaining: ls.reduce((t, l) => t + Math.max(0, n(l.qtyBase) + n(l.freeBase) - n(l.receivedBase)) / l.unitNum, 0),
            eta: ls.map((l) => l.eta).filter(Boolean).sort((x, y) => x!.getTime() - y!.getTime())[0] || null,
            lineIds: left.map((l) => l.id),
            followUp: follow[p.id] || null,
          };
        }).sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime()),
        amount6: six.reduce((t, m) => t + (amountByMonth[m] || 0), 0),
        months6: six.map((m) => ({ month: m, qtyBase: monthly[m] || 0, amount: amountByMonth[m] || 0 })),
        ...calc,
      };
    });
    const counts: Record<string, number> = { ...none, all: rows.length };
    for (const r of rows) {
      counts[r.status]++;
      if (r.suggestedUnits > 0) counts.suggest++;
      if (r.lastOver) counts.last_over++;
    }
    const filtered = rows.filter((r) => (!alertOnly || r.atRop) && (!status || status === 'all' || (status === 'suggest' ? r.suggestedUnits > 0 : status === 'last_over' ? !!r.lastOver : status === 'low' ? r.status.startsWith('low:') : r.status === status)));
    const byGroup = (a: any, b: any) => (sort !== 'group' || a.group === b.group ? 0 : !a.group ? 1 : !b.group ? -1 : a.group.localeCompare(b.group, 'th'));
    const val = by ? SORTS[by] : undefined;
    const sign = dir === 'desc' ? -1 : 1;
    const bySort = (a: any, b: any) => {
      if (!val) return 0;
      const x = val(a), y = val(b);
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // ไม่มีข้อมูล = ท้ายเสมอ
      return sign * (typeof x === 'string' ? x.localeCompare(y as string, 'th') : x - (y as number));
    };
    filtered.sort((a, b) => byGroup(a, b) || bySort(a, b) || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || a.proId.localeCompare(b.proId));
    const groups: Record<string, number> = {};
    if (sort === 'group') for (const r of filtered) groups[r.group || ''] = (groups[r.group || ''] || 0) + 1;
    const size = Math.min(Math.max(0, Math.floor(Number(sizeQ) || 0)), 500);
    const page = Math.max(1, Math.floor(Number(pageQ) || 1));
    return { rows: size ? filtered.slice((page - 1) * size, page * size) : filtered, total: filtered.length, counts, groups, config, syncedAt: synced._max.syncedAt };
  }

  // ประวัติซื้อของสินค้า (PO ที่รับของแล้ว 20 ครั้งล่าสุด) + ผู้ขายทุกรายที่เคยซื้อ พร้อมราคาล่าสุดของแต่ละราย
  @Get(':proId/history')
  async history(@Param('proId') proId: string) {
    const [lines, setting, last, decided] = await Promise.all([
      this.prisma.poLine.findMany({
        where: { proId, receivedBase: { gt: 0 }, freeOfLineId: null },
        include: { po: { select: { id: true, no: true, supplierId: true, createdAt: true, receipts: { select: { receivedAt: true }, orderBy: { receivedAt: 'desc' }, take: 1 } } } },
        orderBy: { po: { createdAt: 'desc' } },
        take: 200,
      }),
      this.prisma.productPurchaseSetting.findUnique({ where: { proId } }),
      this.prisma.lastPurchase.findUnique({ where: { proId } }),
      this.prisma.poLine.findMany({ where: { proId, orderReason: { not: null } }, include: { po: { select: { id: true, no: true, status: true, createdAt: true, createdBy: true } } }, orderBy: { po: { createdAt: 'desc' } }, take: 20 }),
    ]);
    const ids = Array.from(new Set([...lines.map((l) => l.po.supplierId), ...(setting ? [setting.supplierId] : []), ...(last ? [last.supplierId] : [])]));
    const sups = await this.prisma.supplier.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, active: true } });
    const nameOf = new Map(sups.map((s) => [s.id, s]));
    const purchases = lines.map((l) => ({
      id: l.id, poId: l.po.id, poNo: l.po.no, at: l.po.receipts[0]?.receivedAt || l.po.createdAt, supplierId: l.po.supplierId, supplier: nameOf.get(l.po.supplierId)?.name || null,
      qty: n(l.qtyBase) / l.unitNum, free: n(l.freeBase) / l.unitNum, unitName: l.unitName, unitNum: l.unitNum, price: n(l.netPrice) * l.unitNum, perBase: n(l.netPrice), deal: (l.dealSnapshot as any)?.name || null,
    }));
    return {
      // ครั้งที่สั่งต่างจากแนะนำ พร้อมเหตุผล
      decisions: decided.map((l) => ({
        id: l.id, poId: l.po.id, poNo: l.po.no, status: l.po.status, at: l.po.createdAt, by: l.po.createdBy, unitName: l.unitName, qty: n(l.qtyBase) / l.unitNum,
        suggested: l.suggestedBase === null ? null : n(l.suggestedBase) / l.unitNum, coverAfter: l.coverAfter === null ? null : n(l.coverAfter), reason: l.orderReason,
      })),
      purchases: purchases.slice(0, 20),
      suppliers: ids.map((id) => {
        const p = purchases.find((x) => x.supplierId === id);
        const imported = !p && last?.supplierId === id ? { at: last.purchasedAt, perBase: n(last.unitPrice) / last.unitNum } : null;
        return { ...nameOf.get(id), id, main: setting?.supplierId === id, times: purchases.filter((x) => x.supplierId === id).length, lastAt: p?.at || imported?.at || null, perBase: p?.perBase ?? imported?.perBase ?? null };
      }).sort((x, y) => Number(y.main) - Number(x.main) || y.times - x.times),
    };
  }

  // สร้างร่าง PO จากรายการที่เลือก (4.1): แยก 1 ใบต่อตัวยา หรือรวม; จัดกลุ่มตามแผนก หรือตามบริษัท
  @Can('reorder.create_po')
  @Post('create-pos')
  async createPos(@Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.items) && b.items.length > 0, 'เลือกสินค้าอย่างน้อย 1 รายการ');
    need((b.items as any[]).length <= 500, 'เลือกได้ไม่เกิน 500 รายการ');
    const split = b.split === 'per_item' ? 'per_item' : 'combined';
    const by = b.groupBy === 'supplier' ? 'supplier' : 'department';
    const eta = b.eta ? date(b.eta, 'วันที่ต้องการรับ') : null;
    const poNote = optStr(b.note, 1000);
    const settings = await this.prisma.productPurchaseSetting.findMany({ where: { proId: { in: b.items.map((i: any) => String(i.proId)) } } });
    const items = (b.items as any[]).map((it, i) => {
      const proId = str(it.proId, `รายการ ${i + 1} สินค้า`, 100);
      const s = settings.find((x) => x.proId === proId);
      const supplierId = optStr(it.supplierId, 60) || s?.supplierId;
      need(supplierId, `${proId}: ยังไม่ได้ตั้งผู้ขาย — ตั้งที่หน้าตั้งค่าสินค้าก่อน`);
      const unitNum = Math.max(1, Math.floor(num(it.unitNum ?? s?.purchaseUnitNum ?? 1, `${proId} ตัวคูณ`, { min: 1 })));
      const qtyUnits = num(it.qty, `${proId} จำนวน`, { min: 0.001 });
      return {
        supplierId,
        // เลือกผู้ขายอื่นที่ไม่ใช่ผู้ขายหลัก → ไม่ใช้แผนกของผู้ขายหลัก
        departmentId: optStr(it.departmentId, 60) || (s?.supplierId === supplierId ? s?.departmentId : null) || null,
        line: {
          proId,
          unitName: str(it.unitName ?? s?.purchaseUnitName, `${proId} หน่วย`, 100),
          unitNum,
          qtyBase: qtyUnits * unitNum,
          freeBase: 0,
          basePrice: Math.round((num(it.price ?? 0, `${proId} ราคา`, { min: 0 }) / unitNum) * 10000) / 10000,
          netPrice: Math.round((num(it.price ?? 0, `${proId} ราคา`, { min: 0 }) / unitNum) * 10000) / 10000,
          dealSel: optStr(it.dealSel, 120) || 'auto',
          eta,
          // จำนวนต่างจากที่ระบบแนะนำ → เหตุผลติดไปกับบรรทัด PO (พี่แจ็ค 2026-12-08)
          ...parseOrderReason(it, qtyUnits * unitNum, proId),
        },
      };
    });
    const groups = new Map<string, typeof items>();
    items.forEach((it, i) => {
      const key = split === 'per_item' ? `item-${i}` : by === 'supplier' ? it.supplierId : `${it.supplierId}|${it.departmentId || ''}`;
      groups.set(key, [...(groups.get(key) || []), it]);
    });
    return this.prisma.$transaction(async (tx) => {
      const created: { id: string; no: string; lines: number }[] = [];
      for (const g of groups.values()) {
        const lines = await applyDeals(tx, g.map((x) => x.line));
        const no = await nextDocNo(tx, 'PO');
        const depts = Array.from(new Set(g.map((x) => x.departmentId)));
        const po = await tx.purchaseOrder.create({
          data: { no, supplierId: g[0].supplierId, departmentId: depts.length === 1 ? depts[0] : null, note: poNote, createdBy: a.username, lines: { create: lines } },
        });
        await audit(tx, a.username, 'PO', no, 'สร้างร่างจากหน้าถึงจุดสั่งซื้อ', { lines: lines.length, split, groupBy: by });
        created.push({ id: po.id, no, lines: lines.length });
      }
      return { created };
    }, { timeout: 60_000 });
  }
}
