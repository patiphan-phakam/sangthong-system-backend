// สมาชิกหน้าร้าน: สมัคร (ชื่อ+เบอร์ → master-data), แต้ม (ยอด/สมุด/ปรับมือ), โปรแกรม+กฎแต้ม, ข้อมูลสุขภาพ (แพ้ยา/โรคประจำตัว)
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { checkConsentInput, checkConsentText, CONSENT_KEY, consentOf } from './consent';
import { availableBalance, checkHealth, checkProgram, checkRule, earnLot, consumeLots, expireDue, lockCustomer } from './loyalty';
import { r2 } from './rules';
import { MasterClient, found, isUuid } from './support';

const PROGRAM_INCLUDE = { rules: { orderBy: [{ sortOrder: 'asc' as const }, { name: 'asc' as const }] } };

@Controller()
export class MembersController {
  constructor(private prisma: PrismaService, private master: MasterClient) {}

  private async program() {
    return found(await this.prisma.loyaltyProgram.findFirst({ where: { active: true }, include: PROGRAM_INCLUDE }) ?? (await this.prisma.loyaltyProgram.findFirst({ include: PROGRAM_INCLUDE, orderBy: { updatedAt: 'desc' } })), 'โปรแกรมแต้ม');
  }

  // ---------- สมัครสมาชิก ----------
  @Post('members')
  @Can('pos.sell')
  async signup(@Body() b: any, @CurrentActor() a: Actor) {
    const name = str(b?.name, 'ชื่อ', 250);
    let phone = String(b?.phone ?? '').replace(/\D/g, '');
    if (phone.startsWith('66') && phone.length === 11) phone = '0' + phone.slice(2);
    need(/^0\d{8,9}$/.test(phone), 'เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0');
    // ข้อมูลเพิ่ม (ไม่บังคับ) ส่งต่อให้ master-data ตรวจ: ประเภท, เลขภาษี/สาขา, ผู้ติดต่อ, อีเมล, LINE, ที่อยู่, หมายเหตุ
    const extra: Record<string, unknown> = {};
    for (const k of ['kind', 'taxId', 'branchNo', 'contactName', 'email', 'lineId', 'note']) if (b?.[k] !== undefined && b[k] !== null && String(b[k]).trim() !== '') extra[k] = String(b[k]).trim();
    if (b?.address && typeof b.address === 'object') extra.address = b.address;
    const r = await this.master.createMember({ name, phone, by: a.username, ...extra });
    await this.prisma.$transaction((tx) => audit(tx, a.username, 'MEMBER', r.customer.id, r.created ? `เพิ่มลูกค้า ${r.customer.code}` : `เพิ่มซ้ำ (เบอร์/เลขภาษีมีอยู่แล้ว ${r.customer.code})`, { name, phone: r.customer.phone, fields: Object.keys(extra) }));
    return r;
  }

