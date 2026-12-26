// รายงานของแถมที่แจกจริง + ใบเบิกของแถมคืนจากบริษัท (CL) + รับของ/เงินคืน (spec sales-promo ข้อ 5)
// ข้อมูลของแถมมาจาก sales (`internal/free-gifts`) — ใบเบิกเก็บสำเนารายการไว้ที่นี่ (บรรทัดหนึ่งเบิกได้ใบเดียว)
import { Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { enqueue } from './outbox';
import { claimProgress, giftValue } from './claims';
import { salesPost } from './sales-client';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const thaiToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

// โปรนับยอดจากอะไร (SRC-0123 — รายงานของแถมส่งผู้แทน: "โปรสร้างจากยอดขายของแผนกอะไร")
export function scopeLabel(p: { scopeType: string; scopeIds: unknown }, supName: Map<string, string>, deptName: Map<string, string>): string {
  const ids = Array.isArray(p.scopeIds) ? (p.scopeIds as string[]) : [];
  if (p.scopeType === 'department') return 'แผนก ' + (ids.map((x) => deptName.get(x) || x).join(', ') || '-');
  if (p.scopeType === 'supplier') return 'บริษัท ' + (ids.map((x) => supName.get(x) || x).join(', ') || '-');
  if (p.scopeType === 'products') return `สินค้าที่กำหนด ${ids.length} รายการ`;
  return 'ทั้งร้าน';
}

@Controller()
export class ClaimsController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  private async promoMap() {
    const ps = await this.prisma.promotion.findMany({ select: { id: true, no: true, name: true, funders: true, freeItems: true, claimable: true, scopeType: true, scopeIds: true } });
    return new Map(ps.map((p) => [p.id, { ...p, funders: (p.funders as any[]) || [], freeItems: (p.freeItems as any[]) || [] }]));
  }

  // แถวของแถม + บริษัท/ชนิดเบิก/มูลค่า/เลขใบเบิก
  private async giftRows(q: { from?: string; to?: string; promotionIds?: string[]; saleLineIds?: string[]; outOfPromo?: boolean }) {
    const res: any = await salesPost(this.config, 'free-gifts', q);
    const promos = await this.promoMap();
    const ids = res.rows.map((r: any) => r.saleLineId);
    const claimed = ids.length ? await this.prisma.promoClaimLine.findMany({ where: { saleLineId: { in: ids }, voided: false }, include: { claim: { select: { id: true, no: true, status: true } } } }) : [];
    const byLine = new Map(claimed.map((c) => [c.saleLineId, c.claim]));
    const sups = await this.prisma.supplier.findMany({ select: { id: true, code: true, name: true } });
    const supName = new Map(sups.map((s) => [s.id, `${s.code} ${s.name}`]));
    const depts = await this.prisma.department.findMany({ select: { id: true, name: true, supplierId: true } });
    const deptName = new Map(depts.map((d) => [d.id, `${d.name} (${supName.get(d.supplierId) || '-'})`]));
    const rows = res.rows.map((r: any) => {
      const p = r.promotionId ? promos.get(r.promotionId) || null : null;
      const v = giftValue(r, p as any);
      return {
        ...r, promoName: r.promoName || p?.name || null, kind: v.kind, netBase: v.netBase, value: v.value, claimable: v.claimable,
        supplierId: v.supplierId, supplierName: v.supplierId ? supName.get(v.supplierId) || v.supplierId : null,
        claim: byLine.get(r.saleLineId) || null,
        promoScope: p ? scopeLabel(p as any, supName, deptName) : null,
      };
    });
    return { rows, truncated: res.truncated };
  }

  // รายงานของแถมที่แจก: filter บริษัท / โปร / ช่วงวันที่ / ยังไม่เบิก-เบิกแล้ว / นอกโปร
  @Get('promo-gifts')
  async report(@Query() q: any) {
    const from = DAY.test(q.from || '') ? q.from : thaiToday().slice(0, 8) + '01';
    const to = DAY.test(q.to || '') ? q.to : thaiToday();
    need(from <= to, 'วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด');
    const scope = q.scope === 'out' ? 'out' : q.scope === 'all' ? 'all' : 'promo';
    let promotionIds: string[] | undefined = q.promotionId ? [String(q.promotionId)] : undefined;
    if (q.supplierId && scope !== 'out') {
      const ps = await this.prisma.promotion.findMany({ select: { id: true, funders: true } });
      const mine = ps.filter((p) => ((p.funders as any[]) || []).some((f) => f.supplierId === q.supplierId)).map((p) => p.id);
      promotionIds = promotionIds ? promotionIds.filter((x) => mine.includes(x)) : mine;
      if (!promotionIds.length) return { from, to, rows: [], totals: { lines: 0, value: 0, unclaimed: 0 }, truncated: false };
    }
    const { rows: all, truncated } = await this.giftRows({ from, to, promotionIds, outOfPromo: scope === 'out' ? true : scope === 'promo' ? false : undefined });
    const claim = q.claim === 'unclaimed' ? 'unclaimed' : q.claim === 'claimed' ? 'claimed' : 'all';
    const rows = all.filter((r: any) => (claim === 'all' ? true : claim === 'claimed' ? !!r.claim : !r.claim && r.claimable && r.netBase > 0));
    const sum = (f: (r: any) => boolean) => Math.round(rows.filter(f).reduce((t: number, r: any) => t + r.value, 0) * 100) / 100;
    return { from, to, rows, truncated, totals: { lines: rows.length, value: sum(() => true), unclaimed: sum((r) => !r.claim && r.claimable) } };
  }

  @Get('promo-claims')
  list(@Query('status') status?: string, @Query('supplierId') supplierId?: string) {
    return this.prisma.promoClaim.findMany({
      where: { ...(status ? { status } : {}), ...(supplierId ? { supplierId } : {}) },
      include: { supplier: { select: { code: true, name: true } }, _count: { select: { lines: true } } },
      orderBy: { createdAt: 'desc' }, take: 300,
    });
  }

  @Get('promo-claims/:id')
  async get(@Param('id') id: string) {
    const c = await this.prisma.promoClaim.findUnique({ where: { id }, include: { supplier: true, lines: { orderBy: [{ paidAt: 'asc' }] }, receipts: { orderBy: { at: 'asc' } } } });
    if (!c) throw new NotFoundException('ไม่พบใบเบิก');
    const history = await this.prisma.auditLog.findMany({ where: { entity: 'CLAIM', entityRef: c.no }, orderBy: { id: 'asc' } });
    return { ...c, progress: this.progress(c), history };
  }

  private progress(c: any) {
    const lines = c.lines.filter((l: any) => !l.voided).map((l: any) => ({ proId: l.proId, kind: l.kind, qtyBase: n(l.qtyBase), value: n(l.value) }));
    const p = claimProgress(lines, c.receipts.map((r: any) => ({ kind: r.kind, amount: r.amount === null ? null : n(r.amount), lines: r.lines as any[] })));
    const names = new Map(c.lines.map((l: any) => [l.proId, { name: l.name, productCode: l.productCode }]));
    return { ...p, goods: p.goods.map((g) => ({ ...g, ...(names.get(g.proId) as any) })) };
  }

  // ออกใบเบิก 1 ใบ / 1 บริษัท จากรายการที่ยังไม่เบิก
  @Can('promo.claim')
  @Post('promo-claims')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    const supplierId = str(b.supplierId, 'บริษัท', 60);
    need(Array.isArray(b.saleLineIds) && b.saleLineIds.length > 0, 'เลือกรายการของแถมอย่างน้อย 1 รายการ');
    need(b.saleLineIds.length <= 2000, 'ใบหนึ่งไม่เกิน 2,000 รายการ');
    const sup = await this.prisma.supplier.findUnique({ where: { id: supplierId } });
    need(sup, 'ไม่พบบริษัท');
    const { rows } = await this.giftRows({ saleLineIds: b.saleLineIds.map(String) });
    need(rows.length === new Set(b.saleLineIds).size, 'บางรายการไม่พบในบิลที่ชำระแล้ว (บิลอาจถูกยกเลิก)');
    for (const r of rows) {
      need(r.supplierId === supplierId, `${r.docNo}: ของแถมนี้ไม่ใช่งบของบริษัทที่เลือก`);
      need(r.claimable, `${r.docNo}: โปร ${r.promoNo} ไม่ได้ตั้งว่าเคลมได้`);
      need(!r.claim, `${r.docNo}: เบิกไปแล้วในใบ ${r.claim?.no}`);
      need(r.netBase > 0, `${r.docNo}: ลูกค้าคืนของแถมรายการนี้ครบแล้ว`);
    }
    const r2 = (x: number) => Math.round(x * 100) / 100;
    return this.prisma.$transaction(async (tx) => {
      const no = await nextDocNo(tx, 'CL');
      const c = await tx.promoClaim.create({
        data: {
          no, supplierId, note: optStr(b.note, 2000), createdBy: a.username,
          goodsValue: r2(rows.filter((r: any) => r.kind === 'goods').reduce((t: number, r: any) => t + r.value, 0)),
          moneyValue: r2(rows.filter((r: any) => r.kind === 'money').reduce((t: number, r: any) => t + r.value, 0)),
          lines: {
            create: rows.map((r: any) => ({
              saleLineId: r.saleLineId, saleId: r.saleId, saleDocNo: r.docNo, paidAt: new Date(r.paidAt), branchCode: r.branchCode, customerName: r.customerName,
              promotionId: r.promotionId, promoNo: r.promoNo, proId: r.proId, productCode: r.productCode, name: String(r.name).slice(0, 250), unitName: r.unitName,
              qtyBase: r.netBase, kind: r.kind, value: r.value,
            })),
          },
        },
      });
      await audit(tx, a.username, 'CLAIM', no, 'ออกใบเบิกของแถมคืน', { supplier: sup.code, lines: rows.length, goodsValue: n(c.goodsValue), moneyValue: n(c.moneyValue) });
      return c;
    });
  }

  // รับของเคลมคืนจากโปร (ไม่มี PO): ไม่คิดราคา ไม่ตั้งหนี้ → เข้าสต๊อก (claim.received ต้นทุน 0) และปิดยอดในใบ
  @Can('promo.claim_receive')
  @Post('promo-claims/:id/receive-goods')
  receiveGoods(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.lines) && b.lines.length > 0, 'ใส่รายการที่รับอย่างน้อย 1 รายการ');
    const lines = (b.lines as any[]).map((l, i) => {
      const x = {
        proId: str(l.proId, `รายการ ${i + 1}`, 100), qtyBase: num(l.qtyBase, `รายการ ${i + 1} จำนวน`, { min: 0.001 }),
        lotNo: str(l.lotNo, `รายการ ${i + 1} ล็อต`, 60), expDate: str(l.expDate, `รายการ ${i + 1} วันหมดอายุ`, 10), locationCode: str(l.locationCode, `รายการ ${i + 1} จุดวาง`, 40),
      };
      date(x.expDate, `รายการ ${i + 1} วันหมดอายุ`);
      return x;
    });
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe('SELECT 1 FROM promo_claim WHERE id = $1::uuid FOR UPDATE', id);
      const c = await tx.promoClaim.findUnique({ where: { id }, include: { lines: true, receipts: true } });
      if (!c) throw new NotFoundException('ไม่พบใบเบิก');
      need(c.status !== 'voided', 'ใบเบิกนี้ยกเลิกแล้ว');
      const p = this.progress(c);
      for (const l of lines) {
        const g = p.goods.find((x) => x.proId === l.proId);
        need(g, `สินค้า ${l.proId} ไม่อยู่ในรายการขอคืนเป็นของของใบนี้`);
        const sum = lines.filter((x) => x.proId === l.proId).reduce((t, x) => t + x.qtyBase, 0);
        need(sum <= g!.outstanding + 0.0005, `${g!.name || l.proId}: รับได้ไม่เกินที่ค้าง ${g!.outstanding} (หน่วยเล็กสุด) — ของที่เกินให้รับเป็นของไม่มี PO`);
      }
      const no = await nextDocNo(tx, 'CLR');
      const at = new Date();
      await tx.promoClaimReceipt.create({ data: { claimId: id, no, kind: 'goods', lines, note: optStr(b.note, 1000), by: a.username, at } });
      await enqueue(tx, 'claim.received', { grnNo: no, claimNo: c.no, supplierId: c.supplierId, receivedAt: at, receivedBy: a.username, lines: lines.map((l) => ({ ...l, unitCost: 0 })) });
      const next = await this.restatus(tx, id);
      await audit(tx, a.username, 'CLAIM', c.no, 'รับของเคลมคืน ' + no, { lines: lines.map((l) => ({ proId: l.proId, qtyBase: l.qtyBase, lotNo: l.lotNo })), status: next });
      return { no, status: next };
    });
  }

  // รับเงินคืน (โอน / หักหนี้ ฯลฯ ระบุในหมายเหตุ)
  @Can('promo.claim')
  @Post('promo-claims/:id/receive-money')
  receiveMoney(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const amount = num(b.amount, 'จำนวนเงิน', { min: 0.01 });
    const note = str(b.note, 'หมายเหตุ (เช่น โอน / หักหนี้)', 1000);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe('SELECT 1 FROM promo_claim WHERE id = $1::uuid FOR UPDATE', id);
      const c = await tx.promoClaim.findUnique({ where: { id }, include: { lines: true, receipts: true } });
      if (!c) throw new NotFoundException('ไม่พบใบเบิก');
      need(c.status !== 'voided', 'ใบเบิกนี้ยกเลิกแล้ว');
      const no = await nextDocNo(tx, 'CLR');
      await tx.promoClaimReceipt.create({ data: { claimId: id, no, kind: 'money', amount, note, by: a.username } });
      const next = await this.restatus(tx, id);
      await audit(tx, a.username, 'CLAIM', c.no, 'รับเงินคืน ' + no, { amount, note, status: next });
      return { no, status: next };
    });
  }

  // ยกเลิกใบ (ยังไม่ได้รับอะไร) → รายการกลับไปเป็น "ยังไม่เบิก"
  @Can('promo.claim')
  @Post('promo-claims/:id/void')
  void(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.promoClaim.findUnique({ where: { id }, include: { receipts: true } });
      if (!c) throw new NotFoundException('ไม่พบใบเบิก');
      need(c.status !== 'voided', 'ใบเบิกนี้ยกเลิกแล้ว');
      need(!c.receipts.length, 'ใบนี้รับของ/เงินคืนแล้ว ยกเลิกไม่ได้');
      await tx.promoClaimLine.updateMany({ where: { claimId: id }, data: { voided: true } });
      const next = await tx.promoClaim.update({ where: { id }, data: { status: 'voided', voidedBy: a.username, voidedAt: new Date(), voidReason: reason } });
      await audit(tx, a.username, 'CLAIM', c.no, 'ยกเลิกใบเบิก', { reason });
      return next;
    });
  }

  private async restatus(tx: any, id: string) {
    const c = await tx.promoClaim.findUnique({ where: { id }, include: { lines: true, receipts: true } });
    const status = this.progress(c).status;
    if (status !== c.status) await tx.promoClaim.update({ where: { id }, data: { status } });
    return status;
  }
}
