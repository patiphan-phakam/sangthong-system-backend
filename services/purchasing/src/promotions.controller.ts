// โปรโมชั่นของแถม ฝั่งขาย (spec sales-promo v0.4) + รายงานยอดขาย (spec 7.3) + วิเคราะห์โปร (spec sales-promo ข้อ 7)
// โปรใช้ในรายงาน/วิเคราะห์ด้วยยอดขายรายเดือน (sales_monthly) + ผลจริงจากบิลของเรา (sales `internal/promo-usage`) + ส่งโปรที่อนุมัติแล้วให้ POS (`internal/promotions/active`) — ใบเบิกของแถมคืนอยู่ที่ claims.controller.ts
import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Actor, Can, CurrentActor, InternalKeyGuard, Public } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { promoAnalysis, monthRange, promoEffect, PromoLite } from './promo-calc';
import { loadSettings } from './settings.controller';
import { ServiceConfig } from './config';
import { fetchStock } from './stock-client';
import { budgetSets } from './claims';
import { salesPost } from './sales-client';

const SCOPES = ['products', 'supplier', 'department', 'any'];
const CHANNELS = ['หน้าร้าน', 'เว็บ', 'สายส่ง', 'ขนส่งเอกชน', 'ลูกค้าเครดิต'];
const CAPS = ['none', 'bill', 'customer', 'total'];
const iso = (d: Date) => d.toISOString().slice(0, 10);

