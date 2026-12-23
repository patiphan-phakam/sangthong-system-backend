// ตั้งค่าหน้าร้าน: สาขา เครื่อง ค่าตั้ง เลขที่เอกสาร ช่องทางชำระ ช่วงกะ — ทุกการแก้ลง audit_log
import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { DOC_TOKENS, bangkokParts, checkPattern, formatDocNo, periodKey } from './rules';
import { SETTING_DEFS, checkSetting, effectiveSettings } from './settings';
import { found, isUuid } from './support';

const DOC_TYPES = { TAX_INVOICE_ABB: 'ใบกำกับภาษีอย่างย่อ / ใบเสร็จ', VOID_NOTE: 'ใบยกเลิกบิล / ใบลดหนี้ (รับคืน)', TAX_INVOICE_FULL: 'ใบกำกับภาษีเต็มรูป', DELIVERY_NOTE: 'ใบส่งสินค้า (ขายส่ง)' };
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const pick = (b: any, keys: string[]) => Object.fromEntries(keys.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));

@Controller()
export class SetupController {
  constructor(private prisma: PrismaService) {}

  // ทุกอย่างที่หน้าขาย/หน้าตั้งค่าต้องใช้ — terminalId ส่งมา = ค่าตั้งที่มีผลกับเครื่องนั้น
  @Get('setup')
  async setup(@Query('terminalId') terminalId?: string) {
    const [branches, terminals, methods, templates, series, settings] = await Promise.all([
      this.prisma.branch.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.terminal.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.paymentMethod.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
      this.prisma.shiftTemplate.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.docSeries.findMany({ orderBy: [{ docType: 'asc' }, { createdAt: 'desc' }] }),
      this.prisma.posSetting.findMany(),
    ]);
    const t = isUuid(terminalId) ? terminals.find((x) => x.id === terminalId) : null;
    const branchId = t?.branchId || branches[0]?.id;
    return {
      branches, terminals, paymentMethods: methods, shiftTemplates: templates, docSeries: series, settings,
      settingDefs: SETTING_DEFS, docTypes: DOC_TYPES, docTokens: DOC_TOKENS,
      effective: branchId ? await effectiveSettings(this.prisma as any, branchId, t?.id) : {},
    };
  }

  @Put('settings')
  @Can('pos.settings')
  async putSetting(@Body() b: any, @CurrentActor() a: Actor) {
    need(['branch', 'terminal'].includes(b?.scopeType) && isUuid(b?.scopeId), 'scopeType/scopeId ไม่ถูกต้อง');
    const key = String(b.key || '');
    return this.prisma.$transaction(async (tx) => {
      const where = { scopeType_scopeId_key: { scopeType: b.scopeType, scopeId: b.scopeId, key } };
      const old = await tx.posSetting.findUnique({ where });
      // เครื่อง: value = null → ลบค่าเฉพาะเครื่อง กลับไปใช้ค่าของสาขา
      if (b.value === null && b.scopeType === 'terminal') {
        if (old) await tx.posSetting.delete({ where });
      } else {
        const value = checkSetting(key, b.value) as any;
        await tx.posSetting.upsert({ where, create: { scopeType: b.scopeType, scopeId: b.scopeId, key, value, updatedBy: a.username }, update: { value, updatedBy: a.username } });
      }
      await audit(tx, a.username, 'SETTING', `${b.scopeType}:${key}`, 'แก้ค่าตั้ง', { key, label: SETTING_DEFS[key]?.label, from: old?.value ?? null, to: b.value }, [b.scopeType === 'branch' ? 'BRANCH' : 'TERMINAL', b.scopeId]);
      return { ok: true };
    });
  }