  // ---------- แต้ม ----------
  @Get('members/:id/points')
  @Can('pos.sell')
  async points(@Param('id') id: string, @Query('limit') limit?: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const now = new Date();
    const [balance, ledger, lots] = await Promise.all([
      availableBalance(this.prisma as any, id, now),
      this.prisma.loyaltyLedger.findMany({ where: { customerId: id }, orderBy: { at: 'desc' }, take: Math.min(Number(limit) || 50, 500) }),
      this.prisma.loyaltyLot.findMany({ where: { customerId: id, remaining: { gt: 0 }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, orderBy: { expiresAt: 'asc' } }),
    ]);
    const next = lots.find((l) => l.expiresAt);
    return { balance, nextExpiry: next ? { at: next.expiresAt, points: Number(next.remaining) } : null, ledger };
  }

  // ปรับแต้มมือ: + = เพิ่มเป็นก้อนใหม่, − = ตัดก้อนใกล้หมดอายุก่อน (ไม่ให้ติดลบ)
  @Post('members/:id/points/adjust')
  @Can('loyalty.adjust')
  async adjust(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const pts = r2(Number(b?.points));
    need(pts && Math.abs(pts) < 1e7, 'จำนวนแต้มไม่ถูกต้อง');
    const reason = str(b?.reason, 'เหตุผล', 300);
    const prog = await this.program();
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, id);
      await expireDue(tx, id, now, a.username);
      if (pts > 0) await earnLot(tx, { customerId: id, points: pts, program: prog, at: now, kind: 'adjust', reason, by: a.username });
      else {
        const bal = await availableBalance(tx, id, now);
        need(bal + 1e-9 >= -pts, `แต้มไม่พอ (มี ${bal})`);
        const uses = await consumeLots(tx, id, -pts);
        await tx.loyaltyLedger.create({ data: { customerId: id, kind: 'adjust', points: pts, uses, reason, by: a.username } });
      }
      await audit(tx, a.username, 'LOYALTY', id, 'ปรับแต้ม', { points: pts, reason });
    });
    return this.points(id);
  }

  // ---------- โปรแกรม/กฎแต้ม ----------
  @Get('loyalty/program')
  async getProgram() {
    return this.program();
  }

  @Put('loyalty/program')
  @Can('pos.settings')
  async putProgram(@Body() b: any, @CurrentActor() a: Actor) {
    const c = checkProgram(b || {});
    need(!c.error, c.error!);
    const p = await this.program();
    if ((c.data.expiryMode ?? p.expiryMode) === 'months') need(Number(c.data.expiryMonths ?? p.expiryMonths) > 0, 'หมดอายุแบบนับเดือน ต้องระบุจำนวนเดือน');
    await this.prisma.$transaction(async (tx) => {
      await tx.loyaltyProgram.update({ where: { id: p.id }, data: { ...c.data, updatedBy: a.username } });
      await audit(tx, a.username, 'LOYALTY', p.id, 'แก้โปรแกรมแต้ม', c.data);
    });
    return this.program();
  }

  @Post('loyalty/rules')
  @Can('pos.settings')
  async addRule(@Body() b: any, @CurrentActor() a: Actor) {
    const c = checkRule(b || {}, false);
    need(!c.error, c.error!);
    const p = await this.program();
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.loyaltyRule.create({ data: { ...c.data, programId: p.id, updatedBy: a.username } });
      await audit(tx, a.username, 'LOYALTY_RULE', r.id, `เพิ่มกฎแต้ม: ${r.name}`, c.data);
    });
    return this.program();
  }

  @Put('loyalty/rules/:rid')
  @Can('pos.settings')
  async editRule(@Param('rid') rid: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(rid), 'id ไม่ถูกต้อง');
    const old = found(await this.prisma.loyaltyRule.findUnique({ where: { id: rid } }), 'กฎแต้ม');
    const c = checkRule({ target: old.target, ...(b || {}) }, true);
    need(!c.error, c.error!);
    await this.prisma.$transaction(async (tx) => {
      await tx.loyaltyRule.update({ where: { id: rid }, data: { ...c.data, updatedBy: a.username } });
      await audit(tx, a.username, 'LOYALTY_RULE', rid, `แก้กฎแต้ม: ${old.name}`, { from: { op: old.op, value: Number(old.value), cond: old.cond, active: old.active }, to: c.data });
    });
    return this.program();
  }

  @Delete('loyalty/rules/:rid')
  @Can('pos.settings')
  async delRule(@Param('rid') rid: string, @CurrentActor() a: Actor) {
    need(isUuid(rid), 'id ไม่ถูกต้อง');
    const old = found(await this.prisma.loyaltyRule.findUnique({ where: { id: rid } }), 'กฎแต้ม');
    await this.prisma.$transaction(async (tx) => {
      await tx.loyaltyRule.delete({ where: { id: rid } });
      await audit(tx, a.username, 'LOYALTY_RULE', rid, `ลบกฎแต้ม: ${old.name}`, { op: old.op, value: Number(old.value), cond: old.cond, target: old.target });
    });
    return this.program();
  }

  // ---------- ข้อมูลสุขภาพ (ทุกครั้งที่เปิดดูลง log) — บันทึกได้เมื่อลูกค้ายินยอมแล้วเท่านั้น ----------
  private async consentText() {
    return consentOf(await this.prisma.appSetting.findUnique({ where: { key: CONSENT_KEY } }));
  }

  @Get('health-consent')
  consentGet() {
    return this.consentText();
  }

  // แก้ข้อความ = ฉบับใหม่ (ความยินยอมเดิมยังใช้ได้ แต่หน้าจอแสดงว่าให้ไว้กับฉบับเก่า)
  @Put('health-consent')
  @Can('pos.settings')
  async consentPut(@Body() b: any, @CurrentActor() a: Actor) {
    const c = checkConsentText(b?.text);
    need(!c.error, c.error!);
    const cur = await this.consentText();
    if (cur.text === c.value) return cur;
    const value = { version: cur.version + 1, text: c.value };
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: CONSENT_KEY }, create: { key: CONSENT_KEY, value, updatedBy: a.username }, update: { value, updatedBy: a.username } });
      await audit(tx, a.username, 'SETTING', CONSENT_KEY, 'แก้ข้อความขอความยินยอมข้อมูลสุขภาพ', { version: value.version, text: value.text });
    });
    return this.consentText();
  }

  @Get('members/:id/health')
  @Can('health.view')
  async health(@Param('id') id: string, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    await this.prisma.$transaction((tx) => audit(tx, a.username, 'HEALTH', id, 'เปิดดูข้อมูลสุขภาพ', {}));
    return this.view(id);
  }

  private async view(id: string) {
    const h = await this.prisma.customerHealth.findUnique({ where: { customerId: id } });
    const cur = await this.consentText();
    return { ...(h ?? { customerId: id, allergies: [], conditions: [], note: null, consentAt: null, updatedAt: null, updatedBy: null }), consentCurrentVersion: cur.version };
  }

  // บันทึกความยินยอม (อ่านข้อความฉบับปัจจุบันให้ลูกค้าฟัง/ให้ลงนามแล้ว)
  private async giveConsent(tx: Tx, id: string, input: any, by: string) {
    const cur = await this.consentText();
    const c = checkConsentInput(input, cur.version);
    need(!c.error, c.error!);
    const data = { consentAt: new Date(), consentBy: by, consentVersion: cur.version, consentMethod: c.method, withdrawnAt: null, withdrawnBy: null };
    await tx.customerHealth.upsert({ where: { customerId: id }, create: { customerId: id, ...data, updatedBy: by }, update: data });
    await audit(tx, by, 'HEALTH', id, 'ลูกค้าให้ความยินยอมเก็บข้อมูลสุขภาพ', { version: cur.version, method: c.method });
  }

  @Post('members/:id/health/consent')
  @Can('health.manage')
  async consent(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    await this.prisma.$transaction((tx) => this.giveConsent(tx, id, b, a.username));
    return this.view(id);
  }

  // ถอนความยินยอม → ลบข้อมูลสุขภาพทันที (ประวัติการถอนอยู่ใน log — ไม่เก็บตัวข้อมูล)
  @Post('members/:id/health/withdraw')
  @Can('health.manage')
  async withdraw(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const reason = optStr(b?.reason, 300);
    await this.prisma.$transaction(async (tx) => {
      const old = await tx.customerHealth.findUnique({ where: { customerId: id } });
      need(old?.consentAt, 'ลูกค้ายังไม่ได้ให้ความยินยอม');
      await tx.customerHealth.update({
        where: { customerId: id },
        data: { allergies: [], conditions: [], note: null, consentAt: null, consentBy: null, consentVersion: null, consentMethod: null, withdrawnAt: new Date(), withdrawnBy: a.username, updatedBy: a.username },
      });
      await audit(tx, a.username, 'HEALTH', id, 'ลูกค้าถอนความยินยอม — ลบข้อมูลสุขภาพ', {
        reason, erased: { allergies: ((old!.allergies as any[]) || []).length, conditions: ((old!.conditions as any[]) || []).length, note: !!old!.note },
      });
    });
    return this.view(id);
  }

  // แก้ข้อมูล: ต้องยินยอมแล้ว หรือส่ง consent: {method, version} มาพร้อมกัน (ขอความยินยอม + บันทึกในครั้งเดียว)
  @Put('members/:id/health')
  @Can('health.manage')
  async putHealth(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const c = checkHealth(b);
    need(!c.error, c.error!);
    await this.prisma.$transaction(async (tx) => {
      if (b?.consent) await this.giveConsent(tx, id, b.consent, a.username);
      const old = await tx.customerHealth.findUnique({ where: { customerId: id } });
      need(old?.consentAt, 'ต้องได้รับความยินยอมจากลูกค้าก่อนบันทึกข้อมูลสุขภาพ');
      await tx.customerHealth.update({ where: { customerId: id }, data: { ...c.data, updatedBy: a.username } });
      // ไม่ใส่ชื่อยา/โรคใน log (ข้อมูลอ่อนไหว) — ใส่แค่จำนวน
      await audit(tx, a.username, 'HEALTH', id, 'แก้ข้อมูลสุขภาพ', {
        allergies: { from: ((old!.allergies as any[]) || []).length, to: (c.data.allergies ?? old!.allergies ?? []).length },
        conditions: { from: ((old!.conditions as any[]) || []).length, to: (c.data.conditions ?? old!.conditions ?? []).length },
      });
    });
    return this.view(id);
  }
}
