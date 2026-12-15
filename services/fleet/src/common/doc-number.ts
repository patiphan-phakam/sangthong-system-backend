import { Tx } from './prisma.service';

// เลขเอกสารเรียงต่อเนื่องรายปี เช่น PO-2026-000001 — ล็อกแถวด้วย upsert ใน transaction ของผู้เรียก
export async function nextDocNo(tx: Tx, docType: string, digits = 6, now = new Date()): Promise<string> {
  const year = now.getFullYear();
  const rows: { last_no: number }[] = await (tx as any).$queryRaw`
    INSERT INTO doc_sequence (doc_type, year, last_no) VALUES (${docType}, ${year}, 1)
    ON CONFLICT (doc_type, year) DO UPDATE SET last_no = doc_sequence.last_no + 1
    RETURNING last_no`;
  return formatDocNo(docType, year, rows[0].last_no, digits);
}

export function formatDocNo(docType: string, year: number, n: number, digits = 6): string {
  return `${docType}-${year}-${String(n).padStart(digits, '0')}`;
}
