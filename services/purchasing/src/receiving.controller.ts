import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query, ServiceUnavailableException } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { attach, parsePhotos } from './common/attach';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { enqueue } from './outbox';
import { settle } from './pos.controller';
import { Catalog } from './catalog';
import { ServiceConfig } from './config';
import { expiryTooFar, needsApproval, receivableStatuses, RepFlow, receiptChanges, ReceiptLineSnap, receiptExceptions, remainingBase, statusAfterCheck, PRICE_OVER } from './rules';
import { loadSettings } from './settings.controller';

interface Entry {
  poLineId: string;
  qtyBase: number;
  unitPrice: number; // ต่อหน่วยย่อย ตาม Invoice
  lotNo: string | null;
  expDate: string | null; // YYYY-MM-DD
  locationCode: string | null;
  reason: string | null;
  closeRest: boolean;
  scanCount: number;
  scanChecked: boolean;
  // ชำรุด / ส่งผิด ในบรรทัดเดียวกัน (ผู้ใช้เลือก 2026-12-14) → ใบไม่รับ/ตีกลับ ในคำสั่งเดียวกัน
  rejectQty: number;
  rejectReason: string | null; // reject_reason.code
  rejectAfter: 'redeliver' | 'close' | null;
  rejectNote: string | null;
}

function parseEntries(raw: unknown): Entry[] {
  need(Array.isArray(raw) && raw.length > 0, 'ต้องมีอย่างน้อย 1 รายการ');
  return (raw as any[]).map((e, i) => {
    const qtyBase = num(e.qtyBase, `รายการ ${i + 1} จำนวนรับ`, { min: 0 });
    const out: Entry = {
      poLineId: str(e.poLineId, `รายการ ${i + 1}`, 60),
      qtyBase,
      unitPrice: num(e.unitPrice, `รายการ ${i + 1} ราคา`, { min: 0 }),
      lotNo: optStr(e.lotNo, 60),
      expDate: e.expDate ? (date(e.expDate, `รายการ ${i + 1} วันหมดอายุ`), e.expDate) : null,
      locationCode: optStr(e.locationCode, 40),
      reason: optStr(e.reason),
      closeRest: !!e.closeRest,
      scanCount: Math.max(0, Math.floor(Number(e.scanCount) || 0)),
      scanChecked: !!e.scanChecked,
      rejectQty: e.rejectQty ? num(e.rejectQty, `รายการ ${i + 1} จำนวนชำรุด/ส่งผิด`, { min: 0 }) : 0,
      rejectReason: optStr(e.rejectReason, 40),
      rejectAfter: e.rejectAfter === 'redeliver' || e.rejectAfter === 'close' ? e.rejectAfter : null,
      rejectNote: optStr(e.rejectNote),
    };
    if (out.rejectQty > 0) need(out.rejectReason && out.rejectAfter, `รายการ ${i + 1}: เลือกเหตุผลที่ไม่รับ และให้ส่งใหม่หรือปิดยอด`);
    // ล็อต วันหมดอายุ จุดวาง บังคับเมื่อรับจริง (spec ข้อ 5)
    if (qtyBase > 0) need(out.lotNo && out.expDate && out.locationCode, `รายการ ${i + 1}: ใส่ล็อต วันหมดอายุ และจุดวาง`);
    return out;
  });
}

@Controller()
export class ReceivingController {
  constructor(private prisma: PrismaService, private config: ServiceConfig, private catalog: Catalog) {}

