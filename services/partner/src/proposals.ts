// ระบบผู้แทนช่วงที่ 3 (2026-12-21): ไฟล์ · เสนอสินค้าใหม่ (R19-P1) · เอกสาร/สัญญา (R19-C1)
// - ผู้แทนเสนอสินค้า → ร้านตรวจ: ส่งกลับแก้ / ไม่รับ / รับ (หน้าเว็บร้านสร้างสินค้าใน master-data ด้วย token พนักงาน — master ตรวจสิทธิ์ product.manage เอง
//   แล้วเรียก approve พร้อม productId · partner ตรวจกับ master ว่ามีสินค้านั้นจริง)
// - เอกสาร/สัญญา = ที่เก็บไฟล์ต่อบริษัท ไม่มีเตือนวันหมด · เปลี่ยนไฟล์ = เพิ่มฉบับใหม่ (ฉบับเก่าเก็บไว้)
import {
  BadRequestException, Body, Controller, Get, HttpCode, Injectable, NotFoundException, Param, Patch, Post, Query, Res, ServiceUnavailableException,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { Actor, Can, CurrentActor, Public } from './common/auth';
import { audit } from './common/audit';
import { need, optStr } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { Purchasing } from './purchasing';
import { DOC_KINDS, cleanDocument, cleanProposal, safeName, sniff } from './proposal-rules';
import { CurrentRep, RepActor, RepGuard } from './rep-auth';

const UUID = /^[0-9a-f-]{36}$/;
const MAX_FILE = 10 * 1024 * 1024;
const MAX_FILES_PER_DAY = 60; // ต่อผู้อัปโหลด (กันอัปโหลดรัว)
const repBy = (r: RepActor) => `rep:${r.username}`;
const ids = (v: unknown, max: number): string[] => [...new Set((Array.isArray(v) ? v : []).map(String).filter((x) => UUID.test(x)))].slice(0, max);
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

@Injectable()
export class FilesService {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  private dir() {
    return resolve(this.config.uploadDir);
  }

  async save(file: any, by: string) {
    if (!file?.buffer) throw new BadRequestException('ไม่พบไฟล์');
    const mime = sniff(file.buffer);
    if (!mime) throw new BadRequestException('รับเฉพาะรูป (JPG/PNG/WEBP) หรือ PDF');
    const recent = await this.prisma.storedFile.count({ where: { uploadedBy: by, createdAt: { gte: new Date(Date.now() - 864e5) } } });
    need(recent < MAX_FILES_PER_DAY, `อัปโหลดได้ไม่เกิน ${MAX_FILES_PER_DAY} ไฟล์ต่อวัน`);
    const id = randomUUID();
    const month = new Date().toISOString().slice(0, 7);
    mkdirSync(join(this.dir(), 'partner', month), { recursive: true });
    const rel = `partner/${month}/${id}.${mime.split('/')[1].replace('jpeg', 'jpg')}`;
    writeFileSync(join(this.dir(), rel), file.buffer, { mode: 0o640 });
    const row = await this.prisma.storedFile.create({ data: { id, filename: safeName(Buffer.from(String(file.originalname || ''), 'latin1').toString('utf8'), mime), contentType: mime, size: file.size, storageKey: rel, uploadedBy: by } });
    return view(row);
  }

  // ผูกไฟล์ที่ผู้อัปโหลดคนนี้ยังไม่ได้ผูก เข้ากับเอกสาร/ข้อเสนอ
  async attach(tx: any, fileIds: string[], by: string, ownerType: string, ownerId: string) {
    if (!fileIds.length) return 0;
    const rows = await tx.storedFile.findMany({ where: { id: { in: fileIds } } });
    need(rows.length === fileIds.length && rows.every((f: any) => f.uploadedBy === by && !f.ownerType), 'ไฟล์ไม่ถูกต้อง (อัปโหลดใหม่อีกครั้ง)');
    await tx.storedFile.updateMany({ where: { id: { in: fileIds } }, data: { ownerType, ownerId } });
    return rows.length;
  }

  list(ownerType: string, ownerIds: string[]) {
    return this.prisma.storedFile.findMany({ where: { ownerType, ownerId: { in: ownerIds } }, orderBy: { createdAt: 'asc' } });
  }

  stream(f: any, res: any) {
    const full = resolve(this.dir(), f.storageKey);
    if (!full.startsWith(this.dir()) || !existsSync(full)) throw new NotFoundException('ไม่พบไฟล์');
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    createReadStream(full).pipe(res);
  }
}

const view = (f: any) => ({ id: f.id, filename: f.filename, contentType: f.contentType, size: f.size, uploadedBy: f.uploadedBy, createdAt: f.createdAt });
const groupFiles = (files: any[]) => files.reduce((m, f) => m.set(f.ownerId, [...(m.get(f.ownerId) || []), view(f)]), new Map<string, any[]>());

function proposalView(p: any, files: any[] = [], staff = false) {
  return {
    id: p.id, no: p.no, status: p.status, supplierId: p.supplierId, supplierName: p.supplierName, departmentName: p.departmentName, repName: p.repName, repId: p.purchasingRepId,
    nameTh: p.nameTh, data: p.data, staffNote: p.staffNote, reviewedAt: p.reviewedAt, masterProductCode: p.masterProductCode, version: p.version,
    createdAt: p.createdAt, updatedAt: p.updatedAt, files, notice: p.repNotice,
    ...(staff ? { reviewedBy: p.reviewedBy, masterProductId: p.masterProductId, accountId: p.accountId } : {}),
  };
}
function docView(d: any, files: any[] = []) {
  return {
    id: d.id, supplierId: d.supplierId, supplierName: d.supplierName, kind: d.kind, kindLabel: DOC_KINDS[d.kind], title: d.title, docNo: d.docNo,
    startDate: ymd(d.startDate), endDate: ymd(d.endDate), note: d.note, source: d.source, createdBy: d.createdBy, staffSeen: d.staffSeen, active: d.active,
    createdAt: d.createdAt, updatedAt: d.updatedAt, files: [...files].reverse(), // ฉบับล่าสุดก่อน
  };
}

// สรุปให้หน้าแรกผู้แทน
export async function repProposalSummary(prisma: PrismaService, accountId: string) {
  const rows = await prisma.productProposal.groupBy({ by: ['status'], where: { accountId }, _count: true });
  const notices = await prisma.productProposal.findMany({ where: { accountId, repNotice: true }, orderBy: { updatedAt: 'desc' }, take: 10, select: { id: true, no: true, nameTh: true, status: true, staffNote: true, masterProductCode: true } });
  const c = (s: string) => rows.find((r) => r.status === s)?._count || 0;
  return { submitted: c('submitted'), needsChange: c('needs_change'), approved: c('approved'), notices };
}

// ---------------- ฝั่งผู้แทน ----------------
@Controller('rep')
export class ProposalRepController {
  constructor(private prisma: PrismaService, private files: FilesService) {}

  private async link(r: RepActor, repId: unknown) {
    need(UUID.test(String(repId)) && r.repIds.includes(String(repId)), 'เลือกบริษัท/แผนกที่บัญชีของคุณผูกไว้');
    return (await this.prisma.repAccountRep.findUnique({ where: { purchasingRepId: String(repId) } }))!;
  }
  private async suppliers(r: RepActor) {
    const rows = await this.prisma.repAccountRep.findMany({ where: { accountId: r.accountId } });
    return [...new Set(rows.map((x) => x.supplierId))];
  }

  @Public()
  @UseGuards(RepGuard)
  @Post('files')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE, files: 1 } }))
  upload(@CurrentRep() r: RepActor, @UploadedFile() file: any) {
    return this.files.save(file, repBy(r));
  }

  // ไฟล์ที่ตัวเองอัปโหลด / ของข้อเสนอของบัญชีนี้ / ของเอกสารบริษัทที่ผูก
  @Public()
  @UseGuards(RepGuard)
  @Get('files/:id')
  async file(@CurrentRep() r: RepActor, @Param('id') id: string, @Res() res: any) {
    if (!UUID.test(id)) throw new NotFoundException('ไม่พบไฟล์');
    const f = await this.prisma.storedFile.findUnique({ where: { id } });
    let ok = !!f && f.uploadedBy === repBy(r) && !f.ownerType;
    if (f?.ownerType === 'product_proposal') ok = !!(await this.prisma.productProposal.findFirst({ where: { id: f.ownerId!, accountId: r.accountId } }));
    if (f?.ownerType === 'document') ok = !!(await this.prisma.partnerDocument.findFirst({ where: { id: f.ownerId!, active: true, supplierId: { in: await this.suppliers(r) } } }));
    if (!ok) throw new NotFoundException('ไม่พบไฟล์');
    this.files.stream(f, res);
  }

  // ----- เสนอสินค้าใหม่ -----
  @Public()
  @UseGuards(RepGuard)
  @Get('product-proposals')
  async proposals(@CurrentRep() r: RepActor) {
    const rows = await this.prisma.productProposal.findMany({ where: { accountId: r.accountId }, orderBy: { updatedAt: 'desc' }, take: 300 });
    const files = groupFiles(await this.files.list('product_proposal', rows.map((x) => x.id)));
    return rows.map((p) => proposalView(p, files.get(p.id) || []));
  }

  @Public()
  @UseGuards(RepGuard)
  @Post('product-proposals')
  @HttpCode(200)
  async propose(@CurrentRep() r: RepActor, @Body() b: any) {
    const l = await this.link(r, b?.repId);
    const data = cleanProposal(b?.data);
    const fileIds = ids(b?.fileIds, 12);
    const open = await this.prisma.productProposal.count({ where: { accountId: r.accountId, status: { in: ['submitted', 'needs_change'] } } });
    need(open < 50, 'มีข้อเสนอค้างตรวจเกิน 50 รายการ — รอร้านตรวจก่อน');
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.productProposal.create({
        data: { accountId: r.accountId, purchasingRepId: l.purchasingRepId, supplierId: l.supplierId, supplierName: l.supplierName, departmentName: l.departmentName, repName: l.repName, nameTh: data.nameTh, data: data as any },
      });
      await this.files.attach(tx, fileIds, repBy(r), 'product_proposal', p.id);
      await audit(tx, repBy(r), 'PRODUCT_PROPOSAL', p.id, `ผู้แทนเสนอสินค้าใหม่ #${p.no} ${data.nameTh}`, { supplier: l.supplierName, files: fileIds.length });
      return proposalView(p);
    });
  }

  // แก้แล้วส่งใหม่ (ได้เมื่อร้านส่งกลับแก้ หรือร้านยังไม่ตรวจ)
  @Public()
  @UseGuards(RepGuard)
  @Post('product-proposals/:id')
  @HttpCode(200)
  async revise(@CurrentRep() r: RepActor, @Param('id') id: string, @Body() b: any) {
    const data = cleanProposal(b?.data);
    const fileIds = ids(b?.fileIds, 12);
    const keep = ids(b?.keepFileIds, 12);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.productProposal.findFirst({ where: { id: UUID.test(id) ? id : undefined, accountId: r.accountId } });
      if (!p) throw new NotFoundException('ไม่พบข้อเสนอ');
      need(['submitted', 'needs_change'].includes(p.status), 'ข้อเสนอนี้ร้านตัดสินแล้ว แก้ไม่ได้');
      need(Number(b?.version) === p.version, 'ข้อเสนอนี้ถูกแก้ไปแล้ว — เปิดใหม่อีกครั้ง');
      // ไฟล์เดิมที่ไม่เก็บไว้ = ปลดออก (ยังอยู่ในที่เก็บ แต่ไม่แสดง)
      await tx.storedFile.updateMany({ where: { ownerType: 'product_proposal', ownerId: p.id, id: { notIn: keep } }, data: { ownerType: null, ownerId: null } });
      await this.files.attach(tx, fileIds, repBy(r), 'product_proposal', p.id);
      const u = await tx.productProposal.update({ where: { id: p.id }, data: { data: data as any, nameTh: data.nameTh, status: 'submitted', repNotice: false, version: { increment: 1 } } });
      await audit(tx, repBy(r), 'PRODUCT_PROPOSAL', p.id, `ผู้แทนแก้ข้อเสนอ #${p.no} แล้วส่งใหม่`, { from: p.status });
      return proposalView(u);
    });
  }

  @Public()
  @UseGuards(RepGuard)
  @Post('product-proposals/:id/withdraw')
  @HttpCode(200)
  async withdraw(@CurrentRep() r: RepActor, @Param('id') id: string) {
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.productProposal.findFirst({ where: { id: UUID.test(id) ? id : undefined, accountId: r.accountId } });
      if (!p) throw new NotFoundException('ไม่พบข้อเสนอ');
      need(['submitted', 'needs_change'].includes(p.status), 'ข้อเสนอนี้ร้านตัดสินแล้ว');
      await tx.productProposal.update({ where: { id: p.id }, data: { status: 'withdrawn', repNotice: false, version: { increment: 1 } } });
      await audit(tx, repBy(r), 'PRODUCT_PROPOSAL', p.id, `ผู้แทนถอนข้อเสนอ #${p.no}`);
      return { ok: true };
    });
  }

  @Public()
  @UseGuards(RepGuard)
  @Post('product-proposals/:id/ack')
  @HttpCode(200)
  async ack(@CurrentRep() r: RepActor, @Param('id') id: string) {
    await this.prisma.productProposal.updateMany({ where: { id: UUID.test(id) ? id : undefined, accountId: r.accountId }, data: { repNotice: false } });
    return { ok: true };
  }

  // ----- เอกสาร / สัญญา -----
  @Public()
  @UseGuards(RepGuard)
  @Get('documents')
  async documents(@CurrentRep() r: RepActor) {
    const rows = await this.prisma.partnerDocument.findMany({ where: { active: true, supplierId: { in: await this.suppliers(r) } }, orderBy: [{ supplierName: 'asc' }, { createdAt: 'desc' }], take: 500 });
    const files = groupFiles(await this.files.list('document', rows.map((x) => x.id)));
    return { kinds: DOC_KINDS, rows: rows.map((d) => docView(d, files.get(d.id) || [])) };
  }

  @Public()
  @UseGuards(RepGuard)
  @Post('documents')
  @HttpCode(200)
  async addDocument(@CurrentRep() r: RepActor, @Body() b: any) {
    const l = await this.link(r, b?.repId);
    const d = cleanDocument(b);
    const fileIds = ids(b?.fileIds, 10);
    need(fileIds.length, 'แนบไฟล์อย่างน้อย 1 ไฟล์');
    return this.prisma.$transaction(async (tx) => {
      const doc = await tx.partnerDocument.create({ data: { ...d, supplierId: l.supplierId, supplierName: l.supplierName, source: 'rep', createdBy: repBy(r), staffSeen: false } });
      await this.files.attach(tx, fileIds, repBy(r), 'document', doc.id);
      await audit(tx, repBy(r), 'DOCUMENT', doc.id, `ผู้แทนแนบเอกสาร "${d.title}" (${DOC_KINDS[d.kind]})`, { supplier: l.supplierName, files: fileIds.length });
      return docView(doc);
    });
  }

  // แนบไฟล์ฉบับใหม่ให้เอกสารของบริษัทที่ผูก
  @Public()
  @UseGuards(RepGuard)
  @Post('documents/:id/files')
  @HttpCode(200)
  async addDocumentFiles(@CurrentRep() r: RepActor, @Param('id') id: string, @Body() b: any) {
    const fileIds = ids(b?.fileIds, 10);
    need(fileIds.length, 'แนบไฟล์อย่างน้อย 1 ไฟล์');
    return this.prisma.$transaction(async (tx) => {
      const doc = await tx.partnerDocument.findFirst({ where: { id: UUID.test(id) ? id : undefined, active: true, supplierId: { in: await this.suppliers(r) } } });
      if (!doc) throw new NotFoundException('ไม่พบเอกสาร');
      await this.files.attach(tx, fileIds, repBy(r), 'document', doc.id);
      await tx.partnerDocument.update({ where: { id: doc.id }, data: { staffSeen: false } });
      await audit(tx, repBy(r), 'DOCUMENT', doc.id, `ผู้แทนแนบไฟล์ฉบับใหม่ ${fileIds.length} ไฟล์`);
      return { ok: true };
    });
  }
}

