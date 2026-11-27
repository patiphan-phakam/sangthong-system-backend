import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Actor, CurrentActor, Roles } from './common/auth';
import { attach, parsePhotos } from './common/attach';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { enqueue } from './outbox';
import { settle } from './pos.controller';
import { needsApproval, receivableStatuses, RepFlow, receiptExceptions, remainingBase, statusAfterCheck, PRICE_OVER } from './rules';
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
    };
    // ล็อต วันหมดอายุ จุดวาง บังคับเมื่อรับจริง (spec ข้อ 5)
    if (qtyBase > 0) need(out.lotNo && out.expDate && out.locationCode, `รายการ ${i + 1}: ใส่ล็อต วันหมดอายุ และจุดวาง`);
    return out;
  });
}

const canApproveReceipt = (a: Actor) => a.roles.includes('approver') || a.roles.includes('receipt_approver');

@Controller()
export class ReceivingController {
  constructor(private prisma: PrismaService) {}

  // รับสินค้าตาม PO: รายการที่ตรง/ผู้รับบันทึกเองได้ รับเข้าเลย; รายการที่ต้องอนุมัติ พักเป็นคำขอ (BR-PURCHASE-010)
  @Roles('receiver', 'approver')
  @Post('pos/:id/receipts')
  receive(@Param('id') poId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const entries = parseEntries(b.lines);
    const meta = { invoiceNo: optStr(b.invoiceNo, 60), vat: b.vat !== false };
    const photos = parsePhotos(b.photos);
    const isApprover = canApproveReceipt(a); // พี่แจ็ค/พี่สุ รับเองได้เลย
    const priceBy = a.roles.includes('approver') ? a.username : null; // อนุมัติราคาได้เฉพาะพี่แจ็ค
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
      const grn = direct.length ? await createReceipt(tx, po, direct, meta, a.username, isApprover && direct.some((d) => d.exceptions.length) ? a.username : null, priceBy) : null;
      // รูปแนบกับใบรับ ถ้าไม่มีใบรับ (พักรออนุมัติทั้งหมด) แนบกับคำขอ — ดูรวมได้ที่ GET /pos/:id
      if (grn) await attach(tx, 'goods_receipt', grn.id, photos, a.username);
      else if (approval) await attach(tx, 'receipt_approval', approval.id, photos, a.username);
      return { receipt: grn, approvalRequestId: approval?.id || null, held: held.length };
    });
  }

  @Roles('approver', 'receipt_approver')
  @Get('receipt-approvals')
  approvals(@Query('status') status = 'pending') {
    return this.prisma.receiptApprovalRequest.findMany({ where: { status: status as any }, orderBy: { requestedAt: 'asc' } });
  }

  @Roles('approver', 'receipt_approver')
  @Post('receipt-approvals/:id/approve')
  approve(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.receiptApprovalRequest.findUnique({ where: { id } });
      need(r && r.status === 'pending', 'ไม่พบคำขอหรือตัดสินแล้ว');
      const po = await tx.purchaseOrder.findUnique({ where: { id: r.poId }, include: { lines: true, supplier: true } });
      need(receivableStatuses((await loadSettings(tx)).rep_flow as RepFlow).includes(po.status as any), 'PO นี้รับของไม่ได้แล้ว');
      const p = r.payload as any;
      const grn = await createReceipt(tx, po, p.entries, p.meta, r.requestedBy, a.username, a.roles.includes('approver') ? a.username : null);
      await tx.receiptApprovalRequest.update({ where: { id }, data: { status: 'approved', decidedBy: a.username, decidedAt: new Date(), receiptId: grn.id } });
      await audit(tx, a.username, 'GRN', po.no, 'อนุมัติรับไม่ตรง', { grnNo: grn.no });
      return grn;
    });
  }

  @Roles('approver', 'receipt_approver')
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
  @Roles('receipt_checker', 'approver')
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
  @Roles('approver')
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
  @Roles('receiver', 'approver')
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
        return { poLineId: line.id, proId: line.proId, qtyBase: num(l.qtyBase, `รายการ ${i + 1} จำนวน`, { min: 0 }), reasonCode: l.reasonCode, note: optStr(l.note), after: l.after };
      });
      need(lines.every((l) => l.qtyBase > 0), 'ใส่จำนวนที่ไม่รับ');
      const no = await nextDocNo(tx, 'RJ');
      const rj = await tx.deliveryRejection.create({
        data: { no, poId, whole: !!b.whole, invoiceNo: optStr(b.invoiceNo, 60), by: a.username, lines: { create: lines } },
        include: { lines: true },
      });
      await attach(tx, 'delivery_rejection', rj.id, photos, a.username);
      for (const l of lines.filter((x) => x.after === 'close')) {
        await tx.poLine.update({ where: { id: l.poLineId }, data: { closed: true, closeReason: `ไม่รับ (${l.reasonCode})${l.note ? ': ' + l.note : ''}` } });
      }
      await audit(tx, a.username, 'RJ', no, 'ไม่รับ/ตีกลับ', { poNo: po.no, lines: lines.map((l) => ({ proId: l.proId, qtyBase: l.qtyBase, reason: l.reasonCode, after: l.after })) });
      await audit(tx, a.username, 'PO', po.no, 'ไม่รับ/ตีกลับ ' + no, { lines: lines.length });
      await settle(tx, poId, a.username);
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

  // เพิ่มรูปที่จัดเก็บภายหลัง (คนจัดเก็บอาจเป็นคนละคน/คนละเวลากับคนรับ)
  @Roles('receiver', 'buyer', 'approver')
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
    const qty = n(line.qtyBase), free = n(line.freeBase);
    const paidShare = qty + free > 0 ? qty / (qty + free) : 1;
    const amount = Math.round(e.qtyBase * paidShare * e.unitPrice * 10000) / 10000;
    eventLines.push({ proId: line.proId, qtyBase: e.qtyBase, unitName: line.unitName, unitNum: line.unitNum, unitPrice: e.unitPrice, amount, unitCost: e.qtyBase ? amount / e.qtyBase : 0, lotNo: e.lotNo, expDate: e.expDate, locationCode: e.locationCode });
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
