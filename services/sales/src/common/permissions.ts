// สิทธิ์รายขั้นตอน: ใครอยู่บทบาทไหน + บทบาทไหนทำขั้นไหนได้ — แก้จากหน้าเว็บ มีผลทันที มีประวัติ
// ไฟล์นี้เหมือนกันทุก service (รายการขั้นตอนของแต่ละ service อยู่ใน ../permissions.catalog.ts)
// ยังไม่เคยบันทึกจากหน้าเว็บ = ใช้บทบาทจาก env <SERVICE>_ROLES และค่าตั้งต้นใน catalog
import { ConflictException, Injectable } from '@nestjs/common';
import { ServiceConfig } from '../config';
import { audit } from './audit';
import { need } from './http';
import { PrismaService } from './prisma.service';

export interface PermissionDef {
  key: string;
  group: string;
  label: string;
  roles: string[]; // ค่าตั้งต้น
}

export abstract class PermissionCatalog {
  defs: PermissionDef[];
}

export const ANY_USER = '*'; // ทุกคนที่ล็อกอิน
export const ADMIN_ROLE = 'approver'; // บทบาทที่แก้หน้าตั้งค่าสิทธิ์ได้

export const ROLE_LABELS: Record<string, string> = {
  approver: 'ผู้อนุมัติ (แก้สิทธิ์ได้)',
  buyer: 'จัดซื้อ',
  receiver: 'ผู้รับสินค้า',
  rep_confirm: 'ยืนยันข้อตกลงผู้แทน',
  promo: 'โปรโมชั่น',
  receipt_checker: 'ผู้ตรวจใบรับ',
  receipt_approver: 'อนุมัติรับไม่ตรง',
  handler: 'ผู้ดูแลของคืน',
  driver: 'คนขับ',
  cs: 'บริการลูกค้า',
  cn_check: 'ผู้ตรวจ CN',
  finance: 'การเงิน',
  payer: 'ผู้จ่ายเงิน',
  barcode_delete: 'ลบบาร์โค้ด',
  owner: 'เจ้าของ (ราคาพิเศษ/เตือนขาดทุน)',
  catalog: 'ดูแลข้อมูลสินค้า',
  pricing: 'ตั้งราคาขาย',
  customer_admin: 'ดูแลข้อมูลลูกค้า',
  warehouse: 'คลังสินค้า',
  transport: 'ขนส่ง',
  cashier: 'พนักงานขายหน้าร้าน',
  pharmacist: 'เภสัชกร',
  store_manager: 'ผู้จัดการร้าน (ตั้งค่า/ยกเลิกบิล)',
};

export interface PermissionState {
  members: Record<string, string[]>; // บทบาท → username
  grants: Record<string, string[]>; // ขั้นตอน → บทบาท
}

export interface Saved {
  members?: Record<string, string[]>;
  overrides?: Record<string, string[]>; // เฉพาะขั้นที่ต่างจากค่าตั้งต้น
}

// ค่าที่ใช้จริง: บทบาทที่บันทึกแล้วชนะ env ; บทบาทที่ยังไม่เคยบันทึก (เช่นเพิ่มมาในรุ่นใหม่) ใช้ env ต่อ
export function effective(defs: PermissionDef[], envRoles: Record<string, string[]>, saved: Saved): PermissionState {
  const members = { ...envRoles, ...(saved.members || {}) };
  const grants: Record<string, string[]> = {};
  for (const d of defs) grants[d.key] = saved.overrides?.[d.key] ?? d.roles;
  return { members, grants };
}

export function resolveActor(username: string, s: PermissionState): { roles: string[]; permissions: string[] } {
  const roles = Object.keys(s.members).filter((r) => s.members[r].includes(username));
  const permissions = Object.keys(s.grants).filter((k) => s.grants[k].some((r) => r === ANY_USER || roles.includes(r)));
  return { roles, permissions };
}

const ROLE_NAME = /^[a-z][a-z0-9_]{1,39}$/;
const list = (v: unknown, what: string): string[] => {
  need(Array.isArray(v) && v.length <= 200 && v.every((x) => typeof x === 'string' && x.length <= 100), `${what} ไม่ถูกต้อง`);
  return Array.from(new Set((v as string[]).map((x) => x.trim()).filter(Boolean))).sort();
};
const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

