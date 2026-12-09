import { Tx } from './prisma.service';

// ประวัติทุกการกระทำ (ใคร ทำอะไร เมื่อไร) — เขียนใน transaction เดียวกับข้อมูลเสมอ (ตารางนี้แก้/ลบไม่ได้ ด้วย trigger ใน migration)
// scope = "เจ้าของเรื่อง" ไว้ดูประวัติรวม เช่น แก้หน่วย/บาร์โค้ด/ราคา → ['PRODUCT', productId]; ไม่ส่ง = ตัวมันเอง
export function audit(tx: Tx, actor: string, entity: string, entityRef: string, action: string, detail?: unknown, scope?: [string, string]) {
  const [s, sr] = scope ?? [entity, entityRef];
  return (tx as any).auditLog.create({
    data: { actor, entity, entityRef, action, detail: detail === undefined ? undefined : (detail as any), scope: s, scopeRef: String(sr).slice(0, 60) },
  });
}
