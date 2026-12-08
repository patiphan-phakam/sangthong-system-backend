import { ConflictException, NotFoundException } from '@nestjs/common';
import { Tx } from './common/prisma.service';
import { formatCode } from './rules';

// เลขรันแบบล็อกแถว (ไม่ข้าม ไม่ซ้ำ ภายใน transaction) — PRODUCT / CUSTOMER / SUPPLIER
export async function nextCode(tx: Tx, key: string): Promise<string> {
  const rows: any[] = await (tx as any).$queryRaw`UPDATE "doc_sequence" SET "next_val" = "next_val" + 1 WHERE "key" = ${key} RETURNING "prefix", "next_val" - 1 AS "val", "pad"`;
  if (!rows.length) throw new Error(`ไม่มีเลขรัน ${key} ใน doc_sequence`);
  return formatCode(rows[0].prefix, rows[0].val, rows[0].pad);
}

export async function setting<T>(db: any, key: string, fallback: T): Promise<T> {
  const row = await db.appSetting.findUnique({ where: { key } });
  return row ? (row.value as T) : fallback;
}

export function found<T>(x: T | null | undefined, what: string): T {
  if (!x) throw new NotFoundException(`ไม่พบ${what}`);
  return x;
}

// optimistic lock: ส่ง version ที่อ่านไปมาด้วย — ไม่ตรง = มีคนแก้ก่อน
export function sameVersion(current: number, sent: unknown) {
  if (sent !== undefined && sent !== null && Number(sent) !== current) throw new ConflictException('มีคนแก้ข้อมูลนี้ไปก่อนแล้ว — โหลดใหม่แล้วแก้อีกครั้ง');
}

export const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export const bool = (v: unknown, def: boolean) => (v === undefined || v === null ? def : v === true || v === 'true');
export const optNum = (v: unknown): number | null => (v === undefined || v === null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : NaN);
