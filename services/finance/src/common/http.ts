import { BadRequestException } from '@nestjs/common';

export function need(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new BadRequestException(msg);
}

export function num(v: unknown, field: string, opts: { min?: number; allowZero?: boolean } = {}): number {
  const n = Number(v);
  need(Number.isFinite(n), `${field} ต้องเป็นตัวเลข`);
  if (opts.min !== undefined) need(n >= opts.min, `${field} ต้องไม่น้อยกว่า ${opts.min}`);
  return n;
}

export function str(v: unknown, field: string, max = 200): string {
  const s = typeof v === 'string' ? v.trim() : '';
  need(s.length > 0, `${field} ต้องกรอก`);
  need(s.length <= max, `${field} ยาวเกิน ${max} ตัวอักษร`);
  return s;
}

export function optStr(v: unknown, max = 500): string | null {
  if (v === undefined || v === null || v === '') return null;
  need(typeof v === 'string' && v.length <= max, `ข้อความยาวเกิน ${max} ตัวอักษร`);
  return (v as string).trim();
}

export function date(v: unknown, field: string): Date {
  need(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v), `${field} ต้องเป็น YYYY-MM-DD`);
  const d = new Date(`${v}T00:00:00Z`);
  need(!isNaN(d.getTime()), `${field} ไม่ถูกต้อง`);
  return d;
}

// Prisma Decimal → number (ยอดในระบบนี้อยู่ในช่วงที่ number แทนได้แม่นพอ)
export const n = (d: unknown): number => (d === null || d === undefined ? 0 : Number(d));
