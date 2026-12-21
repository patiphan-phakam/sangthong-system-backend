// ฝั่งร้าน (token ของ core): บัญชีผู้แทน, ผูกเซลล์ของจัดซื้อ, ลิงก์ตั้งรหัสผ่าน, ประกาศ, ประวัติ
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { date, need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { Purchasing } from './purchasing';
import { newToken, sha256 } from './rep-auth';

const INVITE_HOURS = 24;
const UUID = /^[0-9a-f-]{36}$/;

const pub = (a: any) => ({
  id: a.id, username: a.username, displayName: a.displayName, nickname: a.nickname, phone: a.phone, lineId: a.lineId, email: a.email, territory: a.territory, note: a.note,
  status: a.status, hasPassword: !!a.passwordHash, locked: !!(a.lockedUntil && a.lockedUntil > new Date()), lastLoginAt: a.lastLoginAt, disabledReason: a.disabledReason,
  createdBy: a.createdBy, createdAt: a.createdAt,
  reps: (a.reps || []).map((r: any) => ({ repId: r.purchasingRepId, repName: r.repName, supplierId: r.supplierId, supplierName: r.supplierName, departmentId: r.departmentId, departmentName: r.departmentName })),
});

@Controller()
export class StaffController {
  constructor(private prisma: PrismaService, private pu: Purchasing) {}

  @Can('partner.view')
  @Get('accounts')
  async accounts(@Query('q') q?: string, @Query('status') status?: string, @Query('supplierId') supplierId?: string) {
    const s = (q || '').trim().slice(0, 60);
    const rows = await this.prisma.repAccount.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(supplierId ? { reps: { some: { supplierId } } } : {}),
        ...(s ? { OR: [{ username: { contains: s, mode: 'insensitive' } }, { displayName: { contains: s, mode: 'insensitive' } }, { phone: { contains: s } }, { reps: { some: { supplierName: { contains: s, mode: 'insensitive' } } } }] } : {}),
      },
      orderBy: { displayName: 'asc' },
      take: 500,
      include: { reps: true },
    });
    return rows.map(pub);
  }

  @Can('partner.view')
  @Get('accounts/:id')
  async account(@Param('id') id: string) {
    const a = await this.prisma.repAccount.findUnique({ where: { id }, include: { reps: true, invites: { orderBy: { createdAt: 'desc' }, take: 10 } } });
    if (!a) throw new NotFoundException('ไม่พบบัญชีผู้แทน');
    const history = await this.prisma.auditLog.findMany({ where: { OR: [{ entity: 'REP_ACCOUNT', entityRef: id }, { entity: 'REP_ACTION', entityRef: { in: a.reps.map((r) => r.purchasingRepId) } }] }, orderBy: { id: 'desc' }, take: 100 });
    return { ...pub(a), invites: a.invites.map((i) => ({ id: i.id, expiresAt: i.expiresAt, usedAt: i.usedAt, revokedAt: i.revokedAt, createdBy: i.createdBy, createdAt: i.createdAt })), history };
  }

  @Can('partner.account.manage')
  @Post('accounts')
  async create(@Body() b: any, @CurrentActor() a: Actor) {
    const username = str(b.username, 'ชื่อผู้ใช้', 60).toLowerCase();
    need(/^[a-z0-9._-]{3,60}$/.test(username), 'ชื่อผู้ใช้ใช้ได้ a-z 0-9 . _ - อย่างน้อย 3 ตัว');
    const repIds = this.repIds(b.repIds);
    const reps = await this.resolve(repIds);
    const acc = await this.prisma.$transaction(async (tx) => {
      need(!(await tx.repAccount.findUnique({ where: { username } })), 'ชื่อผู้ใช้นี้มีแล้ว');
      const x = await tx.repAccount.create({ data: { username, ...this.profile(b, true), createdBy: a.username } });
      await this.link(tx, x.id, reps, a.username);
      await audit(tx, a.username, 'REP_ACCOUNT', x.id, 'สร้างบัญชีผู้แทน', { username, reps: reps.map((r) => `${r.supplierName}/${r.department}/${r.name}`) });
      return x;
    });
    return this.account(acc.id);
  }

  @Can('partner.account.manage')
  @Patch('accounts/:id')
  async update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const before = await this.prisma.repAccount.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('ไม่พบบัญชีผู้แทน');
    const data = this.profile(b, false);
    await this.prisma.$transaction(async (tx) => {
      await tx.repAccount.update({ where: { id }, data });
      await audit(tx, a.username, 'REP_ACCOUNT', id, 'แก้ข้อมูลผู้แทน', { changes: Object.keys(data).map((k) => ({ field: k, from: (before as any)[k], to: data[k] })) });
    });
    return this.account(id);
  }

  // ผูกเซลล์ (หลายบริษัท/หลายแผนกได้) — ชุดใหม่ทั้งชุด · 1 เซลล์อยู่ได้บัญชีเดียว
  @Can('partner.account.manage')
  @Post('accounts/:id/reps')
  async setReps(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const acc = await this.prisma.repAccount.findUnique({ where: { id }, include: { reps: true } });
    if (!acc) throw new NotFoundException('ไม่พบบัญชีผู้แทน');
    const reps = await this.resolve(this.repIds(b.repIds));
    await this.prisma.$transaction(async (tx) => {
      await tx.repAccountRep.deleteMany({ where: { accountId: id } });
      await this.link(tx, id, reps, a.username);
      await audit(tx, a.username, 'REP_ACCOUNT', id, 'เปลี่ยนเซลล์ที่ผูกกับบัญชีผู้แทน', { before: acc.reps.map((r) => r.purchasingRepId), after: reps.map((r) => r.id) });
    });
    acc.reps.forEach((r) => this.pu.drop(r.purchasingRepId));
    return this.account(id);
  }

  // ลิงก์ตั้งรหัสผ่าน 24 ชม. — token ส่งกลับครั้งเดียว ลิงก์เก่าที่ยังไม่ใช้ถูกยกเลิก
  @Can('partner.account.manage')
  @Post('accounts/:id/invite')
  async invite(@Param('id') id: string, @CurrentActor() a: Actor) {
    const acc = await this.prisma.repAccount.findUnique({ where: { id } });
    if (!acc) throw new NotFoundException('ไม่พบบัญชีผู้แทน');
    need(acc.status !== 'disabled', 'บัญชีปิดใช้งานอยู่ — เปิดก่อนออกลิงก์');
    const token = newToken();
    const inv = await this.prisma.$transaction(async (tx) => {
      await tx.repInvite.updateMany({ where: { accountId: id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      const i = await tx.repInvite.create({ data: { accountId: id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_HOURS * 3600_000), createdBy: a.username } });
      await audit(tx, a.username, 'REP_ACCOUNT', id, acc.passwordHash ? 'ออกลิงก์ตั้งรหัสผ่านใหม่ (ลืมรหัส)' : 'ออกลิงก์ตั้งรหัสผ่าน', { expiresAt: i.expiresAt });
      return i;
    });
    return { path: `/partner/set-password#${token}`, expiresAt: inv.expiresAt, username: acc.username };
  }

  @Can('partner.account.manage')
  @Post('accounts/:id/status')
  async status(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const acc = await this.prisma.repAccount.findUnique({ where: { id }, include: { reps: true } });
    if (!acc) throw new NotFoundException('ไม่พบบัญชีผู้แทน');
    const disable = b.disabled === true;
    const reason = optStr(b.reason, 500);
    if (disable) need(reason, 'ใส่เหตุผลที่ปิดบัญชี');
    const next = disable ? 'disabled' : acc.passwordHash ? 'active' : 'invited';
    await this.prisma.$transaction(async (tx) => {
      await tx.repAccount.update({ where: { id }, data: { status: next, disabledReason: disable ? reason : null, sessionVersion: { increment: 1 }, lockedUntil: null, failedCount: 0 } });
      if (disable) await tx.repInvite.updateMany({ where: { accountId: id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit(tx, a.username, 'REP_ACCOUNT', id, disable ? 'ปิดบัญชีผู้แทน' : 'เปิดบัญชีผู้แทน', { reason });
    });
    acc.reps.forEach((r) => this.pu.drop(r.purchasingRepId));
    return this.account(id);
  }

  @Can('partner.account.manage')
  @Post('accounts/:id/logout-all')
  async logoutAll(@Param('id') id: string, @CurrentActor() a: Actor) {
    await this.prisma.$transaction(async (tx) => {
      await tx.repAccount.update({ where: { id }, data: { sessionVersion: { increment: 1 }, lockedUntil: null, failedCount: 0 } });
      await audit(tx, a.username, 'REP_ACCOUNT', id, 'ให้ผู้แทนออกจากระบบทุกเครื่อง / ปลดล็อก');
    });
    return { ok: true };
  }

  // ---------- ประกาศ ----------
  @Can('partner.view')
  @Get('announcements')
  async announcements() {
    const rows = await this.prisma.announcement.findMany({ orderBy: [{ active: 'desc' }, { pinned: 'desc' }, { startsAt: 'desc' }], take: 300, include: { _count: { select: { reads: true } } } });
    return rows.map((r) => ({ ...r, readCount: r._count.reads, _count: undefined }));
  }

  @Can('partner.announcement.manage')
  @Post('announcements')
  async createAnn(@Body() b: any, @CurrentActor() a: Actor) {
    const data = this.ann(b);
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.announcement.create({ data: { title: data.title, body: data.body, supplierIds: data.supplierIds ?? [], pinned: data.pinned ?? false, startsAt: data.startsAt ?? new Date(), endsAt: data.endsAt ?? null, createdBy: a.username } });
      await audit(tx, a.username, 'ANNOUNCEMENT', x.id, 'เขียนประกาศถึงผู้แทน', { title: x.title, supplierIds: x.supplierIds });
      return x;
    });
  }

  @Can('partner.announcement.manage')
  @Patch('announcements/:id')
  async updateAnn(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const before = await this.prisma.announcement.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('ไม่พบประกาศ');
    const data: any = this.ann(b, true);
    if (b.active !== undefined) data.active = !!b.active;
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.announcement.update({ where: { id }, data: { ...data, updatedBy: a.username } });
      await audit(tx, a.username, 'ANNOUNCEMENT', id, data.active === false ? 'ปิดประกาศ' : 'แก้ประกาศ', { fields: Object.keys(data) });
      return x;
    });
  }

  @Can('partner.view')
  @Get('announcements/:id/reads')
  async reads(@Param('id') id: string) {
    const rows = await this.prisma.announcementRead.findMany({ where: { announcementId: id }, orderBy: { readAt: 'desc' } });
    const accs = await this.prisma.repAccount.findMany({ where: { id: { in: rows.map((r) => r.accountId) } }, select: { id: true, displayName: true, username: true } });
    return rows.map((r) => ({ readAt: r.readAt, account: accs.find((x) => x.id === r.accountId) || null }));
  }

  // ---------- ช่วย ----------
  private repIds(v: unknown): string[] {
    const ids = Array.isArray(v) ? [...new Set(v.map(String))] : [];
    need(ids.length > 0, 'เลือกเซลล์ของบริษัทอย่างน้อย 1 คน');
    need(ids.length <= 30 && ids.every((x) => UUID.test(x)), 'รายการเซลล์ไม่ถูกต้อง');
    return ids;
  }

  private async resolve(ids: string[]) {
    const reps = await this.pu.internal<any[]>('reps/resolve', { ids });
    const missing = ids.filter((x) => !reps.some((r) => r.id === x));
    if (missing.length) throw new BadRequestException('ไม่พบเซลล์บางคนในระบบจัดซื้อ');
    const off = reps.filter((r) => !r.active);
    if (off.length) throw new BadRequestException(`เซลล์ปิดใช้งาน: ${off.map((r) => r.name).join(', ')}`);
    return reps;
  }

  private async link(tx: any, accountId: string, reps: any[], by: string) {
    for (const r of reps) {
      const other = await tx.repAccountRep.findUnique({ where: { purchasingRepId: r.id } });
      if (other && other.accountId !== accountId) throw new BadRequestException(`เซลล์ ${r.name} (${r.supplierName}) ผูกกับบัญชีอื่นอยู่แล้ว`);
      await tx.repAccountRep.create({ data: { accountId, purchasingRepId: r.id, supplierId: r.supplierId, supplierName: r.supplierName, departmentId: r.departmentId, departmentName: r.department, repName: r.name, addedBy: by } });
    }
  }

  private profile(b: any, create: boolean): any {
    const d: any = {};
    if (create || b.displayName !== undefined) d.displayName = str(b.displayName, 'ชื่อผู้แทน', 120);
    for (const [k, max] of [['nickname', 60], ['phone', 30], ['lineId', 80], ['email', 120], ['territory', 200], ['note', 1000]] as const) if (b[k] !== undefined) d[k] = optStr(b[k], max);
    return d;
  }

  private ann(b: any, partial = false): any {
    const d: any = {};
    if (!partial || b.title !== undefined) d.title = str(b.title, 'หัวข้อ', 200);
    if (!partial || b.body !== undefined) d.body = str(b.body, 'ข้อความ', 5000);
    if (b.supplierIds !== undefined) {
      need(Array.isArray(b.supplierIds) && b.supplierIds.length <= 100 && b.supplierIds.every((x: any) => UUID.test(String(x))), 'บริษัทไม่ถูกต้อง');
      d.supplierIds = b.supplierIds.map(String);
    }
    if (b.pinned !== undefined) d.pinned = !!b.pinned;
    if (b.startsAt !== undefined) d.startsAt = b.startsAt ? date(b.startsAt, 'วันเริ่ม') : new Date();
    if (b.endsAt !== undefined) d.endsAt = b.endsAt ? date(b.endsAt, 'วันสิ้นสุด') : null;
    if (d.startsAt && d.endsAt) need(d.endsAt > d.startsAt, 'วันสิ้นสุดต้องหลังวันเริ่ม');
    return d;
  }
}
