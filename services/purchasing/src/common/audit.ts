import { Tx } from './prisma.service';

// ประวัติทุกการกระทำ — เขียนใน transaction เดียวกับข้อมูลเสมอ (ตารางนี้แก้/ลบไม่ได้ ด้วย trigger ใน migration)
export function audit(tx: Tx, actor: string, entity: string, entityRef: string, action: string, detail?: unknown) {
  return (tx as any).auditLog.create({
    data: { actor, entity, entityRef, action, detail: detail === undefined ? undefined : (detail as any) },
  });
}
