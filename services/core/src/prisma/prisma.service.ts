import { Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

// ทุกโมดูลใส่ PrismaService ใน providers ของตัวเอง (~68 โมดูล) → Nest สร้าง instance แยกต่อโมดูล
// แต่ละตัวมี connection pool ของตัวเอง (ค่าเริ่ม cpu×2+1) → connection DB ล้น (UAT 2026-12-26: ค้าง 54 สาย)
// คืน instance เดียวกันทุกครั้ง = pool เดียวทั้ง service
let shared: PrismaService | undefined;

@Injectable()
export class PrismaService extends PrismaClient {
  constructor() {
    if (shared) return shared;
    super();
    shared = this;
  }
}
