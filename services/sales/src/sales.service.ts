// คำนวณบิล: หาราคาจาก master-data → รวมยอด/VAT ตามกฎใน rules.ts
import { BadRequestException, Injectable } from '@nestjs/common';
import { Actor } from './common/auth';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { allergyHits, availableBalance, earnPoints, redeemCheck, toProgram, toRule } from './loyalty';
import { effectiveRules, mergeRules, ruleFor } from './pharmacy';
import { computeTotals, r2, VatMode, cashRound } from './rules';
import { choosePromos, evalPromo, PromoDef, rewardUnit } from './promo';
import { MasterClient, PromoClient, isUuid } from './support';

export interface LineIn {
  productUnitId: string;
  qty: number;
  unitPrice?: number | null; // แก้ราคาเอง (ว่าง = ราคาระบบ)
  discountPerUnit?: number | null;
  lotNo?: string | null;
  expDate?: string | null;
  labelUsage?: string | null; // วิธีใช้บนฉลาก (ว่าง = ตามข้อมูลยา)
  free?: boolean | null; // ของแถม: ราคา 0 ตัดสต๊อกปกติ (แถมนอกโปรต้องมีสิทธิ์ pos.free_gift + เหตุผล)
  freeReason?: string | null;
  promoId?: string; // ภายใน: บรรทัดของแถมที่ระบบใส่ตามโปร (ค่าที่หน้าบ้านส่งมาถูกทิ้ง)
}

export interface BillIn {
  customerId?: string | null;
  priceLevel?: string | null;
  vatMode?: VatMode | null;
  billDiscount?: number | null;
  redeemPoints?: number | null; // ใช้แต้มเป็นส่วนลด
  lines: LineIn[];
  promoChoice?: string[] | null; // โปรที่คนเปิดบิลเลือก เมื่อหลายโปรใช้สินค้าซ้อนกัน (ว่าง = ระบบเลือก)
  promoRemoved?: { promotionId: string; proId: string; reason: string }[] | null; // เอาของแถมอัตโนมัติออก (ต้องมีเหตุผล)
}

@Injectable()
export class SaleCalc {
  constructor(private master: MasterClient, private prisma: PrismaService, private promos: PromoClient) {}

  // คืนบรรทัดพร้อมราคา/คำเตือน + ยอดรวม (ไม่บันทึก)
  // canHealth = เห็นชื่อยาที่แพ้ (ไม่มีสิทธิ์ = เห็นแค่ว่ามีประวัติแพ้)
  async quote(b: BillIn, s: Record<string, any>, opt: { canHealth?: boolean; now?: Date } = {}) {
    need(Array.isArray(b?.lines), 'lines ต้องเป็นรายการ');
    const input: BillIn = { ...b, lines: b.lines.map((l) => ({ ...l, promoId: undefined })) };
    const q0: any = await this.calc(input, s, opt, 0);
    const promo = await this.planPromos(input, q0, s, opt.now || new Date());
    if (!promo || (!promo.lines.length && !promo.discount)) return { ...q0, promo };
    const q: any = await this.calc({ ...input, lines: [...input.lines, ...promo.lines] }, s, opt, promo.discount);
    return { ...q, promo: { ...promo, lines: undefined } };
  }

  // แก้ไขบิล: คิดใหม่โดยไม่วางแผนโปรใหม่ — ส่วนลดจากโปร/แต้มคงยอดเดิม (fixedDiscount) · บรรทัดของแถมตามโปรเดิมคง promotionId (keepPromoIds)
  async quoteEdit(b: BillIn, s: Record<string, any>, opt: { canHealth?: boolean; now?: Date }, fixedDiscount: number, keepPromoIds: string[]) {
    need(Array.isArray(b?.lines), 'lines ต้องเป็นรายการ');
    const input: BillIn = { ...b, redeemPoints: 0, lines: b.lines.map((l) => ({ ...l, promoId: l.promoId && keepPromoIds.includes(String(l.promoId)) ? String(l.promoId) : undefined })) };
    return this.calc(input, s, opt, fixedDiscount) as Promise<any>;
  }

