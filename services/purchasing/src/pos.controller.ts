import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor, can } from './common/auth';
import { audit } from './common/audit';
import { nextDocNo } from './common/doc-number';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { applyDeals } from './deals';
import { parseFileIds } from './common/attach';
import { addMessage, followUpsOf, threadOf } from './po-thread';
import { snapshotLines } from './rep.controller';
import { enqueue } from './outbox';
import { loadSettings } from './settings.controller';
import { autoApproval, ApprovalMode, canTransition, EDITABLE, OPEN, OPEN_FOR_REP, PoStatus, poCashDisc, poGross, remainingBase, RepFlow } from './rules';

export const RETRO_REASONS = ['ของด่วนสั่งทางโทรศัพท์/LINE', 'ผู้แทนแจ้งสินค้าจะขาดด่วน/จะขึ้นราคาทันที', 'ผู้แทนส่งมาเองโดยไม่ได้สั่ง', 'ของแถม/ของตัวอย่างจากผู้แทน', 'อื่น ๆ'];

export const LABEL: Record<PoStatus, string> = {
  draft: 'ร่าง', pending_approval: 'รออนุมัติ', approved: 'อนุมัติแล้ว', sent: 'ส่งผู้แทนแล้ว', replied: 'ผู้แทนแก้กลับมา',
  agreed: 'ตกลงกับผู้แทนแล้ว', partially_received: 'รับบางส่วน', fully_received: 'รับครบ', closed: 'ปิดแล้ว', cancelled: 'ยกเลิก',
};

export function calcLines(lines: any[]) {
  return lines.map((l) => ({ qtyBase: n(l.qtyBase), freeBase: n(l.freeBase), netPrice: n(l.netPrice), receivedBase: n(l.receivedBase), closed: l.closed }));
}

export function totals(po: any) {
  const gross = poGross(calcLines(po.lines));
  const cashPct = po.cashDiscPct !== null && po.cashDiscPct !== undefined ? n(po.cashDiscPct) : maxDealCash(po.lines);
  const cashDisc = poCashDisc(gross, po.payCash, cashPct);
  return { gross, cashPct, cashDisc, total: Math.round((gross - cashDisc) * 100) / 100 };
}

function maxDealCash(lines: any[]): number {
  return lines.reduce((m, l) => Math.max(m, n(l.dealSnapshot?.cashDiscPct)), 0);
}

// จำนวนแนะนำตอนสั่ง + เหตุผล: สั่งเกินแนะนำต้องมีเหตุผลเสมอ (ผู้ใช้ 2026-12-11 — ย้อนดูได้ว่ารอบก่อนสั่งเกินเพราะอะไร)
export function parseOrderReason(l: any, qtyBase: number, label: string) {
  const suggestedBase = l.suggestedBase === undefined || l.suggestedBase === null ? null : num(l.suggestedBase, `${label} จำนวนแนะนำ`, { min: 0 });
  const orderReason = optStr(l.orderReason, 500);
  need(suggestedBase === null || qtyBase <= suggestedBase + 1e-6 || orderReason, `${label}: สั่งเกินจำนวนแนะนำ ต้องใส่เหตุผล`);
  return { suggestedBase, orderReason, coverAfter: l.coverAfter === undefined || l.coverAfter === null ? null : Math.min(num(l.coverAfter, `${label} เดือนที่พอขาย`, { min: 0 }), 999999) };
}

