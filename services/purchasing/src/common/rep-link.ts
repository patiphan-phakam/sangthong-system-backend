// ลิงก์ผู้แทน (ไม่ต้อง login) — ใช้ร่วมกันหลาย controller: ค้นด้วย sha256 ของ token, ตรวจชนิด/หมดอายุ/ยกเลิก
import { ForbiddenException } from '@nestjs/common';
import { createHash } from 'crypto';

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export async function findRepLink(prisma: any, token: string, purposes: string[]) {
  const link = await prisma.repLink.findUnique({
    where: { tokenHash: hashToken(String(token || '')) },
    include: { rep: { include: { department: { include: { supplier: true } } } } },
  });
  if (!link || !purposes.includes(link.purpose) || link.revokedAt || (link.expiresAt && link.expiresAt < new Date())) {
    throw new ForbiddenException('ลิงก์นี้ใช้ไม่ได้แล้ว หรือหมดอายุ — ติดต่อร้านเพื่อขอลิงก์ใหม่');
  }
  return link;
}
