// ข้อตกลงระหว่างร้านกับบริษัทยา + ที่แนบรูป/เอกสารกลาง (ข้อตกลง, rebate, PO)
// ขอจากพี่แจ็คตอนทดสอบ UAT 2026-11-19: ดูข้อตกลงประกอบการสั่งซื้อ + แนบรูปถ่าย/เอกสารข้อตกลงได้
import { Body, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { Actor, CurrentActor, Roles } from './common/auth';
import { attach, parsePhotos } from './common/attach';
import { audit } from './common/audit';
import { date, need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';

export const ATTACH_ENTITIES = ['po', 'supplier_agreement', 'rebate', 'promo_proposal'] as const;

export async function attachmentsOf(prisma: any, entityType: string, entityIds: string[]) {
  if (!entityIds.length) return {} as Record<string, any[]>;
  const rows = await prisma.attachment.findMany({ where: { entityType, entityId: { in: entityIds } }, orderBy: { uploadedAt: 'asc' } });
  const files = await prisma.storedFile.findMany({ where: { id: { in: rows.map((r: any) => r.storageKey) } } });
  const out: Record<string, any[]> = {};
  for (const r of rows) {
    const f = files.find((x: any) => x.id === r.storageKey);
    (out[r.entityId] ||= []).push({ id: r.id, fileId: r.storageKey, kind: r.kind, mime: f?.mime || null, name: f?.name || null, size: f?.size || null, uploadedBy: r.uploadedBy, uploadedAt: r.uploadedAt });
  }
  return out;
}

async function entityExists(prisma: any, type: string, id: string) {
  const model: Record<string, string> = { po: 'purchaseOrder', supplier_agreement: 'supplierAgreement', rebate: 'rebate', promo_proposal: 'promoProposal' };
  return !!(await prisma[model[type]].findUnique({ where: { id }, select: { id: true } }));
}

@Controller()
export class AgreementsController {
  constructor(private prisma: PrismaService) {}

  // ---------- ข้อตกลง ----------
  @Get('agreements')
  async list(@Query('supplierId') supplierId?: string, @Query('departmentId') departmentId?: string, @Query('all') all?: string) {
    const rows = await this.prisma.supplierAgreement.findMany({
      where: {
        ...(supplierId ? { supplierId } : {}),
        ...(departmentId ? { OR: [{ departmentId }, { departmentId: null }] } : {}),
        ...(all === '1' ? {} : { active: true }),
      },
      orderBy: [{ active: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    const att = await attachmentsOf(this.prisma, 'supplier_agreement', rows.map((r) => r.id));
    return rows.map((r) => ({ ...r, attachments: att[r.id] || [] }));
  }

  private parse(b: any) {
    const startDate = b.startDate ? date(b.startDate, 'วันเริ่ม') : null;
    const endDate = b.endDate ? date(b.endDate, 'วันสิ้นสุด') : null;
    need(!startDate || !endDate || startDate <= endDate, 'วันเริ่มต้องไม่เกินวันสิ้นสุด');
    return { title: str(b.title, 'หัวข้อข้อตกลง', 200), detail: optStr(b.detail, 4000), startDate, endDate, departmentId: optStr(b.departmentId, 60) };
  }

  @Roles('buyer', 'approver')
  @Post('agreements')
  create(@Body() b: any, @CurrentActor() a: Actor) {
    const photos = parsePhotos(b.photos);
    return this.prisma.$transaction(async (tx) => {
      const sup = await tx.supplier.findUnique({ where: { id: str(b.supplierId, 'ผู้ขาย', 60) } });
      need(sup, 'ไม่พบผู้ขาย');
      const row = await tx.supplierAgreement.create({ data: { supplierId: sup.id, createdBy: a.username, ...this.parse(b) } });
      await attach(tx, 'supplier_agreement', row.id, photos.map((p) => ({ ...p, kind: p.kind === 'other' ? 'agreement' : p.kind })), a.username);
      await audit(tx, a.username, 'AGREEMENT', sup.name, 'บันทึกข้อตกลง', { title: row.title });
      return row;
    });
  }

  @Roles('buyer', 'approver')
  @Put('agreements/:id')
  update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.supplierAgreement.findUnique({ where: { id } });
      if (!cur) throw new NotFoundException('ไม่พบข้อตกลง');
      const row = await tx.supplierAgreement.update({ where: { id }, data: this.parse(b) });
      await audit(tx, a.username, 'AGREEMENT', id, 'แก้ข้อตกลง', { title: row.title });
      return row;
    });
  }

  @Roles('buyer', 'approver')
  @Post('agreements/:id/active')
  setActive(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.supplierAgreement.findUnique({ where: { id } });
      if (!cur) throw new NotFoundException('ไม่พบข้อตกลง');
      const row = await tx.supplierAgreement.update({ where: { id }, data: { active: !!b.active } });
      await audit(tx, a.username, 'AGREEMENT', id, row.active ? 'เปิดใช้ข้อตกลง' : 'ปิดข้อตกลง', { title: row.title });
      return row;
    });
  }

  // ---------- แนบรูป/เอกสาร (ใช้ร่วมกัน) ----------
  @Get('attachments')
  async attachments(@Query('entityType') entityType: string, @Query('entityId') entityId: string) {
    need((ATTACH_ENTITIES as readonly string[]).includes(entityType) && /^[0-9a-f-]{36}$/.test(String(entityId)), 'entityType/entityId ไม่ถูกต้อง');
    return (await attachmentsOf(this.prisma, entityType, [entityId]))[entityId] || [];
  }

  @Roles('buyer', 'approver')
  @Post('attachments')
  async addAttachments(@Body() b: any, @CurrentActor() a: Actor) {
    need((ATTACH_ENTITIES as readonly string[]).includes(b.entityType) && b.entityType !== 'promo_proposal', 'ชนิดเอกสารที่แนบไม่ถูกต้อง');
    const entityId = str(b.entityId, 'เอกสาร', 60);
    const photos = parsePhotos(b.photos);
    need(photos.length > 0, 'ไม่มีไฟล์ที่จะแนบ');
    return this.prisma.$transaction(async (tx) => {
      need(await entityExists(tx, b.entityType, entityId), 'ไม่พบเอกสารที่จะแนบ');
      await attach(tx, b.entityType, entityId, photos, a.username);
      await audit(tx, a.username, String(b.entityType).toUpperCase(), entityId, 'แนบรูป/เอกสาร', { files: photos.length });
      return { ok: true, attachments: (await attachmentsOf(tx, b.entityType, [entityId]))[entityId] || [] };
    });
  }

  @Roles('buyer', 'approver')
  @Delete('attachments/:id')
  async removeAttachment(@Param('id') id: string, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.attachment.findUnique({ where: { id } });
      need(r && (ATTACH_ENTITIES as readonly string[]).includes(r.entityType) && r.entityType !== 'promo_proposal', 'ไม่พบไฟล์แนบ');
      await tx.attachment.delete({ where: { id } });
      await audit(tx, a.username, r.entityType.toUpperCase(), r.entityId, 'ลบไฟล์แนบ', { fileId: r.storageKey, kind: r.kind });
      return { ok: true };
    });
  }
}
