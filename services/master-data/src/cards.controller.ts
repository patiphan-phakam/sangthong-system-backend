// Card Data (พี่แจ็ค 2026-12-14, SRC-0074): ข้อมูลหลักไขว้กัน — ลูกค้า × ราคา, ลูกค้า × สินค้าที่ซื้อ, พนักงาน × สินค้า/ลูกค้า ฯลฯ
// รายการขายรวม 2 แหล่ง: บิล core (ecommerce ทุกใบ → ช่องทาง ECOM, ยังไม่มีผู้ขายในบิล) + บิลหน้าร้าน sales (ช่องทาง POS มีผู้ขาย)
// อ่านอย่างเดียว · ต้องมี core= และ sales= ใน PEER_URLS (purchasing= สำหรับมิติบริษัทยา) — แหล่งไหนติดต่อไม่ได้ คืน `warnings` แล้วใช้ที่เหลือ
import { Controller, Get, Headers, Logger, Param, Query } from '@nestjs/common';
import { createHmac } from 'crypto';
import { Can } from './common/auth';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { Pricing } from './pricing';
import { found, isUuid } from './support';

const CHANNEL_LABEL: Record<string, string> = { ECOM: 'ออนไลน์/สายส่ง (ecommerce)', POS: 'หน้าร้าน (POS)' };
const NO_SELLER = '(ไม่ระบุ — บิล ecommerce)';
// มิติที่เลือกได้ในตารางไขว้ → มิติที่ขอจากแหล่งข้อมูล
const DIMS: Record<string, { core: string | null; pos: string | null; label: string }> = {
  customer: { core: 'customer', pos: 'customer', label: 'ลูกค้า' },
  customerType: { core: 'customer', pos: 'customer', label: 'ประเภทลูกค้า' },
  product: { core: 'product', pos: 'product', label: 'สินค้า' },
  category: { core: 'product', pos: 'product', label: 'หมวดสินค้า' },
  productType: { core: 'product', pos: 'product', label: 'ประเภทสินค้า' },
  supplier: { core: 'product', pos: 'product', label: 'บริษัทยา (ผู้ขายหลัก)' },
  seller: { core: null, pos: 'seller', label: 'พนักงานขาย' },
  channel: { core: null, pos: null, label: 'ช่องทาง' },
  month: { core: 'month', pos: 'month', label: 'เดือน' },
  day: { core: 'day', pos: 'day', label: 'วัน' },
};
const day = (v: any) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const r2 = (v: number) => Math.round(v * 100) / 100;

@Controller('cards')
export class CardsController {
  private log = new Logger('Cards');
  private supCache: { at: number; map: Map<string, { id: string; code: string; name: string }> } | null = null;
  constructor(private prisma: PrismaService, private config: ServiceConfig, private pricing: Pricing) {}

