// สินค้าถึงจุดสั่งซื้อ (spec 3.1–3.7, 4.1, 7.2)
// ยอดขาย: สำเนาจาก core (GET /api/report/sales-monthly) · สต๊อก: inventory (internal) · ค้างรับ: PO ของ purchasing เอง
import { Body, Controller, Get, Injectable, Logger, OnModuleDestroy, OnModuleInit, Post, Query } from '@nestjs/common';
import { createHmac } from 'crypto';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { n, need, num, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { applyDeals } from './deals';
import { lastMonths, reorderCalc } from './reorder-calc';

const OPEN = ['approved', 'sent', 'replied', 'agreed', 'partially_received'];

// token สั้น ๆ สำหรับเรียก core ในนาม service (core ตรวจแค่ลายเซ็น HS256)
function serviceToken(secret: string) {
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const h = b({ alg: 'HS256', typ: 'JWT' });
  const p = b({ userId: 'svc-purchasing', username: 'svc-purchasing', exp: Math.floor(Date.now() / 1000) + 300 });
  return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
}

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
    const rows: { proId: string; month: string; qtyBase: number; amount: number }[] = await res.json();
    await this.prisma.$transaction(async (tx) => {
      await tx.salesMonthly.deleteMany({ where: { month: { gte: from, lte: to } } });
      for (let i = 0; i < rows.length; i += 1000) {
        await tx.salesMonthly.createMany({ data: rows.slice(i, i + 1000).map((r) => ({ proId: r.proId, month: r.month, qtyBase: r.qtyBase, amount: r.amount })) });
      }
    }, { timeout: 120_000 });
    this.log.log(`ยอดขาย ${rows.length} แถว (${from}–${to})`);
    return { rows: rows.length, from, to };
  }
}

@Controller('reorder')
export class ReorderController {
  constructor(private prisma: PrismaService, private config: ServiceConfig, private sync: SalesSync) {}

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

  // proIds = ค้นเฉพาะสินค้าเหล่านี้ (หน้าบ้านค้นชื่อจาก core แล้วส่งมา); ไม่ใส่ = สินค้าที่ตั้งค่าแล้ว + ที่มียอดขาย 6 เดือน
  @Get()
  async list(@Query('proIds') proIdsQ?: string, @Query('supplierId') supplierId?: string, @Query('departmentId') departmentId?: string, @Query('alertOnly') alertOnly?: string) {
    const six = lastMonths(6);
    let proIds: string[];
    if (proIdsQ) proIds = proIdsQ.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 500);
    else {
      const set = await this.prisma.productPurchaseSetting.findMany({ where: { ...(supplierId ? { supplierId } : {}), ...(departmentId ? { departmentId } : {}) }, select: { proId: true } });
      const sold = supplierId || departmentId ? [] : await this.prisma.salesMonthly.findMany({ where: { month: { in: six } }, distinct: ['proId'], select: { proId: true } });
      proIds = Array.from(new Set([...set.map((s) => s.proId), ...sold.map((s) => s.proId)]));
    }
    if (!proIds.length) return { rows: [], syncedAt: null };

    const [settings, sales, stock, openLines, lastPrices, dealCounts, synced] = await Promise.all([
      this.prisma.productPurchaseSetting.findMany({ where: { proId: { in: proIds } } }),
      this.prisma.salesMonthly.findMany({ where: { proId: { in: proIds }, month: { in: lastMonths(24) } } }),
      this.stock(proIds).catch(() => ({} as Record<string, { sellable: number; total: number }>)),
      this.prisma.poLine.findMany({ where: { proId: { in: proIds }, closed: false, po: { status: { in: OPEN as any } } }, include: { po: { select: { no: true, approvedAt: true, status: true, id: true } } } }),
      this.prisma.lastPurchase.findMany({ where: { proId: { in: proIds } } }),
      this.prisma.deal.groupBy({ by: ['proId'], where: { proId: { in: proIds }, active: true }, _count: { _all: true } }),
      this.prisma.salesMonthly.aggregate({ _max: { syncedAt: true } }),
    ]);
    const suppliers = await this.prisma.supplier.findMany({ where: { id: { in: settings.map((s) => s.supplierId) } }, include: { departments: true } });

