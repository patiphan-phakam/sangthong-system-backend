// ฝั่งผู้แทน (/api/partner/rep/*) — ล็อกอินด้วยบัญชีผู้แทน (cookie) ไม่ใช่ token ของ core
// งาน PO / ดีล / ของคืน / ข้อเสนอ เรียก purchasing ผ่านลิงก์ session ของเซลล์แต่ละคนที่บัญชีผูกไว้ (purchasing.ts)
import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Public } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { Purchasing } from './purchasing';
import {
  CurrentRep, LOCK_MINUTES, MAX_FAILS, RepActor, RepGuard, checkPassword, hashPassword, passwordProblem, setRepCookie, sha256, signRepToken,
} from './rep-auth';
import { activeAnnouncements } from './announcements';
import { repApptSummary } from './appointments';
import { repProposalSummary } from './proposals';

// path ที่ผู้แทนเรียกต่อไป purchasing ได้ (ส่วนหลัง token) — นอกนี้ = 404
const ROUTES: { kind: string; method: string; re: RegExp }[] = [
  { kind: 'rep', method: 'GET', re: /^$/ },
  { kind: 'rep', method: 'POST', re: /^\/pos\/[0-9a-f-]{36}\/(rounds|messages|shipments)$/ },
  { kind: 'rep', method: 'GET', re: /^\/files\/[0-9a-f-]{36}$/ },
  { kind: 'rep-deals', method: 'GET', re: /^$/ },
  { kind: 'rep-deals', method: 'POST', re: /^\/submissions$/ },
  { kind: 'rep-returns', method: 'GET', re: /^$/ },
  { kind: 'rep-returns', method: 'POST', re: /^\/ack$/ },
  { kind: 'rep-returns', method: 'GET', re: /^\/photos\/[0-9a-f-]{36}$/ },
  { kind: 'rep-proposals', method: 'GET', re: /^$/ },
  { kind: 'rep-proposals', method: 'POST', re: /^$/ },
  { kind: 'rep-files', method: 'POST', re: /^$/ },
];

const ago = (iso: any, days: number) => iso && new Date(iso).getTime() > Date.now() - days * 864e5;

@Controller('rep')
export class RepController {
  constructor(private prisma: PrismaService, private config: ServiceConfig, private pu: Purchasing) {}

