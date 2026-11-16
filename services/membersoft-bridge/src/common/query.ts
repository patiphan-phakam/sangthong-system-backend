import { BadRequestException } from '@nestjs/common';
import { Request } from 'express';
import { parseRawQuery } from './raw-query';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

// อ่านพารามิเตอร์จาก URL ดิบ (รองรับไทยไบต์ดิบ/ตัวกัน cache) และตัดช่องว่างที่ FoxPro เติมท้าย
export function queryOf(req: Request) {
  const params = parseRawQuery(req.originalUrl).params;
  return {
    get(name: string): string {
      const found = params.find(([k]) => k === name);
      return found ? found[1].trim() : '';
    },
  };
}

export function parseLimit(raw: string): number {
  if (!raw) return DEFAULT_LIMIT;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) {
    throw new BadRequestException(`limit must be 1-${MAX_LIMIT}`);
  }
  return n;
}