// จำนวนเก็บเป็นหน่วยย่อย; ราคาต่อหน่วยย่อย
function parseLines(raw: unknown) {
  need(Array.isArray(raw) && raw.length > 0, 'ต้องมีอย่างน้อย 1 รายการ');
  need((raw as any[]).length <= 200, 'รายการเกิน 200');
  return (raw as any[]).map((l, i) => {
    const basePrice = num(l.basePrice, `รายการ ${i + 1} ราคา`, { min: 0 });
    const qtyBase = num(l.qtyBase, `รายการ ${i + 1} จำนวน`, { min: 0 });
    return {
      lineNo: i + 1,
      proId: str(l.proId, `รายการ ${i + 1} รหัสสินค้า`, 100),
      unitName: str(l.unitName, `รายการ ${i + 1} หน่วย`, 100),
      unitNum: num(l.unitNum, `รายการ ${i + 1} ตัวคูณหน่วย`, { min: 1 }),
      qtyBase,
      freeBase: l.freeBase ? num(l.freeBase, `รายการ ${i + 1} แถม`, { min: 0 }) : 0,
      basePrice,
      netPrice: l.netPrice === undefined ? basePrice : num(l.netPrice, `รายการ ${i + 1} ราคาสุทธิ`, { min: 0 }),
      dealSel: optStr(l.dealSel, 120), // auto | none | ชื่อดีล — ระบบคิดราคา/แถมเอง (deals.ts)
      eta: l.eta ? date(l.eta, `รายการ ${i + 1} วันส่ง`) : null,
      note: optStr(l.note),
      ...parseOrderReason(l, qtyBase, `รายการ ${i + 1}`),
    };
  });
}