  // ---------- เรียก service อื่น ----------
  private serviceToken() {
    const b = (o: any) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const h = b({ alg: 'HS256', typ: 'JWT' }), p = b({ userId: 'svc-master-data', username: 'svc:master-data', exp: Math.floor(Date.now() / 1000) + 300 });
    return `${h}.${p}.${createHmac('sha256', this.config.jwtSecret).update(`${h}.${p}`).digest('base64url')}`;
  }
  private async core(path: string, q: Record<string, any>) {
    const base = this.config.peers.core;
    if (!base) throw new Error('ไม่ได้ตั้ง core ใน PEER_URLS');
    const body = Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const res = await fetch(`${base}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + this.serviceToken() }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`core ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json();
  }
  private async sales(path: string, body: any) {
    const base = this.config.peers.sales;
    if (!base) throw new Error('ไม่ได้ตั้ง sales ใน PEER_URLS');
    const res = await fetch(`${base}/api/sales/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`sales ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json();
  }
  // ผู้ขายหลักของสินค้า = ตั้งค่าการซื้อของ purchasing (ใช้ token ของผู้ดู) เก็บ 10 นาที
  private async suppliersByProId(auth?: string) {
    if (this.supCache && Date.now() - this.supCache.at < 600e3) return this.supCache.map;
    const base = this.config.peers.purchasing;
    const map = new Map<string, { id: string; code: string; name: string }>();
    if (!base || !auth) return map;
    try {
      const h = { authorization: auth };
      const [sets, sups] = await Promise.all([
        fetch(`${base}/api/purchasing/product-settings`, { headers: h, signal: AbortSignal.timeout(20000) }).then((r) => r.json()),
        fetch(`${base}/api/purchasing/suppliers`, { headers: h, signal: AbortSignal.timeout(20000) }).then((r) => r.json()),
      ]);
      const byId = new Map<string, any>((Array.isArray(sups) ? sups : []).map((s: any) => [s.id, s]));
      for (const s of Array.isArray(sets) ? sets : sets.rows || []) { const x = byId.get(s.supplierId); if (x) map.set(s.proId, { id: x.id, code: x.code, name: x.name }); }
      this.supCache = { at: Date.now(), map };
    } catch (e) { this.log.warn(`อ่านผู้ขายจาก purchasing ไม่ได้: ${(e as Error).message}`); }
    return map;
  }

  // ตัวกรองจากหน้าเว็บ (id ของ master) → ตัวกรองของแต่ละแหล่ง
  private async filters(q: any, auth?: string) {
    const ids = (v: any) => (v ? String(v).split(',').filter(isUuid).slice(0, 200) : []);
    // บริษัทยา → สินค้าที่ตั้งผู้ขายหลักเป็นบริษัทนั้น (purchasing)
    let supPro: string[] | null = null;
    if (q.supplierId) {
      const map = await this.suppliersByProId(auth);
      supPro = Array.from(map.entries()).filter(([, v]) => v.id === q.supplierId).map(([k]) => k).slice(0, 2000);
    }
    const customerIds = ids(q.customerId), productIds = ids(q.productId);
    const sellers = q.seller ? String(q.seller).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 50) : [];
    const channel = q.channel === 'ECOM' || q.channel === 'POS' ? q.channel : null;
    const [cus, pro] = await Promise.all([
      customerIds.length ? this.prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, legacyCode: true } }) : [],
      productIds.length ? this.prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, coreProId: true } }) : [],
    ]);
    const cusMs = cus.map((c) => c.legacyCode).filter(Boolean) as string[];
    let proIds = pro.map((p) => p.coreProId).filter(Boolean) as string[];
    if (supPro) proIds = productIds.length ? proIds.filter((x) => supPro!.includes(x)) : supPro;
    // ส่ง id มาแต่ไม่ใช่ id จริง (เช่น key "walk-in" ของกลุ่ม) = ไม่มีข้อมูล ไม่ใช่ "ไม่กรอง"
    const badCus = !!q.customerId && !customerIds.length;
    const noProduct = (!!q.productId && !productIds.length) || ((productIds.length > 0 || supPro !== null) && proIds.length === 0);
    // core ไม่มีผู้ขาย: กรองผู้ขาย = POS อย่างเดียว; กรองลูกค้า/สินค้าที่ไม่มีรหัสฝั่ง core = ไม่มีบิล core
    const useCore = channel !== 'POS' && !badCus && !sellers.length && (!customerIds.length || cusMs.length > 0) && !noProduct;
    const usePos = channel !== 'ECOM' && !badCus && !noProduct;
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const to = day(q.to) || today;
    const from = day(q.from) || new Date(Date.parse(to) - 89 * 864e5).toISOString().slice(0, 10);
    need(from <= to, 'วันเริ่มต้องไม่หลังวันสิ้นสุด');
    return { from, to, useCore, usePos, core: { cusMs: cusMs.join(','), proId: proIds.join(','), from, to }, pos: { customerIds, productIds: supPro ? [] : productIds, proIds: supPro ? proIds : [], sellers, from, to } };
  }

  private async customerMap(cusMs: string[], ids: string[]) {
    const rows = await this.prisma.customer.findMany({
      where: { OR: [...(cusMs.length ? [{ legacyCode: { in: cusMs } }] : []), ...(ids.length ? [{ id: { in: ids } }] : [])] },
      select: { id: true, code: true, legacyCode: true, displayName: true, salesRepUser: true, customerType: { select: { code: true, name: true } } },
    });
    return { byMs: new Map(rows.filter((r) => r.legacyCode).map((r) => [r.legacyCode!, r])), byId: new Map(rows.map((r) => [r.id, r])) };
  }
  private async productMap(proIds: string[], ids: string[]) {
    const rows = await this.prisma.product.findMany({
      where: { OR: [...(proIds.length ? [{ coreProId: { in: proIds } }] : []), ...(ids.length ? [{ id: { in: ids } }] : [])] },
      select: {
        id: true, code: true, legacyCode: true, coreProId: true, nameTh: true,
        productType: { select: { code: true, nameTh: true } },
        categories: { where: { isPrimary: true }, select: { category: { select: { id: true, nameTh: true } } } },
      },
    });
    return { byPro: new Map(rows.filter((r) => r.coreProId).map((r) => [r.coreProId!, r])), byId: new Map(rows.map((r) => [r.id, r])) };
  }

  // ---------- รายการขาย (บรรทัด) ----------
  // ?customerId=&productId=&seller=&channel=ECOM|POS&from=&to=&page=&pageSize= — เรียงใหม่สุดก่อน รวม 2 แหล่ง
  @Get('sales')
  @Can('cards.view')
  async lines(@Query() q: any, @Headers('authorization') auth?: string) {
    const f = await this.filters(q, auth);
    const pageSize = Math.min(Math.max(Number(q.pageSize) || 50, 1), 200);
    const page = Math.max(1, Number(q.page) || 1);
    const take = page * pageSize;
    need(take <= 5000, 'ดูได้ถึงแถวที่ 5,000 — ใช้ตัวกรองให้แคบลง');
    const warnings: string[] = [];
    const [c, p] = await Promise.all([
      f.useCore ? this.core('report/sales-lines/query', { ...f.core, limit: Math.min(take, 1000) }).catch((e) => { warnings.push(`บิล ecommerce: ${e.message}`); return null; }) : null,
      f.usePos ? this.sales('internal/sale-lines', { ...f.pos, limit: Math.min(take, 1000) }).catch((e) => { warnings.push(`บิลหน้าร้าน: ${e.message}`); return null; }) : null,
    ]);
    const coreRows = (c?.rows || []) as any[], posRows = (p?.rows || []) as any[];
    const cm = await this.customerMap(coreRows.map((r) => r.cusMs).filter(Boolean), posRows.map((r) => r.customerId).filter(Boolean));
    const pm = await this.productMap(coreRows.map((r) => r.proId).filter(Boolean), posRows.map((r) => r.productId).filter(Boolean));
    const out = [
      ...coreRows.map((r) => {
        const cu = r.cusMs ? cm.byMs.get(r.cusMs) : undefined, pr = r.proId ? pm.byPro.get(r.proId) : undefined;
        return { channel: 'ECOM', docNo: r.billId, at: r.at, seller: null, customerId: cu?.id ?? null, customerCode: cu?.code ?? r.cusMs, customerName: cu?.displayName ?? r.customerName,
          productId: pr?.id ?? null, productCode: pr?.code ?? r.proId, productName: pr?.nameTh ?? r.productName, unitName: r.unitName, qty: r.qty, qtyBase: r.qtyBase,
          unitPrice: r.qty ? r2((r.amount + (r.discount || 0)) / r.qty) : null, discount: r.discount || 0, amount: r.amount, status: r.billStatus, delivery: r.deliveryStatus };
      }),
      ...posRows.map((r) => {
        const pr = r.productId ? pm.byId.get(r.productId) : undefined, cu = r.customerId ? cm.byId.get(r.customerId) : undefined;
        return { channel: 'POS', docNo: r.docNo, saleId: r.saleId, at: r.at, seller: r.seller, terminal: r.terminal, customerId: r.customerId, customerCode: cu?.code ?? r.customerCode, customerName: cu?.displayName ?? (r.customerName || 'ลูกค้าทั่วไป'),
          productId: r.productId, productCode: pr?.code ?? r.productCode, productName: r.productName, unitName: r.unitName, qty: r.qty, qtyBase: r.qtyBase,
          unitPrice: r.unitPrice, discount: r2((r.discountPerUnit || 0) * (r.qty || 0)), amount: r.amount, priceLevel: r.priceLevel, priceSource: r.priceSource, lineType: r.lineType };
      }),
    ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    return {
      from: f.from, to: f.to, page, pageSize,
      total: (c?.total || 0) + (p?.total || 0),
      amount: r2((c?.amount || 0) + (p?.amount || 0)),
      bySource: { ECOM: c ? { lines: c.total, amount: c.amount } : null, POS: p ? { lines: p.total, amount: p.amount } : null },
      rows: out.slice((page - 1) * pageSize, take),
      warnings,
    };
  }

  // ---------- จัดกลุ่ม / ตารางไขว้ ----------
  // ?by=dimA[,dimB] (ดู DIMS) + ตัวกรองเดียวกับ /cards/sales → rows [{dimA:{key,label,code}, dimB?, bills, qtyBase, amount, lastAt}]
  @Get('sales/group')
  @Can('cards.view')
  async group(@Query() q: any, @Headers('authorization') auth?: string) {
    const by = String(q.by || '').split(',').filter(Boolean);
    need(by.length >= 1 && by.length <= 2 && by.every((d) => DIMS[d]) && new Set(by).size === by.length, 'by = 1–2 มิติจาก ' + Object.keys(DIMS).join(', '));
    const f = await this.filters(q, auth);
    const warnings: string[] = [];
    const src = (k: 'core' | 'pos') => Array.from(new Set(by.map((d) => DIMS[d][k]).filter(Boolean))) as string[];
    const coreBy = src('core'), posBy = src('pos');
    const [c, p] = await Promise.all([
      f.useCore ? this.core('report/sales-lines/group', { ...f.core, by: (coreBy.length ? coreBy : ['month']).join(','), limit: 20000 }).catch((e) => { warnings.push(`บิล ecommerce: ${e.message}`); return null; }) : null,
      f.usePos ? this.sales('internal/sale-lines/group', { ...f.pos, by: posBy.length ? posBy : ['month'], limit: 20000 }).catch((e) => { warnings.push(`บิลหน้าร้าน: ${e.message}`); return null; }) : null,
    ]);
    if (c?.truncated || p?.truncated) warnings.push('ข้อมูลเกิน 20,000 กลุ่ม — แสดงเฉพาะยอดสูงสุด ลองย่อช่วงวันที่หรือกรองเพิ่ม');
    const coreRows = (c?.rows || []) as any[], posRows = (p?.rows || []) as any[];
    const cm = await this.customerMap(coreRows.map((r) => r.cusMs).filter(Boolean), posRows.map((r) => r.customerId).filter(Boolean));
    const pm = await this.productMap(coreRows.map((r) => r.proId).filter(Boolean), posRows.map((r) => r.productId).filter(Boolean));
    const sup = by.includes('supplier') ? await this.suppliersByProId(auth) : new Map();
    const keyOf = (d: string, r: any, ch: 'ECOM' | 'POS') => {
      const cu = ch === 'ECOM' ? (r.cusMs ? cm.byMs.get(r.cusMs) : undefined) : r.customerId ? cm.byId.get(r.customerId) : undefined;
      const pr = ch === 'ECOM' ? (r.proId ? pm.byPro.get(r.proId) : undefined) : r.productId ? pm.byId.get(r.productId) : undefined;
      const proId = ch === 'ECOM' ? r.proId : r.proId || pr?.coreProId;
      switch (d) {
        case 'customer': return cu ? { key: cu.id, code: cu.code, label: cu.displayName } : ch === 'POS' && !r.customerId ? { key: 'walk-in', code: '-', label: 'ลูกค้าทั่วไป (หน้าร้าน)' } : { key: `ms:${r.cusMs}`, code: r.cusMs, label: r.customerName || r.cusMs };
        case 'customerType': return cu ? { key: cu.customerType.code, code: cu.customerType.code, label: cu.customerType.name } : { key: 'none', code: '-', label: ch === 'POS' ? 'ลูกค้าทั่วไป' : 'ไม่พบในข้อมูลหลัก' };
        case 'product': return pr ? { key: pr.id, code: pr.code, label: pr.nameTh } : { key: `pro:${proId}`, code: proId, label: r.productName || proId };
        case 'category': { const x = pr?.categories[0]?.category; return x ? { key: x.id, code: '', label: x.nameTh } : { key: 'none', code: '', label: 'ไม่มีหมวด' }; }
        case 'productType': return pr ? { key: pr.productType.code, code: pr.productType.code, label: pr.productType.nameTh } : { key: 'none', code: '', label: 'ไม่ระบุ' };
        case 'supplier': { const s = proId ? sup.get(proId) : undefined; return s ? { key: s.id, code: s.code, label: s.name } : { key: 'none', code: '', label: 'ยังไม่ตั้งผู้ขาย' }; }
        case 'seller': return ch === 'POS' ? { key: r.seller, code: r.seller, label: r.seller } : { key: 'none', code: '', label: NO_SELLER };
        case 'channel': return { key: ch, code: ch, label: CHANNEL_LABEL[ch] };
        case 'month': return { key: r.month, code: r.month, label: r.month };
        case 'day': return { key: r.day, code: r.day, label: r.day };
      }
      return { key: '?', code: '', label: '?' };
    };
    const acc = new Map<string, any>();
    const add = (r: any, ch: 'ECOM' | 'POS') => {
      const keys = by.map((d) => keyOf(d, r, ch));
      const k = keys.map((x) => x.key).join('|');
      const cur = acc.get(k) || { ...Object.fromEntries(by.map((d, i) => [d, keys[i]])), bills: 0, qtyBase: 0, amount: 0, lastAt: null as string | null, ECOM: 0, POS: 0 };
      cur.bills += r.bills || 0; cur.qtyBase += r.qtyBase || 0; cur.amount += r.amount || 0; cur[ch] += r.amount || 0;
      if (!cur.lastAt || new Date(r.lastAt) > new Date(cur.lastAt)) cur.lastAt = r.lastAt;
      acc.set(k, cur);
    };
    coreRows.forEach((r) => add(r, 'ECOM'));
    posRows.forEach((r) => add(r, 'POS'));
    const rows = Array.from(acc.values()).map((r) => ({ ...r, amount: r2(r.amount), ECOM: r2(r.ECOM), POS: r2(r.POS), qtyBase: Math.round(r.qtyBase * 1000) / 1000 })).sort((a, b) => b.amount - a.amount);
    return { from: f.from, to: f.to, by, dims: by.map((d) => ({ key: d, label: DIMS[d].label })), rows, totals: { amount: r2(rows.reduce((t, r) => t + r.amount, 0)), bills: rows.reduce((t, r) => t + r.bills, 0) }, warnings };
  }

  @Get('dims')
  @Can('cards.view')
  dims() {
    return Object.entries(DIMS).map(([key, v]) => ({ key, label: v.label, posOnly: !v.core && !!v.pos }));
  }

  // ---------- ลูกค้า × ราคา ----------
  // ราคาที่ลูกค้าได้จริงทุกหน่วย (ระดับราคาของลูกค้า + ราคาพิเศษ) ?q=&special=1&page=&pageSize=
  @Get('customers/:id/prices')
  @Can('cards.view')
  async customerPrices(@Param('id') id: string, @Query() q: any) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const customer = found(await this.prisma.customer.findUnique({ where: { id }, include: { priceLevel: true, customerType: true } }), 'ลูกค้า');
    const pageSize = Math.min(Math.max(Number(q.pageSize) || 30, 1), 100);
    const page = Math.max(1, Number(q.page) || 1);
    const s = String(q.q || '').trim();
    const specials = await this.prisma.customerPrice.findMany({ where: { customerId: id, endedAt: null }, select: { productId: true } });
    const where: any = {
      status: 'active',
      ...(q.special === '1' ? { id: { in: specials.map((x) => x.productId) } } : {}),
      ...(s ? { OR: [{ nameTh: { contains: s, mode: 'insensitive' } }, { code: { contains: s } }, { legacyCode: { contains: s } }, { coreProId: { contains: s } }] } : {}),
    };
    const [total, products] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({ where, orderBy: { nameTh: 'asc' }, skip: (page - 1) * pageSize, take: pageSize, include: { units: { where: { status: 'active', canSell: true }, include: { uom: true }, orderBy: { factorToBase: 'asc' } } } }),
    ]);
    const lines = products.flatMap((p) => p.units.map((u) => ({ productUnitId: u.id, qty: 1 })));
    const res = lines.length ? await this.pricing.resolve(this.prisma as any, { customerId: id, lines }) : { lines: [] as any[] };
    const byUnit = new Map<string, any>(res.lines.map((l: any) => [l.productUnitId, l] as [string, any]));
    const specialSet = new Set(specials.map((x) => x.productId));
    return {
      customer: { id: customer.id, code: customer.code, name: customer.displayName, priceLevel: { code: customer.priceLevel.code, name: customer.priceLevel.name }, customerType: customer.customerType.name },
      total, page, pageSize, specialCount: specialSet.size,
      rows: products.map((p) => ({
        productId: p.id, code: p.code, legacyCode: p.legacyCode, name: p.nameTh, hasSpecial: specialSet.has(p.id),
        units: p.units.map((u) => {
          const l: any = byUnit.get(u.id) || {};
          return { unitId: u.id, unit: u.label || u.uom.nameTh, factor: Number(u.factorToBase), price: l.price ?? null, levelPrice: l.levelPrice ?? null, source: l.source ?? null, error: l.error ?? null };
        }),
      })),
    };
  }

  // ---------- พนักงาน ----------
  // รายชื่อ = ผู้ขายหน้าร้าน (1 ปี) + เซลล์ประจำลูกค้า (customer.sales_rep_user)
  @Get('staff')
  @Can('cards.view')
  async staff() {
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const from = new Date(Date.parse(today) - 365 * 864e5).toISOString().slice(0, 10);
    const [pos, reps] = await Promise.all([
      this.sales('internal/sale-lines/group', { by: ['seller'], from, to: today, limit: 500 }).catch(() => ({ rows: [] })),
      this.prisma.customer.groupBy({ by: ['salesRepUser'], where: { salesRepUser: { not: null }, deletedAt: null }, _count: true }),
    ]);
    const m = new Map<string, any>();
    for (const r of pos.rows) m.set(r.seller, { username: r.seller, posBills: r.bills, posAmount: r.amount, lastSaleAt: r.lastAt, customers: 0 });
    for (const r of reps) { const u = r.salesRepUser!; m.set(u, { ...(m.get(u) || { username: u, posBills: 0, posAmount: 0, lastSaleAt: null }), customers: r._count }); }
    return Array.from(m.values()).sort((a, b) => b.posAmount - a.posAmount || b.customers - a.customers);
  }

  @Get('staff/:username/customers')
  @Can('cards.view')
  staffCustomers(@Param('username') username: string) {
    return this.prisma.customer.findMany({
      where: { salesRepUser: username, deletedAt: null }, take: 500, orderBy: { code: 'asc' },
      select: { id: true, code: true, legacyCode: true, displayName: true, status: true, customerType: { select: { name: true } }, priceLevel: { select: { name: true } } },
    });
  }
}