// ---------------- ฝั่งร้าน ----------------
@Controller()
export class ProposalStaffController {
  constructor(private prisma: PrismaService, private files: FilesService, private config: ServiceConfig, private pu: Purchasing) {}

  @Can('partner.view')
  @Get('files/:id')
  async file(@Param('id') id: string, @Res() res: any) {
    if (!UUID.test(id)) throw new NotFoundException('ไม่พบไฟล์');
    const f = await this.prisma.storedFile.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('ไม่พบไฟล์');
    this.files.stream(f, res);
  }

  @Can('partner.document.manage')
  @Post('files')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE, files: 1 } }))
  upload(@UploadedFile() file: any, @CurrentActor() a: Actor) {
    return this.files.save(file, a.username);
  }

  // ----- เสนอสินค้าใหม่ -----
  @Can('partner.product.review')
  @Get('product-proposals')
  async proposals(@Query('status') status?: string, @Query('q') q?: string) {
    const where: any = {};
    if (status && status !== 'all') where.status = status === 'open' ? { in: ['submitted', 'needs_change'] } : status;
    if (q) where.OR = [{ nameTh: { contains: q, mode: 'insensitive' } }, { supplierName: { contains: q, mode: 'insensitive' } }];
    const rows = await this.prisma.productProposal.findMany({ where, orderBy: [{ updatedAt: 'desc' }], take: 500 });
    const counts = await this.prisma.productProposal.groupBy({ by: ['status'], _count: true });
    return { rows: rows.map((p) => proposalView(p, [], true)), counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) };
  }

  @Can('partner.product.review')
  @Get('product-proposals/:id')
  async proposal(@Param('id') id: string) {
    const p = UUID.test(id) ? await this.prisma.productProposal.findUnique({ where: { id } }) : null;
    if (!p) throw new NotFoundException('ไม่พบข้อเสนอ');
    const [files, history] = await Promise.all([
      this.files.list('product_proposal', [p.id]),
      this.prisma.auditLog.findMany({ where: { entity: 'PRODUCT_PROPOSAL', entityRef: p.id }, orderBy: { at: 'asc' }, select: { at: true, actor: true, action: true, detail: true } }),
    ]);
    return { ...proposalView(p, files.map(view), true), history };
  }

  private async decide(id: string, a: Actor, b: any, status: 'needs_change' | 'rejected', label: string) {
    const note = optStr(b?.note, 1000);
    need(note, 'ใส่เหตุผล/สิ่งที่ต้องแก้ (ผู้แทนจะเห็น)');
    return this.prisma.$transaction(async (tx) => {
      const p = UUID.test(id) ? await tx.productProposal.findUnique({ where: { id } }) : null;
      if (!p) throw new NotFoundException('ไม่พบข้อเสนอ');
      need(p.status === 'submitted', 'ข้อเสนอนี้ไม่ได้รอตรวจ');
      need(Number(b?.version) === p.version, 'ผู้แทนแก้ข้อเสนอนี้แล้ว — เปิดใหม่อีกครั้ง');
      await tx.productProposal.update({ where: { id }, data: { status, staffNote: note, reviewedBy: a.username, reviewedAt: new Date(), repNotice: true, version: { increment: 1 } } });
      await audit(tx, a.username, 'PRODUCT_PROPOSAL', id, `${label} #${p.no}`, { note });
      return { ok: true };
    });
  }

  @Can('partner.product.review')
  @Post('product-proposals/:id/return')
  @HttpCode(200)
  sendBack(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.decide(id, a, b, 'needs_change', 'ส่งข้อเสนอสินค้ากลับให้ผู้แทนแก้');
  }

  @Can('partner.product.review')
  @Post('product-proposals/:id/reject')
  @HttpCode(200)
  reject(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.decide(id, a, b, 'rejected', 'ไม่รับข้อเสนอสินค้า');
  }

  // รับ = สินค้าถูกสร้างใน master-data แล้ว (หน้าเว็บสร้างด้วยสิทธิ์ของพนักงาน) → ผูกรหัสสินค้า
  @Can('partner.product.review')
  @Post('product-proposals/:id/approve')
  @HttpCode(200)
  async approve(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(UUID.test(String(b?.productId)), 'ไม่พบสินค้าที่สร้าง');
    const product = await this.masterProduct(String(b.productId));
    need(product, 'ไม่พบสินค้านี้ในข้อมูลหลัก');
    return this.prisma.$transaction(async (tx) => {
      const p = UUID.test(id) ? await tx.productProposal.findUnique({ where: { id } }) : null;
      if (!p) throw new NotFoundException('ไม่พบข้อเสนอ');
      need(p.status === 'submitted', 'ข้อเสนอนี้ไม่ได้รอตรวจ');
      const note = optStr(b?.note, 1000);
      await tx.productProposal.update({ where: { id }, data: { status: 'approved', staffNote: note, reviewedBy: a.username, reviewedAt: new Date(), masterProductId: product.id, masterProductCode: product.code, repNotice: true, version: { increment: 1 } } });
      await audit(tx, a.username, 'PRODUCT_PROPOSAL', id, `รับข้อเสนอสินค้า #${p.no} → สร้างสินค้า ${product.code}`, { productId: product.id, note });
      return { ok: true, productCode: product.code };
    });
  }

  private async masterProduct(productId: string): Promise<{ id: string; code: string } | null> {
    const base = this.config.peers.master;
    if (!base) throw new ServiceUnavailableException('ยังไม่ได้ตั้งระบบข้อมูลหลัก (PEER_URLS master=)');
    const r = await fetch(`${base}/api/master/internal/products`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify({ ids: [productId] }), signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!r || !r.ok) throw new ServiceUnavailableException('ติดต่อระบบข้อมูลหลักไม่ได้');
    const rows: any[] = await r.json();
    const x = rows.find((p) => p.id === productId);
    return x ? { id: x.id, code: x.code } : null;
  }

  // ----- เอกสาร / สัญญา -----
  @Can('partner.view')
  @Get('documents')
  async documents(@Query('supplierId') supplierId?: string, @Query('kind') kind?: string, @Query('q') q?: string, @Query('inactive') inactive?: string) {
    const where: any = inactive === '1' ? {} : { active: true };
    if (supplierId && UUID.test(supplierId)) where.supplierId = supplierId;
    if (kind && DOC_KINDS[kind]) where.kind = kind;
    if (q) where.OR = [{ title: { contains: q, mode: 'insensitive' } }, { supplierName: { contains: q, mode: 'insensitive' } }, { docNo: { contains: q, mode: 'insensitive' } }];
    const rows = await this.prisma.partnerDocument.findMany({ where, orderBy: [{ staffSeen: 'asc' }, { updatedAt: 'desc' }], take: 1000 });
    const files = groupFiles(await this.files.list('document', rows.map((x) => x.id)));
    return { kinds: DOC_KINDS, rows: rows.map((d) => docView(d, files.get(d.id) || [])) };
  }

  @Can('partner.document.manage')
  @Post('documents')
  @HttpCode(200)
  async addDocument(@Body() b: any, @CurrentActor() a: Actor) {
    need(UUID.test(String(b?.supplierId)), 'เลือกบริษัท');
    const d = cleanDocument(b);
    const fileIds = ids(b?.fileIds, 10);
    need(fileIds.length, 'แนบไฟล์อย่างน้อย 1 ไฟล์');
    const [sup] = await this.pu.internal<any[]>('suppliers/resolve', { ids: [b.supplierId] });
    need(sup, 'ไม่พบบริษัทนี้');
    return this.prisma.$transaction(async (tx) => {
      const doc = await tx.partnerDocument.create({ data: { ...d, supplierId: sup.id, supplierName: sup.name, source: 'staff', createdBy: a.username } });
      await this.files.attach(tx, fileIds, a.username, 'document', doc.id);
      await audit(tx, a.username, 'DOCUMENT', doc.id, `แนบเอกสาร "${d.title}" (${DOC_KINDS[d.kind]})`, { supplier: sup.name, files: fileIds.length });
      return docView(doc);
    });
  }

  @Can('partner.document.manage')
  @Patch('documents/:id')
  async updateDocument(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const doc = UUID.test(id) ? await tx.partnerDocument.findUnique({ where: { id } }) : null;
      if (!doc) throw new NotFoundException('ไม่พบเอกสาร');
      const data: any = b?.active === undefined ? cleanDocument({ kind: doc.kind, title: doc.title, ...b }) : { active: !!b.active };
      await tx.partnerDocument.update({ where: { id }, data });
      await audit(tx, a.username, 'DOCUMENT', id, b?.active === undefined ? 'แก้ข้อมูลเอกสาร' : b.active ? 'เปิดเอกสารอีกครั้ง' : 'ซ่อนเอกสาร (ผู้แทนไม่เห็น)', data);
      return { ok: true };
    });
  }

  @Can('partner.document.manage')
  @Post('documents/:id/files')
  @HttpCode(200)
  async addDocumentFiles(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const fileIds = ids(b?.fileIds, 10);
    need(fileIds.length, 'แนบไฟล์อย่างน้อย 1 ไฟล์');
    return this.prisma.$transaction(async (tx) => {
      const doc = UUID.test(id) ? await tx.partnerDocument.findUnique({ where: { id } }) : null;
      if (!doc) throw new NotFoundException('ไม่พบเอกสาร');
      await this.files.attach(tx, fileIds, a.username, 'document', doc.id);
      await audit(tx, a.username, 'DOCUMENT', doc.id, `แนบไฟล์ฉบับใหม่ ${fileIds.length} ไฟล์`);
      return { ok: true };
    });
  }

  // รับทราบเอกสารที่ผู้แทนแนบ (ปิดกระดิ่ง)
  @Can('partner.view')
  @Post('documents/seen')
  @HttpCode(200)
  async seen(@Body() b: any, @CurrentActor() a: Actor) {
    const list = ids(b?.ids, 200);
    if (!list.length) return { ok: true, count: 0 };
    const r = await this.prisma.partnerDocument.updateMany({ where: { id: { in: list }, staffSeen: false }, data: { staffSeen: true } });
    if (r.count) await this.prisma.$transaction((tx) => audit(tx, a.username, 'DOCUMENT', list[0], `รับทราบเอกสารที่ผู้แทนแนบ ${r.count} รายการ`, { ids: list }));
    return { ok: true, count: r.count };
  }
}