  // โปรของแถมอัตโนมัติ (spec sales-promo 4B): นับจากบรรทัดขายปกติที่ไม่มี error → เลือกโปร → บรรทัดของแถม/ส่วนลด
  private async planPromos(b: BillIn, q0: any, s: Record<string, any>, now: Date) {
    const channel = String(s.promo_channel || '').trim();
    if (!channel) return null;
    const day = new Date(now.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
    let defs: PromoDef[] | null;
    try {
      defs = await this.promos.active(channel, day);
    } catch (e) {
      return { error: `ดึงโปรไม่ได้ — บิลนี้ไม่ได้คิดของแถมอัตโนมัติ (${(e as Error).message})`, results: [], applied: [], conflictIds: [], discount: 0, lines: [] as LineIn[], removed: [] };
    }
    if (!defs?.length) return null;
    const buy = q0.lines.filter((l: any) => l.lineType === 'normal' && !l.errors.length).map((l: any) => ({ stockProId: String(l.stockProId), qtyBase: l.qtyBase, net: l.lineTotal }));
    const customerId = isUuid(b.customerId) ? (b.customerId as string) : null;
    const usage = await this.promoUsage(defs.filter((d) => d.capType === 'customer' || d.capType === 'total' || (d.budgetSets !== undefined && d.budgetSets !== null)).map((d) => d.id), customerId);
    const results = defs.map((d) => evalPromo(d, buy, usage, customerId));
    const choice = Array.isArray(b.promoChoice) ? b.promoChoice.map(String) : null;
    const { applied, conflictIds } = choosePromos(results, choice);
    const removed = (Array.isArray(b.promoRemoved) ? b.promoRemoved : []).filter((x) => x && x.promotionId && x.proId).map((x) => ({ promotionId: String(x.promotionId), proId: String(x.proId), reason: String(x.reason || '').trim().slice(0, 300) }));
    // ของแถม: สินค้าหลัก ถ้าสต๊อกไม่พอและมีของแถมสำรอง → ใช้ตัวสำรอง (หน่วย/จำนวนเดิม)
    const rewards: { promo: PromoDef; item: any; sets: number }[] = [];
    let discount = 0;
    const discountBy: Record<string, number> = {};
    for (const r of applied) {
      const d = defs.find((x) => x.id === r.id)!;
      if (d.rewardType === 'discount') {
        discountBy[d.id] = r2(Number(d.discountAmt || 0) * r.sets);
        discount += discountBy[d.id];
      }
      else for (const item of d.freeItems || []) rewards.push({ promo: d, item, sets: r.sets });
    }
    const coreIds = Array.from(new Set(rewards.flatMap((x) => [x.item.proId, x.item.altProId].filter(Boolean)))) as string[];
    const [prods, stock]: [any[], Record<string, number>] = coreIds.length
      ? await Promise.all([this.master.productsByStockId(coreIds), this.promos.sellable(coreIds)])
      : [[], {}];
    const lines: LineIn[] = [];
    const notes: string[] = [];
    for (const { promo, item, sets } of rewards) {
      if (removed.some((x) => x.promotionId === promo.id && (x.proId === item.proId || x.proId === item.altProId))) continue;
      const pick = (proId: string) => {
        const p = prods.find((x) => x.coreProId === proId) || prods.find((x) => !x.coreProId && x.code === proId);
        const u = p ? rewardUnit(p.units || [], item.unitName, Number(item.unitNum || 1), Number(item.qty) * sets) : null;
        return u ? { proId, p, ...u } : null;
      };
      let use = pick(item.proId);
      const need = use ? use.qty * use.factor : 0;
      if (item.altProId && (!use || (stock[item.proId] !== undefined && stock[item.proId] < need))) {
        const alt = pick(item.altProId);
        if (alt && (stock[item.altProId] ?? 0) >= alt.qty * alt.factor) {
          notes.push(`${promo.no}: ${use?.p?.nameTh || item.proId} ไม่พอ — ใช้ของแถมสำรอง ${alt.p?.nameTh || item.altProId}`);
          use = alt;
        }
      }
      if (!use) {
        notes.push(`${promo.no}: ไม่พบสินค้าของแถม ${item.proId} ในข้อมูลหลัก`);
        continue;
      }
      lines.push({ productUnitId: use.unitId, qty: use.qty, free: true, promoId: promo.id });
    }
    return {
      error: null as string | null,
      results: results.filter((r) => r.progress > 0).map((r) => ({ ...r, applied: applied.some((a) => a.id === r.id) })),
      applied: applied.map((r) => {
        const d = defs!.find((x) => x.id === r.id)!;
        // เงื่อนไข ณ ตอนขาย — เก็บกับบิล (sale_promotion.rule) ใช้ตอนรับคืน
        return { id: r.id, no: r.no, name: r.name, sets: r.sets, version: d.version ?? 1, rule: { countBy: d.countBy, threshold: r.threshold, repeat: d.repeat, products: r.products } };
      }),
      conflictIds, discount: r2(discount), discountBy, lines, removed, notes,
    };
  }

  // ชุดที่ให้ไปแล้ว (บิลชำระแล้ว ไม่นับบิลยกเลิก) — ใช้กับเพดานต่อลูกค้า/รวมทั้งโปร
  private async promoUsage(ids: string[], customerId: string | null) {
    const usage = { total: {} as Record<string, number>, customer: {} as Record<string, number> };
    if (!ids.length) return usage;
    const rows: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT sp.promotion_id::text AS id, SUM(sp.sets)::int AS total, SUM(CASE WHEN sp.customer_id = $2::uuid THEN sp.sets ELSE 0 END)::int AS cust
         FROM sale_promotion sp JOIN sale s ON s.id = sp.sale_id
        WHERE s.status = 'paid' AND sp.promotion_id = ANY($1::uuid[]) GROUP BY sp.promotion_id`,
      ids, customerId,
    );
    for (const r of rows) { usage.total[r.id] = Number(r.total); usage.customer[r.id] = Number(r.cust); }
    return usage;
  }

  private async calc(b: BillIn, s: Record<string, any>, opt: { canHealth?: boolean; now?: Date }, promoDiscount: number) {
    need(b.lines.length <= 300, 'บิลหนึ่งไม่เกิน 300 รายการ');
    const vatMode: VatMode = (b.vatMode || s.vat_mode) as VatMode;
    need(['inclusive', 'exclusive', 'none'].includes(vatMode), 'vatMode ไม่ถูกต้อง');
    const priceLevel = b.priceLevel || s.default_price_level || null;
    const channel = s.sales_channel || null;
    for (const l of b.lines) {
      need(isUuid(l.productUnitId), 'productUnitId ไม่ถูกต้อง');
      need(Number(l.qty) > 0 && Number(l.qty) < 1e6, 'จำนวนต้องมากกว่า 0');
    }
    // บิลว่าง: ไม่ต้องหาราคา แต่ยังคืนแต้ม/ข้อมูลแพ้ยาของลูกค้า (แสดงทันทีที่เลือกลูกค้า)
    const res = b.lines.length
      ? await this.master.resolve({ customerId: b.customerId || null, channel, priceLevel, lines: b.lines.map((l) => ({ productUnitId: l.productUnitId, qty: Number(l.qty) })) })
      : { lines: [] as any[], priceLevel: priceLevel || '', customerId: b.customerId || null };
    const ids = Array.from(new Set(res.lines.filter((x: any) => x.productId).map((x: any) => x.productId))) as string[];
    const [products, ctlRow]: [any[], any] = await Promise.all([
      ids.length ? this.master.products(ids) : Promise.resolve([]),
      this.prisma.appSetting.findUnique({ where: { key: 'pos.control_rules' } }),
    ]);
    const ctlRules = effectiveRules(ctlRow?.value);
    const lines = b.lines.map((l, i) => {
      const r = res.lines[i];
      const p = products.find((x) => x.id === r.productId);
      const free = l.free === true;
      const saleMode = p?.saleMode || 'normal';
      // ราคาที่ส่งมาเท่าราคาระบบ = ไม่นับเป็นแก้ราคา (แก้ไขบิลส่งราคาเดิมกลับมาทุกบรรทัด)
      const manual = !free && l.unitPrice !== undefined && l.unitPrice !== null && String(l.unitPrice) !== '' && !(r.price !== null && r.price !== undefined && Math.abs(r2(Number(l.unitPrice)) - Number(r.price)) < 0.005);
      const listPrice = r.price ?? null; // ของแถม: เก็บราคาปกติไว้ทำรายงาน (ถ้ามี)
      const unitPrice = free ? 0 : manual ? r2(Number(l.unitPrice)) : listPrice;
      const disc = free ? 0 : r2(Number(l.discountPerUnit || 0));
      const errors: string[] = [];
      if (r.error && !r.productId) errors.push(r.error);
      if (saleMode === 'not_for_sale') errors.push('สินค้านี้ไม่ขาย (ของรางวัล)');
      if (saleMode === 'freebie_only' && !free) errors.push('สินค้าของแถม — ใส่เป็นของแถมเท่านั้น');
      if (!free && (unitPrice === null || unitPrice === undefined)) errors.push(r.error || 'ยังไม่มีราคา — กรอกราคาเอง');
      if (unitPrice !== null && !(unitPrice >= 0)) errors.push('ราคาไม่ถูกต้อง');
      if (!(disc >= 0)) errors.push('ส่วนลดต้องไม่ติดลบ');
      if (unitPrice !== null && disc > unitPrice) errors.push('ส่วนลดมากกว่าราคา');
      const net = unitPrice === null ? null : r2(unitPrice - disc);
      const vatRate = Number(r.vatRate ?? 0);
      // เทียบทุนแบบก่อน VAT ต่อหน่วยฐาน (เหมือน master-data) — ใช้ราคาจริงหลังส่วนลด
      const perBaseExVat = net === null || !r.factorToBase ? null : (r.priceIncludesVat !== false && vatMode !== 'none' ? net / (1 + vatRate / 100) : net) / Number(r.factorToBase);
      const belowCost = !free && r.avgCostPerBase !== null && r.avgCostPerBase !== undefined && perBaseExVat !== null ? perBaseExVat < Number(r.avgCostPerBase) - 0.00005 : false;
      return {
        idx: i,
        productId: r.productId,
        productCode: r.productCode,
        stockProId: p?.coreProId || r.productCode,
        name: p?.nameTh || r.productCode || '',
        productUnitId: l.productUnitId,
        unitName: r.unit,
        factorToBase: r.factorToBase,
        qty: Number(l.qty),
        qtyBase: Math.round(Number(l.qty) * Number(r.factorToBase || 1) * 1000) / 1000,
        priceLevel: r.priceLevel || priceLevel,
        listPrice,
        priceSource: manual ? 'MANUAL' : r.source || null,
        manualPrice: manual,
        unitPrice: unitPrice ?? 0,
        discountPerUnit: disc,
        vatRate,
        avgCostPerBase: r.avgCostPerBase ?? null,
        belowCost,
        // คีย์ราคา/ส่วนลดเองจนต่ำกว่าทุน = ติดล็อก (ต้องผู้มีสิทธิ์ปลดล็อก — src/below-cost.ts)
        priceLocked: belowCost && (manual || disc > 0),
        pricePerBaseExVat: perBaseExVat,
        lotNo: l.lotNo || null,
        expDate: l.expDate || null,
        // ยา: ข้อมูลฉลาก + กฎยาควบคุมตามประเภทยาตามกฎหมาย
        drug: p?.drug ?? null,
        legalClass: p?.drug?.legalClass ?? null,
        labelUsage: p?.drug ? (l.labelUsage ? String(l.labelUsage).slice(0, 500) : p.drug.usage ?? null) : null,
        control: ruleFor(ctlRules, p?.drug?.legalClass),
        saleMode,
        lineType: free ? 'free_gift' : 'normal',
        promotionId: (l.promoId as string | undefined) ?? null,
        autoApplied: !!l.promoId,
        freeReason: free && l.freeReason ? String(l.freeReason).trim().slice(0, 300) || null : null,
        warnings: [...(r.warnings || []), ...(belowCost ? ['ขายต่ำกว่าทุน'] : [])],
        errors,
      };
    });
    const tl = lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice, discountPerUnit: l.discountPerUnit, vatRate: l.vatRate }));
    const manual = Number(b.billDiscount || 0);
    const t0 = computeTotals(tl, vatMode, manual + promoDiscount);
    const now = opt.now || new Date();
    const customerId = isUuid(b.customerId) ? (b.customerId as string) : null;

    // ---------- ลูกค้า: แต้ม + แพ้ยา ----------
    let loyalty: any = null;
    let health: any = null;
    let pointsDiscount = 0;
    if (customerId) {
      const [cust, progRow, h] = await Promise.all([
        this.master.customers([customerId]).then((r: any[]) => r[0] || null).catch(() => null),
        this.prisma.loyaltyProgram.findFirst({ where: { active: true }, include: { rules: { where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] } } }),
        this.prisma.customerHealth.findUnique({ where: { customerId } }),
      ]);
      if (progRow) {
        const prog = toProgram(progRow);
        const eligible = !!cust && (!prog.eligibleTypes || prog.eligibleTypes.includes(cust.customerType));
        const balance = eligible ? await availableBalance(this.prisma as any, customerId, now) : 0;
        const want = r2(Number(b.redeemPoints || 0));
        const red = eligible ? redeemCheck(prog, want, balance, t0.total) : { discount: 0, error: want ? 'ลูกค้านี้ไม่อยู่ในโปรแกรมแต้ม' : undefined };
        pointsDiscount = red.error ? 0 : red.discount;
        loyalty = { programId: progRow.id, name: progRow.name, eligible, balance, redeemValue: prog.redeemValue, redeemMin: prog.redeemMin, redeemMaxPct: prog.redeemMaxPct, redeem: { points: red.error ? 0 : want, discount: pointsDiscount, error: red.error || null }, earn: 0, applied: [] as any[], _prog: prog, _rules: progRow.rules.map(toRule), _cust: cust };
      }
      const allergies: any[] = (h?.allergies as any[]) || [];
      health = { hasAllergy: allergies.length > 0, hasCondition: ((h?.conditions as any[]) || []).length > 0, consent: !!h?.consentAt, allergyLines: 0 };
      if (allergies.length)
        lines.forEach((l: any) => {
          const hits = allergyHits(allergies, products.find((x) => x.id === l.productId) || null);
          if (!hits.length) return;
          health.allergyLines++;
          l.allergy = opt.canHealth ? hits.map((a) => a.name) : ['(ซ่อน)'];
          l.warnings.push(opt.canHealth ? `ลูกค้าแพ้: ${hits.map((a) => a.name).join(', ')}` : 'ลูกค้ามีประวัติแพ้ยา — ให้เภสัชกรตรวจ');
        });
    }
    const totals = pointsDiscount ? computeTotals(tl, vatMode, manual + promoDiscount + pointsDiscount) : t0;
    lines.forEach((l: any, i) => (l.lineTotal = totals.lines[i].lineTotal));
    if (loyalty?.eligible) {
      const share = totals.itemsTotal > 0 ? totals.total / totals.itemsTotal : 0;
      const bk = new Date(now.getTime() + 7 * 3600e3);
      const e = earnPoints(loyalty._prog, loyalty._rules,
        lines.filter((l: any) => l.lineType !== 'free_gift').map((l: any) => { const p = products.find((x) => x.id === l.productId); return { productCode: l.productCode, categoryIds: p?.categoryIds || [], brand: p?.brand ?? null, amount: l.lineTotal * share }; }), // ของแถมไม่ได้แต้ม
        { customerType: loyalty._cust?.customerType ?? null, groupIds: loyalty._cust?.groupIds || [], billTotal: totals.total, date: bk.toISOString().slice(0, 10), weekday: bk.getUTCDay() });
      loyalty.earn = e.points;
      loyalty.applied = e.applied;
    }
    if (loyalty) { delete loyalty._prog; delete loyalty._rules; delete loyalty._cust; }
    // ยาควบคุมในบิล: ช่องที่ต้องถาม/บังคับ (รวมทุกรายการ เอาที่เข้มสุด)
    const ctlLines = lines.filter((l: any) => l.control);
    const control = ctlLines.length ? { fields: mergeRules(ctlLines.map((l: any) => l.control)), lines: ctlLines.map((l: any) => l.idx) } : null;
    // ยอดที่ต้องรับถ้าจ่ายเงินสดล้วน (ปัดเศษตามค่าตั้ง cash_rounding) — จ่ายช่องทางอื่น/แยกจ่าย = ยอดเต็ม
    const cashPayable = cashRound(totals.total, s.cash_rounding);
    // ส่วนลดท้ายบิล = ให้เอง → โปร → แต้ม (ตัดตามลำดับเมื่อเกินยอด)
    const manualDiscount = Math.min(Math.max(manual, 0), totals.billDiscount);
    const promoDiscountApplied = r2(Math.min(promoDiscount, totals.billDiscount - manualDiscount));
    return { vatMode, priceLevel: res.priceLevel, channel, customerId: res.customerId, lines, totals, cashPayable, manualDiscount, promoDiscount: promoDiscountApplied, loyalty, health, control };
  }

  static assertSellable(q: any) {
    const bad = q.lines.find((l: any) => l.errors.length);
    if (bad) throw new BadRequestException(`รายการที่ ${bad.idx + 1} (${bad.name || bad.productCode || ''}): ${bad.errors.join(', ')}`);
  }

  // ของแถมนอกโปร: ต้องมีสิทธิ์ pos.free_gift + เหตุผล (ตรวจตอนชำระ — พักบิลได้ไม่ต้องมี)
  static assertFreeGifts(q: any, canFree: boolean) {
    const manual = q.lines.filter((l: any) => l.lineType === 'free_gift' && !l.promotionId);
    if (!manual.length) return;
    if (!canFree) throw new BadRequestException(`รายการที่ ${manual[0].idx + 1}: แถมนอกโปรต้องมีสิทธิ์ "ให้ของแถมนอกโปร"`);
    const noReason = manual.find((l: any) => !l.freeReason);
    if (noReason) throw new BadRequestException(`รายการที่ ${noReason.idx + 1}: แถมนอกโปรต้องใส่เหตุผล`);
  }

  // เอาของแถมตามโปรออกต้องมีเหตุผล
  static assertPromo(q: any) {
    const bad = (q.promo?.removed || []).find((x: any) => !x.reason);
    if (bad) throw new BadRequestException('เอาของแถมตามโปรออกต้องใส่เหตุผล');
  }

  // แถวโปรที่บิลได้ (บันทึกตอนชำระ — ใช้นับเพดาน/รายงาน)
  static promoRows(q: any, customerId: string | null) {
    const discountOf = (id: string) => (q.promo?.discountBy?.[id] ?? 0);
    return (q.promo?.applied || []).map((a: any) => ({
      promotionId: a.id, promoNo: a.no, name: String(a.name).slice(0, 200), version: a.version, sets: a.sets, discount: discountOf(a.id), customerId,
      removed: (q.promo.removed || []).filter((x: any) => x.promotionId === a.id),
      rule: a.rule ?? null,
    }));
  }

  static lineRows(q: any) {
    return q.lines.map((l: any) => ({
      idx: l.idx,
      productId: l.productId,
      productCode: l.productCode,
      stockProId: String(l.stockProId),
      name: String(l.name).slice(0, 250),
      unitId: l.productUnitId,
      unitName: String(l.unitName || '').slice(0, 60),
      factorToBase: l.factorToBase,
      qty: l.qty,
      qtyBase: l.qtyBase,
      priceLevel: l.priceLevel,
      listPrice: l.listPrice,
      priceSource: l.priceSource,
      unitPrice: l.unitPrice,
      discountPerUnit: l.discountPerUnit,
      lineTotal: l.lineTotal,
      vatRate: l.vatRate,
      avgCostPerBase: l.avgCostPerBase,
      belowCost: l.belowCost,
      lotNo: l.lotNo,
      expDate: l.expDate ? new Date(l.expDate) : null,
      legalClass: l.legalClass,
      labelUsage: l.labelUsage,
      lineType: l.lineType,
      promotionId: l.promotionId,
      autoApplied: l.autoApplied,
      freeReason: l.freeReason,
    }));
  }

  static headerTotals(q: any) {
    const t = q.totals;
    // billDiscount = ส่วนลดที่ให้เอง; ส่วนลดจากแต้มแยกเป็น pointsDiscount (รวมกันแล้ว = ส่วนลดท้ายบิลที่คิดใน totals)
    return {
      priceLevel: q.priceLevel, vatMode: q.vatMode, itemsTotal: t.itemsTotal, billDiscount: q.manualDiscount ?? t.billDiscount, beforeVat: t.beforeVat, vatAmount: t.vatAmount, exemptAmount: t.exemptAmount, total: t.total,
      promoDiscount: q.promoDiscount || 0, pointsRedeemed: q.loyalty?.redeem?.points || 0, pointsDiscount: q.loyalty?.redeem?.discount || 0, pointsEarned: q.loyalty?.earn || 0,
    };
  }

  // สรุปสิ่งที่ "ไม่ปกติ" ลง log: แก้ราคาเอง ส่วนลด ขายต่ำกว่าทุน
  static notable(q: any) {
    const out: any[] = [];
    for (const l of q.lines) {
      if (l.manualPrice) out.push({ line: l.idx + 1, product: l.productCode, kind: 'แก้ราคา', from: l.listPrice, to: l.unitPrice });
      if (l.discountPerUnit > 0) out.push({ line: l.idx + 1, product: l.productCode, kind: 'ส่วนลด/ชิ้น', amount: l.discountPerUnit });
      if (l.belowCost) out.push({ line: l.idx + 1, product: l.productCode, kind: 'ต่ำกว่าทุน', price: l.unitPrice - l.discountPerUnit });
      if (l.lineType === 'free_gift') out.push({ line: l.idx + 1, product: l.productCode, kind: l.promotionId ? 'ของแถมตามโปร' : 'ของแถมนอกโปร', qty: l.qty, unit: l.unitName, reason: l.freeReason });
    }
    if (q.manualDiscount > 0) out.push({ kind: 'ส่วนลดท้ายบิล', amount: q.manualDiscount });
    for (const a of q.promo?.applied || []) out.push({ kind: 'โปร', promo: a.no, sets: a.sets });
    if (q.promoDiscount > 0) out.push({ kind: 'ส่วนลดจากโปร', amount: q.promoDiscount });
    for (const x of q.promo?.removed || []) out.push({ kind: 'เอาของแถมตามโปรออก', promotionId: x.promotionId, product: x.proId, reason: x.reason });
    if (q.loyalty?.redeem?.points > 0) out.push({ kind: 'ใช้แต้ม', points: q.loyalty.redeem.points, amount: q.loyalty.redeem.discount });
    if (q.health?.allergyLines > 0) out.push({ kind: 'แพ้ยา', lines: q.lines.filter((l: any) => l.allergy).map((l: any) => l.idx + 1) });
    return out;
  }
}

export const actorName = (a: Actor) => a.username;