  @Patch('branches/:id')
  @Can('pos.settings')
  async patchBranch(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const data: any = pick(b, ['name', 'legalName', 'taxId', 'branchNo', 'address', 'phone', 'active']);
    if (data.taxId) need(/^\d{13}$/.test(data.taxId), 'เลขประจำตัวผู้เสียภาษี 13 หลัก');
    if (data.branchNo) need(/^\d{5}$/.test(data.branchNo), 'เลขสาขา 5 หลัก (00000 = สำนักงานใหญ่)');
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.branch.findUnique({ where: { id } }), 'สาขา');
      const row = await tx.branch.update({ where: { id }, data });
      await audit(tx, a.username, 'BRANCH', id, 'แก้ข้อมูลสาขา', { from: pick(old, Object.keys(data)), to: data });
      return row;
    });
  }

  @Post('terminals')
  @Can('pos.settings')
  async addTerminal(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.branchId), 'ต้องเลือกสาขา');
    const code = str(b.code, 'รหัสเครื่อง', 10).toUpperCase();
    need(/^[A-Z0-9]{1,10}$/.test(code), 'รหัสเครื่องใช้ A-Z 0-9');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.terminal.create({ data: { branchId: b.branchId, code, name: str(b.name, 'ชื่อเครื่อง', 100) } });
      await audit(tx, a.username, 'TERMINAL', row.id, 'เพิ่มเครื่องขาย', { code, name: row.name });
      return row;
    });
  }

  @Patch('terminals/:id')
  @Can('pos.settings')
  async patchTerminal(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const data: any = pick(b, ['name', 'active']);
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.terminal.findUnique({ where: { id } }), 'เครื่องขาย');
      const row = await tx.terminal.update({ where: { id }, data });
      await audit(tx, a.username, 'TERMINAL', id, 'แก้เครื่องขาย', { from: pick(old, Object.keys(data)), to: data });
      return row;
    });
  }

  // ---------- เลขที่เอกสาร ----------
  @Post('doc-series/preview')
  async preview(@Body() b: any) {
    const errors = checkPattern(b?.pattern, b?.scope || 'branch', b?.reset || 'month');
    const t = isUuid(b?.terminalId) ? await this.prisma.terminal.findUnique({ where: { id: b.terminalId }, include: { branch: true } }) : await this.prisma.terminal.findFirst({ include: { branch: true }, orderBy: { code: 'asc' } });
    const parts = bangkokParts(b?.at ? new Date(b.at) : new Date());
    const start = Number(b?.startAt) || 1;
    const examples = errors.length ? [] : [start, start + 1].map((seq) => formatDocNo(b.pattern, { seq, parts, branch: t?.branch.code || 'HQ', terminal: t?.code || 'P01' }));
    // ตัวอย่างหลังรีเซ็ต
    const next = { ...parts };
    if (b?.reset === 'year') next.y++;
    if (b?.reset === 'month') { next.m = parts.m === 12 ? 1 : parts.m + 1; if (parts.m === 12) next.y++; }
    if (b?.reset === 'day') next.d = parts.d + 1 > 28 ? 1 : parts.d + 1;
    const afterReset = errors.length || b?.reset === 'never' ? null : formatDocNo(b.pattern, { seq: start, parts: next, branch: t?.branch.code || 'HQ', terminal: t?.code || 'P01' });
    return { errors, examples, afterReset, period: periodKey(b?.reset || 'month', parts) };
  }

  // เปลี่ยนรูปแบบ = ปิดชุดเดิม + สร้างชุดใหม่ (เลขเก่าไม่เปลี่ยน; ตัวนับเริ่มใหม่ของชุดใหม่)
  @Post('doc-series')
  @Can('pos.settings')
  async addSeries(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.branchId), 'ต้องเลือกสาขา');
    need(Object.keys(DOC_TYPES).includes(b?.docType), 'ชนิดเอกสารไม่ถูกต้อง');
    need(['branch', 'terminal'].includes(b.scope) && ['never', 'year', 'month', 'day'].includes(b.reset), 'scope/reset ไม่ถูกต้อง');
    const pattern = String(b.pattern || '').trim();
    const errors = checkPattern(pattern, b.scope, b.reset);
    if (errors.length) throw new BadRequestException(errors.join(' · '));
    const startAt = b.startAt ? Number(b.startAt) : 1;
    need(Number.isInteger(startAt) && startAt >= 1 && startAt < 1e9, 'เลขเริ่มต้องเป็นจำนวนเต็ม 1 ขึ้นไป');
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.docSeries.findFirst({ where: { branchId: b.branchId, docType: b.docType, active: true } });
      if (old) await tx.docSeries.update({ where: { id: old.id }, data: { active: false } });
      const row = await tx.docSeries.create({ data: { branchId: b.branchId, docType: b.docType, pattern, scope: b.scope, reset: b.reset, startAt, createdBy: a.username } });
      // เลขที่ชนกับที่เคยออกไปแล้ว (เช่น เปลี่ยนกลับเป็นรูปแบบเดิม) — nextDocNo ข้ามให้เอง ไม่ออกซ้ำ
      await audit(tx, a.username, 'DOC_SERIES', row.id, 'ตั้งรูปแบบเลขที่เอกสาร', { docType: b.docType, from: old ? { pattern: old.pattern, scope: old.scope, reset: old.reset } : null, to: { pattern, scope: b.scope, reset: b.reset, startAt } }, ['BRANCH', b.branchId]);
      return row;
    });
  }

  // ---------- ช่องทางชำระ ----------
  @Post('payment-methods')
  @Can('pos.settings')
  async addMethod(@Body() b: any, @CurrentActor() a: Actor) {
    const code = str(b?.code, 'รหัส', 20).toUpperCase();
    need(/^[A-Z][A-Z0-9_]{1,19}$/.test(code), 'รหัสใช้ A-Z 0-9 _');
    need(['cash', 'transfer', 'qr', 'card', 'ewallet', 'other'].includes(b.kind), 'ประเภทไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.paymentMethod.create({ data: { code, name: str(b.name, 'ชื่อ', 100), kind: b.kind, needsRef: !!b.needsRef, sortOrder: Number(b.sortOrder) || 0 } });
      await audit(tx, a.username, 'PAYMENT_METHOD', code, 'เพิ่มช่องทางชำระ', { name: row.name, kind: row.kind });
      return row;
    });
  }

  @Patch('payment-methods/:id')
  @Can('pos.settings')
  async patchMethod(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const data: any = pick(b, ['name', 'needsRef', 'sortOrder', 'active']);
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.paymentMethod.findUnique({ where: { id } }), 'ช่องทางชำระ');
      const row = await tx.paymentMethod.update({ where: { id }, data });
      await audit(tx, a.username, 'PAYMENT_METHOD', old.code, 'แก้ช่องทางชำระ', { from: pick(old, Object.keys(data)), to: data });
      return row;
    });
  }

  // ---------- ช่วงกะ ----------
  @Post('shift-templates')
  @Can('pos.settings')
  async addTemplate(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.branchId), 'ต้องเลือกสาขา');
    need(HHMM.test(b.startTime) && HHMM.test(b.endTime), 'เวลาเป็นรูปแบบ HH:MM');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.shiftTemplate.create({ data: { branchId: b.branchId, name: str(b.name, 'ชื่อกะ', 50), startTime: b.startTime, endTime: b.endTime, sortOrder: Number(b.sortOrder) || 0 } });
      await audit(tx, a.username, 'SHIFT_TEMPLATE', row.id, 'เพิ่มช่วงกะ', { name: row.name, startTime: row.startTime, endTime: row.endTime });
      return row;
    });
  }

  @Patch('shift-templates/:id')
  @Can('pos.settings')
  async patchTemplate(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const data: any = pick(b, ['name', 'startTime', 'endTime', 'sortOrder', 'active']);
    if (data.startTime) need(HHMM.test(data.startTime), 'เวลาเป็นรูปแบบ HH:MM');
    if (data.endTime) need(HHMM.test(data.endTime), 'เวลาเป็นรูปแบบ HH:MM');
    if (data.name !== undefined) data.name = optStr(data.name, 50);
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.shiftTemplate.findUnique({ where: { id } }), 'ช่วงกะ');
      const row = await tx.shiftTemplate.update({ where: { id }, data });
      await audit(tx, a.username, 'SHIFT_TEMPLATE', id, 'แก้ช่วงกะ', { from: pick(old, Object.keys(data)), to: data });
      return row;
    });
  }

  @Get('audit')
  @Can('audit.view')
  async auditLog(@Query() q: any) {
    const where: any = {};
    for (const k of ['entity', 'entityRef', 'scope', 'scopeRef', 'actor']) if (q[k]) where[k] = String(q[k]);
    if (q.from || q.to) where.at = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) };
    const take = Math.min(Number(q.take) || 100, 500);
    const [total, rows] = await Promise.all([this.prisma.auditLog.count({ where }), this.prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, take, skip: Number(q.skip) || 0 })]);
    return { total, rows: rows.map((r) => ({ ...r, id: String(r.id) })) };
  }
}