// ตรวจค่าที่ส่งมาบันทึก + กันล็อกตัวเองออก
export function parseSave(defs: PermissionDef[], b: any, actor: string): Required<Saved> {
  need(b && typeof b.members === 'object' && typeof b.grants === 'object' && b.members && b.grants, 'ข้อมูลสิทธิ์ไม่ครบ');
  const members: Record<string, string[]> = {};
  for (const [role, users] of Object.entries(b.members)) {
    need(ROLE_NAME.test(role), `ชื่อบทบาท ${role} ไม่ถูกต้อง (a-z 0-9 _ ขึ้นต้นด้วยตัวอักษร)`);
    members[role] = list(users, `ผู้ใช้ของบทบาท ${role}`);
  }
  need(members[ADMIN_ROLE]?.includes(actor), `ต้องมีชื่อคุณ (${actor}) อยู่ในบทบาทผู้อนุมัติ — กันล็อกตัวเองออกจากหน้าตั้งค่าสิทธิ์`);
  need(defs.every((d) => d.key in b.grants), 'ข้อมูลสิทธิ์ไม่ครบทุกขั้นตอน — โหลดหน้าใหม่');
  const known = new Set(defs.flatMap((d) => d.roles));
  const overrides: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(b.grants)) {
    const d = defs.find((x) => x.key === key);
    need(d, `ไม่รู้จักขั้นตอน ${key}`);
    const roles = list(value, `บทบาทของ ${key}`);
    for (const r of roles) need(r === ANY_USER || r in members || known.has(r), `ไม่รู้จักบทบาท ${r}`);
    if (!same(roles, d!.roles)) overrides[key] = roles;
  }
  return { members, overrides };
}

export function diffState(a: PermissionState, b: PermissionState) {
  const changed = (x: Record<string, string[]>, y: Record<string, string[]>) =>
    Object.fromEntries(
      Array.from(new Set([...Object.keys(x), ...Object.keys(y)]))
        .filter((k) => !same(x[k] || [], y[k] || []))
        .map((k) => [k, { before: x[k] || [], after: y[k] || [] }]),
    );
  return { members: changed(a.members, b.members), grants: changed(a.grants, b.grants) };
}

const KEY = 'permissions';
const TTL_MS = 5000;

@Injectable()
export class PermissionStore {
  private cache: { at: number; state: PermissionState } | null = null;

  constructor(private prisma: PrismaService, private config: ServiceConfig, private catalog: PermissionCatalog) {}

  get defs() {
    return this.catalog.defs;
  }

  async read(db: any = this.prisma) {
    const row = await db.appSetting.findUnique({ where: { key: KEY } });
    return { row, state: effective(this.catalog.defs, this.config.roles, (row?.value || {}) as Saved) };
  }

  async actorFor(username: string) {
    if (!this.cache || Date.now() - this.cache.at > TTL_MS) this.cache = { at: Date.now(), state: (await this.read()).state };
    return resolveActor(username, this.cache.state);
  }

  async save(b: any, actor: string) {
    const next = parseSave(this.catalog.defs, b, actor);
    const stale = () => new ConflictException('มีคนแก้สิทธิ์ไปก่อนแล้ว — โหลดหน้าใหม่แล้วแก้อีกครั้ง');
    await this.prisma.$transaction(async (tx) => {
      const { row, state } = await this.read(tx);
      if ((b.version ?? null) !== (row ? row.updatedAt.toISOString() : null)) throw stale();
      const diff = diffState(state, effective(this.catalog.defs, this.config.roles, next));
      if (!Object.keys(diff.members).length && !Object.keys(diff.grants).length) return;
      if (row) {
        const done = await (tx as any).appSetting.updateMany({ where: { key: KEY, updatedAt: row.updatedAt }, data: { value: next as any, updatedBy: actor, updatedAt: new Date() } });
        if (done.count !== 1) throw stale();
      } else {
        await (tx as any).appSetting.create({ data: { key: KEY, value: next as any, updatedBy: actor } });
      }
      await audit(tx, actor, 'PERMISSION', KEY, 'แก้สิทธิ์', diff);
    });
    this.cache = null;
  }
}
