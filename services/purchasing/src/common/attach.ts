import { need } from './http';
import { Tx } from './prisma.service';

export const PHOTO_KINDS = ['invoice', 'product', 'location', 'reject', 'other', 'agreement', 'rebate', 'proposal'];

// รูปแนบกับเอกสาร — photos: [{ fileId, kind }] (fileId จาก POST /files)
// เก็บ: เอกสาร (Invoice) ≥ 5 ปี, รูปสินค้า/จุดวาง/อื่น ๆ 2 ปี (spec ข้อ 5)
export function parsePhotos(raw: unknown): { fileId: string; kind: string }[] {
  if (raw === undefined || raw === null) return [];
  need(Array.isArray(raw) && raw.length <= 30, 'รูปแนบไม่เกิน 30 รูป');
  return (raw as any[]).map((p, i) => {
    need(typeof p?.fileId === 'string' && /^[0-9a-f-]{36}$/.test(p.fileId), `รูปที่ ${i + 1} ไม่ถูกต้อง`);
    need(PHOTO_KINDS.includes(p.kind), `รูปที่ ${i + 1}: ชนิดรูปไม่ถูกต้อง`);
    return { fileId: p.fileId, kind: p.kind };
  });
}

// ไฟล์แนบของข้อความ/รอบต่อรอง/ข้อเสนอ — รายการ fileId ไม่เกิน 10
export function parseFileIds(raw: unknown): string[] {
  const ids = Array.isArray(raw) ? Array.from(new Set((raw as any[]).map(String))) : [];
  need(ids.length <= 10 && ids.every((f) => /^[0-9a-f-]{36}$/.test(f)), 'แนบไฟล์ได้ไม่เกิน 10 ไฟล์');
  return ids;
}

// ผู้แทนแนบได้เฉพาะไฟล์ที่อัปโหลดผ่านลิงก์ของตัวเอง
export async function needOwnFiles(tx: Tx, fileIds: string[], linkId: string) {
  if (!fileIds.length) return;
  const own = await (tx as any).storedFile.count({ where: { id: { in: fileIds }, uploadedBy: `rep-link:${linkId}` } });
  need(own === fileIds.length, 'ไฟล์แนบไม่ถูกต้อง — อัปโหลดใหม่ผ่านลิงก์นี้');
}

export async function attach(tx: Tx, entityType: string, entityId: string, photos: { fileId: string; kind: string }[], actor: string) {
  if (!photos.length) return;
  const t: any = tx;
  const found = await t.storedFile.count({ where: { id: { in: photos.map((p) => p.fileId) } } });
  need(found === new Set(photos.map((p) => p.fileId)).size, 'ไม่พบไฟล์รูปบางรูป — อัปโหลดใหม่');
  const now = new Date();
  await t.attachment.createMany({
    data: photos.map((p) => {
      const keep = new Date(now);
      keep.setUTCFullYear(keep.getUTCFullYear() + (p.kind === 'invoice' ? 5 : 2));
      return { entityType, entityId, kind: p.kind, storageKey: p.fileId, contentType: 'image', uploadedBy: actor, retainUntil: keep };
    }),
  });
}