@Controller('pos')
export class PosController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async list(@Query('status') status?: string, @Query('supplierId') supplierId?: string) {
    const rows = await this.prisma.purchaseOrder.findMany({
      // open = ยังค้างอยู่ (อนุมัติแล้วแต่ยังไม่ได้ของครบ) เรียงเก่าสุดก่อน ไว้ไล่ตาม
      where: { ...(status === 'open' ? { status: { in: OPEN as any } } : status ? { status: status as any } : {}), ...(supplierId ? { supplierId } : {}) },
      orderBy: { createdAt: status === 'open' ? 'asc' : 'desc' },
      take: 200,
      include: { lines: true, supplier: { select: { code: true, name: true } } },
    });
    const follow = await followUpsOf(this.prisma, rows.map((r) => r.id));
    return rows.map((po) => ({ ...po, statusLabel: LABEL[po.status], totals: totals(po), followUp: follow[po.id] || null }));
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: { lines: { orderBy: { lineNo: 'asc' } }, rounds: { orderBy: { no: 'asc' } }, receipts: { include: { lines: true } }, rejections: { include: { lines: true } }, shipments: { orderBy: { createdAt: 'desc' } }, supplier: true },
    });
    if (!po) throw new NotFoundException('ไม่พบ PO');
    const history = await this.prisma.auditLog.findMany({ where: { entity: 'PO', entityRef: po.no }, orderBy: { id: 'asc' } });
    const approvals = await this.prisma.receiptApprovalRequest.findMany({ where: { poId: id }, select: { id: true } });
    const attachments = await this.prisma.attachment.findMany({
      where: { entityId: { in: [id, ...po.receipts.map((r) => r.id), ...po.rejections.map((r) => r.id), ...approvals.map((r) => r.id)] } },
      orderBy: { uploadedAt: 'asc' },
    });
    const thread = (await threadOf(this.prisma, [po], 'shop'))[id];
    return { ...po, statusLabel: LABEL[po.status], totals: totals(po), history, attachments, thread };
  }

  @Can('po.create')
  @Post()
  create(@Body() b: any, @CurrentActor() a: Actor) {
    const parsed = parseLines(b.lines);
    return this.prisma.$transaction(async (tx) => {
      const lines = await applyDeals(tx, parsed);
      const sup = await tx.supplier.findUnique({ where: { id: str(b.supplierId, 'ผู้ขาย', 60) } });
      need(sup && sup.active, 'ไม่พบผู้ขาย');
      const no = await nextDocNo(tx, 'PO');
      const po = await tx.purchaseOrder.create({
        data: { no, supplierId: sup.id, departmentId: optStr(b.departmentId, 60), note: optStr(b.note, 1000), createdBy: a.username, lines: { create: lines } },
        include: { lines: true },
      });
      await audit(tx, a.username, 'PO', no, 'สร้างร่าง', { lines: lines.length });
      return { ...po, totals: totals(po) };
    });
  }

  // รับของที่ไม่มี PO (spec 5.3): สร้าง PO ย้อนหลังติดป้าย แล้วรับตามปกติ — ทุกบรรทัดต้องพี่แจ็คอนุมัติก่อนเข้าสต๊อก (rules.receiptExceptions)
  @Can('po.retro')
  @Post('retro')
  retro(@Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 120);
    need(RETRO_REASONS.includes(reason), 'เลือกเหตุผล');
    const note = optStr(b.note, 1000);
    if (reason === 'อื่น ๆ') need(note, 'ใส่รายละเอียด');
    const parsed = parseLines(b.lines).map((l) => ({ ...l, dealSel: 'none' }));
    need(parsed.every((l) => l.qtyBase > 0), 'ใส่จำนวนทุกรายการ');
    return this.prisma.$transaction(async (tx) => {
      const sup = await tx.supplier.findUnique({ where: { id: str(b.supplierId, 'ผู้ขาย', 60) } });
      need(sup, 'ไม่พบผู้ขาย');
      const lines = await applyDeals(tx, parsed);
      const no = await nextDocNo(tx, 'PO');
      const po = await tx.purchaseOrder.create({
        data: { no, supplierId: sup.id, departmentId: optStr(b.departmentId, 60), status: 'agreed', isRetro: true, retroReason: reason, retroNote: note, sentAt: new Date(), createdBy: a.username, lines: { create: lines } },
        include: { lines: true },
      });
      await audit(tx, a.username, 'PO', no, 'รับของไม่มี PO — สร้าง PO ย้อนหลัง', { reason, note, lines: lines.length });
      return { ...po, totals: totals(po) };
    });
  }

  // แก้รายการได้เฉพาะร่าง/รออนุมัติ — ทุกการแก้บันทึกประวัติ (SRC-0055)
  @Can('po.edit')
  @Put(':id/lines')
  async replaceLines(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const parsed = parseLines(b.lines);
    await this.prisma.$transaction(async (tx) => {
      const po = await this.load(tx, id);
      need(EDITABLE.includes(po.status), 'แก้รายการได้เฉพาะร่างหรือรออนุมัติ');
      const lines = await applyDeals(tx, parsed);
      await tx.poLine.deleteMany({ where: { poId: id } });
      await tx.poLine.createMany({ data: lines.map((l) => ({ ...l, poId: id })) });
      await audit(tx, a.username, 'PO', po.no, 'แก้รายการ', { before: po.lines.length, after: lines.length });
    });
    return this.get(id);
  }

  // จ่ายเงินสด/จ่ายเร็ว → ส่วนลดเงินสดทั้งใบ (VAL-0008 X-02)
  @Can('po.edit')
  @Put(':id/cash')
  async cash(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    await this.prisma.$transaction(async (tx) => {
      const po = await this.load(tx, id);
      need(['draft', 'pending_approval', 'approved', 'sent', 'replied', 'agreed'].includes(po.status), 'แก้ส่วนลดเงินสดไม่ได้หลังเริ่มรับของ');
      const data = { payCash: !!b.payCash, cashDiscPct: b.cashDiscPct === undefined || b.cashDiscPct === null ? null : num(b.cashDiscPct, 'ส่วนลดเงินสด', { min: 0 }) };
      need(data.cashDiscPct === null || data.cashDiscPct <= 100, 'ส่วนลดเงินสดต้องไม่เกิน 100%');
      await tx.purchaseOrder.update({ where: { id }, data });
      await audit(tx, a.username, 'PO', po.no, data.payCash ? 'เลือกจ่ายเงินสด/จ่ายเร็ว' : 'ยกเลิกจ่ายเงินสด', data);
    });
    return this.get(id);
  }

  // ส่งอนุมัติ — ตามค่าตั้ง approval_mode อาจอนุมัติในตัว (ผู้อนุมัติส่งเอง / ยอดไม่เกินวงเงิน / ไม่ต้องอนุมัติ) แล้วข้ามสถานะ "รออนุมัติ"
  @Can('po.submit')
  @Post(':id/submit')
  submit(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const s = await loadSettings(tx);
      const r = await this.moveTx(tx, id, 'pending_approval', a, 'ส่งอนุมัติ', async (po) => {
        need(po.lines.some((l) => n(l.qtyBase) > 0), 'ไม่มีรายการที่สั่ง');
      });
      const po = await this.load(tx, id);
      const decision = autoApproval(s.approval_mode as ApprovalMode, s.auto_approve_limit, can(a, 'po.approve'), totals(po).total);
      if (!decision.auto) return r;
      const done = await this.moveTx(tx, id, 'approved', a, 'อนุมัติอัตโนมัติ', this.approveExtra(a), { auto: true, reason: decision.reason });
      return { ...done, autoApproved: true, autoReason: decision.reason };
    });
  }

  private approveExtra(a: Actor) {
    return async (po: any, tx: Tx) => {
      const t = totals(po);
      await tx.purchaseOrder.update({ where: { id: po.id }, data: { approvedBy: a.username, approvedAt: new Date(), approvedTotal: t.total } });
      await enqueue(tx, 'po.approved', { poNo: po.no, supplierId: po.supplierId, total: t.total, etas: po.lines.map((l: any) => l.eta).filter(Boolean) });
    };
  }

  @Can('po.approve')
  @Post(':id/approve')
  approve(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.move(id, 'approved', a, 'อนุมัติ', this.approveExtra(a));
  }

  @Can('po.return')
  @Post(':id/return-to-draft')
  back(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    return this.move(id, 'draft', a, 'ตีกลับเป็นร่าง', undefined, { reason });
  }

  private sendExtra(id: string) {
    return async (po: any, tx: Tx) => {
      await tx.purchaseOrder.update({ where: { id }, data: { sentAt: new Date() } });
      // รอบ 1 = ต้นฉบับที่ส่ง (ไว้เทียบกับที่ผู้แทนแก้ — spec 4.2)
      if (!(await tx.poRound.count({ where: { poId: id } }))) {
        await tx.poRound.create({ data: { poId: id, no: 1, by: 'shop', note: 'ต้นฉบับที่ส่ง', lines: snapshotLines(po.lines) as any } });
      }
    };
  }

  @Can('po.send')
  @Post(':id/send')
  send(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const text = optStr(b?.text, 2000), fileIds = parseFileIds(b?.fileIds);
    return this.move(id, 'sent', a, 'ส่งผู้แทน', async (po, tx) => {
      await this.sendExtra(id)(po, tx);
      if (text || fileIds.length) await addMessage(tx, { poId: id, by: 'shop', text, fileIds, actor: a.username });
    });
  }

  // ข้อความ/รูปถึงผู้แทน หรือบันทึกการตาม PO (internal = เก็บไว้ในร้าน เช่น โทรตามแล้ว)
  @Can('po.rep_round')
  @Post(':id/messages')
  message(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const kind = b.kind === 'follow_up' ? 'follow_up' : 'message';
    const internal = !!b.internal;
    const fileIds = parseFileIds(b.fileIds);
    const text = kind === 'follow_up' ? str(b.text, 'เรื่องที่ตาม', 2000) : optStr(b.text, 2000);
    need(text || fileIds.length, 'ใส่ข้อความหรือแนบรูป');
    return this.prisma.$transaction(async (tx) => {
      const po = await this.load(tx, id);
      need(internal || OPEN_FOR_REP.includes(po.status), 'ผู้แทนยังไม่เห็น PO นี้ — ส่งผู้แทนก่อน หรือบันทึกไว้ดูในร้าน');
      const m = await addMessage(tx, { poId: id, by: 'shop', kind, internal, text, fileIds, actor: a.username });
      await audit(tx, a.username, 'PO', po.no, kind === 'follow_up' ? 'ตาม PO' : internal ? 'บันทึกในร้าน' : 'ส่งข้อความถึงผู้แทน', { text, files: fileIds.length, internal });
      return m;
    });
  }

  // ร้านยืนยันข้อตกลงกับผู้แทน (ผู้ยืนยันตั้งค่าได้ — ค่าเริ่ม สุ/พี่แจ็ค)
  @Can('po.agree')
  @Post(':id/agree')
  async agree(@Param('id') id: string, @CurrentActor() a: Actor) {
    const out = await this.prisma.$transaction((tx) => this.agreeTx(tx, id, a));
    return { ...out.r, warning: out.warning };
  }

  // ปุ่มเดียว "ส่งผู้แทน + ยืนยันข้อตกลง" (ตั้ง rep_flow = merged) — ต้องมีสิทธิ์ทั้งส่งและยืนยัน
  @Can('po.agree')
  @Post(':id/send-agree')
  async sendAgree(@Param('id') id: string, @CurrentActor() a: Actor) {
    need(can(a, 'po.send'), 'ไม่มีสิทธิ์ส่งผู้แทน');
    const out = await this.prisma.$transaction(async (tx) => {
      need((await loadSettings(tx)).rep_flow !== 'full', 'ระบบตั้งให้ส่งผู้แทนและยืนยันข้อตกลงแยกขั้น');
      await this.moveTx(tx, id, 'sent', a, 'ส่งผู้แทน', this.sendExtra(id));
      return this.agreeTx(tx, id, a);
    });
    return { ...out.r, warning: out.warning };
  }

  private async agreeTx(tx: Tx, id: string, a: Actor) {
    let warning: string | null = null;
    const r = await this.moveTx(tx, id, 'agreed', a, 'ยืนยันข้อตกลงกับผู้แทน', async (po, tx) => {
      // ใช้ค่ารอบล่าสุด ไม่ว่าฝั่งไหนแก้ (รอบ 1 = ต้นฉบับ ตรงกับ PO อยู่แล้ว) — spec 4.2 ข้อ 5
      const last = await tx.poRound.findFirst({ where: { poId: id }, orderBy: { no: 'desc' } });
      if (!last || last.no === 1) return;
      const rl = last.lines as any[];
      let lineNo = Math.max(0, ...po.lines.map((l: any) => l.lineNo));
      for (const x of rl) {
        const line = po.lines.find((l: any) => l.id === x.key);
        const qtyBase = n(x.qty) * x.unitNum;
        const data = { qtyBase, freeBase: n(x.free) * x.unitNum, netPrice: n(x.price) / x.unitNum, eta: x.eta ? new Date(x.eta) : null };
        if (line && (x.status === 'out' || x.subProId)) {
          await tx.poLine.update({ where: { id: line.id }, data: { closed: true, closeReason: x.subProId ? `ผู้แทนส่งยาทดแทน ${x.subProId}` : 'ผู้แทนแจ้งไม่มีของ/ส่งไม่ได้' } });
        } else if (line) {
          await tx.poLine.update({ where: { id: line.id }, data });
        }
        if ((x.isNew || x.subProId) && x.status !== 'out' && qtyBase > 0) {
          await tx.poLine.create({
            data: { poId: id, lineNo: ++lineNo, proId: x.subProId || x.proId, unitName: x.unitName, unitNum: x.unitNum, basePrice: data.netPrice, ...data, note: x.subProId ? `ยาทดแทนของ ${x.proId}` : 'ผู้แทนเพิ่ม' },
          });
        }
      }
      const fresh = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: true } });
      const t = totals(fresh);
      if (po.approvedTotal !== null && t.total > n(po.approvedTotal) + 0.005) {
        // ตั้งค่า "ยอดเพิ่มต้องอนุมัติใหม่": ให้ผู้อนุมัติเป็นคนยืนยันเท่านั้น (spec 4.2 ข้อ 5)
        if ((await loadSettings(tx)).reapprove_on_increase) need(can(a, 'po.approve'), `ยอดหลังตกลง ${t.total.toFixed(2)} สูงกว่าที่อนุมัติ ${n(po.approvedTotal).toFixed(2)} — ต้องให้ผู้อนุมัติยืนยัน`);
        warning = `ยอดหลังตกลง ${t.total.toFixed(2)} สูงกว่าที่อนุมัติ ${n(po.approvedTotal).toFixed(2)}`;
        await audit(tx, a.username, 'PO', po.no, 'ยอดหลังตกลงสูงกว่าที่อนุมัติ', { approved: n(po.approvedTotal), now: t.total });
      }
    });
    return { r, warning };
  }

  @Can('po.cancel')
  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    return this.move(id, 'cancelled', a, 'ยกเลิก', async (po, tx) => {
      need(!po.lines.some((l) => n(l.receivedBase) > 0), 'รับของแล้วบางส่วน — ใช้ปิดยอดค้างแทนการยกเลิก');
      await tx.purchaseOrder.update({ where: { id }, data: { closeReason: reason, closedAt: new Date() } });
    }, { reason, tellRep: !!b.tellRep });
  }

  // ปิดยอดค้างรายบรรทัดพร้อมเหตุผล (ผู้แทนไม่ส่งแล้ว)
  @Can('po.close_line')
  @Post(':id/lines/:lineId/close')
  async closeLine(@Param('id') id: string, @Param('lineId') lineId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const reason = str(b.reason, 'เหตุผล', 500);
    await this.prisma.$transaction(async (tx) => {
      const po = await this.load(tx, id);
      const line = po.lines.find((l) => l.id === lineId);
      need(line && !line.closed, 'ไม่พบรายการหรือปิดแล้ว');
      await tx.poLine.update({ where: { id: lineId }, data: { closed: true, closeReason: reason } });
      await audit(tx, a.username, 'PO', po.no, 'ปิดยอดค้างรายการ', { proId: line.proId, remaining: remainingBase(calcLines([line])[0]), reason });
      await settle(tx, id, a.username);
    });
    return this.get(id);
  }

  private async load(tx: Tx, id: string) {
    const po = await (tx as any).purchaseOrder.findUnique({ where: { id }, include: { lines: true } });
    if (!po) throw new NotFoundException('ไม่พบ PO');
    return po;
  }

  private move(id: string, to: PoStatus, a: Actor, action: string, extra?: (po: any, tx: Tx) => Promise<void>, detail?: object) {
    return this.prisma.$transaction((tx) => this.moveTx(tx, id, to, a, action, extra, detail));
  }

  private async moveTx(tx: Tx, id: string, to: PoStatus, a: Actor, action: string, extra?: (po: any, tx: Tx) => Promise<void>, detail?: object) {
    const po = await this.load(tx, id);
    if (!canTransition(po.status, to)) throw new ConflictException(`เปลี่ยนจาก "${LABEL[po.status]}" เป็น "${LABEL[to]}" ไม่ได้`);
    if (extra) await extra(po, tx);
    await tx.purchaseOrder.update({ where: { id }, data: { status: to } });
    await audit(tx, a.username, 'PO', po.no, action, { from: po.status, to, ...(detail || {}) });
    return { id, no: po.no, status: to, statusLabel: LABEL[to] };
  }
}

// หลังรับ/ปิดยอด/ตีกลับ: อัปเดตสถานะ PO ตามยอดที่เหลือ
export async function settle(tx: Tx, poId: string, actor: string) {
  const po = await (tx as any).purchaseOrder.findUnique({ where: { id: poId }, include: { lines: true } });
  const lines = calcLines(po.lines);
  const allDone = lines.every((l) => remainingBase(l) === 0);
  const anyReceived = lines.some((l) => l.receivedBase > 0);
  let to: PoStatus | null = null;
  if (allDone) to = anyReceived ? 'fully_received' : 'cancelled';
  else if (anyReceived && po.status !== 'partially_received') to = 'partially_received';
  if (to && to !== po.status) {
    await (tx as any).purchaseOrder.update({ where: { id: poId }, data: { status: to, ...(to === 'cancelled' ? { closedAt: new Date(), closeReason: 'ทุกรายการปิดยอดโดยไม่ได้รับ' } : {}) } });
    await audit(tx, actor, 'PO', po.no, LABEL[to], { from: po.status, to });
  }
}