  // รับสินค้าตาม PO: รายการที่ตรง/ผู้รับบันทึกเองได้ รับเข้าเลย; รายการที่ต้องอนุมัติ พักเป็นคำขอ (BR-PURCHASE-010)
  @Can('receipt.receive')
  @Post('pos/:id/receipts')
  receive(@Param('id') poId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const entries = parseEntries(b.lines);
    const meta = { invoiceNo: optStr(b.invoiceNo, 60), vat: b.vat !== false };
    const photos = parsePhotos(b.photos);
    const isApprover = can(a, 'receipt.over_approve'); // คนที่อนุมัติได้ (พี่แจ็ค/พี่สุ) รับเองได้เลย
    const priceBy = can(a, 'receipt.price_decide') ? a.username : null; // รับเองโดยคนที่อนุมัติราคาได้ = ไม่ต้องรออนุมัติราคา
    needFarExpiryConfirmed(entries, b.expiryConfirmed);
    if (entries.some((e) => e.rejectQty > 0)) need(can(a, 'receipt.reject'), 'ไม่มีสิทธิ์บันทึกของไม่รับ/ตีกลับ');
    need(entries.some((e) => e.qtyBase > 0 || e.rejectQty > 0 || e.closeRest), 'ใส่จำนวนที่รับ หรือของชำรุด/ส่งผิด อย่างน้อย 1 รายการ');
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id: poId }, include: { lines: true, supplier: true } });
      if (!po) throw new NotFoundException('ไม่พบ PO');
      const flow = (await loadSettings(tx)).rep_flow as RepFlow;
      if (!receivableStatuses(flow).includes(po.status as any)) throw new ConflictException(flow === 'skip' ? 'PO นี้ยังรับของไม่ได้ (ต้องอนุมัติแล้ว)' : 'PO นี้ยังรับของไม่ได้ (ต้องส่งผู้แทนแล้ว)');
      if (entries.some((e) => e.qtyBase > 0)) {
        need(meta.invoiceNo, 'ใส่เลขที่ Invoice / ใบส่งของ');
        // พี่แจ็ค 2026-11-26: รับของจริงต้องมีรูปของที่รับ + รูปบิล (รูปที่จัดเก็บไม่บังคับ)
        need(photos.some((p) => p.kind === 'invoice'), 'ถ่ายรูปบิล / ใบส่งของ อย่างน้อย 1 รูป');
        need(photos.some((p) => p.kind === 'product'), 'ถ่ายรูปสินค้าที่รับเข้า อย่างน้อย 1 รูป');
      }

      const now = new Date();
      const reasons = await tx.rejectReason.findMany({ where: { active: true } });
      for (const e of entries.filter((x) => x.rejectQty > 0)) {
        const r = reasons.find((x) => x.code === e.rejectReason);
        need(r, 'เหตุผลที่ไม่รับไม่ถูกต้อง');
        // ของขาดเพราะชำรุด/ส่งผิด ใช้เหตุผลนั้นเป็นเหตุผลของความต่างได้เลย
        e.reason ||= `${r.label} ${e.rejectQty}${e.rejectNote ? ': ' + e.rejectNote : ''}`;
      }
      const direct: (Entry & { exceptions: string[] })[] = [];
      const held: (Entry & { exceptions: string[] })[] = [];
      for (const e of entries) {
        const line = po.lines.find((l) => l.id === e.poLineId);
        need(line && !line.closed, 'รายการไม่อยู่ใน PO หรือปิดแล้ว');
        const ex = receiptExceptions({
          remaining: remainingBase({ qtyBase: n(line.qtyBase), freeBase: n(line.freeBase), netPrice: n(line.netPrice), receivedBase: n(line.receivedBase), closed: line.closed }),
          qty: e.qtyBase, poPrice: n(line.netPrice), invoicePrice: e.unitPrice,
          expDate: e.expDate ? new Date(`${e.expDate}T00:00:00Z`) : null,
          minExpiryMonths: po.supplier.minExpiryMonths, isRetro: po.isRetro, closeRest: e.closeRest, now,
        });
        if (ex.length) need(e.reason, `${line.proId}: ใส่เหตุผลของความต่าง (${ex.map((x) => x.type).join(', ')})`);
        const row = { ...e, exceptions: ex.map((x) => x.type) };
        (needsApproval(ex) && !isApprover ? held : direct).push(row);
      }

      let approval = null;
      if (held.length) {
        approval = await tx.receiptApprovalRequest.create({ data: { poId, requestedBy: a.username, payload: { meta, entries: held } as any } });
        await audit(tx, a.username, 'GRN', po.no, 'ส่งขออนุมัติรับไม่ตรง', { entries: held.map((h) => ({ poLineId: h.poLineId, exceptions: h.exceptions })) });
      }
      // ไม่มีของรับจริงเลย (ชำรุด/ส่งผิดทั้งหมด หรือแค่ปิดยอดค้าง) = ไม่ออกใบรับเปล่า
      const grn = direct.some((d) => d.qtyBase > 0) ? await createReceipt(tx, po, direct, meta, a.username, isApprover && direct.some((d) => d.exceptions.length) ? a.username : null, priceBy) : null;
      if (!grn) {
        for (const d of direct.filter((x) => x.closeRest)) await tx.poLine.update({ where: { id: d.poLineId }, data: { closed: true, closeReason: 'ผู้แทนไม่ส่งส่วนที่ขาดแล้ว' + (d.reason ? ': ' + d.reason : '') } });
        if (direct.some((x) => x.closeRest)) await settle(tx, po.id, a.username);
      }
      // รูปแนบกับใบรับ ถ้าไม่มีใบรับ (พักรออนุมัติทั้งหมด) แนบกับคำขอ — ดูรวมได้ที่ GET /pos/:id
      if (grn) await attach(tx, 'goods_receipt', grn.id, photos, a.username);
      else if (approval) await attach(tx, 'receipt_approval', approval.id, photos, a.username);
      const rejected = entries.filter((e) => e.rejectQty > 0);
      const rj = rejected.length
        ? await createRejection(tx, po, rejected.map((e) => ({ poLineId: e.poLineId, qtyBase: e.rejectQty, reasonCode: e.rejectReason!, note: e.rejectNote, after: e.rejectAfter! })), meta.invoiceNo, false, a.username)
        : null;
      // ไม่มีใบรับเลย (ชำรุด/ส่งผิดทั้งหมด) แนบรูปกับใบไม่รับ
      if (rj && !grn && !approval) await attach(tx, 'delivery_rejection', rj.id, photos, a.username);
      return { receipt: grn, approvalRequestId: approval?.id || null, held: held.length, rejection: rj ? { id: rj.id, no: rj.no } : null };
    });
  }

  @Can('receipt.over_approve')
  @Get('receipt-approvals')
  approvals(@Query('status') status = 'pending') {
    return this.prisma.receiptApprovalRequest.findMany({ where: { status: status as any }, orderBy: { requestedAt: 'asc' } });
  }

  @Can('receipt.over_approve')
  @Post('receipt-approvals/:id/approve')
  approve(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.receiptApprovalRequest.findUnique({ where: { id } });
      need(r && r.status === 'pending', 'ไม่พบคำขอหรือตัดสินแล้ว');
      const po = await tx.purchaseOrder.findUnique({ where: { id: r.poId }, include: { lines: true, supplier: true } });
      need(receivableStatuses((await loadSettings(tx)).rep_flow as RepFlow).includes(po.status as any), 'PO นี้รับของไม่ได้แล้ว');
      const p = r.payload as any;
      const grn = await createReceipt(tx, po, p.entries, p.meta, r.requestedBy, a.username, can(a, 'receipt.price_decide') ? a.username : null);
      await tx.receiptApprovalRequest.update({ where: { id }, data: { status: 'approved', decidedBy: a.username, decidedAt: new Date(), receiptId: grn.id } });
      await audit(tx, a.username, 'GRN', po.no, 'อนุมัติรับไม่ตรง', { grnNo: grn.no });
      return grn;
    });
  }

  @Can('receipt.over_approve')
  @Post('receipt-approvals/:id/reject')
  reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.receiptApprovalRequest.findUnique({ where: { id } });
      need(r && r.status === 'pending', 'ไม่พบคำขอหรือตัดสินแล้ว');
      const po = await tx.purchaseOrder.findUnique({ where: { id: r.poId } });
      await tx.receiptApprovalRequest.update({ where: { id }, data: { status: 'rejected', decidedBy: a.username, decidedAt: new Date(), reason } });
      await audit(tx, a.username, 'GRN', po.no, 'ไม่อนุมัติรับไม่ตรง', { reason });
      return { id, status: 'rejected' };
    });
  }

  // ---------- ตรวจใบรับตามหลัง (ของเข้าสต๊อก + ตั้งหนี้แล้ว) ----------
  @Get('receipt-reviews')
  async reviews(@Query('status') status = 'wait_check') {
    need(['wait_check', 'wait_approve', 'checked', 'approved', 'rejected'].includes(status), 'status ไม่ถูกต้อง');
    const rows = await this.prisma.goodsReceipt.findMany({
      where: { reviewStatus: status },
      orderBy: { receivedAt: status.startsWith('wait') ? 'asc' : 'desc' },
      take: 200,
      include: { lines: true, po: { select: { no: true, supplier: { select: { name: true } }, lines: { select: { id: true, netPrice: true, unitName: true, unitNum: true } } } } },
    });
    return rows.map(({ po, lines, ...g }) => ({
      ...g,
      poNo: po.no,
      supplierName: po.supplier.name,
      lines: lines.map((l) => {
        const pl = po.lines.find((x) => x.id === l.poLineId);
        return { ...l, poPrice: n(pl?.netPrice ?? 0), unitName: pl?.unitName ?? null, unitNum: pl?.unitNum ?? 1 };
      }),
    }));
  }

  // เกดตรวจ: ถูกต้อง หรือพบปัญหา (ส่งพี่แจ็ค); ราคาสูงกว่า PO ส่งพี่แจ็คเสมอ
  @Can('receipt.check')
  @Post('receipts/:id/check')
  check(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const problem = b.problem === true;
    const note = optStr(b.note, 500);
    if (problem) need(note, 'พบปัญหา ต้องใส่รายละเอียด');
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.goodsReceipt.findUnique({ where: { id }, include: { lines: true } });
      if (!g) throw new NotFoundException('ไม่พบใบรับ');
      const status = statusAfterCheck(g.lines, g.priceDecidedBy, problem);
      // เปลี่ยนเฉพาะใบที่ยังรอตรวจ กันกดซ้อนกัน
      const done = await tx.goodsReceipt.updateMany({ where: { id, reviewStatus: 'wait_check' }, data: { reviewStatus: status, checkedBy: a.username, checkedAt: new Date(), checkNote: note } });
      need(done.count === 1, 'ใบรับนี้ไม่ได้รอตรวจ');
      await audit(tx, a.username, 'GRN', g.no, problem ? 'ตรวจใบรับ: พบปัญหา' : 'ตรวจใบรับแล้ว', { note, next: status });
      return { id, reviewStatus: status };
    });
  }

  // พี่แจ็คตัดสินราคา/ปัญหา — ไม่อนุมัติ: บันทึกผลไว้ ยอดเจ้าหนี้ที่ตั้งแล้วให้การเงินแก้ (ระบบไม่แก้อัตโนมัติ)
  @Can('receipt.price_decide')
  @Post('receipts/:id/price-decision')
  decidePrice(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(typeof b.approve === 'boolean', 'เลือกอนุมัติหรือไม่อนุมัติ');
    const note = optStr(b.note, 500);
    if (!b.approve) need(note, 'ไม่อนุมัติ ต้องใส่เหตุผล');
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.goodsReceipt.findUnique({ where: { id } });
      if (!g) throw new NotFoundException('ไม่พบใบรับ');
      const status = b.approve ? 'approved' : 'rejected';
      const done = await tx.goodsReceipt.updateMany({ where: { id, reviewStatus: 'wait_approve' }, data: { reviewStatus: status, priceDecidedBy: a.username, priceDecidedAt: new Date(), priceNote: note } });
      need(done.count === 1, 'ใบรับนี้ไม่ได้รออนุมัติ');
      await audit(tx, a.username, 'GRN', g.no, b.approve ? 'อนุมัติราคา/ผลตรวจใบรับ' : 'ไม่อนุมัติราคา/ผลตรวจใบรับ', { note });
      return { id, reviewStatus: status };
    });
  }

  // ไม่รับ / ตีกลับ ตอนของมาส่ง (spec 5.1) — ไม่เข้าสต๊อก ไม่ตั้งหนี้; ผู้รับกดเองได้
  @Can('receipt.reject')
  @Post('pos/:id/rejections')
  rejectDelivery(@Param('id') poId: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(Array.isArray(b.lines) && b.lines.length > 0, 'ต้องมีอย่างน้อย 1 รายการ');
    const photos = parsePhotos(b.photos);
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id: poId }, include: { lines: true } });
      if (!po) throw new NotFoundException('ไม่พบ PO');
      need(receivableStatuses((await loadSettings(tx)).rep_flow as RepFlow).includes(po.status as any), 'PO นี้ไม่อยู่ในสถานะรอรับ');
      const reasons = (await tx.rejectReason.findMany({ where: { active: true } })).map((r) => r.code);
      const lines = (b.lines as any[]).map((l, i) => {
        const line = po.lines.find((x) => x.id === l.poLineId);
        need(line && !line.closed, `รายการ ${i + 1} ไม่อยู่ใน PO หรือปิดแล้ว`);
        need(reasons.includes(l.reasonCode), `รายการ ${i + 1}: เลือกเหตุผล`);
        need(l.after === 'redeliver' || l.after === 'close', `รายการ ${i + 1}: เลือกส่งใหม่หรือปิดยอด`);
        return { poLineId: line.id, qtyBase: num(l.qtyBase, `รายการ ${i + 1} จำนวน`, { min: 0 }), reasonCode: l.reasonCode, note: optStr(l.note), after: l.after };
      });
      need(lines.every((l) => l.qtyBase > 0), 'ใส่จำนวนที่ไม่รับ');
      const rj = await createRejection(tx, po, lines, optStr(b.invoiceNo, 60), !!b.whole, a.username);
      await attach(tx, 'delivery_rejection', rj.id, photos, a.username);
      return rj;
    });
  }

  @Get('rejections')
  rejections(@Query('from') from?: string, @Query('to') to?: string) {
    return this.prisma.deliveryRejection.findMany({
      where: { at: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59Z`) } : {}) } },
      orderBy: { at: 'desc' },
      take: 500,
      include: { lines: true, po: { select: { no: true, supplierId: true } } },
    });
  }

  // ประวัติ/รายงานรับสินค้า (สรุปรายวัน + ค้นย้อนหลังตามสินค้า/บริษัท) พร้อมรูป — วันที่ตามเวลาไทย
  @Get('receipts')
  async receipts(@Query('proId') proId?: string, @Query('supplierId') supplierId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    if (from) date(from, 'วันที่เริ่ม');
    if (to) date(to, 'วันที่สิ้นสุด');
    const rows = await this.prisma.goodsReceipt.findMany({
      where: {
        ...(proId ? { lines: { some: { proId } } } : {}),
        ...(supplierId ? { supplierId } : {}),
        ...(from || to ? { receivedAt: { ...(from ? { gte: new Date(`${from}T00:00:00+07:00`) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59.999+07:00`) } : {}) } } : {}),
      },
      orderBy: { receivedAt: 'desc' },
      take: 1000,
      include: { lines: true, po: { select: { no: true, lines: { select: { id: true, unitName: true, unitNum: true, qtyBase: true, freeBase: true } } } } },
    });
    if (!rows.length) return [];
    // รูปของใบรับ: ของใบเอง + คำขออนุมัติที่กลายเป็นใบนี้ + ใบรับอื่นของ PO+Invoice เดียวกัน (ส่งพร้อมกันแต่แยกใบเพราะรออนุมัติ)
    const poIds = Array.from(new Set(rows.map((r) => r.poId)));
    const siblings = await this.prisma.goodsReceipt.findMany({ where: { poId: { in: poIds } }, select: { id: true, poId: true, invoiceNo: true } });
    const approvals = await this.prisma.receiptApprovalRequest.findMany({ where: { poId: { in: poIds }, receiptId: { not: null } }, select: { id: true, receiptId: true } });
    const idsOf = (g: { id: string; poId: string; invoiceNo: string | null }) => {
      const group = siblings.filter((x) => x.id === g.id || (g.invoiceNo && x.poId === g.poId && x.invoiceNo === g.invoiceNo)).map((x) => x.id);
      return [...group, ...approvals.filter((x) => group.includes(x.receiptId!)).map((x) => x.id)];
    };
    const atts = await this.prisma.attachment.findMany({ where: { entityId: { in: Array.from(new Set(rows.flatMap(idsOf))) } }, orderBy: { uploadedAt: 'asc' } });
    return rows.map(({ po, lines, ...g }) => {
      const ids = idsOf(g);
      return {
        ...g,
        po: { no: po.no },
        lines: lines.map((l) => {
          const pl = po.lines.find((x) => x.id === l.poLineId);
          const qty = n(pl?.qtyBase ?? 0), free = n(pl?.freeBase ?? 0);
          const paidShare = qty + free > 0 ? qty / (qty + free) : 1;
          return { ...l, unitName: pl?.unitName ?? null, unitNum: pl?.unitNum ?? 1, amount: Math.round(n(l.qtyBase) * paidShare * n(l.unitPrice) * 100) / 100 };
        }),
        photos: atts.filter((x) => ids.includes(x.entityId)).map((x) => ({ fileId: x.storageKey, kind: x.kind })),
      };
    });
  }

  // ราคาซื้อครั้งก่อนต่อหน่วยย่อยของสินค้าใน PO — หน้ารับใช้เตือน (ไม่ต้องอนุมัติ, พี่แจ็ค 2026-11-26)
  @Get('pos/:id/last-prices')
  async lastPrices(@Param('id') id: string) {
    const lines = await this.prisma.poLine.findMany({ where: { poId: id }, select: { proId: true } });
    const rows = await this.prisma.lastPurchase.findMany({ where: { proId: { in: lines.map((l) => l.proId) } } });
    return Object.fromEntries(rows.map((r) => [r.proId, { pricePerBase: n(r.unitPrice) / Math.max(1, r.unitNum), at: r.purchasedAt }]));
  }

  // ---------- หน้ารอรับสินค้า: PO ที่รับได้ + ความคืบหน้ารายบรรทัด + แจ้งจัดส่ง + ใบรับ/ไม่รับที่เกิดแล้ว ----------
  @Get('receiving/queue')
  async queue(@Query('q') q?: string) {
    const flow = (await loadSettings(this.prisma)).rep_flow as RepFlow;
    const text = (q || '').trim().toLowerCase();
    const pos = await this.prisma.purchaseOrder.findMany({
      where: { status: { in: receivableStatuses(flow) } },
      orderBy: { createdAt: 'asc' },
      take: 300,
      include: {
        supplier: { select: { name: true, code: true, minExpiryMonths: true } },
        lines: { orderBy: { lineNo: 'asc' } },
        shipments: { orderBy: { createdAt: 'desc' }, take: 3 },
        receipts: { orderBy: { receivedAt: 'desc' }, select: { id: true, no: true, invoiceNo: true, receivedAt: true, receivedBy: true, reviewStatus: true, editCount: true } },
        rejections: { orderBy: { at: 'desc' }, include: { lines: true } },
      },
    });
    const pending = await this.prisma.receiptApprovalRequest.groupBy({ by: ['poId'], where: { status: 'pending', poId: { in: pos.map((p) => p.id) } }, _count: true });
    const names = await this.catalog.all();
    const deps = await this.prisma.department.findMany({ where: { id: { in: pos.map((p) => p.departmentId).filter(Boolean) as string[] } }, select: { id: true, name: true } });
    const rows = pos.map((p) => {
      const lines = p.lines.map((l) => {
        const rejected = p.rejections.flatMap((r) => r.lines).filter((x) => x.poLineId === l.id).reduce((s, x) => s + n(x.qtyBase), 0);
        const calc = { qtyBase: n(l.qtyBase), freeBase: n(l.freeBase), netPrice: n(l.netPrice), receivedBase: n(l.receivedBase), closed: l.closed };
        return {
          id: l.id, proId: l.proId, name: names.get(l.proId)?.name || null, unitName: l.unitName, unitNum: l.unitNum,
          orderedBase: calc.qtyBase + calc.freeBase, receivedBase: calc.receivedBase, rejectedBase: rejected, remainingBase: remainingBase(calc), closed: l.closed, eta: l.eta,
        };
      });
      const etas = lines.filter((l) => l.remainingBase > 0 && l.eta).map((l) => new Date(l.eta!).getTime());
      return {
        id: p.id, no: p.no, status: p.status, isRetro: p.isRetro, createdAt: p.createdAt, sentAt: p.sentAt,
        supplier: p.supplier, department: deps.find((d) => d.id === p.departmentId)?.name || null,
        eta: p.shipments[0]?.etaDate || (etas.length ? new Date(Math.min(...etas)) : null),
        shipments: p.shipments, receipts: p.receipts,
        rejections: p.rejections.map((r) => ({ id: r.id, no: r.no, at: r.at, by: r.by, lines: r.lines.length })),
        pendingApprovals: pending.find((x) => x.poId === p.id)?._count || 0,
        lines,
        progress: { lines: lines.length, done: lines.filter((l) => l.remainingBase === 0).length },
      };
    });
    return text ? rows.filter((r) => [r.no, r.supplier.name, r.supplier.code, ...r.shipments.map((s) => s.invoiceNo), ...r.lines.map((l) => l.name || l.proId)].some((v) => v && v.toLowerCase().includes(text))) : rows;
  }

  // ใบรับเดียวพร้อมรูปและประวัติการแก้ — หน้าแก้ใบรับ/ดูย้อนหลัง
  @Get('receipts/:id')
  async receipt(@Param('id') id: string) {
    const g = await this.prisma.goodsReceipt.findUnique({
      where: { id },
      include: { lines: true, edits: { orderBy: { no: 'desc' } }, po: { select: { no: true, isRetro: true, supplier: { select: { name: true, minExpiryMonths: true } }, lines: true } } },
    });
    if (!g) throw new NotFoundException('ไม่พบใบรับ');
    const names = await this.catalog.all();
    const atts = await this.prisma.attachment.findMany({ where: { entityType: 'goods_receipt', entityId: g.id }, orderBy: { uploadedAt: 'asc' } });
    const { po, edits, lines, ...head } = g;
    return {
      ...head,
      poNo: po.no, isRetro: po.isRetro, supplierName: po.supplier.name, minExpiryMonths: po.supplier.minExpiryMonths,
      lines: lines.map((l) => {
        const pl = po.lines.find((x) => x.id === l.poLineId)!;
        const calc = { qtyBase: n(pl.qtyBase), freeBase: n(pl.freeBase), netPrice: n(pl.netPrice), receivedBase: n(pl.receivedBase), closed: pl.closed };
        return { ...l, name: names.get(l.proId)?.name || null, unitName: pl.unitName, unitNum: pl.unitNum, poPrice: n(pl.netPrice), orderedBase: calc.qtyBase + calc.freeBase, remainingBase: remainingBase(calc), lineClosed: pl.closed };
      }),
      edits,
      photos: atts.map((x) => ({ id: x.id, fileId: x.storageKey, kind: x.kind, by: x.uploadedBy, at: x.uploadedAt })),
    };
  }

  // แก้ใบรับก่อนตรวจ (ผู้ใช้เลือก 2026-12-14): เหตุผลบังคับ, นับครั้ง, เก็บค่าก่อน/หลัง; สต๊อก/หนี้ปรับตามส่วนต่างผ่าน goods.adjusted
  // ไม่ให้แก้: ใบที่ตรวจแล้ว · ของล็อตนั้นถูกขาย/ย้ายไปจนเหลือไม่พอลด · หนี้ของ Invoice นี้จ่าย/หัก CN ไปแล้ว
  @Can('receipt.receive')
  @Put('receipts/:id')
  async edit(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผลที่แก้', 500);
    need(reason.trim().length >= 3, 'ใส่เหตุผลที่แก้');
    need(b.lines === undefined || Array.isArray(b.lines), 'รายการไม่ถูกต้อง');
    const g = await this.prisma.goodsReceipt.findUnique({ where: { id }, include: { lines: true, po: { include: { lines: true, supplier: true } } } });
    if (!g) throw new NotFoundException('ไม่พบใบรับ');
    need(g.reviewStatus === 'wait_check', 'แก้ได้เฉพาะใบที่ยังรอตรวจ — ใบนี้ตรวจแล้ว');
    const invoiceNo = b.invoiceNo === undefined ? g.invoiceNo : optStr(b.invoiceNo, 60);
    need(invoiceNo, 'ใส่เลขที่ Invoice / ใบส่งของ');
    const vat = b.vat === undefined ? g.vat : b.vat !== false;
    const snap = (l: any): ReceiptLineSnap => ({ id: l.id, proId: l.proId, qtyBase: n(l.qtyBase), unitPrice: n(l.unitPrice), lotNo: l.lotNo, expDate: l.expDate instanceof Date ? l.expDate.toISOString().slice(0, 10) : l.expDate, locationCode: l.locationCode });
    const before = { invoiceNo: g.invoiceNo, vat: g.vat, lines: g.lines.map(snap) };
    const edits = ((b.lines || []) as any[]).map((x, i) => {
      const old = g.lines.find((l) => l.id === x.id);
      need(old, `รายการ ${i + 1} ไม่อยู่ในใบรับนี้`);
      const expDate = x.expDate === undefined ? before.lines.find((l) => l.id === old.id)!.expDate : (date(x.expDate, `รายการ ${i + 1} วันหมดอายุ`), String(x.expDate));
      return {
        old,
        next: {
          id: old.id, proId: old.proId,
          qtyBase: x.qtyBase === undefined ? n(old.qtyBase) : num(x.qtyBase, `รายการ ${i + 1} จำนวน`, { min: 0.001 }),
          unitPrice: x.unitPrice === undefined ? n(old.unitPrice) : num(x.unitPrice, `รายการ ${i + 1} ราคา`, { min: 0 }),
          lotNo: x.lotNo === undefined ? old.lotNo : str(x.lotNo, `รายการ ${i + 1} ล็อต`, 60),
          expDate,
          locationCode: x.locationCode === undefined ? old.locationCode : str(x.locationCode, `รายการ ${i + 1} จุดวาง`, 40),
        } as ReceiptLineSnap,
        reason: x.reason === undefined ? old.reason : optStr(x.reason),
      };
    });
    const after = { invoiceNo, vat, lines: before.lines.map((l) => edits.find((e) => e.old.id === l.id)?.next || l) };
    const changes = receiptChanges(before, after);
    need(changes.length > 0, 'ไม่มีอะไรเปลี่ยน');
    needFarExpiryConfirmed(after.lines.filter((l) => l.expDate !== before.lines.find((x) => x.id === l.id)!.expDate), b.expiryConfirmed);

    // ความต่างคิดใหม่จากยอดก่อนรับใบนี้; ที่ต้องอนุมัติ (ของเกิน/อายุสั้น/ไม่มี PO) คนแก้ต้องเป็นผู้อนุมัติ
    const isApprover = can(a, 'receipt.over_approve');
    const now = new Date();
    const exByLine = new Map<string, string[]>();
    for (const e of edits) {
      const pl = g.po.lines.find((x) => x.id === e.old.poLineId)!;
      const calc = { qtyBase: n(pl.qtyBase), freeBase: n(pl.freeBase), netPrice: n(pl.netPrice), receivedBase: n(pl.receivedBase) - n(e.old.qtyBase), closed: false };
      const ex = receiptExceptions({ remaining: pl.closed ? n(e.old.qtyBase) : remainingBase(calc), qty: e.next.qtyBase, poPrice: n(pl.netPrice), invoicePrice: e.next.unitPrice, expDate: new Date(`${e.next.expDate}T00:00:00Z`), minExpiryMonths: g.po.supplier.minExpiryMonths, isRetro: g.po.isRetro, now })
        .filter((x) => !(pl.closed && x.type === 'ของขาด'));
      if (ex.length) need(e.reason, `${pl.proId}: ใส่เหตุผลของความต่าง (${ex.map((x) => x.type).join(', ')})`);
      if (needsApproval(ex) && !isApprover) throw new ConflictException(`${pl.proId}: ${ex.filter((x) => !x.self).map((x) => x.type).join(', ')} — ต้องให้ผู้อนุมัติรับเป็นคนแก้`);
      exByLine.set(e.old.id, ex.map((x) => x.type));
    }

    // ตรวจกับ inventory/finance ก่อน (นอก transaction): ล็อตที่จะลดยังมีพอ, หนี้ของ Invoice เดิมยังไม่จ่าย
    const out = before.lines.filter((l) => {
      const nx = after.lines.find((x) => x.id === l.id)!;
      return nx.qtyBase < l.qtyBase - 1e-9 || nx.lotNo !== l.lotNo || nx.expDate !== l.expDate || nx.locationCode !== l.locationCode;
    }).map((l) => {
      const nx = after.lines.find((x) => x.id === l.id)!;
      const same = nx.lotNo === l.lotNo && nx.expDate === l.expDate && nx.locationCode === l.locationCode;
      return { proId: l.proId, lotNo: l.lotNo, expDate: l.expDate, locationCode: l.locationCode, qtyBase: same ? l.qtyBase - nx.qtyBase : l.qtyBase };
    });
    if (out.length) {
      const r = await this.peer('inventory', 'internal/receipt-reversible', { lines: out });
      need(!r.short?.length, 'แก้ไม่ได้: ของในล็อตเดิมเหลือไม่พอ (ขาย/ย้ายไปแล้ว) — ' + (r.short || []).map((x: any) => `${x.proId} ล็อต ${x.lotNo} เหลือ ${x.have} ต้องลด ${x.need}`).join(', '));
    }
    const moneyChanged = before.invoiceNo !== after.invoiceNo || before.vat !== after.vat || after.lines.some((l) => { const o = before.lines.find((x) => x.id === l.id)!; return o.qtyBase !== l.qtyBase || o.unitPrice !== l.unitPrice; });
    if (moneyChanged) {
      const r = await this.peer('finance', 'internal/payable-paid', { supplierId: g.supplierId, invoiceNo: g.invoiceNo || g.no });
      need(!(r.paid > 0.005), `แก้จำนวน/ราคา/เลขบิลไม่ได้: เจ้าหนี้ Invoice ${g.invoiceNo} จ่ายหรือหัก CN ไปแล้ว ${r.paid} บาท — ให้การเงินปรับแทน`);
    }

    return this.prisma.$transaction(async (tx) => {
      // กันแก้ซ้อน/ตรวจไปพร้อมกัน
      const lock = await tx.goodsReceipt.updateMany({
        where: { id, reviewStatus: 'wait_check', editCount: g.editCount },
        data: {
          invoiceNo, vat, editCount: { increment: 1 }, editedBy: a.username, editedAt: now,
          ...(can(a, 'receipt.price_decide') && Array.from(exByLine.values()).some((x) => x.includes(PRICE_OVER)) && !g.priceDecidedBy ? { priceDecidedBy: a.username, priceDecidedAt: now } : {}),
        },
      });
      need(lock.count === 1, 'ใบรับนี้เพิ่งถูกแก้หรือตรวจไปแล้ว — โหลดใหม่');
      for (const e of edits) {
        await tx.goodsReceiptLine.update({
          where: { id: e.old.id },
          data: { qtyBase: e.next.qtyBase, unitPrice: e.next.unitPrice, lotNo: e.next.lotNo, expDate: new Date(`${e.next.expDate}T00:00:00Z`), locationCode: e.next.locationCode, exceptions: exByLine.get(e.old.id), reason: e.reason },
        });
        const diff = e.next.qtyBase - n(e.old.qtyBase);
        if (Math.abs(diff) > 1e-9) await tx.poLine.update({ where: { id: e.old.poLineId }, data: { receivedBase: { increment: diff } } });
        // ราคาซื้อล่าสุดมาจากใบนี้ (ยังไม่มีใบใหม่กว่า) → ใช้ราคาที่แก้
        const pl = g.po.lines.find((x) => x.id === e.old.poLineId)!;
        if (e.next.unitPrice !== n(e.old.unitPrice))
          await tx.lastPurchase.updateMany({ where: { proId: pl.proId, source: 'grn', supplierId: g.supplierId, purchasedAt: { lte: now }, unitPrice: n(e.old.unitPrice) * pl.unitNum }, data: { unitPrice: e.next.unitPrice * pl.unitNum } });
      }
      const no = g.editCount + 1;
      await tx.goodsReceiptEdit.create({ data: { receiptId: id, no, by: a.username, reason, changes, before: before as any, after: after as any } });
      const ev = (side: typeof before) => ({ invoiceNo: side.invoiceNo, vat: side.vat, lines: side.lines.map((l) => eventLine(g.po.lines.find((x) => x.id === g.lines.find((y) => y.id === l.id)!.poLineId), l)) });
      await enqueue(tx, 'goods.adjusted', {
        grnNo: g.no, poNo: g.po.no, editNo: no, supplierId: g.supplierId, supplierCode: g.po.supplier.code, creditDays: g.po.supplier.creditDays, payMode: g.po.supplier.payMode,
        payCash: g.po.payCash, cashDiscPct: g.po.cashDiscPct === null ? null : n(g.po.cashDiscPct), receivedAt: g.receivedAt, by: a.username, reason,
        before: ev(before), after: ev(after),
      });
      await audit(tx, a.username, 'GRN', g.no, `แก้ใบรับ ครั้งที่ ${no}`, { reason, changes });
      await audit(tx, a.username, 'PO', g.po.no, `แก้ใบรับ ${g.no} ครั้งที่ ${no}`, { reason });
      await settle(tx, g.poId, a.username);
      return { id, editCount: no, changes };
    });
  }

  // เพิ่มรูปภายหลังได้ทุกหมวด (บิล / สินค้า / ที่จัดเก็บ)
  @Can('receipt.location_photo')
  @Post('receipts/:id/photos')
  addPhotos(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(['invoice', 'product', 'location'].includes(b.kind), 'เลือกชนิดรูป บิล / สินค้า / ที่จัดเก็บ');
    const photos = parsePhotos((Array.isArray(b.fileIds) ? b.fileIds : []).map((fileId: unknown) => ({ fileId, kind: b.kind })));
    need(photos.length > 0, 'ไม่มีรูปที่จะแนบ');
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.goodsReceipt.findUnique({ where: { id } });
      if (!g) throw new NotFoundException('ไม่พบใบรับ');
      await attach(tx, 'goods_receipt', g.id, photos, a.username);
      await audit(tx, a.username, 'GRN', g.no, 'แนบรูปเพิ่ม', { kind: b.kind, files: photos.length });
      return { ok: true };
    });
  }

  private async peer(target: 'inventory' | 'finance', path: string, body: unknown): Promise<any> {
    const base = this.config.peers[target];
    if (!base) throw new ServiceUnavailableException(`ยังไม่ได้ตั้ง PEER_URLS ของ ${target} — แก้ใบรับไม่ได้`);
    const res = await fetch(`${base}/api/${target}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!res || !res.ok) throw new ServiceUnavailableException(`ตรวจกับระบบ ${target === 'inventory' ? 'คลัง' : 'การเงิน'} ไม่ได้ — ลองใหม่`);
    return res.json();
  }

  // เพิ่มรูปที่จัดเก็บภายหลัง (คนจัดเก็บอาจเป็นคนละคน/คนละเวลากับคนรับ)
  @Can('receipt.location_photo')
  @Post('receipts/:id/location-photos')
  addLocationPhotos(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const photos = parsePhotos((Array.isArray(b.fileIds) ? b.fileIds : []).map((fileId: unknown) => ({ fileId, kind: 'location' })));
    need(photos.length > 0, 'ไม่มีรูปที่จะแนบ');
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.goodsReceipt.findUnique({ where: { id } });
      if (!g) throw new NotFoundException('ไม่พบใบรับ');
      await attach(tx, 'goods_receipt', g.id, photos, a.username);
      await audit(tx, a.username, 'GRN', g.no, 'แนบรูปที่จัดเก็บ', { files: photos.length });
      return { ok: true };
    });
  }
}

// สร้างใบรับ + อัปเดตยอดรับ + ราคาซื้อล่าสุด + เหตุการณ์ goods.received (ใน transaction ของผู้เรียก)
async function createReceipt(tx: Tx, po: any, entries: (Entry & { exceptions: string[] })[], meta: { invoiceNo: string | null; vat: boolean }, receivedBy: string, approvedBy: string | null, priceBy: string | null) {
  const t: any = tx;
  const no = await nextDocNo(tx, 'GRN');
  const lines = entries.filter((e) => e.qtyBase > 0);
  const grn = await t.goodsReceipt.create({
    data: {
      no, poId: po.id, supplierId: po.supplierId, invoiceNo: meta.invoiceNo, vat: meta.vat, receivedBy, approvedBy,
      reviewStatus: 'wait_check',
      ...(priceBy && lines.some((e) => e.exceptions.includes(PRICE_OVER)) ? { priceDecidedBy: priceBy, priceDecidedAt: new Date() } : {}),
      lines: { create: lines.map((e) => ({ poLineId: e.poLineId, proId: po.lines.find((l) => l.id === e.poLineId).proId, qtyBase: e.qtyBase, unitPrice: e.unitPrice, lotNo: e.lotNo, expDate: new Date(`${e.expDate}T00:00:00Z`), locationCode: e.locationCode, exceptions: e.exceptions, reason: e.reason, scanCount: e.scanCount, scanChecked: e.scanChecked })) },
    },
    include: { lines: true },
  });
  const eventLines = [];
  for (const e of entries) {
    const line = po.lines.find((l) => l.id === e.poLineId);
    if (e.qtyBase > 0) await t.poLine.update({ where: { id: line.id }, data: { receivedBase: { increment: e.qtyBase } } });
    if (e.closeRest) await t.poLine.update({ where: { id: line.id }, data: { closed: true, closeReason: 'ผู้แทนไม่ส่งส่วนที่ขาดแล้ว' + (e.reason ? ': ' + e.reason : '') } });
    if (e.qtyBase <= 0) continue;
    // ของแถมสินค้าเดิมมากับบรรทัดเดียวกัน: ยอดที่ต้องจ่าย = ส่วนที่ซื้อ; ต้นทุนต่อหน่วยกระจายรวมของแถม
    eventLines.push(eventLine(line, e as any));
    await t.lastPurchase.upsert({
      where: { proId: line.proId },
      create: { proId: line.proId, supplierId: po.supplierId, departmentId: po.departmentId, purchasedAt: new Date(), unitName: line.unitName, unitNum: line.unitNum, unitPrice: e.unitPrice * line.unitNum, source: 'grn' },
      update: { supplierId: po.supplierId, departmentId: po.departmentId, purchasedAt: new Date(), unitName: line.unitName, unitNum: line.unitNum, unitPrice: e.unitPrice * line.unitNum, source: 'grn' },
    });
  }
  if (eventLines.length) {
    await enqueue(tx, 'goods.received', {
      grnNo: no, poNo: po.no, supplierId: po.supplierId, supplierCode: po.supplier.code, creditDays: po.supplier.creditDays, payMode: po.supplier.payMode,
      invoiceNo: meta.invoiceNo, vat: meta.vat, payCash: po.payCash, cashDiscPct: po.cashDiscPct === null ? null : n(po.cashDiscPct), receivedAt: grn.receivedAt, receivedBy, lines: eventLines,
    });
  }
  await audit(tx, receivedBy, 'GRN', no, 'ยืนยันรับสินค้า', { poNo: po.no, approvedBy, lines: lines.length });
  await audit(tx, receivedBy, 'PO', po.no, 'รับสินค้า ' + no, { lines: lines.length });
  await settle(tx, po.id, receivedBy);
  return grn;
}

// บรรทัดของเหตุการณ์ goods.received / goods.adjusted — ของแถมสินค้าเดิมมากับบรรทัดเดียวกัน: ยอดที่ต้องจ่าย = ส่วนที่ซื้อ; ต้นทุนต่อหน่วยกระจายรวมของแถม
function eventLine(line: any, e: { qtyBase: number; unitPrice: number; lotNo: string | null; expDate: string | null; locationCode: string | null }) {
  const qty = n(line.qtyBase), free = n(line.freeBase);
  const paidShare = qty + free > 0 ? qty / (qty + free) : 1;
  const amount = Math.round(e.qtyBase * paidShare * e.unitPrice * 10000) / 10000;
  return { proId: line.proId, qtyBase: e.qtyBase, unitName: line.unitName, unitNum: line.unitNum, unitPrice: e.unitPrice, amount, unitCost: e.qtyBase ? amount / e.qtyBase : 0, lotNo: e.lotNo, expDate: e.expDate, locationCode: e.locationCode };
}

// วันหมดอายุเกิน 3 ปี (มักคีย์ปีผิด) ต้องติ๊กยืนยัน
function needFarExpiryConfirmed(lines: { expDate: string | null; qtyBase?: number }[], confirmed: unknown) {
  const far = lines.filter((l) => (l.qtyBase === undefined || l.qtyBase > 0) && expiryTooFar(l.expDate));
  need(!far.length || confirmed === true, `วันหมดอายุเกิน 3 ปี ${far.length} รายการ (${far.map((l) => l.expDate).join(', ')}) — ตรวจปี ค.ศ./พ.ศ. แล้วติ๊กยืนยัน`);
}

// ใบไม่รับ/ตีกลับ (ไม่เข้าสต๊อก ไม่ตั้งหนี้) — ใช้ทั้งปุ่มตีกลับ และชำรุด/ส่งผิดในฟอร์มรับ
async function createRejection(tx: Tx, po: any, lines: { poLineId: string; qtyBase: number; reasonCode: string; note: string | null; after: 'redeliver' | 'close' }[], invoiceNo: string | null, whole: boolean, by: string) {
  const t: any = tx;
  const rows = lines.map((l) => ({ ...l, proId: po.lines.find((x: any) => x.id === l.poLineId).proId }));
  const no = await nextDocNo(tx, 'RJ');
  const rj = await t.deliveryRejection.create({ data: { no, poId: po.id, whole, invoiceNo, by, lines: { create: rows } }, include: { lines: true } });
  for (const l of rows.filter((x) => x.after === 'close')) {
    await t.poLine.update({ where: { id: l.poLineId }, data: { closed: true, closeReason: `ไม่รับ (${l.reasonCode})${l.note ? ': ' + l.note : ''}` } });
  }
  await audit(tx, by, 'RJ', no, 'ไม่รับ/ตีกลับ', { poNo: po.no, lines: rows.map((l) => ({ proId: l.proId, qtyBase: l.qtyBase, reason: l.reasonCode, after: l.after })) });
  await audit(tx, by, 'PO', po.no, 'ไม่รับ/ตีกลับ ' + no, { lines: rows.length });
  await settle(tx, po.id, by);
  return rj;
}
