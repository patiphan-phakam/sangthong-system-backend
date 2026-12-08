// ข้อมูลอ้างอิงที่เพิ่ม/แก้ได้จากหน้า Admin โดยไม่ต้องแก้ schema — GET ทุกคน, แก้ต้องมีสิทธิ์ reference.manage
// ไม่มีการลบ: ปิดด้วย active=false (เอกสารเก่ายังอ้างอยู่)
import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { Events } from './outbox';
import { found, isUuid } from './support';

type Field = 'code' | 'str' | 'optstr' | 'bool' | 'int' | 'uuid?' | `enum:${string}`;
interface Kind { model: string; fields: Record<string, Field>; order: any; readOnly?: boolean; key?: string }

const NAMES = { nameTh: 'str', nameEn: 'optstr' } as const;
export const KINDS: Record<string, Kind> = {
  uom: { model: 'uom', fields: { code: 'code', ...NAMES, kind: 'enum:count,weight,volume,length', active: 'bool' }, order: { code: 'asc' } },
  'sales-channel': { model: 'salesChannel', fields: { code: 'code', name: 'str', defaultPriceLevel: 'uuid?', active: 'bool' }, order: { code: 'asc' } },
  'tax-code': { model: 'taxCode', fields: {}, order: { code: 'asc' }, readOnly: true },
  'price-level': { model: 'priceLevel', fields: { code: 'code', name: 'str', sort: 'int', priceIncludesVat: 'bool', active: 'bool' }, order: { sort: 'asc' } },
  'product-type': { model: 'productType', fields: { code: 'code', ...NAMES, isDrug: 'bool', sort: 'int', active: 'bool' }, order: { sort: 'asc' } },
  brand: { model: 'brand', fields: { code: 'code', ...NAMES, active: 'bool' }, order: { nameTh: 'asc' } },
  manufacturer: { model: 'manufacturer', fields: { code: 'code', ...NAMES, country: 'optstr', active: 'bool' }, order: { nameTh: 'asc' } },
  'category-type': { model: 'categoryType', fields: { code: 'code', ...NAMES, allowMultiple: 'bool', requiresVerification: 'bool', sort: 'int', active: 'bool' }, order: { sort: 'asc' } },
  'customer-type': { model: 'customerType', fields: { code: 'code', name: 'str', active: 'bool' }, order: { code: 'asc' } },
  'customer-group': { model: 'customerGroup', fields: { code: 'code', name: 'str', active: 'bool' }, order: { code: 'asc' } },
  'dosage-form': { model: 'dosageForm', fields: { code: 'code', ...NAMES }, order: { code: 'asc' } },
  route: { model: 'route', fields: { code: 'code', ...NAMES }, order: { code: 'asc' } },
  'drug-class': { model: 'drugClass', fields: { code: 'code', ...NAMES }, order: { code: 'asc' } },
  'legal-class': { model: 'legalClass', fields: { code: 'code', nameTh: 'str' }, order: { code: 'asc' } },
  'active-ingredient': { model: 'activeIngredient', fields: { genericName: 'str', nameTh: 'optstr', atcCode: 'optstr' }, order: { genericName: 'asc' }, key: 'genericName' },
};

export function parseFields(kind: Kind, b: any, partial: boolean): Record<string, unknown> {
  need(b && typeof b === 'object', 'ข้อมูลไม่ครบ');
  const out: Record<string, unknown> = {};
  for (const [f, t] of Object.entries(kind.fields)) {
    const v = b[f];
    if (v === undefined) {
      need(partial || !(t === 'code' || t === 'str'), `${f} ต้องกรอก`);
      continue;
    }
    if (t === 'code') {
      need(typeof v === 'string' && /^[A-Za-z0-9_.-]{1,30}$/.test(v.trim()), `${f} ใช้ได้เฉพาะ A-Z 0-9 _ . - ไม่เกิน 30 ตัว`);
      out[f] = v.trim().toUpperCase();
    } else if (t === 'str' || t === 'optstr') {
      if (t === 'optstr' && (v === null || v === '')) { out[f] = null; continue; }
      need(typeof v === 'string' && v.trim().length > 0 && v.length <= 250, `${f} ไม่ถูกต้อง`);
      out[f] = v.trim();
    } else if (t === 'bool') {
      need(typeof v === 'boolean', `${f} ต้องเป็น true/false`);
      out[f] = v;
    } else if (t === 'int') {
      need(Number.isInteger(v), `${f} ต้องเป็นจำนวนเต็ม`);
      out[f] = v;
    } else if (t === 'uuid?') {
      need(v === null || isUuid(v), `${f} ไม่ถูกต้อง`);
      out[f] = v;
    } else if (t.startsWith('enum:')) {
      need(t.slice(5).split(',').includes(v), `${f} ต้องเป็น ${t.slice(5)}`);
      out[f] = v;
    }
  }
  return out;
}

@Controller('ref')
export class ReferenceController {
  constructor(private prisma: PrismaService, private events: Events) {}

  private kind(name: string): Kind {
    return found(KINDS[name], `ประเภทข้อมูล ${name}`);
  }

  @Get()
  kinds() {
    return Object.entries(KINDS).map(([name, k]) => ({ name, fields: k.fields, readOnly: !!k.readOnly }));
  }

  @Get(':kind')
  list(@Param('kind') name: string, @Query('all') all?: string) {
    const k = this.kind(name);
    const where = 'active' in k.fields && all !== 'true' ? { active: true } : {};
    return (this.prisma as any)[k.model].findMany({ where, orderBy: k.order, ...(name === 'tax-code' ? { include: { rates: { orderBy: { effectiveFrom: 'desc' } } } } : {}) });
  }

  @Post(':kind')
  @Can('reference.manage')
  async create(@Param('kind') name: string, @Body() b: any, @CurrentActor() a: Actor) {
    const k = this.kind(name);
    need(!k.readOnly, 'ข้อมูลนี้แก้ไม่ได้');
    const data = parseFields(k, b, false);
    return this.prisma.$transaction(async (tx) => {
      const row = await (tx as any)[k.model].create({ data });
      await audit(tx, a.username, 'REF', `${name}:${row.id}`, 'เพิ่ม', data);
      await this.events.emit(tx, 'reference.upserted', row.id, 1, { kind: name, row });
      return row;
    });
  }

  @Patch(':kind/:id')
  @Can('reference.manage')
  async update(@Param('kind') name: string, @Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const k = this.kind(name);
    need(!k.readOnly && isUuid(id), 'ข้อมูลนี้แก้ไม่ได้');
    const data = parseFields(k, b, true);
    need(Object.keys(data).length > 0, 'ไม่มีอะไรเปลี่ยน');
    return this.prisma.$transaction(async (tx) => {
      const before = found(await (tx as any)[k.model].findUnique({ where: { id } }), 'ข้อมูล');
      const row = await (tx as any)[k.model].update({ where: { id }, data });
      await audit(tx, a.username, 'REF', `${name}:${id}`, 'แก้', { before, after: data });
      await this.events.emit(tx, 'reference.upserted', id, Date.now(), { kind: name, row });
      return row;
    });
  }
}
