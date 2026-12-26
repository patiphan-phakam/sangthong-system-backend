// ลิงก์ผู้แทน (spec 4.2 BR-PURCHASE-012, 3.8 SRC-0065) — ผู้แทนเปิดได้โดยไม่ต้อง login
// token สุ่ม 32 ไบต์ ให้ร้านครั้งเดียวตอนสร้าง; DB เก็บแค่ sha256 — ยกเลิก/ออกใหม่ได้
import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Actor, Can, CurrentActor, InternalKeyGuard, Public } from './common/auth';
import { findRepLink, hashToken, poInScope } from './common/rep-link';
import { audit } from './common/audit';
import { date, n, need, num, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { dealInclude, parseDeal, toDef } from './deals';
import { ServiceConfig } from './config';
import { ackCovers, repReturns } from './rep-returns';
import { attach, needOwnFiles, parseFileIds } from './common/attach';
import { sendFile } from './files.controller';
import { addMessage, needReasons, REP_ENTITY, ROUND_STATUS, threadOf } from './po-thread';
import { OPEN_FOR_REP } from './rules';
import { loadSettings } from './settings.controller';


const PARTNER_BY = 'svc:partner';

// ค่าบรรทัดสำหรับรอบต่อรอง (ราคา = ต่อหน่วยที่สั่ง เพื่อให้ผู้แทนอ่านง่าย)
export function snapshotLines(lines: any[]) {
  return lines
    .filter((l) => !l.closed)
    .map((l) => ({
      key: l.id,
      proId: l.proId,
      unitName: l.unitName,
      unitNum: l.unitNum,
      qty: n(l.qtyBase) / l.unitNum,
      free: n(l.freeBase) / l.unitNum,
      price: Math.round(n(l.netPrice) * l.unitNum * 100) / 100,
      eta: l.eta ? new Date(l.eta).toISOString().slice(0, 10) : null,
      status: 'ok',
      isFree: !!l.freeOfLineId,
    }));
}

// ตรวจบรรทัดที่ส่งมาในรอบ (ทั้งผู้แทนและร้านใช้)
function parseRoundLines(raw: unknown, po: any) {
  need(Array.isArray(raw) && raw.length > 0, 'ไม่มีรายการ');
  need((raw as any[]).length <= 200, 'รายการเกิน 200');
  const keys = new Set(po.lines.map((l: any) => l.id));
  return (raw as any[]).map((l, i) => {
    const isNew = !l.key || !keys.has(l.key);
    const status = ROUND_STATUS.includes(l.status) ? l.status : 'ok';
    return {
      key: isNew ? `new-${i + 1}` : l.key,
      isNew,
      proId: str(l.proId, `รายการ ${i + 1} สินค้า`, 100),
      unitName: str(l.unitName, `รายการ ${i + 1} หน่วย`, 100),
      unitNum: Math.max(1, Math.floor(num(l.unitNum ?? 1, `รายการ ${i + 1} ตัวคูณ`, { min: 1 }))),
      qty: status === 'out' ? 0 : num(l.qty, `รายการ ${i + 1} จำนวน`, { min: 0 }),
      free: l.free ? num(l.free, `รายการ ${i + 1} แถม`, { min: 0 }) : 0,
      price: num(l.price ?? 0, `รายการ ${i + 1} ราคา`, { min: 0 }),
      eta: l.eta ? (date(l.eta, `รายการ ${i + 1} วันส่ง`), String(l.eta).slice(0, 10)) : null,
      status,
      isFree: !isNew && !!po.lines.find((x: any) => x.id === l.key)?.freeOfLineId,
      subProId: optStr(l.subProId, 100), // ยาทดแทน
      note: optStr(l.note),
      reason: optStr(l.reason), // เหตุผลที่แก้ในรอบนี้
    };
  });
}

async function nextRound(tx: Tx, poId: string) {
  const last = await (tx as any).poRound.findFirst({ where: { poId }, orderBy: { no: 'desc' } });
  return (last?.no || 0) + 1;
}

@Controller()
export class RepController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  // ---------- ฝั่งร้าน: ออกลิงก์ ----------
  @Can('replink.manage')
  @Post('rep-links')
  async createLink(@Body() b: any, @CurrentActor() a: Actor) {
    need(b.purpose === 'po' || b.purpose === 'deals' || b.purpose === 'stock', 'purpose ต้องเป็น po, deals หรือ stock');
    const rep = await this.prisma.salesRep.findUnique({ where: { id: str(b.repId, 'เซลล์', 60) }, include: { department: { include: { supplier: true } } } });
    need(rep, 'ไม่พบเซลล์');
    const token = randomBytes(32).toString('base64url');
    // ลิงก์ดูสต๊อก/ยอดขายอายุสั้น (ชั่วโมง — ค่าเริ่มจากหน้าตั้งค่า ตั้งเองตอนออกลิงก์ได้) ชนิดอื่นนับเป็นวัน
    let ms: number;
    if (b.purpose === 'stock') {
      const hours = b.hours === undefined ? (await loadSettings(this.prisma)).rep_stock_link_hours : num(b.hours, 'อายุลิงก์ (ชั่วโมง)', { min: 1 });
      need(hours >= 1 && hours <= 168, 'อายุลิงก์ดูสต๊อก 1–168 ชั่วโมง');
      ms = hours * 3600_000;
    } else {
      ms = (b.days === undefined ? 30 : num(b.days, 'อายุลิงก์ (วัน)', { min: 1 })) * 864e5;
    }
    const LABELS: Record<string, string> = { po: 'ออกลิงก์ PO ให้ผู้แทน', deals: 'ออกลิงก์กรอกดีลให้ผู้แทน', stock: 'ออกลิงก์ดูสต๊อก/ยอดขายให้ผู้แทน' };
    const PATHS: Record<string, string> = { po: '/rep', deals: '/rep-deals', stock: '/rep-stock' };
    return this.prisma.$transaction(async (tx) => {
      const link = await tx.repLink.create({
        data: { repId: rep.id, purpose: b.purpose, tokenHash: hashToken(token), createdBy: a.username, expiresAt: new Date(Date.now() + ms) },
      });
      await audit(tx, a.username, 'REP_LINK', rep.name, LABELS[b.purpose], { expiresAt: link.expiresAt });
      // token ส่งกลับครั้งเดียว — ระบบไม่เก็บตัวจริง
      return { id: link.id, token, path: `${PATHS[b.purpose]}/${token}`, expiresAt: link.expiresAt, rep: rep.name };
    });
  }

  @Can('replink.manage')
  @Get('rep-links')
  links(@Query('repId') repId?: string) {
    // ลิงก์ที่ระบบผู้แทนออกเอง (session) ไม่แสดง
    return this.prisma.repLink.findMany({ where: { ...(repId ? { repId } : {}), createdBy: { not: PARTNER_BY } }, orderBy: { createdAt: 'desc' }, take: 200, include: { rep: { select: { name: true } } } });
  }

  @Can('replink.manage')
  @Post('rep-links/:id/revoke')
  async revoke(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const l = await tx.repLink.update({ where: { id }, data: { revokedAt: new Date() }, include: { rep: true } });
      await audit(tx, a.username, 'REP_LINK', l.rep.name, 'ยกเลิกลิงก์ผู้แทน', { purpose: l.purpose });
      return { ok: true };
    });
  }

  // ---------- ระบบผู้แทน (service partner) ----------
  // partner ล็อกอินผู้แทนเอง แล้วขอ "ลิงก์ session" อายุสั้นของเซลล์คนนั้น ไปเรียก public/rep* แทนผู้แทน (token อยู่ที่ server ไม่ถึงเบราว์เซอร์)
  // ใช้กฎชุดเดียวกับลิงก์ทุกข้อ (ขอบเขตแผนก, ต้องรับทราบของคืน, จำกัดจำนวน) — ไม่มีโค้ดผู้แทนชุดที่สอง
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/rep-sessions')
  async repSession(@Body() b: any) {
    need(['po', 'deals'].includes(b?.purpose), 'purpose ต้องเป็น po หรือ deals');
    const rep = await this.prisma.salesRep.findUnique({ where: { id: str(b.repId, 'เซลล์', 60) }, include: { department: { include: { supplier: true } } } });
    need(rep && rep.active && rep.department.active && rep.department.supplier.active, 'เซลล์นี้ปิดใช้งานแล้ว');
    const hours = Math.min(Math.max(Number(b.hours) || 12, 1), 24);
    const token = randomBytes(32).toString('base64url');
    const link = await this.prisma.repLink.create({ data: { repId: rep.id, purpose: b.purpose, tokenHash: hashToken(token), createdBy: PARTNER_BY, expiresAt: new Date(Date.now() + hours * 3600_000) } });
    return { token, expiresAt: link.expiresAt };
  }

  // ข้อมูลเซลล์สำหรับผูกบัญชีผู้แทน (ชื่อ แผนก บริษัท สถานะ)
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/reps/resolve')
  async repsResolve(@Body() b: any) {
    const ids = (Array.isArray(b?.ids) ? b.ids : []).filter((x: any) => typeof x === 'string' && /^[0-9a-f-]{36}$/.test(x)).slice(0, 200);
    const reps = await this.prisma.salesRep.findMany({ where: { id: { in: ids } }, include: { department: { include: { supplier: true } } } });
    return reps.map((r) => ({ id: r.id, name: r.name, phone: r.phone, lineId: r.lineId, active: r.active && r.department.active && r.department.supplier.active, departmentId: r.departmentId, department: r.department.name, supplierId: r.department.supplierId, supplierCode: r.department.supplier.code, supplierName: r.department.supplier.name }));
  }

  // ชื่อบริษัท (ผู้ขาย) สำหรับเอกสาร/สัญญาที่ร้านแนบในระบบผู้แทน · codes = รหัสผู้ขาย MemberSoft (finance นำเข้ายอดยกมาเจ้าหนี้ ≤ 3,000)
  @Public()
  @UseGuards(InternalKeyGuard)
  @Post('internal/suppliers/resolve')
  async suppliersResolve(@Body() b: any) {
    const ids = (Array.isArray(b?.ids) ? b.ids : []).filter((x: any) => typeof x === 'string' && /^[0-9a-f-]{36}$/.test(x)).slice(0, 200);
    const codes = (Array.isArray(b?.codes) ? b.codes : []).filter((x: any) => typeof x === 'string' && x.trim()).map((x: string) => x.trim()).slice(0, 3000);
    if (!ids.length && !codes.length) return [];
    const rows = await this.prisma.supplier.findMany({ where: { OR: [...(ids.length ? [{ id: { in: ids } }] : []), ...(codes.length ? [{ code: { in: codes } }] : [])] }, select: { id: true, code: true, name: true, active: true } });
    return rows;
  }

  // ---------- ฝั่งร้าน: รอบต่อรอง ----------
  // ร้านแก้แล้วส่งกลับให้ผู้แทน (รอบใหม่) — PO กลับเป็น "ส่งผู้แทนแล้ว"
  @Can('po.rep_round')
  @Post('pos/:id/rounds')
  shopRound(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: true } });
      if (!po) throw new NotFoundException('ไม่พบ PO');
      need(po.status === 'replied', 'แก้กลับได้เมื่อผู้แทนแก้มาแล้วเท่านั้น');
      const lines = parseRoundLines(b.lines, po);
      const no = await nextRound(tx, id);
      const r = await tx.poRound.create({ data: { poId: id, no, by: 'shop', note: optStr(b.note), lines: lines as any } });
      await attach(tx, 'po_round', r.id, parseFileIds(b.fileIds).map((fileId) => ({ fileId, kind: 'other' })), a.username);
      await tx.purchaseOrder.update({ where: { id }, data: { status: 'sent' } });
      await audit(tx, a.username, 'PO', po.no, `แก้กลับให้ผู้แทน (รอบ ${no})`, { note: b.note });
      return { ok: true, round: no };
    });
  }

  // ---------- ฝั่งผู้แทน (ไม่ต้อง login) ----------
  private link(token: string, purpose: 'po' | 'deals') {
    return findRepLink(this.prisma, token, [purpose]);
  }

  @Public()
  @Get('public/rep/:token')
  async repPos(@Param('token') token: string) {
    const link = await this.link(token, 'po');
    const pos = await this.prisma.purchaseOrder.findMany({
      // PO ของแผนกเซลล์คนนี้ + PO ของบริษัทเดียวกันที่ไม่ได้ระบุแผนก
      where: {
        AND: [
          { OR: [{ departmentId: { in: link.deptIds } }, { departmentId: null, supplierId: link.rep.department.supplierId }] },
          // ใบที่ส่งไปแล้วและร้านยกเลิกภายใน 30 วัน ยังแสดงให้รู้ว่ายกเลิก
          { OR: [{ status: { in: OPEN_FOR_REP as any } }, { status: 'cancelled', sentAt: { not: null }, closedAt: { gte: new Date(Date.now() - 30 * 864e5) } }] },
        ],
      },
      orderBy: { createdAt: 'desc' },
      include: { lines: { orderBy: { lineNo: 'asc' } }, rounds: { orderBy: { no: 'asc' } }, shipments: { orderBy: { createdAt: 'desc' } } },
    });
    const threads = await threadOf(this.prisma, pos, 'rep', link.repId);
    return {
      shop: 'คลังยาแสงทองเภสัช',
      rep: { name: link.rep.name },
      department: link.rep.department.name,
      supplier: { code: link.rep.department.supplier.code, name: link.rep.department.supplier.name },
      expiresAt: link.expiresAt,
      pos: pos.map((p) => ({
        id: p.id,
        no: p.no,
        status: p.status,
        canReply: p.status === 'sent',
        canMessage: OPEN_FOR_REP.includes(p.status),
        thread: threads[p.id],
        canShip: ['agreed', 'partially_received'].includes(p.status),
        shipments: p.shipments.map((s) => ({ id: s.id, invoiceNo: s.invoiceNo, carrier: s.carrier, trackingNo: s.trackingNo, shippedDate: s.shippedDate, etaDate: s.etaDate, note: s.note, createdAt: s.createdAt })),
        sentAt: p.sentAt,
        note: p.note,
        lines: snapshotLines(p.lines),
        rounds: p.rounds.map((r) => ({ no: r.no, by: r.by, at: r.at, note: r.note, promo: r.promo, lines: r.lines })),
      })),
    };
  }

  @Public()
  @Post('public/rep/:token/pos/:poId/rounds')
  async repRound(@Param('token') token: string, @Param('poId') poId: string, @Body() b: any) {
    const link = await this.link(token, 'po');
    // ต้องยืนยันว่าดูสินค้าคืนค้างแล้วก่อนตอบ PO (ดึงจากระบบคืนไม่ได้ = ไม่ขวาง)
    const pending = await repReturns(this.prisma, this.config, link);
    if (pending && !(await ackCovers(this.prisma, link.repId, pending.map((x) => x.lineId)))) throw new ForbiddenException('มีสินค้าคืนค้างอยู่ — กรุณาตรวจและกดยืนยันว่าดูแล้ว ก่อนส่งคำตอบ PO');
    const fileIds = parseFileIds(b.fileIds);
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id: poId }, include: { lines: true } });
      const mine = poInScope(link, po);
      if (!mine) throw new NotFoundException('ไม่พบ PO');
      need(po.status === 'sent', 'PO นี้ไม่ได้รอคำตอบจากผู้แทน');
      const lines = parseRoundLines(b.lines, po);
      const prev = await tx.poRound.findFirst({ where: { poId }, orderBy: { no: 'desc' } });
      needReasons((prev?.lines as any[]) || snapshotLines(po.lines), lines);
      await needOwnFiles(tx, fileIds, link.id);
      const no = (prev?.no || 0) + 1;
      const r = await tx.poRound.create({ data: { poId, no, by: 'rep', note: optStr(b.note), promo: optStr(b.promo), lines: lines as any } });
      await attach(tx, 'po_round', r.id, fileIds.map((fileId) => ({ fileId, kind: 'other' })), `rep:${link.rep.name}`);
      await tx.purchaseOrder.update({ where: { id: poId }, data: { status: 'replied' } });
      await audit(tx, `rep:${link.rep.name}`, 'PO', po.no, `ผู้แทนแก้กลับมา (รอบ ${no})`, { note: b.note, promo: b.promo });
      return { ok: true, round: no };
    });
  }

  // ผู้แทนส่งข้อความ/รูปถึงร้าน ได้ตลอดที่ PO ยังเปิดอยู่
  @Public()
  @Post('public/rep/:token/pos/:poId/messages')
  async repMessage(@Param('token') token: string, @Param('poId') poId: string, @Body() b: any) {
    const link = await this.link(token, 'po');
    const text = optStr(b.text, 2000), fileIds = parseFileIds(b.fileIds);
    need(text || fileIds.length, 'ใส่ข้อความหรือแนบรูป');
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id: poId } });
      const mine = poInScope(link, po);
      if (!mine) throw new NotFoundException('ไม่พบ PO');
      need(OPEN_FOR_REP.includes(po.status), 'PO นี้ปิดแล้ว ส่งข้อความไม่ได้');
      need((await tx.poMessage.count({ where: { poId, by: 'rep', at: { gte: new Date(Date.now() - 864e5) } } })) < 50, 'ส่งข้อความของ PO นี้ครบจำนวนต่อวันแล้ว');
      await needOwnFiles(tx, fileIds, link.id);
      const m = await addMessage(tx, { poId, by: 'rep', text, fileIds, actor: `rep:${link.rep.name}` });
      await audit(tx, `rep:${link.rep.name}`, 'PO', po.no, 'ผู้แทนส่งข้อความ', { text, files: fileIds.length });
      return { ok: true, id: m.id };
    });
  }

  // รูปในประวัติของ PO ที่ผู้แทนคนนี้เห็นเท่านั้น (ตรวจจากรายการเหตุการณ์ชุดเดียวกับที่แสดง)
  @Public()
  @Get('public/rep/:token/files/:fileId')
  async repFile(@Param('token') token: string, @Param('fileId') fileId: string, @Res() res: any) {
    const link = await this.link(token, 'po');
    need(/^[0-9a-f-]{36}$/.test(fileId), 'ไม่พบไฟล์');
    const atts = await this.prisma.attachment.findMany({ where: { storageKey: fileId, entityType: { in: REP_ENTITY } } });
    const ids = (t: string) => atts.filter((x) => x.entityType === t).map((x) => x.entityId);
    const rounds = await this.prisma.poRound.findMany({ where: { id: { in: ids('po_round') } }, select: { poId: true } });
    const messages = await this.prisma.poMessage.findMany({ where: { id: { in: ids('po_message') }, internal: false }, select: { poId: true } });
    const proposals = await this.prisma.promoProposal.count({ where: { id: { in: ids('promo_proposal') }, repId: link.repId } });
    const mine = await this.prisma.purchaseOrder.count({
      where: { id: { in: [...rounds, ...messages].map((x) => x.poId) }, sentAt: { not: null }, OR: [{ departmentId: { in: link.deptIds } }, { departmentId: null, supplierId: link.rep.department.supplierId }] },
    });
    if (!mine && !proposals) throw new NotFoundException('ไม่พบไฟล์');
    await sendFile(this.prisma, fileId, res);
  }

  // ผู้แทนแจ้งจัดส่ง — หลังร้านยืนยันข้อตกลงแล้ว (agreed / รับบางส่วน)
  @Public()
  @Post('public/rep/:token/pos/:poId/shipments')
  async repShipment(@Param('token') token: string, @Param('poId') poId: string, @Body() b: any) {
    const link = await this.link(token, 'po');
    const invoiceNo = str(b.invoiceNo, 'เลขที่บิล / ใบส่งของ', 60);
    const shippedDate = b.shippedDate ? date(b.shippedDate, 'วันที่ส่ง') : null;
    const etaDate = b.etaDate ? date(b.etaDate, 'วันที่คาดว่าจะถึง') : null;
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id: poId } });
      const mine = poInScope(link, po);
      if (!mine) throw new NotFoundException('ไม่พบ PO');
      need(['agreed', 'partially_received'].includes(po.status), 'แจ้งจัดส่งได้หลังร้านยืนยันข้อตกลงแล้ว');
      need((await tx.poShipment.count({ where: { poId } })) < 30, 'แจ้งจัดส่งของ PO นี้ครบจำนวนสูงสุดแล้ว');
      const s = await tx.poShipment.create({
        data: { poId, invoiceNo, carrier: optStr(b.carrier, 120), trackingNo: optStr(b.trackingNo, 120), shippedDate, etaDate, note: optStr(b.note, 1000), by: `rep:${link.rep.name}` },
      });
      await audit(tx, `rep:${link.rep.name}`, 'PO', po.no, `ผู้แทนแจ้งจัดส่ง บิล ${invoiceNo}`, { carrier: s.carrier, trackingNo: s.trackingNo, etaDate: b.etaDate || null });
      return s;
    });
  }

  @Public()
  @Get('public/rep-deals/:token')
  async repDeals(@Param('token') token: string) {
    const link = await this.link(token, 'deals');
    const proIds = (await this.prisma.productPurchaseSetting.findMany({ where: { departmentId: { in: link.deptIds } }, select: { proId: true } })).map((s) => s.proId);
    const deals = await this.prisma.deal.findMany({ where: { proId: { in: proIds }, active: true }, include: dealInclude, orderBy: [{ proId: 'asc' }, { minQty: 'asc' }] });
    const subs = await this.prisma.dealSubmission.findMany({ where: { repId: link.repId }, orderBy: { createdAt: 'desc' }, take: 100 });
    return {
      shop: 'คลังยาแสงทองเภสัช',
      rep: { name: link.rep.name },
      department: link.rep.department.name,
      supplier: { code: link.rep.department.supplier.code, name: link.rep.department.supplier.name },
      proIds,
      deals: deals.map((d) => ({ id: d.id, proId: d.proId, def: toDef(d) })),
      submissions: subs.map((s) => ({ id: s.id, proId: s.proId, action: s.action, status: s.status, reason: s.reason, note: s.note, payload: s.payload, createdAt: s.createdAt })),
    };
  }

  @Public()
  @Post('public/rep-deals/:token/submissions')
  async repSubmit(@Param('token') token: string, @Body() b: any) {
    const link = await this.link(token, 'deals');
    need(['add', 'edit', 'remove'].includes(b.action), 'action ต้องเป็น add / edit / remove');
    const proId = str(b.proId, 'สินค้า', 100);
    const allowed = await this.prisma.productPurchaseSetting.findFirst({ where: { proId, departmentId: { in: link.deptIds } } });
    need(allowed, 'สินค้านี้ไม่อยู่ในแผนกของคุณ');
    let targetDealId: string | null = null;
    if (b.action !== 'add') {
      const t = await this.prisma.deal.findUnique({ where: { id: str(b.targetDealId, 'ดีลเดิม', 60) } });
      need(t && t.proId === proId, 'ไม่พบดีลเดิม');
      targetDealId = t.id;
    }
    const payload = b.action === 'remove' ? null : (parseDeal(b.deal || {}), b.deal);
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.dealSubmission.create({
        data: { repId: link.repId, proId, action: b.action, targetDealId, payload: payload as any, note: optStr(b.note) },
      });
      await audit(tx, `rep:${link.rep.name}`, 'DEAL', proId, { add: 'ผู้แทนเสนอดีลใหม่', edit: 'ผู้แทนขอแก้ดีล', remove: 'ผู้แทนขอยกเลิกดีล' }[b.action as string], { submission: s.id });
      return { ok: true, id: s.id };
    });
  }
}