function parsePromo(b: any) {
  const scopeType = str(b.scopeType, 'ขอบเขต', 20);
  need(SCOPES.includes(scopeType), 'ขอบเขตไม่ถูกต้อง');
  const scopeIds: string[] = scopeType === 'any' ? [] : Array.isArray(b.scopeIds) ? b.scopeIds.map((x: any) => str(x, 'ขอบเขต', 100)) : [];
  need(scopeType === 'any' || scopeIds.length > 0, 'เลือกสินค้า/บริษัท/แผนกของโปร');
  need(scopeType === 'products' || scopeIds.length <= 1, 'เลือกบริษัทหรือแผนกได้ 1 รายการ');
  need(scopeIds.length <= 200, 'สินค้าในโปรเกิน 200 รายการ');
  const countBy = b.countBy === 'amount' ? 'amount' : 'qty';
  const rewardType = b.rewardType === 'discount' ? 'discount' : 'free';
  const freeItems = rewardType === 'free' ? (Array.isArray(b.freeItems) ? b.freeItems : []).map((f: any, i: number) => ({
    proId: str(f.proId, `ของแถม ${i + 1}`, 100),
    qty: num(f.qty, `ของแถม ${i + 1} จำนวน`, { min: 0.001 }),
    unitName: str(f.unitName, `ของแถม ${i + 1} หน่วย`, 100),
    unitNum: num(f.unitNum ?? 1, `ของแถม ${i + 1} ตัวคูณ`, { min: 1 }),
    altProId: optStr(f.altProId, 100),
  })) : [];
  need(rewardType === 'discount' || freeItems.length > 0, 'ใส่ของแถมอย่างน้อย 1 รายการ');
  const channels = (Array.isArray(b.channels) ? b.channels : []).filter((c: any) => CHANNELS.includes(c));
  const capType = CAPS.includes(b.capType) ? b.capType : 'none';
  const funders = (Array.isArray(b.funders) ? b.funders : []).map((f: any, i: number) => {
    const kind = f.kind === 'money' ? 'money' : 'goods';
    return {
      supplierId: str(f.supplierId, `ผู้ออกงบ ${i + 1}`, 60),
      kind,
      qty: f.qty === undefined || f.qty === null ? null : num(f.qty, `ผู้ออกงบ ${i + 1} จำนวนของแถม`, { min: 0 }),
      money: kind === 'money' ? num(f.money, `ผู้ออกงบ ${i + 1} เงิน`, { min: 0 }) : null,
      note: optStr(f.note, 300),
    };
  });
  const startDate = date(b.startDate, 'วันเริ่ม');
  const endDate = date(b.endDate, 'วันสิ้นสุด');
  need(endDate >= startDate, 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
  return {
    name: str(b.name, 'ชื่อโปร', 200),
    scopeType, scopeIds, countBy,
    minValue: num(b.minValue, 'ขั้นต่ำ', { min: 0.01 }),
    unitName: countBy === 'qty' ? optStr(b.unitName, 100) : null,
    unitNum: countBy === 'qty' ? Math.max(1, Math.floor(Number(b.unitNum) || 1)) : 1,
    repeat: b.repeat !== false,
    rewardType,
    discountAmt: rewardType === 'discount' ? num(b.discountAmt, 'ส่วนลด (บาท)', { min: 0.01 }) : null,
    freeItems, channels, capType,
    capValue: capType === 'none' ? null : Math.floor(num(b.capValue, 'เพดาน (ชุด)', { min: 1 })),
    funders,
    claimable: !!b.claimable && funders.length > 0,
    startDate, endDate,
    note: optStr(b.note, 2000),
  };
}

@Controller()
export class PromotionsController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  // สินค้าในขอบเขตโปร (ใช้ตั้งค่าการซื้อรายสินค้าเพื่อแปลงบริษัท/แผนก → สินค้า)
  private async scopeProducts(p: { scopeType: string; scopeIds: any }): Promise<string[] | 'all'> {
    const ids = (p.scopeIds as string[]) || [];
    if (p.scopeType === 'any') return 'all';
    if (p.scopeType === 'products') return ids;
    const where = p.scopeType === 'supplier' ? { supplierId: ids[0] } : { departmentId: ids[0] };
    return (await this.prisma.productPurchaseSetting.findMany({ where, select: { proId: true } })).map((x) => x.proId);
  }

  // ให้ sales/POS: โปรที่อนุมัติแล้วและอยู่ในช่วงวันที่ (เวลาไทย) ของช่องทางนั้น — ขยายบริษัท/แผนกเป็นรายการ pro_id ให้ (spec sales-promo 4B)
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/promotions/active')
  async active(@Body() b: any) {
    const day = typeof b?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const d = new Date(`${day}T00:00:00Z`);
    const channel = typeof b?.channel === 'string' ? b.channel : null;
    const rows = await this.prisma.promotion.findMany({ where: { status: 'approved', startDate: { lte: d }, endDate: { gte: d } }, orderBy: { no: 'asc' } });
    const out = [];
    for (const p of rows) {
      const chs = (p.channels as string[]) || [];
      if (channel && chs.length && !chs.includes(channel)) continue;
      out.push({
        id: p.id, no: p.no, name: p.name, version: p.version, scopeType: p.scopeType, scope: await this.scopeProducts(p),
        countBy: p.countBy, minValue: n(p.minValue), unitName: p.unitName, unitNum: p.unitNum, repeat: p.repeat,
        rewardType: p.rewardType, discountAmt: p.discountAmt === null ? null : n(p.discountAmt), freeItems: p.freeItems,
        capType: p.capType, capValue: p.capValue, startDate: iso(p.startDate), endDate: iso(p.endDate), claimable: p.claimable,
        budgetSets: p.rewardType === 'free' ? budgetSets(p.funders as any) : null, // ของแถมจากบริษัทหมด = POS ไม่ให้อีก
      });
    }
    return { date: day, promotions: out };
  }

  // source: membersoft (ยกจาก MemberSoft) | manual (ตั้งในระบบนี้) · legacyActive=1 = เคยเปิดอยู่ใน MemberSoft · q = เลขโปร/ชื่อ
  @Get('promotions')
  async list(@Query() q: any) {
    const where: any = {};
    if (q.status) where.status = q.status;
    if (q.source === 'membersoft') where.source = 'membersoft';
    if (q.source === 'manual') where.source = null;
    if (q.legacyActive === '1') where.legacyActive = true;
    const text = String(q.q || '').trim();
    if (text) where.OR = [{ no: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }];
    // หน้าเดิมเรียกแบบไม่มีตัวกรอง → คืน array เหมือนเดิม (โปร MemberSoft ที่ยังปิดไม่ปนรายการ)
    if (!q.source && !q.legacyActive && !text && !q.status) where.NOT = { source: 'membersoft', status: 'draft' };
    return this.prisma.promotion.findMany({ where, orderBy: [{ startDate: 'desc' }, { no: 'desc' }], take: 300 });
  }

  // โปรที่ยกจาก MemberSoft: จำนวนตามสถานะ + ที่เคยเปิดอยู่แต่ยังปิด (ปุ่ม "เปิดทีเดียว")
  @Get('promotions-import/summary')
  async importSummary() {
    const rows = await this.prisma.promotion.groupBy({ by: ['status', 'legacyActive'], where: { source: 'membersoft' }, _count: { _all: true } });
    const count = (f: (r: any) => boolean) => rows.filter(f).reduce((t, r: any) => t + r._count._all, 0);
    return { total: count(() => true), draft: count((r) => r.status === 'draft'), approved: count((r) => r.status === 'approved'),
      legacyActiveDraft: count((r) => r.status === 'draft' && r.legacyActive) };
  }

  // เปิดโปร MemberSoft ทีเดียว (VAL-0028 R27-P1): draft → approved — ids ที่เลือก หรือ legacyActive = ทุกตัวที่เคยเปิดอยู่ใน MemberSoft
  @Can('promo.approve')
  @Post('promotions-import/approve')
  async bulkApprove(@Body() b: any, @CurrentActor() a: Actor) {
    const ids: string[] = Array.isArray(b.ids) ? b.ids.slice(0, 5000).map((x: any) => String(x)) : [];
    need(ids.length > 0 || b.legacyActive === true, 'เลือกโปร หรือส่ง legacyActive: true');
    const where: any = { source: 'membersoft', status: 'draft', ...(ids.length ? { id: { in: ids } } : { legacyActive: true }) };
    return this.prisma.$transaction(async (tx) => {
      const list = await tx.promotion.findMany({ where, select: { id: true, no: true } });
      if (!list.length) return { approved: 0 };
      const now = new Date();
      await tx.promotion.updateMany({ where: { id: { in: list.map((x) => x.id) }, status: 'draft' }, data: { status: 'approved', approvedBy: a.username, approvedAt: now } });
      for (const p of list) await audit(tx, a.username, 'PROMO', p.no, 'อนุมัติโปร (เปิดโปร MemberSoft ทีเดียว)', { from: 'draft', to: 'approved', bulk: list.length });
      return { approved: list.length };
    }, { timeout: 120_000 });
  }

  @Get('promotions/:id')
  async get(@Param('id') id: string) {
    const p = await this.prisma.promotion.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('ไม่พบโปร');
    const history = await this.prisma.auditLog.findMany({ where: { entity: 'PROMO', entityRef: p.no }, orderBy: { id: 'asc' } });
    const usage = await this.usage(p.id);
    const budget = p.rewardType === 'free' ? budgetSets(p.funders as any) : null;
    return {
      ...p, history, usage,
      // ได้มา / แจกไปแล้ว / เหลือ (ชุด) — หมด = "ของแถมหมด — จบโปร" (POS หยุดให้เอง)
      budget: budget === null ? null : { sets: budget, used: usage?.sets ?? null, left: usage ? Math.max(0, budget - usage.sets) : null },
      claimed: await this.prisma.promoClaimLine.aggregate({ where: { promotionId: p.id, voided: false }, _sum: { value: true }, _count: true }).then((x) => ({ lines: x._count, value: n(x._sum.value || 0) })),
    };
  }

  // ผลจริงจากบิล (sales) — ไม่ได้เชื่อม / ดึงไม่ได้ = null
  private async usage(id: string) {
    try {
      const r: any = await salesPost(this.config, 'promo-usage', { promotionIds: [id] }, true);
      return r?.promos?.[id] ?? null;
    } catch {
      return null;
    }
  }

  @Can('promo.edit')
  @Post('promotions')
  create(@Body() b: any, @CurrentActor() a: Actor) {
    const data = parsePromo(b);
    return this.prisma.$transaction(async (tx) => {
      const no = await nextDocNo(tx, 'PRM');
      const p = await tx.promotion.create({ data: { ...data, no, createdBy: a.username } as any });
      await audit(tx, a.username, 'PROMO', no, 'สร้างร่างโปร', { name: data.name });
      return p;
    });
  }

  // แก้โปรที่อนุมัติแล้ว → กลับไปรออนุมัติ (version ใหม่)
  @Can('promo.edit')
  @Put('promotions/:id')
  update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const data = parsePromo(b);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.promotion.findUnique({ where: { id } });
      need(p, 'ไม่พบโปร');
      need(p.status !== 'ended', 'โปรจบแล้ว แก้ไม่ได้ — สร้างโปรใหม่');
      const reapprove = p.status === 'approved' || p.status === 'pending';
      const next = await tx.promotion.update({
        where: { id },
        data: { ...data, ...(reapprove ? { status: 'pending', version: { increment: 1 }, approvedBy: null, approvedAt: null } : {}), rejectReason: null } as any,
      });
      await audit(tx, a.username, 'PROMO', p.no, reapprove ? 'แก้โปรที่อนุมัติแล้ว — รออนุมัติใหม่' : 'แก้ร่างโปร', { before: { ...p, history: undefined }, version: next.version });
      return next;
    });
  }

  @Can('promo.edit')
  @Post('promotions/:id/submit')
  submit(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.move(id, ['draft', 'rejected'], 'pending', a, 'ส่งให้พี่แจ็คอนุมัติ');
  }

  @Can('promo.approve')
  @Post('promotions/:id/approve')
  approve(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.move(id, ['pending', 'draft'], 'approved', a, 'อนุมัติโปร', { approvedBy: a.username, approvedAt: new Date() });
  }

  @Can('promo.approve')
  @Post('promotions/:id/reject')
  reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    return this.move(id, ['pending'], 'rejected', a, 'ไม่อนุมัติโปร', { rejectReason: reason }, { reason });
  }

  // จบโปรก่อนกำหนด (เช่น ของแถมหมด)
  @Can('promo.edit')
  @Post('promotions/:id/end')
  end(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    const today = new Date(`${iso(new Date())}T00:00:00Z`);
    return this.move(id, ['approved'], 'ended', a, 'จบโปร', { endDate: today }, { reason });
  }

  private move(id: string, from: string[], to: string, a: Actor, action: string, data: object = {}, detail: object = {}) {
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.promotion.findUnique({ where: { id } });
      if (!p) throw new NotFoundException('ไม่พบโปร');
      if (!from.includes(p.status)) throw new ConflictException(`ทำไม่ได้ในสถานะนี้ (${p.status})`);
      const next = await tx.promotion.update({ where: { id }, data: { status: to as any, ...data } });
      await audit(tx, a.username, 'PROMO', p.no, action, { from: p.status, to, ...detail });
      return next;
    });
  }

  // วิเคราะห์โปร: ยอดขายรายเดือนของสินค้าในโปร เทียบค่าเฉลี่ยก่อนโปร และเดือนเดียวกันปีก่อน
  @Get('promotions/:id/analysis')
  async analysis(@Param('id') id: string) {
    const p = await this.prisma.promotion.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('ไม่พบโปร');
    const s = await loadSettings(this.prisma);
    const scope = await this.scopeProducts(p);
    const start = iso(p.startDate).slice(0, 7);
    const months = monthRange(shift(start, -(s.promo_baseline_months + 12)), shift(iso(p.endDate).slice(0, 7), 3));
    const rows = await this.prisma.salesMonthly.groupBy({
      by: ['month'],
      where: { month: { gte: months[0], lte: months[months.length - 1] }, ...(scope === 'all' ? {} : { proId: { in: scope } }) },
      _sum: { amount: true, qtyBase: true },
    });
    const byMonth = Object.fromEntries(rows.map((r) => [r.month, { amount: n(r._sum.amount), qtyBase: n(r._sum.qtyBase) }]));
    return {
      promo: p,
      products: scope === 'all' ? null : scope.length,
      ...promoAnalysis({ startDate: iso(p.startDate), endDate: iso(p.endDate), byMonth, baselineMonths: s.promo_baseline_months, growthPct: s.promo_growth_pct, today: iso(new Date()) }),
      bills: billEffect(await this.usage(p.id), p),
    };
  }

  // รายงานยอดขาย รายบริษัท / แผนก / สินค้า + ผลของโปร (spec 7.3, sales-promo ข้อ 3)
  @Get('sales-report')
  async salesReport(@Query('from') from: string, @Query('to') to: string, @Query('groupBy') groupBy = 'supplier', @Query('supplierId') supplierId?: string, @Query('departmentId') departmentId?: string) {
    need(/^\d{4}-\d{2}$/.test(from || '') && /^\d{4}-\d{2}$/.test(to || '') && from <= to, 'เลือกช่วงเดือน (YYYY-MM)');
    const months = monthRange(from, to);
    need(months.length <= 36, 'ช่วงเดือนไม่เกิน 36 เดือน');
    need(['supplier', 'department', 'product'].includes(groupBy), 'groupBy ไม่ถูกต้อง');
    const settings = await this.prisma.productPurchaseSetting.findMany({ select: { proId: true, supplierId: true, departmentId: true } });
    const setOf = new Map(settings.map((x) => [x.proId, x]));
    const filterIds = supplierId || departmentId ? settings.filter((x) => (!supplierId || x.supplierId === supplierId) && (!departmentId || x.departmentId === departmentId)).map((x) => x.proId) : null;
    const sales = await this.prisma.salesMonthly.findMany({
      where: { month: { gte: from, lte: to }, ...(filterIds ? { proId: { in: filterIds } } : {}) },
      select: { proId: true, month: true, amount: true, qtyBase: true },
    });
    const sups = await this.prisma.supplier.findMany({ include: { departments: true } });
    const supName = new Map(sups.map((s) => [s.id, `${s.code} ${s.name}`]));
    const depName = new Map(sups.flatMap((s) => s.departments.map((d) => [d.id, `${s.code} · ${d.name}`] as [string, string])));
    const keyOf = (proId: string) => {
      const st = setOf.get(proId);
      if (groupBy === 'product') return { key: proId, label: proId, proId };
      if (groupBy === 'supplier') return st ? { key: st.supplierId, label: supName.get(st.supplierId) || st.supplierId } : { key: '-', label: 'ยังไม่ตั้งผู้ขาย' };
      return st?.departmentId ? { key: st.departmentId, label: depName.get(st.departmentId) || st.departmentId } : { key: st ? `${st.supplierId}:-` : '-', label: st ? `${supName.get(st.supplierId) || ''} · ไม่ระบุแผนก` : 'ยังไม่ตั้งผู้ขาย' };
    };
    const groups = new Map<string, any>();
    const totalByMonth: Record<string, number> = Object.fromEntries(months.map((m) => [m, 0]));
    for (const r of sales) {
      const k = keyOf(r.proId);
      const g = groups.get(k.key) || { ...k, total: 0, qtyBase: 0, byMonth: {} as Record<string, number>, byMonthQty: {} as Record<string, number>, proIds: new Set<string>() };
      const amt = n(r.amount);
      g.total += amt;
      g.qtyBase += n(r.qtyBase);
      g.byMonth[r.month] = (g.byMonth[r.month] || 0) + amt;
      g.byMonthQty[r.month] = (g.byMonthQty[r.month] || 0) + n(r.qtyBase);
      g.proIds.add(r.proId);
      totalByMonth[r.month] += amt;
      groups.set(k.key, g);
    }
    // ผลของโปร: เฉพาะโปรที่อนุมัติแล้ว/จบแล้ว ที่ช่วงทับเดือนในรายงาน
    const promos = await this.prisma.promotion.findMany({
      where: { status: { in: ['approved', 'ended'] }, startDate: { lte: new Date(`${to}-28T00:00:00Z`) }, endDate: { gte: new Date(`${from}-01T00:00:00Z`) } },
    });
    const lite: PromoLite[] = [];
    for (const p of promos) lite.push({ id: p.id, no: p.no, name: p.name, start: iso(p.startDate), end: iso(p.endDate), products: await this.scopeProducts(p) });
    const effect = promoEffect(months, sales.map((r) => ({ proId: r.proId, month: r.month, amount: n(r.amount) })), lite);
    // เทียบเดือนล่าสุดของช่วง (to) กับ เดือนเดียวกันปีก่อน และค่าเฉลี่ย 6 เดือนก่อนหน้า (พี่แจ็ค 2026-11-26)
    const lastYearMonth = shift(to, -12);
    const avgMonths = monthRange(shift(to, -6), shift(to, -1));
    const cmpRows = await this.prisma.salesMonthly.findMany({
      where: { month: { in: [lastYearMonth, to, ...avgMonths] }, ...(filterIds ? { proId: { in: filterIds } } : {}) },
      select: { proId: true, month: true, amount: true, qtyBase: true },
    });
    const synced = new Set((await this.prisma.salesMonthly.findMany({ where: { month: { in: [lastYearMonth, ...avgMonths] } }, distinct: ['month'], select: { month: true } })).map((x) => x.month));
    const avgAvailable = avgMonths.filter((m) => synced.has(m)).length;
    const cmp = new Map<string, { cur: Pair; lastYear: Pair; sum: Pair }>();
    for (const r of cmpRows) {
      const key = keyOf(r.proId).key;
      const c = cmp.get(key) || { cur: zero(), lastYear: zero(), sum: zero() };
      const add = (t: Pair) => { t.amount += n(r.amount); t.qtyBase += n(r.qtyBase); };
      if (r.month === to) add(c.cur);
      if (r.month === lastYearMonth) add(c.lastYear);
      if (avgMonths.includes(r.month)) add(c.sum);
      cmp.set(key, c);
    }
    const compareOf = (key: string) => {
      const c = cmp.get(key) || { cur: zero(), lastYear: zero(), sum: zero() };
      return {
        cur: c.cur,
        lastYear: synced.has(lastYearMonth) ? c.lastYear : null,
        avg: avgAvailable ? { amount: round2(c.sum.amount / avgAvailable), qtyBase: round2(c.sum.qtyBase / avgAvailable) } : null,
      };
    };
    // สต๊อกคงเหลือ (ขายได้) ปัจจุบัน จาก inventory — ถ้าดึงไม่ได้ส่ง null (ไม่ทำให้รายงานล่ม)
    let stock: Record<string, { sellable: number; total: number }> | null = null;
    try { stock = await fetchStock(this.config, Array.from(new Set(sales.map((r) => r.proId)))); } catch { stock = null; }
    const rows = Array.from(groups.values()).map(({ proIds, ...g }) => ({
      ...g,
      total: round2(g.total),
      byMonth: Object.fromEntries(Object.entries(g.byMonth).map(([m, v]) => [m, round2(v as number)])),
      byMonthQty: Object.fromEntries(Object.entries(g.byMonthQty).map(([m, v]) => [m, Math.round((v as number) * 1000) / 1000])),
      compare: compareOf(g.key),
      sellableBase: stock ? Array.from(proIds as Set<string>).reduce((t, id) => t + (stock![id]?.sellable ?? 0), 0) : null,
    }));
    rows.sort((a, b) => b.total - a.total);
    return { months, groupBy, compareInfo: { month: to, lastYearMonth, avgMonths: avgAvailable }, rows, totalByMonth: Object.fromEntries(Object.entries(totalByMonth).map(([m, v]) => [m, round2(v)])), effect, promos: lite.map(({ products, ...x }) => ({ ...x, products: products === 'all' ? null : products.length })) };
  }
}

