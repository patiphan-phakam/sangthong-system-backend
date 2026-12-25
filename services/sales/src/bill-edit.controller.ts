// แก้ไขบิลที่ชำระแล้ว (VAL-0025 R23-E1 + SRC-0111 Q-0387, ผู้ใช้ 2026-12-23 "บิลทุกใบ จะใส่เหตุผล หรือไม่ใส่ก็ได้")
// - แก้ในที่เดิม เลขที่เดิม: รายการ / ส่วนลดท้ายบิล / หมายเหตุ — ลูกค้า ชนิดเอกสาร VAT ไม่เปลี่ยน (ต้องการเปลี่ยน = ยกเลิกแล้วออกใหม่)
// - ทุกครั้งเก็บ sale_revision (ก่อน/หลัง/สิ่งที่เปลี่ยน/ส่วนต่าง) append-only · เหตุผลไม่บังคับ
// - ส่วนต่าง: บิลที่มีลงบัญชี → ลูกหนี้ (ar.invoice / ar.credit source pos_edit) · บิลจ่ายจริง → รับเพิ่ม/คืนเงินในกะที่เปิดอยู่ของเครื่อง
// - บิลมี VAT ยอดเปลี่ยน → ออกใบลดหนี้ (ชุด VOID_NOTE) / ใบเพิ่มหนี้ (ชุด DEBIT_NOTE) ให้อัตโนมัติ — ใบกำกับเดิมไม่แก้
// - สต๊อก: sale.revised (สภาพบิลล่าสุดทั้งใบ) → inventory ตัด/คืนส่วนต่าง · แต้ม/โปรคงตามเดิม
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { need, optStr } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { Events } from './outbox';
import { AR_SOURCE, ArLink, thDate } from './ar-link';
import { checkControlInput } from './pharmacy';
import { r2 } from './rules';
import { SaleCalc } from './sales.service';
import { BelowCost } from './below-cost';
import { effectiveSettings } from './settings';
import { found, isUuid, nextDocNo } from './support';

export const AR_EDIT_SOURCE = 'pos_edit';
const n = (v: any) => Number(v || 0);

// สรุปบรรทัด (เก็บใน before/after และใช้เทียบ)
const lineSnap = (l: any) => ({
  idx: l.idx, productId: l.productId, productCode: l.productCode, name: l.name, unitId: l.unitId ?? l.productUnitId, unitName: l.unitName,
  qty: n(l.qty), unitPrice: n(l.unitPrice), discountPerUnit: n(l.discountPerUnit), lineTotal: n(l.lineTotal), lineType: l.lineType, promotionId: l.promotionId ?? null,
});
const headSnap = (h: any) => ({ itemsTotal: n(h.itemsTotal), billDiscount: n(h.billDiscount), promoDiscount: n(h.promoDiscount), pointsDiscount: n(h.pointsDiscount), beforeVat: n(h.beforeVat), vatAmount: n(h.vatAmount), exemptAmount: n(h.exemptAmount), total: n(h.total), note: h.note ?? null });

// สิ่งที่เปลี่ยน: จับคู่บรรทัดตามหน่วยสินค้า + ชนิดบรรทัด (ตามลำดับ)
export function diffLines(before: any[], after: any[]) {
  const key = (l: any) => `${l.unitId}|${l.lineType}|${l.promotionId || ''}`;
  const left = before.map((l) => ({ l, used: false }));
  const out: any[] = [];
  for (const a of after) {
    const m = left.find((x) => !x.used && key(x.l) === key(a));
    if (!m) { out.push({ kind: 'add', name: a.name, unitName: a.unitName, qty: a.qty, unitPrice: a.unitPrice, lineTotal: a.lineTotal }); continue; }
    m.used = true;
    const b = m.l;
    const ch: any = {};
    for (const f of ['qty', 'unitPrice', 'discountPerUnit', 'lineTotal']) if (Math.abs(n(b[f]) - n(a[f])) > 0.0005) ch[f] = { from: n(b[f]), to: n(a[f]) };
    if (Object.keys(ch).length) out.push({ kind: 'change', name: a.name, unitName: a.unitName, ...ch });
  }
  for (const x of left) if (!x.used) out.push({ kind: 'remove', name: x.l.name, unitName: x.l.unitName, qty: x.l.qty, lineTotal: x.l.lineTotal });
  return out;
}

