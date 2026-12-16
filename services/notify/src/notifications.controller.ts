import { Body, Controller, Get, Headers, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { KINDS, PARAMS } from './catalog';
import { audit } from './common/audit';
import { Actor, Can, CurrentActor } from './common/auth';
import { need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { NotifyService } from './notify.service';
import { canSee, cleanSettings, sortItems } from './rules';

const STREAM_MAX_MS = 30 * 60_000; // ตัดสายทุก 30 นาที ให้หน้าเว็บต่อใหม่ด้วย token ล่าสุด
const PING_MS = 25_000;

@Controller()
export class NotificationsController {
  constructor(private prisma: PrismaService, private notify: NotifyService) {}

  // เรื่องที่ผู้ใช้คนนี้เห็น (ยังไม่จบ) + อ่านแล้วหรือยัง
  private async visible(a: Actor, authorization: string) {
    const rows = await this.prisma.notification.findMany({ where: { resolvedAt: null }, include: { reads: { where: { username: a.username }, select: { readAt: true } } } });
    const [perms, settings] = await Promise.all([this.notify.permsFor(a.username, authorization, Array.from(new Set(rows.map((r) => r.service)))), this.notify.settings()]);
    return rows
      .filter((r) => canSee(r, perms, a.username, settings.kinds))
      .map(({ reads, ...r }) => ({ ...r, read: reads.length > 0, readAt: reads[0]?.readAt ?? null }));
  }

  @Can('notify.view')
  @Get('notifications')
  async list(@CurrentActor() a: Actor, @Headers('authorization') auth: string, @Query('filter') filter?: string, @Query('limit') limit?: string) {
    const all = sortItems(await this.visible(a, auth));
    const unread = all.filter((x) => !x.read).length;
    const take = Math.min(Math.max(Number(limit) || 50, 1), 300);
    const items = (filter === 'unread' ? all.filter((x) => !x.read) : filter === 'read' ? all.filter((x) => x.read) : all).slice(0, take);
    return { unread, total: all.length, items, lastPollAt: this.notify.lastPollAt, sources: this.notify.status };
  }

  private async counts(a: Actor, auth: string) {
    const all = await this.visible(a, auth);
    const latest = all.reduce((m, x) => Math.max(m, x.notifiedAt.getTime()), 0);
    return { unread: all.filter((x) => !x.read).length, total: all.length, latest };
  }

  @Can('notify.view')
  @Get('notifications/count')
  count(@CurrentActor() a: Actor, @Headers('authorization') auth: string) {
    return this.counts(a, auth);
  }

  // สายสด (Server-Sent Events): หน้าเว็บเปิดสายเดียวค้างไว้ ไม่ต้องยิงถามซ้ำ ๆ
  // ส่ง event "count" {unread,total,latest} ตอนเปิด และเฉพาะเมื่อตัวเลขของผู้ใช้คนนี้เปลี่ยน · ": ping" ทุก 25 วินาทีกันสายหลุด
  @Can('notify.view')
  @Get('notifications/stream')
  async stream(@CurrentActor() a: Actor, @Headers('authorization') auth: string, @Req() req: Request, @Res() res: Response) {
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    let last = '';
    let busy = false, again = false;
    const send = async () => {
      if (busy) return void (again = true);
      busy = true;
      try {
        do {
          again = false;
          const s = JSON.stringify(await this.counts(a, auth));
          if (s !== last && !res.writableEnded) res.write(`event: count\ndata: ${s}\n\n`), (last = s);
        } while (again);
      } catch {
        /* ครั้งหน้าค่อยส่ง */
      } finally {
        busy = false;
      }
    };
    res.write('retry: 10000\n\n');
    await send();
    const sub = this.notify.changes.subscribe((u) => (!u || u === a.username) && void send());
    const ping = setInterval(() => res.write(': ping\n\n'), PING_MS);
    const end = setTimeout(() => res.end(), STREAM_MAX_MS);
    req.on('close', () => {
      sub.unsubscribe();
      clearInterval(ping);
      clearTimeout(end);
    });
  }

  @Can('notify.view')
  @Post('notifications/:id/read')
  async read(@Param('id') id: string, @CurrentActor() a: Actor) {
    need(await this.prisma.notification.findUnique({ where: { id } }), 'ไม่พบแจ้งเตือน');
    await this.prisma.notificationRead.upsert({ where: { notificationId_username: { notificationId: id, username: a.username } }, create: { notificationId: id, username: a.username }, update: {} });
    this.notify.changes.next(a.username);
    return { ok: true };
  }

  @Can('notify.view')
  @Post('notifications/:id/unread')
  async unread(@Param('id') id: string, @CurrentActor() a: Actor) {
    await this.prisma.notificationRead.deleteMany({ where: { notificationId: id, username: a.username } });
    this.notify.changes.next(a.username);
    return { ok: true };
  }

  @Can('notify.view')
  @Post('notifications/read-all')
  async readAll(@CurrentActor() a: Actor, @Headers('authorization') auth: string) {
    const ids = (await this.visible(a, auth)).filter((x) => !x.read).map((x) => x.id);
    if (ids.length) await this.prisma.notificationRead.createMany({ data: ids.map((notificationId) => ({ notificationId, username: a.username })), skipDuplicates: true });
    this.notify.changes.next(a.username);
    return { ok: true, count: ids.length };
  }

  // ดึงใหม่ทันที (ไม่เกินทุก 10 วินาที)
  @Can('notify.refresh')
  @Post('notifications/refresh')
  async refresh() {
    if (!this.notify.lastPollAt || Date.now() - this.notify.lastPollAt.getTime() > 10_000) await this.notify.poll();
    return { lastPollAt: this.notify.lastPollAt, sources: this.notify.status };
  }

  // ตั้งค่า: ตัวเลข (วันล่วงหน้า ฯลฯ) + รายเรื่อง (ปิด / เพิ่มคน / ตัดคน)
  @Can('notify.view')
  @Get('settings')
  async getSettings() {
    const [value, row] = await Promise.all([this.notify.settings(true), this.prisma.appSetting.findUnique({ where: { key: 'rules' } })]);
    const counts = await this.prisma.notification.groupBy({ by: ['service', 'kind'], where: { resolvedAt: null }, _count: { _all: true } });
    const open = new Map(counts.map((c) => [`${c.service}:${c.kind}`, c._count._all]));
    return {
      params: PARAMS.map((p) => ({ ...p, value: value.params[p.key] })),
      kinds: KINDS.map((k) => ({ ...k, key: `${k.service}:${k.kind}`, open: open.get(`${k.service}:${k.kind}`) || 0, rule: value.kinds[`${k.service}:${k.kind}`] || {} })),
      updatedBy: row?.updatedBy || null, updatedAt: row?.updatedAt || null,
    };
  }

  @Can('notify.manage')
  @Put('settings')
  async putSettings(@Body() b: any, @CurrentActor() a: Actor) {
    const value = cleanSettings(b, PARAMS);
    await this.prisma.appSetting.upsert({ where: { key: 'rules' }, create: { key: 'rules', value: value as any, updatedBy: a.username }, update: { value: value as any, updatedBy: a.username } });
    await audit(this.prisma as any, a.username, 'SETTINGS', 'rules', 'แก้ตั้งค่าแจ้งเตือน', value);
    await this.notify.settings(true);
    void this.notify.poll().then(() => this.notify.changes.next(null));
    return this.getSettings();
  }
}
