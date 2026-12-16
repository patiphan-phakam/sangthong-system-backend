// ดึงเรื่องที่ต้องทำจากทุก service ทุก 1 นาที (NOTIFY_POLL_SECONDS) แล้วรวมไว้ + หาว่าผู้ใช้แต่ละคนเห็นเรื่องไหน
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ServiceConfig } from './config';
import { PrismaService } from './common/prisma.service';
import { Subject } from 'rxjs';
import { PARAMS } from './catalog';
import { clean, cleanSettings, NotifySettings, plan } from './rules';

const PERM_TTL = 60_000;
const KEEP_RESOLVED_DAYS = 30;

export interface SourceStatus { at: Date | null; ok: boolean; count: number; message: string }

@Injectable()
export class NotifyService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Notify');
  private timer?: NodeJS.Timeout;
  private running = false;
  private permCache = new Map<string, { at: number; perms: Record<string, string[]> }>();
  status: Record<string, SourceStatus> = {};
  // มีอะไรเปลี่ยน → สายสด (SSE) ของผู้ใช้คำนวณตัวเลขใหม่ · null = ทุกคน, ชื่อผู้ใช้ = เฉพาะคนนั้น (อ่าน/ยังไม่อ่าน)
  changes = new Subject<string | null>();
  private settingsCache?: { at: number; value: NotifySettings };
  lastPollAt: Date | null = null;

  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  // แหล่ง = PEER_URLS ทั้งหมดยกเว้น core (core ไม่มี internal/alerts)
  get sources(): [string, string][] {
    return Object.entries(this.config.peers).filter(([name]) => name !== 'core');
  }

  onModuleInit() {
    if (process.env.NOTIFY_POLL_DISABLED === 'true') return;
    const sec = Math.max(15, Number(process.env.NOTIFY_POLL_SECONDS) || 60);
    setTimeout(() => this.poll(), 3000);
    this.timer = setInterval(() => this.poll(), sec * 1000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async poll() {
    if (this.running) return;
    this.running = true;
    try {
      const settings = await this.settings();
      const changed = await Promise.all(this.sources.map(([name, base]) => this.pollOne(name, base, settings)));
      if (changed.some(Boolean)) this.changes.next(null);
      await this.prisma.notification.deleteMany({ where: { resolvedAt: { lt: new Date(Date.now() - KEEP_RESOLVED_DAYS * 864e5) } } });
      this.lastPollAt = new Date();
    } finally {
      this.running = false;
    }
  }

  // ตั้งค่า (ตัวเลข + รายเรื่อง) — จำไว้ 30 วินาที
  async settings(fresh = false): Promise<NotifySettings> {
    if (!fresh && this.settingsCache && Date.now() - this.settingsCache.at < 30_000) return this.settingsCache.value;
    const row = await this.prisma.appSetting.findUnique({ where: { key: 'rules' } });
    const value = cleanSettings(row?.value || {}, PARAMS);
    this.settingsCache = { at: Date.now(), value };
    return value;
  }

  // คืน true ถ้ามีเรื่องเพิ่ม/เปลี่ยน/จบ
  private async pollOne(name: string, base: string, settings: NotifySettings): Promise<boolean> {
    try {
      const q = new URLSearchParams(Object.entries(settings.params).filter(([k]) => k.startsWith(`${name}.`)).map(([k, v]) => [k.slice(name.length + 1), String(v)])).toString();
      const r = await fetch(`${base}/api/${name}/internal/alerts${q ? `?${q}` : ''}`, { headers: { 'x-internal-key': this.config.internalKey }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const raw = await r.json();
      if (!Array.isArray(raw)) throw new Error('ไม่ใช่รายการ');
      const incoming = raw.map((x) => clean(name, x)).filter((x): x is NonNullable<typeof x> => !!x);
      const stored = await this.prisma.notification.findMany({ where: { service: name } });
      const p = plan(stored, incoming);
      const now = new Date();
      const content = (a: (typeof incoming)[number]) => ({ kind: a.kind, level: a.level, title: a.title, detail: a.detail, link: a.link, permission: a.permission, rev: a.rev });
      await this.prisma.$transaction(async (tx) => {
        if (p.create.length) await tx.notification.createMany({ data: p.create.map((a) => ({ key: a.key, service: name, ...content(a) })), skipDuplicates: true });
        for (const u of p.update) {
          await tx.notification.update({ where: { id: u.id }, data: { ...content(u.data), resolvedAt: null, ...(u.renotify ? { notifiedAt: now } : {}) } });
          if (u.renotify) await tx.notificationRead.deleteMany({ where: { notificationId: u.id } });
        }
        if (p.resolve.length) await tx.notification.updateMany({ where: { id: { in: p.resolve } }, data: { resolvedAt: now } });
        await tx.notification.updateMany({ where: { service: name, resolvedAt: null }, data: { lastSeenAt: now } });
      });
      this.status[name] = { at: now, ok: true, count: incoming.length, message: `${incoming.length} เรื่อง` };
      return p.create.length + p.update.length + p.resolve.length > 0;
    } catch (e: any) {
      // ดึงไม่ได้ = ไม่แตะของเดิม (ไม่ถือว่าเรื่องจบ)
      this.status[name] = { at: new Date(), ok: false, count: this.status[name]?.count ?? 0, message: String(e?.message || e).slice(0, 200) };
      this.log.warn(`ดึงแจ้งเตือนจาก ${name} ไม่สำเร็จ: ${this.status[name].message}`);
      return false;
    }
  }

  // สิทธิ์ของผู้ใช้ในแต่ละ service (ถาม GET /me ด้วย token ของผู้ใช้เอง) — จำไว้ 1 นาที
  async permsFor(username: string, authorization: string, services: string[]): Promise<Record<string, string[]>> {
    const c = this.permCache.get(username);
    if (c && Date.now() - c.at < PERM_TTL && services.every((s) => s in c.perms)) return c.perms;
    const perms: Record<string, string[]> = { ...(c?.perms || {}) };
    await Promise.all(
      services.map(async (s) => {
        const base = this.config.peers[s];
        if (!base) return (perms[s] = []);
        try {
          const r = await fetch(`${base}/api/${s}/me`, { headers: { authorization }, signal: AbortSignal.timeout(8000) });
          perms[s] = r.ok ? ((await r.json()).permissions || []) : [];
        } catch {
          perms[s] = c?.perms[s] || [];
        }
      }),
    );
    this.permCache.set(username, { at: Date.now(), perms });
    if (this.permCache.size > 500) this.permCache.delete(this.permCache.keys().next().value as string);
    return perms;
  }
}
