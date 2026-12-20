// ลิงก์ผู้แทน (ไม่ต้อง login) — ใช้ร่วมกันหลาย controller: ค้นด้วย sha256 ของ token, ตรวจชนิด/หมดอายุ/ยกเลิก
// ระบบผู้แทน (service partner) ใช้ลิงก์ชนิดเดียวกันผ่าน internal/rep-sessions (createdBy = partner) — กฎทุกข้อจึงอยู่ที่เดียว
import { ForbiddenException } from '@nestjs/common';
import { createHash } from 'crypto';

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

// แผนกของผู้แทน + แผนกย่อยทุกชั้น (ผู้ใช้เลือก 2026-12-20)
export async function deptScope(prisma: any, departmentId: string, supplierId: string): Promise<string[]> {
  const all: { id: string; parentId: string | null }[] = await prisma.department.findMany({ where: { supplierId }, select: { id: true, parentId: true } });
  const out = [departmentId];
  for (let i = 0; i < out.length; i++) for (const d of all) if (d.parentId === out[i] && !out.includes(d.id)) out.push(d.id);
  return out;
}

export async function findRepLink(prisma: any, token: string, purposes: string[]) {
  const link = await prisma.repLink.findUnique({
    where: { tokenHash: hashToken(String(token || '')) },
    include: { rep: { include: { department: { include: { supplier: true } } } } },
  });
  if (!link || !purposes.includes(link.purpose) || link.revokedAt || (link.expiresAt && link.expiresAt < new Date()) || !link.rep.active) {
    throw new ForbiddenException('ลิงก์นี้ใช้ไม่ได้แล้ว หรือหมดอายุ — ติดต่อร้านเพื่อขอลิงก์ใหม่');
  }
  link.deptIds = await deptScope(prisma, link.rep.departmentId, link.rep.department.supplierId);
  return link as typeof link & { deptIds: string[] };
}

// PO นี้อยู่ในขอบเขตผู้แทนไหม (แผนก + แผนกย่อย หรือ PO ของบริษัทที่ไม่ระบุแผนก)
export const poInScope = (link: any, po: any) => !!po && (link.deptIds.includes(po.departmentId) || (!po.departmentId && po.supplierId === link.rep.department.supplierId));