type Pair = { amount: number; qtyBase: number };
const zero = (): Pair => ({ amount: 0, qtyBase: 0 });
const round2 = (x: number) => Math.round(x * 100) / 100;
function shift(month: string, k: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + k, 1));
  return d.toISOString().slice(0, 7);
}

// ผลจากบิลของเรา (spec sales-promo ข้อ 7): กำไรขั้นต้นของสินค้าในโปรในบิลที่ได้โปร, ต้นทุนของแถม (หักที่ลูกค้าคืน),
// ส่วนที่บริษัทออก (เคลมได้ = ไม่นับเป็นต้นทุนร้าน), ส่วนลดจากโปร, กำไรสุทธิ = กำไรขั้นต้น − ของแถมที่ร้านออก − ส่วนลด + หักมูลค่าของแถมตอนคืน
function billEffect(u: any, p: any) {
  if (!u) return null;
  const funded = p.funders?.length && p.claimable ? u.freeCost : 0;
  const shopFree = round2(u.freeCost - funded);
  const gross = round2(u.salesAmount - u.salesCost);
  return {
    bills: u.bills, sets: u.sets, salesAmount: u.salesAmount, grossProfit: gross, freeCost: u.freeCost, fundedCost: round2(funded), shopFreeCost: shopFree,
    discount: u.discount, deducted: u.deducted, netProfit: round2(gross - shopFree - u.discount + u.deducted), firstAt: u.firstAt, lastAt: u.lastAt,
  };
}