@Controller()
export class BillEditController {
  constructor(private prisma: PrismaService, private calc: SaleCalc, private events: Events, private ar: ArLink, private below: BelowCost) {}

  private async load(db: Tx | PrismaService, id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const sale = found(await (db as any).sale.findUnique({ where: { id }, include: { lines: { orderBy: { idx: 'asc' } }, payments: true, revisions: { orderBy: { revNo: 'asc' } } } }), 'บิล');
    need(sale.status === 'paid', sale.status === 'voided' ? 'บิลนี้ยกเลิกไปแล้ว — แก้ไขไม่ได้' : 'แก้ไขได้เฉพาะบิลที่ชำระแล้ว');
    return sale;
  }

  // คิดบิลใหม่ + เทียบของเดิม (ไม่บันทึก) — ใช้ทั้งดูก่อนและตอนบันทึก
  private async plan(db: Tx | PrismaService, sale: any, b: any, a: Actor, now: Date) {
    need(!(await (db as any).saleReturn.count({ where: { saleId: sale.id, voided: null } })), 'บิลนี้มีใบรับคืนสินค้าที่ใช้อยู่ — แก้ไขบิลไม่ได้ (ยกเลิกใบรับคืนก่อน หรือรับคืนเพิ่มแทน)');
    need(Array.isArray(b?.lines) && b.lines.length, 'บิลต้องมีอย่างน้อย 1 รายการ');
    const s = await effectiveSettings(db as any, sale.branchId, sale.terminalId);
    const promos: any[] = await (db as any).salePromotion.findMany({ where: { saleId: sale.id } });
    const fixed = r2(n(sale.promoDiscount) + n(sale.pointsDiscount));
    const q = await this.calc.quoteEdit(
      { customerId: sale.customerId, priceLevel: b.priceLevel ?? sale.priceLevel, vatMode: sale.vatMode, billDiscount: b.billDiscount ?? n(sale.billDiscount), lines: b.lines },
      s, { canHealth: can(a, 'health.view'), now }, fixed, promos.map((p) => p.promotionId),
    );
    SaleCalc.assertSellable(q);
    SaleCalc.assertFreeGifts(q, can(a, 'pos.free_gift'));
    // ต่ำกว่าทุน: ล็อกเฉพาะบรรทัดที่แก้ราคา/ส่วนลดใหม่ — บรรทัดเดิมที่ไม่เปลี่ยนผ่าน
    const same = (l: any) => sale.lines.some((o: any) => o.productUnitId === l.productUnitId && Math.abs(n(o.unitPrice) - n(l.unitPrice)) < 0.005 && Math.abs(n(o.discountPerUnit) - n(l.discountPerUnit)) < 0.005);
    const belowCostBy = await this.below.assert(a, q, b.belowCostTicket, same);
    const manual = n(q.manualDiscount);
    need(Math.abs(n(q.totals.billDiscount) - (manual + fixed)) <= 0.01, `ส่วนลดรวม (ให้เอง ${manual} + โปร/แต้มเดิม ${fixed}) มากกว่ายอดสินค้า`);
    // ยาควบคุม: บรรทัดเดิมที่บันทึกข้อมูลผู้ซื้อแล้วต้องคงที่ (ตำแหน่ง/สินค้า/จำนวน) · บรรทัดยาควบคุมใหม่ต้องกรอกข้อมูล
    const ctlRows: any[] = await (db as any).saleLineControl.findMany({ where: { saleId: sale.id } });
    for (const c of ctlRows) {
      const l = q.lines[c.lineIdx];
      need(l && l.productId === c.productId && Math.abs(n(l.qty) - n(c.qty)) < 0.0005, `ยาควบคุม ${c.name}: บันทึกข้อมูลผู้ซื้อไว้แล้ว — แก้/ลบ/ย้ายลำดับบรรทัดนี้ไม่ได้ (ยกเลิกบิลแล้วออกใหม่)`);
    }
    const newCtl = q.lines.filter((l: any) => l.control && !ctlRows.some((c) => c.lineIdx === l.idx));
    const header = { ...SaleCalc.headerTotals(q), billDiscount: manual, promoDiscount: n(sale.promoDiscount), pointsRedeemed: n(sale.pointsRedeemed), pointsDiscount: n(sale.pointsDiscount), pointsEarned: n(sale.pointsEarned) };
    const note = b.note === undefined ? sale.note : optStr(b.note, 500);
    const before = { header: headSnap(sale), lines: sale.lines.map(lineSnap) };
    const afterLines = SaleCalc.lineRows(q);
    const after = { header: headSnap({ ...header, note }), lines: afterLines.map(lineSnap) };
    const changes = diffLines(before.lines, after.lines);
    if (Math.abs(before.header.billDiscount - after.header.billDiscount) > 0.005) changes.push({ kind: 'header', field: 'billDiscount', from: before.header.billDiscount, to: after.header.billDiscount });
    if ((before.header.note || '') !== (after.header.note || '')) changes.push({ kind: 'header', field: 'note', from: before.header.note, to: after.header.note });
    const deltaTotal = r2(after.header.total - before.header.total);
    const deltaVat = r2(after.header.vatAmount - before.header.vatAmount);
    const credit = sale.payments.some((p: any) => p.kind === 'credit');
    const adjKind = sale.vatMode !== 'none' && Math.abs(deltaTotal) > 0.005 ? (deltaTotal < 0 ? 'credit_note' : 'debit_note') : null;
    return {
      q, belowCostBy, header, note, afterLines, before, after, changes, deltaTotal, deltaVat, adjKind, credit, settings: s, newCtl,
      settle: credit || Math.abs(deltaTotal) <= 0.005 ? null : { direction: deltaTotal > 0 ? 'collect' : 'refund', amount: Math.abs(deltaTotal) },
      ar: credit && Math.abs(deltaTotal) > 0.005 ? { kind: deltaTotal > 0 ? 'invoice' : 'credit', amount: Math.abs(deltaTotal) } : null,
      control: newCtl.length ? q.control : null,
    };
  }

