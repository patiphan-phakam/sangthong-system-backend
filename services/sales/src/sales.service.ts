// คำนวณบิล: หาราคาจาก master-data → รวมยอด/VAT ตามกฎใน rules.ts
import { BadRequestException, Injectable } from '@nestjs/common';
import { Actor } from './common/auth';
import { need } from './common/http';
import { computeTotals, r2, VatMode } from './rules';
import { MasterClient, isUuid } from './support';

export interface LineIn {
  productUnitId: string;
  qty: number;
  unitPrice?: number | null; // แก้ราคาเอง (ว่าง = ราคาระบบ)
  discountPerUnit?: number | null;
  lotNo?: string | null;
  expDate?: string | null;
}

export interface BillIn {
  customerId?: string | null;
  priceLevel?: string | null;
  vatMode?: VatMode | null;
  billDiscount?: number | null;
  lines: LineIn[];
}

@Injectable()
export class SaleCalc {
  constructor(private master: MasterClient) {}

  // คืนบรรทัดพร้อมราคา/คำเตือน + ยอดรวม (ไม่บันทึก)
  async quote(b: BillIn, s: Record<string, any>) {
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
    if (!b.lines.length) {
      const t = computeTotals([], vatMode, 0);
      return { vatMode, priceLevel: priceLevel || '', channel, lines: [], totals: t, warnings: [] as string[] };
    }
    const res = await this.master.resolve({ customerId: b.customerId || null, channel, priceLevel, lines: b.lines.map((l) => ({ productUnitId: l.productUnitId, qty: Number(l.qty) })) });
    const ids = Array.from(new Set(res.lines.filter((x: any) => x.productId).map((x: any) => x.productId))) as string[];
    const products: any[] = ids.length ? await this.master.products(ids) : [];
    const lines = b.lines.map((l, i) => {
      const r = res.lines[i];
      const p = products.find((x) => x.id === r.productId);
      const manual = l.unitPrice !== undefined && l.unitPrice !== null && String(l.unitPrice) !== '';
      const listPrice = r.price ?? null;
      const unitPrice = manual ? r2(Number(l.unitPrice)) : listPrice;
      const disc = r2(Number(l.discountPerUnit || 0));
      const errors: string[] = [];
      if (r.error && !r.productId) errors.push(r.error);
      if (unitPrice === null || unitPrice === undefined) errors.push(r.error || 'ยังไม่มีราคา — กรอกราคาเอง');
      if (unitPrice !== null && !(unitPrice >= 0)) errors.push('ราคาไม่ถูกต้อง');
      if (!(disc >= 0)) errors.push('ส่วนลดต้องไม่ติดลบ');
      if (unitPrice !== null && disc > unitPrice) errors.push('ส่วนลดมากกว่าราคา');
      const net = unitPrice === null ? null : r2(unitPrice - disc);
      const vatRate = Number(r.vatRate ?? 0);
      // เทียบทุนแบบก่อน VAT ต่อหน่วยฐาน (เหมือน master-data) — ใช้ราคาจริงหลังส่วนลด
      const perBaseExVat = net === null || !r.factorToBase ? null : (r.priceIncludesVat !== false && vatMode !== 'none' ? net / (1 + vatRate / 100) : net) / Number(r.factorToBase);
      const belowCost = r.avgCostPerBase !== null && r.avgCostPerBase !== undefined && perBaseExVat !== null ? perBaseExVat < Number(r.avgCostPerBase) - 0.00005 : false;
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
        warnings: [...(r.warnings || []), ...(belowCost ? ['ขายต่ำกว่าทุน'] : [])],
        errors,
      };
    });
    const totals = computeTotals(lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice, discountPerUnit: l.discountPerUnit, vatRate: l.vatRate })), vatMode, Number(b.billDiscount || 0));
    lines.forEach((l: any, i) => (l.lineTotal = totals.lines[i].lineTotal));
    return { vatMode, priceLevel: res.priceLevel, channel, customerId: res.customerId, lines, totals };
  }

  static assertSellable(q: any) {
    const bad = q.lines.find((l: any) => l.errors.length);
    if (bad) throw new BadRequestException(`รายการที่ ${bad.idx + 1} (${bad.name || bad.productCode || ''}): ${bad.errors.join(', ')}`);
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
    }));
  }

  static headerTotals(q: any) {
    const t = q.totals;
    return { priceLevel: q.priceLevel, vatMode: q.vatMode, itemsTotal: t.itemsTotal, billDiscount: t.billDiscount, beforeVat: t.beforeVat, vatAmount: t.vatAmount, exemptAmount: t.exemptAmount, total: t.total };
  }

  // สรุปสิ่งที่ "ไม่ปกติ" ลง log: แก้ราคาเอง ส่วนลด ขายต่ำกว่าทุน
  static notable(q: any) {
    const out: any[] = [];
    for (const l of q.lines) {
      if (l.manualPrice) out.push({ line: l.idx + 1, product: l.productCode, kind: 'แก้ราคา', from: l.listPrice, to: l.unitPrice });
      if (l.discountPerUnit > 0) out.push({ line: l.idx + 1, product: l.productCode, kind: 'ส่วนลด/ชิ้น', amount: l.discountPerUnit });
      if (l.belowCost) out.push({ line: l.idx + 1, product: l.productCode, kind: 'ต่ำกว่าทุน', price: l.unitPrice - l.discountPerUnit });
    }
    if (q.totals.billDiscount > 0) out.push({ kind: 'ส่วนลดท้ายบิล', amount: q.totals.billDiscount });
    return out;
  }
}

export const actorName = (a: Actor) => a.username;
