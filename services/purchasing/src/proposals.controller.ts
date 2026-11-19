// ข้อเสนอโปรโมชั่น/กิมมิกส่งเสริมการขายจากผู้แทน (ผ่านลิงก์ผู้แทนทุกชนิด) + ร้านตรวจรับ/ไม่รับ
// ผู้แทนแนบรูป/เอกสารได้ (อัปโหลดผ่านลิงก์ ผูกกับลิงก์นั้น จำกัดจำนวนต่อวัน)
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Actor, CurrentActor, Public, Roles } from './common/auth';
import { attach } from './common/attach';
import { audit } from './common/audit';
import { date, need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { findRepLink } from './common/rep-link';
import { attachmentsOf } from './agreements.controller';
import { MAX_UPLOAD, storeFile } from './files.controller';

const ANY_LINK = ['po', 'deals', 'stock'];
const KINDS = ['promotion', 'gimmick', 'other'];
export const KIND_LABEL: Record<string, string> = { promotion: 'โปรโมชั่น', gimmick: 'กิมมิกส่งเสริมการขาย', other: 'อื่น ๆ' };
const MAX_FILES_PER_DAY = 30;
const MAX_PENDING = 20;

export function parseProposal(b: any) {
  const kind = KINDS.includes(b.kind) ? b.kind : 'promotion';
  const startDate = b.startDate ? date(b.startDate, 'วันเริ่ม') : null;
  const endDate = b.endDate ? date(b.endDate, 'วันสิ้นสุด') : null;
  need(!startDate || !endDate || startDate <= endDate, 'วันเริ่มต้องไม่เกินวันสิ้นสุด');
  const proIds = Array.isArray(b.proIds) ? (b.proIds as any[]).map((x) => String(x).slice(0, 100)).slice(0, 100) : [];
  const fileIds = Array.isArray(b.fileIds) ? (b.fileIds as any[]).map(String) : [];
  need(fileIds.length <= 10 && fileIds.every((f) => /^[0-9a-f-]{36}$/.test(f)), 'แนบไฟล์ได้ไม่เกิน 10 ไฟล์');
  return { kind, title: str(b.title, 'หัวข้อ', 200), detail: optStr(b.detail, 4000), startDate, endDate, proIds, fileIds };
}

export async function proposalsFor(prisma: any, repId: string) {
  const rows = await prisma.promoProposal.findMany({ where: { repId }, orderBy: { createdAt: 'desc' }, take: 50 });
  return rows.map((r: any) => ({ id: r.id, kind: r.kind, title: r.title, detail: r.detail, proIds: r.proIds, startDate: r.startDate, endDate: r.endDate, status: r.status, reason: r.reason, createdAt: r.createdAt }));
}

@Controller()
export class ProposalsController {
  constructor(private prisma: PrismaService) {}

  // ---------- ฝั่งผู้แทน (ไม่ต้อง login) ----------
  @Public()
  @Post('public/rep-files/:token')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD, files: 1 } }))
  async repUpload(@Param('token') token: string, @UploadedFile() file: any) {
    const link = await findRepLink(this.prisma, token, ANY_LINK);
    const by = `rep-link:${link.id}`;
    const today = await this.prisma.storedFile.count({ where: { uploadedBy: by, createdAt: { gte: new Date(Date.now() - 864e5) } } });
    if (today >= MAX_FILES_PER_DAY) throw new BadRequestException(`อัปโหลดได้ไม่เกิน ${MAX_FILES_PER_DAY} ไฟล์ต่อวัน`);
    return storeFile(this.prisma, file, by);
  }

  @Public()
  @Get('public/rep-proposals/:token')
  async mine(@Param('token') token: string) {
    const link = await findRepLink(this.prisma, token, ANY_LINK);
    return proposalsFor(this.prisma, link.repId);
  }

  @Public()
  @Post('public/rep-proposals/:token')
  async submit(@Param('token') token: string, @Body() b: any) {
    const link = await findRepLink(this.prisma, token, ANY_LINK);
    const p = parseProposal(b);
    return this.prisma.$transaction(async (tx) => {
      need((await tx.promoProposal.count({ where: { repId: link.repId, status: 'pending' } })) < MAX_PENDING, `มีข้อเสนอรอร้านตรวจอยู่ ${MAX_PENDING} รายการแล้ว — รอร้านตอบก่อน`);
      if (p.proIds.length) {
        const allowed = (await tx.productPurchaseSetting.findMany({ where: { departmentId: link.rep.departmentId, proId: { in: p.proIds } }, select: { proId: true } })).map((x) => x.proId);
        need(allowed.length === new Set(p.proIds).size, 'มีสินค้าที่ไม่อยู่ในแผนกของคุณ');
      }
      let poId: string | null = null;
      if (b.poId) {
        const po = await tx.purchaseOrder.findUnique({ where: { id: str(b.poId, 'PO', 60) } });
        const mine = po && (po.departmentId === link.rep.departmentId || (!po.departmentId && po.supplierId === link.rep.department.supplierId));
        need(mine, 'ไม่พบ PO');
        poId = po.id;
      }
      if (p.fileIds.length) {
        const own = await tx.storedFile.count({ where: { id: { in: p.fileIds }, uploadedBy: `rep-link:${link.id}` } });
        need(own === new Set(p.fileIds).size, 'ไฟล์แนบไม่ถูกต้อง — อัปโหลดใหม่ผ่านลิงก์นี้');
      }
      const row = await tx.promoProposal.create({
        data: { repId: link.repId, poId, kind: p.kind, title: p.title, detail: p.detail, proIds: p.proIds as any, startDate: p.startDate, endDate: p.endDate },
      });
      await attach(tx, 'promo_proposal', row.id, p.fileIds.map((fileId) => ({ fileId, kind: 'proposal' })), `rep:${link.rep.name}`);
      await audit(tx, `rep:${link.rep.name}`, 'PROPOSAL', row.id, `ผู้แทนเสนอ${KIND_LABEL[p.kind]}`, { title: p.title, files: p.fileIds.length, poId });
      return { ok: true, id: row.id };
    });
  }

  // ---------- ฝั่งร้าน ----------
  @Roles('buyer', 'approver')
  @Get('proposals')
  async list(@Query('status') status?: string) {
    const rows = await this.prisma.promoProposal.findMany({
      where: status && ['pending', 'approved', 'rejected'].includes(status) ? { status: status as any } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const reps = await this.prisma.salesRep.findMany({ where: { id: { in: rows.map((r) => r.repId) } }, include: { department: { include: { supplier: true } } } });
    const att = await attachmentsOf(this.prisma, 'promo_proposal', rows.map((r) => r.id));
    const pos = await this.prisma.purchaseOrder.findMany({ where: { id: { in: rows.map((r) => r.poId).filter(Boolean) as string[] } }, select: { id: true, no: true } });
    return rows.map((r) => {
      const rep = reps.find((x) => x.id === r.repId);
      return {
        ...r,
        kindLabel: KIND_LABEL[r.kind] || r.kind,
        rep: rep ? { name: rep.name, department: rep.department.name, supplier: `${rep.department.supplier.code} · ${rep.department.supplier.name}`, supplierId: rep.department.supplierId } : null,
        poNo: pos.find((p) => p.id === r.poId)?.no || null,
        attachments: att[r.id] || [],
      };
    });
  }

  @Roles('buyer', 'approver')
  @Post('proposals/:id/decide')
  async decide(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(b.action === 'accept' || b.action === 'reject', 'action ต้องเป็น accept หรือ reject');
    const reason = b.action === 'reject' ? str(b.reason, 'เหตุผลที่ไม่รับ (ผู้แทนเห็น)', 500) : optStr(b.reason, 500);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.promoProposal.findUnique({ where: { id } });
      if (!p) throw new NotFoundException('ไม่พบข้อเสนอ');
      need(p.status === 'pending', 'ตัดสินแล้ว');
      const row = await tx.promoProposal.update({ where: { id }, data: { status: b.action === 'accept' ? 'approved' : 'rejected', decidedBy: a.username, decidedAt: new Date(), reason } });
      await audit(tx, a.username, 'PROPOSAL', id, b.action === 'accept' ? 'รับข้อเสนอจากผู้แทน' : 'ไม่รับข้อเสนอจากผู้แทน', { title: p.title, reason });
      return row;
    });
  }
}