  @Post('sales/:id/edit/preview')
  @Can('sale.edit')
  async preview(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const sale = await this.load(this.prisma, id);
    const p = await this.plan(this.prisma, sale, b, a, new Date());
    return {
      revision: sale.revision + 1, lines: p.q.lines, totals: p.q.totals, header: p.header, before: p.before, after: p.after, changes: p.changes,
      deltaTotal: p.deltaTotal, deltaVat: p.deltaVat, adjKind: p.adjKind, settle: p.settle, ar: p.ar, control: p.control,
    };
  }

  // บันทึกการแก้ไข: settle = [{method, amount, ref}] เมื่อบิลจ่ายจริงและยอดเปลี่ยน (รวมต้องเท่าส่วนต่าง; คืนเงินห้ามใช้ช่องทางลงบัญชี)
  @Post('sales/:id/edit')
  @Can('sale.edit')
  async edit(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.terminalId), 'ต้องเลือกเครื่องขาย (terminalId)');
    const reason = optStr(b?.reason, 300);
    const now = new Date();
    const res = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "sale" WHERE id = ${id}::uuid FOR UPDATE`;
      const sale = await this.load(tx, id);
      need(b.expectRevision === undefined || Number(b.expectRevision) === sale.revision, `บิลนี้ถูกแก้ไปแล้ว (ครั้งที่ ${sale.revision}) — โหลดบิลใหม่ก่อน`);
      const t = found(await tx.terminal.findUnique({ where: { id: b.terminalId } }), 'เครื่องขาย');
      need(t.branchId === sale.branchId, 'แก้ไขได้เฉพาะเครื่องในสาขาเดียวกับบิล');
      const p = await this.plan(tx, sale, b, a, now);
      need(p.changes.length, 'ไม่มีอะไรเปลี่ยน');
      let ctl: any = null;
      if (p.newCtl.length) {
        const c = checkControlInput(p.q.control.fields, b.control);
        need(!c.error, c.error!);
        ctl = c.data;
      }
      // เงินส่วนต่าง (บิลจ่ายจริง)
      let settle: any[] | null = null;
      const shift = await tx.shift.findFirst({ where: { terminalId: t.id, status: 'open' } });
      if (p.settle) {
        need(shift, `เครื่อง ${t.code} ยังไม่ได้เปิดกะ — เปิดกะก่อน${p.settle.direction === 'collect' ? 'รับเงินเพิ่ม' : 'คืนเงิน'}`);
        need(Array.isArray(b.settle) && b.settle.length, `ต้องระบุช่องทาง${p.settle.direction === 'collect' ? 'รับเงินเพิ่ม' : 'คืนเงิน'} ${p.settle.amount} บาท`);
        const methods = await tx.paymentMethod.findMany({ where: { code: { in: b.settle.map((x: any) => String(x.method || '').toUpperCase()) } } });
        const sign = p.settle.direction === 'collect' ? 1 : -1;
        settle = b.settle.map((x: any) => {
          const m = methods.find((y) => y.code === String(x.method || '').toUpperCase());
          need(m && m.active, `ไม่รู้จักช่องทาง ${x.method}`);
          need(m!.kind !== 'credit', 'ส่วนต่างของบิลจ่ายจริงใช้ช่องทางลงบัญชีไม่ได้');
          const amount = r2(Number(x.amount));
          need(amount > 0, 'ยอดต้องมากกว่า 0');
          const ref = optStr(x.ref, 100);
          need(!m!.needsRef || ref, `${m!.name}: ต้องกรอกเลขอ้างอิง`);
          return { method: m!.code, name: m!.name, kind: m!.kind, amount: r2(sign * amount), ref };
        });
        const sum = r2(settle!.reduce((s, x) => s + Math.abs(x.amount), 0));
        need(Math.abs(sum - p.settle.amount) <= 0.005, `ยอด${p.settle.direction === 'collect' ? 'รับเพิ่ม' : 'คืนเงิน'}รวม ${sum} ต้องเท่ากับส่วนต่าง ${p.settle.amount}`);
      }
      const revNo = sale.revision + 1;
      const adjDocNo = p.adjKind ? (await nextDocNo(tx, sale.branchId, t.id, p.adjKind === 'credit_note' ? 'VOID_NOTE' : ('DEBIT_NOTE' as any), now)).docNo : null;
      // อนุญาตแก้ในธุรกรรมนี้ (trigger ตรวจ sales.bill_edit = id บิล + ต้องมี sale_revision ของครั้งนี้)
      await tx.$executeRaw`SELECT set_config('sales.bill_edit', ${id}, true)`;
      await tx.saleRevision.create({
        data: {
          saleId: id, revNo, by: a.username, reason, terminalId: t.id, shiftId: settle ? shift!.id : null,
          before: p.before as any, after: p.after as any, changes: p.changes as any, deltaTotal: p.deltaTotal, deltaVat: p.deltaVat,
          adjKind: p.adjKind, adjDocNo, settle: (settle as any) ?? undefined, arDelta: p.ar ? (p.ar.kind === 'invoice' ? p.ar.amount : -p.ar.amount) : 0,
        },
      });
      // รายการ: แก้แถวเดิมตามลำดับ (คง id ที่ระบบอื่นอ้าง) · เกิน = เพิ่ม · ขาด = ลบท้าย
      const old = sale.lines;
      for (let i = 0; i < p.afterLines.length; i++) {
        const row = p.afterLines[i];
        if (old[i]) await tx.saleLine.update({ where: { id: old[i].id }, data: row });
        else await tx.saleLine.create({ data: { ...row, saleId: id } });
      }
      for (const l of old.slice(p.afterLines.length)) await tx.saleLine.delete({ where: { id: l.id } });
      const { priceLevel, vatMode, ...totals } = p.header;
      const updated = await tx.sale.update({ where: { id }, data: { ...totals, priceLevel, note: p.note, revision: revNo, editedAt: now, editedBy: a.username } });
      await tx.$executeRaw`SELECT set_config('sales.bill_edit', '', true)`;
      if (ctl)
        for (const l of p.newCtl)
          await tx.saleLineControl.create({ data: { saleId: id, lineIdx: l.idx, docNo: sale.docNo, legalClass: l.legalClass, productId: l.productId, productCode: l.productCode, name: String(l.name).slice(0, 250), qty: l.qty, unitName: String(l.unitName || '').slice(0, 60), ...ctl, by: a.username } });
      await audit(tx, a.username, 'SALE', sale.docNo!, `แก้ไขบิล ครั้งที่ ${revNo}`, {
        reason: reason ?? undefined, changes: p.changes.length, from: p.before.header.total, to: p.after.header.total, delta: p.deltaTotal, adjDocNo: adjDocNo ?? undefined,
        settle: settle ? settle.map((x) => ({ method: x.method, amount: x.amount })) : undefined, ar: p.ar ?? undefined, notable: SaleCalc.notable(p.q), belowCostBy: p.belowCostBy ?? undefined,
      }, ['TERMINAL', t.id]);
      await this.events.emit(tx, 'sale.revised', id, 10 + revNo, {
        ref: sale.docNo, revision: revNo, actor: a.username, pickMode: p.settings.lot_pick_mode, at: now.toISOString(),
        lines: p.q.lines.map((l: any) => ({ proId: String(l.stockProId), qtyBase: l.qtyBase, lotNo: l.lotNo })),
      });
      if (p.ar) {
        const ref = `${id}:${revNo}`, docNo = adjDocNo || `${sale.docNo}/แก้${revNo}`;
        const note = `แก้ไขบิล ${sale.docNo} ครั้งที่ ${revNo}${reason ? `: ${reason}` : ''}`.slice(0, 300);
        if (p.ar.kind === 'invoice')
          await this.events.emit(tx, 'ar.invoice', ref, 1, {
            source: AR_EDIT_SOURCE, sourceRef: ref, docNo, billDate: thDate(sale.paidAt), amount: p.ar.amount, customerId: sale.customerId, customerCode: sale.customerCode,
            customerName: sale.customerName, channel: sale.docKind === 'delivery' ? 'delivery' : 'pos', seller: sale.seller, by: a.username, note,
            dueLike: { source: AR_SOURCE, sourceRef: id },
          }, [this.ar.target]);
        else
          await this.events.emit(tx, 'ar.credit', ref, 1, {
            source: AR_EDIT_SOURCE, sourceRef: ref, docNo, date: thDate(now), amount: p.ar.amount, customerId: sale.customerId, customerCode: sale.customerCode, customerName: sale.customerName, by: a.username, note,
          }, [this.ar.target]);
      }
      return updated;
    });
    return { id: res.id, revision: res.revision };
  }

  @Get('sales/:id/revisions')
  @Can('pos.sell')
  async revisions(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const sale = found(await this.prisma.sale.findUnique({ where: { id }, select: { id: true, docNo: true, revision: true } }), 'บิล');
    const rows = await this.prisma.saleRevision.findMany({ where: { saleId: id }, orderBy: { revNo: 'desc' } });
    return { sale, rows };
  }
}