  // ---------- ตัวตน ----------
  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const username = String(b?.username || '').trim().toLowerCase().slice(0, 60);
    const password = String(b?.password || '');
    const bad = () => new UnauthorizedException('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    const acc = await this.prisma.repAccount.findUnique({ where: { username } });
    if (!acc || !acc.passwordHash) throw bad();
    if (acc.lockedUntil && acc.lockedUntil > new Date()) throw new ForbiddenException(`ใส่รหัสผิดหลายครั้ง ลองใหม่หลัง ${acc.lockedUntil.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })} น.`);
    if (!checkPassword(password, acc.passwordHash)) {
      const fails = acc.failedCount + 1;
      const lock = fails >= MAX_FAILS;
      await this.prisma.$transaction(async (tx) => {
        await tx.repAccount.update({ where: { id: acc.id }, data: { failedCount: lock ? 0 : fails, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : acc.lockedUntil } });
        if (lock) await audit(tx, `rep:${acc.username}`, 'REP_ACCOUNT', acc.id, `ล็อกบัญชี ${LOCK_MINUTES} นาที (รหัสผิด ${MAX_FAILS} ครั้ง)`);
      });
      throw bad();
    }
    if (acc.status !== 'active') throw new ForbiddenException('บัญชีนี้ปิดใช้งาน — ติดต่อร้าน');
    await this.prisma.$transaction(async (tx) => {
      await tx.repAccount.update({ where: { id: acc.id }, data: { failedCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
      await audit(tx, `rep:${acc.username}`, 'REP_ACCOUNT', acc.id, 'ผู้แทนเข้าสู่ระบบ');
    });
    setRepCookie(res, this.config, signRepToken(this.config.repJwtSecret, acc.id, acc.sessionVersion));
    return { ok: true };
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: any) {
    setRepCookie(res, this.config, null);
    return { ok: true };
  }

  // ลิงก์ตั้งรหัสผ่าน (ร้านส่งให้ อายุ 24 ชม. ใช้ครั้งเดียว) — ดูก่อนว่าใช้ได้ไหม
  @Public()
  @Post('invite/check')
  @HttpCode(200)
  async inviteCheck(@Body() b: any) {
    const inv = await this.invite(b?.token);
    return { username: inv.account.username, displayName: inv.account.displayName, expiresAt: inv.expiresAt };
  }

  @Public()
  @Post('invite/accept')
  @HttpCode(200)
  async inviteAccept(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const inv = await this.invite(b?.token);
    const problem = passwordProblem(b?.password, inv.account.username);
    need(!problem, problem as string);
    const acc = await this.prisma.$transaction(async (tx) => {
      const used = await tx.repInvite.updateMany({ where: { id: inv.id, usedAt: null }, data: { usedAt: new Date() } });
      need(used.count === 1, 'ลิงก์นี้ถูกใช้ไปแล้ว');
      const a = await tx.repAccount.update({
        where: { id: inv.accountId },
        data: { passwordHash: hashPassword(b.password), passwordSetAt: new Date(), status: inv.account.status === 'invited' ? 'active' : inv.account.status, failedCount: 0, lockedUntil: null, sessionVersion: { increment: 1 }, lastLoginAt: new Date() },
      });
      await audit(tx, `rep:${a.username}`, 'REP_ACCOUNT', a.id, 'ผู้แทนตั้งรหัสผ่านจากลิงก์');
      return a;
    });
    need(acc.status === 'active', 'บัญชีนี้ปิดใช้งาน — ติดต่อร้าน');
    setRepCookie(res, this.config, signRepToken(this.config.repJwtSecret, acc.id, acc.sessionVersion));
    return { ok: true };
  }

  private async invite(token: unknown) {
    const t = String(token || '');
    const inv = t ? await this.prisma.repInvite.findUnique({ where: { tokenHash: sha256(t) }, include: { account: true } }) : null;
    if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt < new Date() || inv.account.status === 'disabled') throw new ForbiddenException('ลิงก์ตั้งรหัสผ่านใช้ไม่ได้แล้ว — ขอลิงก์ใหม่จากร้าน');
    return inv;
  }

  @Public()
  @UseGuards(RepGuard)
  @Get('me')
  async me(@CurrentRep() r: RepActor) {
    const acc = await this.prisma.repAccount.findUnique({ where: { id: r.accountId }, include: { reps: { orderBy: [{ supplierName: 'asc' }, { departmentName: 'asc' }] } } });
    return {
      username: acc.username, displayName: acc.displayName, nickname: acc.nickname, phone: acc.phone, lineId: acc.lineId, email: acc.email, territory: acc.territory,
      reps: acc.reps.map((x) => ({ repId: x.purchasingRepId, repName: x.repName, supplierId: x.supplierId, supplierName: x.supplierName, departmentId: x.departmentId, departmentName: x.departmentName })),
    };
  }

  // ผู้แทนแก้ข้อมูลติดต่อตัวเองได้ (ชื่อผู้ใช้/การผูกบริษัท ร้านเป็นคนแก้)
  @Public()
  @UseGuards(RepGuard)
  @Post('me')
  @HttpCode(200)
  async updateMe(@CurrentRep() r: RepActor, @Body() b: any) {
    const data: any = {};
    if (b.nickname !== undefined) data.nickname = optStr(b.nickname, 60);
    if (b.phone !== undefined) data.phone = optStr(b.phone, 30);
    if (b.lineId !== undefined) data.lineId = optStr(b.lineId, 80);
    if (b.email !== undefined) data.email = optStr(b.email, 120);
    if (b.territory !== undefined) data.territory = optStr(b.territory, 200);
    return this.prisma.$transaction(async (tx) => {
      await tx.repAccount.update({ where: { id: r.accountId }, data });
      await audit(tx, `rep:${r.username}`, 'REP_ACCOUNT', r.accountId, 'ผู้แทนแก้ข้อมูลติดต่อ', data);
      return { ok: true };
    });
  }

  @Public()
  @UseGuards(RepGuard)
  @Post('password')
  @HttpCode(200)
  async password(@CurrentRep() r: RepActor, @Body() b: any, @Res({ passthrough: true }) res: any) {
    const acc = await this.prisma.repAccount.findUnique({ where: { id: r.accountId } });
    need(checkPassword(String(b?.current || ''), acc.passwordHash), 'รหัสผ่านเดิมไม่ถูกต้อง');
    const problem = passwordProblem(b?.password, acc.username);
    need(!problem, problem as string);
    const a = await this.prisma.$transaction(async (tx) => {
      const x = await tx.repAccount.update({ where: { id: acc.id }, data: { passwordHash: hashPassword(b.password), passwordSetAt: new Date(), sessionVersion: { increment: 1 } } });
      await audit(tx, `rep:${acc.username}`, 'REP_ACCOUNT', acc.id, 'ผู้แทนเปลี่ยนรหัสผ่าน (ออกจากระบบเครื่องอื่น)');
      return x;
    });
    setRepCookie(res, this.config, signRepToken(this.config.repJwtSecret, a.id, a.sessionVersion));
    return { ok: true };
  }

  // ---------- หน้าแรก: งานค้างทุกบริษัท/แผนกที่ผูก ----------
  @Public()
  @UseGuards(RepGuard)
  @Get('dashboard')
  async dashboard(@CurrentRep() r: RepActor) {
    const links = await this.prisma.repAccountRep.findMany({ where: { accountId: r.accountId }, orderBy: [{ supplierName: 'asc' }, { departmentName: 'asc' }] });
    const groups = await Promise.all(
      links.map(async (l) => {
        const [po, deals, returns, proposals] = await Promise.all([
          this.pu.json<any>(l.purchasingRepId, 'rep'),
          this.pu.json<any>(l.purchasingRepId, 'rep-deals'),
          this.pu.json<any>(l.purchasingRepId, 'rep-returns'),
          this.pu.json<any[]>(l.purchasingRepId, 'rep-proposals'),
        ]);
        const pos: any[] = po?.pos || [];
        const subs: any[] = deals?.submissions || [];
        const rets: any[] = returns?.rows || [];
        return {
          repId: l.purchasingRepId, repName: l.repName, supplierName: po?.supplier?.name || l.supplierName, departmentName: po?.department || l.departmentName,
          error: !po ? 'ดึงข้อมูลจากร้านไม่ได้ ลองใหม่ภายหลัง' : null,
          counts: {
            poWaitingReply: pos.filter((p) => p.status === 'sent').length,
            poOpen: pos.filter((p) => p.status !== 'cancelled').length,
            poToShip: pos.filter((p) => p.canShip && !(p.shipments || []).length).length,
            poCancelled: pos.filter((p) => p.status === 'cancelled').length,
            returnsPending: returns?.available ? rets.length : null,
            returnsNeedAck: returns?.available ? !returns.acked && rets.length > 0 : false,
            dealsPending: subs.filter((s) => s.status === 'pending').length,
            proposalsPending: (proposals || []).filter((p) => p.status === 'pending').length,
            proposalsDecidedRecent: (proposals || []).filter((p) => p.status !== 'pending' && ago(p.decidedAt || p.createdAt, 14)).length,
          },
        };
      }),
    );
    const supplierIds = [...new Set(links.map((l) => l.supplierId))];
    const [ann, appointments, productProposals] = await Promise.all([activeAnnouncements(this.prisma, supplierIds, r.accountId), repApptSummary(this.prisma, r.accountId), repProposalSummary(this.prisma, r.accountId)]);
    return { displayName: r.displayName, groups, announcements: ann, unreadAnnouncements: ann.filter((a) => !a.read).length, appointments, productProposals };
  }

  @Public()
  @UseGuards(RepGuard)
  @Get('announcements')
  async announcements(@CurrentRep() r: RepActor) {
    const links = await this.prisma.repAccountRep.findMany({ where: { accountId: r.accountId }, select: { supplierId: true } });
    return activeAnnouncements(this.prisma, [...new Set(links.map((l) => l.supplierId))], r.accountId);
  }

  @Public()
  @UseGuards(RepGuard)
  @Post('announcements/:id/read')
  @HttpCode(200)
  async read(@CurrentRep() r: RepActor, @Param('id') id: string) {
    const links = await this.prisma.repAccountRep.findMany({ where: { accountId: r.accountId }, select: { supplierId: true } });
    const mine = await activeAnnouncements(this.prisma, [...new Set(links.map((l) => l.supplierId))], r.accountId);
    if (!mine.some((a) => a.id === id)) throw new NotFoundException('ไม่พบประกาศ');
    await this.prisma.announcementRead.createMany({ data: [{ announcementId: id, accountId: r.accountId }], skipDuplicates: true });
    return { ok: true };
  }

  // ---------- งานของเซลล์แต่ละคน → purchasing (กฎทั้งหมดอยู่ที่ purchasing) ----------
  @Public()
  @UseGuards(RepGuard)
  @Get(['x/:repId/:kind', 'x/:repId/:kind/*'])
  getX(@CurrentRep() r: RepActor, @Param('repId') repId: string, @Param('kind') kind: string, @Req() req: any, @Res() res: any) {
    return this.forward(r, repId, kind, req, res);
  }

  @Public()
  @UseGuards(RepGuard)
  @Post(['x/:repId/:kind', 'x/:repId/:kind/*'])
  postX(@CurrentRep() r: RepActor, @Param('repId') repId: string, @Param('kind') kind: string, @Req() req: any, @Res() res: any) {
    return this.forward(r, repId, kind, req, res);
  }

  private async forward(r: RepActor, repId: string, kind: string, req: any, res: any) {
    if (!r.repIds.includes(repId)) throw new NotFoundException('ไม่พบงานนี้');
    const prefix = `/api/partner/rep/x/${repId}/${kind}`;
    const path = String(req.originalUrl || req.url).split('?')[0];
    const rest = path.startsWith(prefix) ? path.slice(prefix.length) : null;
    if (rest === null || !ROUTES.some((x) => x.kind === kind && x.method === req.method && x.re.test(rest))) throw new NotFoundException('ไม่พบหน้า');
    const ct = String(req.headers['content-type'] || '');
    let init: any = { method: req.method };
    if (req.method === 'POST') {
      if (ct.startsWith('multipart/form-data')) {
        const len = Number(req.headers['content-length'] || 0);
        need(len > 0 && len <= 9 * 1024 * 1024, 'ไฟล์ใหญ่เกิน 8 MB');
        init = { method: 'POST', headers: { 'content-type': ct, 'content-length': String(len) }, body: req, duplex: 'half' };
      } else {
        init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.body ?? {}) };
      }
    }
    const out = await this.pu.call(repId, kind, rest, init);
    if (req.method === 'POST' && out.ok) {
      await this.prisma.$transaction((tx) => audit(tx, `rep:${r.username}`, 'REP_ACTION', repId, `ผู้แทนทำรายการ ${kind}${rest.replace(/[0-9a-f-]{36}/g, ':id')}`)).catch(() => undefined);
    }
    res.status(out.status);
    for (const h of ['content-type', 'content-disposition', 'cache-control']) {
      const v = out.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(Buffer.from(await out.arrayBuffer()));
  }
}
