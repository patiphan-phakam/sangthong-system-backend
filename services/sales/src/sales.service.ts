// คำนวณบิล: หาราคาจาก master-data → รวมยอด/VAT ตามกฎใน rules.ts
import { BadRequestException, Injectable } from '@nestjs/common';
import { Actor } from './common/auth';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { allergyHits, availableBalance, earnPoints, redeemCheck, toProgram, toRule } from './loyalty';
import { effectiveRules, mergeRules, ruleFor } from './pharmacy';
import { computeTotals, r2, VatMode, cashRound } from './rules';
import { MasterClient, isUuid } from './support';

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
}

export interface BillIn {
  customerId?: string | null;
  priceLevel?: string | null;
  vatMode?: VatMode | null;
  billDiscount?: number | null;
  redeemPoints?: number | null; // ใช้แต้มเป็นส่วนลด
  lines: LineIn[];
}

@Injectable()
export class SaleCalc {
  constructor(private master: MasterClient, private prisma: PrismaService) {}

  // คืนบรรทัดพร้อมราคา/คำเตือน + ยอดรวม (ไม่บันทึก)
  // canHealth = เห็นชื่อยาที่แพ้ (ไม่มีสิทธิ์ = เห็นแค่ว่ามีประวัติแพ้)
  async quote(b: BillIn, s: Record<string, any>, opt: { canHealth?: boolean; now?: Date } = {}) {
    need(Array.isArray(b?.lines), 'lines ต้องเป็นรายการ');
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
      const manual = !free && l.unitPrice !== undefined && l.unitPrice !== null && String(l.unitPrice) !== '';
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
        promotionId: null as string | null,
        autoApplied: false,
        freeReason: free && l.freeReason ? String(l.freeReason).trim().slice(0, 300) || null : null,
        warnings: [...(r.warnings || []), ...(belowCost ? ['ขายต่ำกว่าทุน'] : [])],
        errors,
      };
    });
    const tl = lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice, discountPerUnit: l.discountPerUnit, vatRate: l.vatRate }));
    const manual = Number(b.billDiscount || 0);
    const t0 = computeTotals(tl, vatMode, manual);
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
    const totals = pointsDiscount ? computeTotals(tl, vatMode, manual + pointsDiscount) : t0;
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
    return { vatMode, priceLevel: res.priceLevel, channel, customerId: res.customerId, lines, totals, cashPayable, manualDiscount: Math.min(Math.max(manual, 0), totals.billDiscount), loyalty, health, control };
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
      pointsRedeemed: q.loyalty?.redeem?.points || 0, pointsDiscount: q.loyalty?.redeem?.discount || 0, pointsEarned: q.loyalty?.earn || 0,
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
    if (q.loyalty?.redeem?.points > 0) out.push({ kind: 'ใช้แต้ม', points: q.loyalty.redeem.points, amount: q.loyalty.redeem.discount });
    if (q.health?.allergyLines > 0) out.push({ kind: 'แพ้ยา', lines: q.lines.filter((l: any) => l.allergy).map((l: any) => l.idx + 1) });
    return out;
  }
}

export const actorName = (a: Actor) => a.username;