    const rows = proIds.map((proId) => {
      const s = settings.find((x) => x.proId === proId);
      const monthly: Record<string, number> = {};
      const amountByMonth: Record<string, number> = {};
      for (const r of sales.filter((x) => x.proId === proId)) {
        monthly[r.month] = n(r.qtyBase);
        amountByMonth[r.month] = n(r.amount);
      }
      const open = openLines.filter((l) => l.proId === proId);
      const onOrder = open.reduce((t, l) => t + Math.max(0, n(l.qtyBase) + n(l.freeBase) - n(l.receivedBase)), 0);
      const approvedAt = open.map((l) => l.po.approvedAt).filter(Boolean).sort().pop() || null;
      const calc = reorderCalc({
        monthly,
        sellable: stock[proId]?.sellable ?? 0,
        onOrder,
        purchaseUnitNum: s?.purchaseUnitNum || 1,
        ropFactor: s?.ropFactor === null || s?.ropFactor === undefined ? null : n(s.ropFactor),
        coverMonths: s?.coverMonths === null || s?.coverMonths === undefined ? null : n(s.coverMonths),
        approvedPoAt: approvedAt,
      });
      const sup = s && suppliers.find((x) => x.id === s.supplierId);
      const lp = lastPrices.find((x) => x.proId === proId);
      return {
        proId,
        setting: s || null,
        supplier: sup ? { id: sup.id, code: sup.code, name: sup.name } : null,
        department: sup && s?.departmentId ? sup.departments.find((d) => d.id === s.departmentId)?.name || null : null,
        purchaseUnit: s ? { name: s.purchaseUnitName, num: s.purchaseUnitNum } : null,
        lastPrice: lp ? { unitName: lp.unitName, unitNum: lp.unitNum, price: n(lp.unitPrice), at: lp.purchasedAt, perBase: n(lp.unitPrice) / lp.unitNum } : null,
        deals: dealCounts.find((d) => d.proId === proId)?._count._all || 0,
        openPos: Array.from(new Map(open.map((l) => [l.po.id, { id: l.po.id, no: l.po.no, status: l.po.status }])).values()),
        amount6: lastMonths(6).reduce((t, m) => t + (amountByMonth[m] || 0), 0),
        months6: lastMonths(6).map((m) => ({ month: m, qtyBase: monthly[m] || 0, amount: amountByMonth[m] || 0 })),
        ...calc,
      };
    });
    const filtered = alertOnly ? rows.filter((r) => r.atRop) : rows;
    filtered.sort((a, b) => Number(b.atRop) - Number(a.atRop) || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
    return { rows: filtered, syncedAt: synced._max.syncedAt };
  }

  // สร้างร่าง PO จากรายการที่เลือก (4.1): แยก 1 ใบต่อตัวยา หรือรวม; จัดกลุ่มตามแผนก หรือตามบริษัท
  @Can('reorder.create_po')
  @Post('create-pos')
  async createPos(@Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.items) && b.items.length > 0, 'เลือกสินค้าอย่างน้อย 1 รายการ');
    need((b.items as any[]).length <= 200, 'เลือกได้ไม่เกิน 200 รายการ');
    const split = b.split === 'per_item' ? 'per_item' : 'combined';
    const groupBy = b.groupBy === 'supplier' ? 'supplier' : 'department';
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
        departmentId: optStr(it.departmentId, 60) || s?.departmentId || null,
        line: {
          proId,
          unitName: str(it.unitName ?? s?.purchaseUnitName, `${proId} หน่วย`, 100),
          unitNum,
          qtyBase: qtyUnits * unitNum,
          freeBase: 0,
          basePrice: Math.round((num(it.price ?? 0, `${proId} ราคา`, { min: 0 }) / unitNum) * 10000) / 10000,
          netPrice: Math.round((num(it.price ?? 0, `${proId} ราคา`, { min: 0 }) / unitNum) * 10000) / 10000,
          dealSel: optStr(it.dealSel, 120) || 'auto',
          eta: null,
          // จำนวนต่างจากที่ระบบแนะนำ → เหตุผลติดไปกับบรรทัด PO (พี่แจ็ค 2026-12-08)
          note: optStr(it.note, 500),
        },
      };
    });
    const groups = new Map<string, typeof items>();
    items.forEach((it, i) => {
      const key = split === 'per_item' ? `item-${i}` : groupBy === 'supplier' ? it.supplierId : `${it.supplierId}|${it.departmentId || ''}`;
      groups.set(key, [...(groups.get(key) || []), it]);
    });
    return this.prisma.$transaction(async (tx) => {
      const created: { id: string; no: string; lines: number }[] = [];
      for (const g of groups.values()) {
        const lines = await applyDeals(tx, g.map((x) => x.line));
        const no = await nextDocNo(tx, 'PO');
        const depts = Array.from(new Set(g.map((x) => x.departmentId)));
        const po = await tx.purchaseOrder.create({
          data: { no, supplierId: g[0].supplierId, departmentId: depts.length === 1 ? depts[0] : null, createdBy: a.username, lines: { create: lines } },
        });
        await audit(tx, a.username, 'PO', no, 'สร้างร่างจากหน้าถึงจุดสั่งซื้อ', { lines: lines.length, split, groupBy });
        created.push({ id: po.id, no, lines: lines.length });
      }
      return { created };
    });
  }
}
