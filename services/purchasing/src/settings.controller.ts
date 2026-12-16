// ค่าตั้งระบบจัดซื้อ (หน้าตั้งค่า — พี่แจ็ค) + งานยกเลิกยอดค้าง PO อัตโนมัติ (BR-PURCHASE-006)
import { Body, Controller, Get, Injectable, Logger, OnModuleDestroy, OnModuleInit, Post, Put } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { n, need } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { Prisma } from '../generated/prisma';
import { LABEL, RETRO_REASONS } from './pos.controller';
import { DEFAULT_CONFIG, ReorderConfig, sortLevels, StockLevel } from './reorder-calc';
import { APPROVAL_MODES, REP_FLOWS, remainingBase } from './rules';

export const SETTING_DEFAULTS = {
  po_auto_cancel_days: 30 as number | null, // null = ปิดงานอัตโนมัติ
  reapprove_on_increase: false, // ยอดหลังตกลงกับผู้แทนสูงกว่าที่อนุมัติ → ต้องให้ผู้อนุมัติยืนยันเท่านั้น
  promo_growth_pct: 10, // เกณฑ์ "ยอดโต" ในหน้าวิเคราะห์โปร
  promo_baseline_months: 3, // ค่าเฉลี่ยก่อนเริ่มโปร 3 หรือ 6 เดือน
  approval_mode: 'self' as string, // always | self | limit | none — ดู rules.ts autoApproval
  auto_approve_limit: null as number | null, // บาท (ก่อน VAT) ใช้กับโหมด limit
  rep_flow: 'merged' as string, // full | merged | skip — ดู rules.ts RepFlow
  rep_stock_link_hours: 3 as number, // อายุลิงก์ให้ผู้แทนดูสต๊อก/ยอดขาย (ชั่วโมง) — ตอนออกลิงก์ตั้งเองได้
  // หน้าจุดสั่งซื้อ (2026-12-11): สูตรแนะนำ + ระดับเตือนสต๊อก + สูตรเหลือขายกี่วัน — ดู reorder-calc.ts
  reorder_cover_months: DEFAULT_CONFIG.coverMonths as number,
  reorder_stock_levels: DEFAULT_CONFIG.levels as StockLevel[],
  reorder_days_months: DEFAULT_CONFIG.daysMonths as number,
  reorder_days_divisor: DEFAULT_CONFIG.daysDivisor as number | null,
};
export type Settings = typeof SETTING_DEFAULTS;

export async function loadSettings(db: any): Promise<Settings> {
  const rows: { key: string; value: any }[] = await db.appSetting.findMany();
  const out: any = { ...SETTING_DEFAULTS };
  for (const r of rows) if (r.key in out) out[r.key] = r.value;
  return out;
}

export const reorderConfig = (s: Settings): ReorderConfig => ({ coverMonths: s.reorder_cover_months, levels: sortLevels(s.reorder_stock_levels), daysMonths: s.reorder_days_months, daysDivisor: s.reorder_days_divisor });

function validate(key: string, v: any) {
  switch (key) {
    case 'po_auto_cancel_days':
      need(v === null || (Number.isInteger(v) && v >= 7 && v <= 365), 'ยกเลิกยอดค้างอัตโนมัติ: 7–365 วัน หรือปิด');
      return v;
    case 'reapprove_on_increase':
      need(typeof v === 'boolean', 'ค่าต้องเป็นเปิด/ปิด');
      return v;
    case 'promo_growth_pct':
      need(typeof v === 'number' && v >= 0 && v <= 500, 'เกณฑ์ยอดโต 0–500%');
      return v;
    case 'promo_baseline_months':
      need(v === 3 || v === 6, 'ค่าเฉลี่ยก่อนโป ใช้ 3 หรือ 6 เดือน');
      return v;
    case 'approval_mode':
      need(typeof v === 'string' && (APPROVAL_MODES as string[]).includes(v), 'รูปแบบการอนุมัติ: always | self | limit | none');
      return v;
    case 'auto_approve_limit':
      need(v === null || (typeof v === 'number' && v > 0 && v <= 1e9), 'วงเงินอนุมัติอัตโนมัติ: มากกว่า 0 หรือเว้นว่าง');
      return v;
    case 'rep_stock_link_hours':
      need(typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 168, 'อายุลิงก์ดูสต๊อก 1–168 ชั่วโมง');
      return v;
    case 'rep_flow':
      need(typeof v === 'string' && (REP_FLOWS as string[]).includes(v), 'ขั้นตอนส่งผู้แทน: full | merged | skip');
      return v;
    case 'reorder_cover_months':
      need(typeof v === 'number' && v > 0 && v <= 24, 'ให้พอขาย: มากกว่า 0 ถึง 24 เดือน');
      return v;
    case 'reorder_stock_levels': {
      need(Array.isArray(v) && v.length <= 10, 'ระดับเตือนสต๊อก: ไม่เกิน 10 ระดับ');
      const out = (v as any[]).map((l) => ({ name: String(l?.name ?? '').trim(), pct: l?.pct, color: l?.color }));
      for (const l of out) {
        need(l.name && l.name.length <= 40, 'ระดับเตือนสต๊อก: ใส่ชื่อ (ไม่เกิน 40 ตัวอักษร)');
        need(typeof l.pct === 'number' && l.pct > 0 && l.pct <= 1000, `ระดับ "${l.name}": เปอร์เซ็นต์มากกว่า 0 ถึง 1000`);
        need(typeof l.color === 'string' && /^#[0-9a-f]{6}$/i.test(l.color), `ระดับ "${l.name}": สีไม่ถูกต้อง`);
      }
      need(new Set(out.map((l) => l.pct)).size === out.length, 'ระดับเตือนสต๊อก: เปอร์เซ็นต์ซ้ำกัน');
      return sortLevels(out);
    }
    case 'reorder_days_months':
      need([1, 3, 6, 12].includes(v), 'สูตรเหลือขายกี่วัน: ใช้ยอดขาย 1, 3, 6 หรือ 12 เดือน');
      return v;
    case 'reorder_days_divisor':
      need(v === null || (Number.isInteger(v) && v >= 1 && v <= 31), 'จำนวนวันต่อเดือน: 1–31 หรือใช้วันจริงของเดือน');
      return v;
    default:
      need(false, `ไม่รู้จักค่าตั้ง ${key}`);
  }
}

// PO ที่ส่งผู้แทนครบ N วันแล้วยังค้าง → ปิดยอดค้างทุกบรรทัด (ส่วนที่รับแล้วเก็บไว้)
export async function autoCancelStale(prisma: PrismaService, days: number, now = new Date()) {
  const cutoff = new Date(now.getTime() - days * 86400_000);
  const stale = await prisma.purchaseOrder.findMany({
    where: { status: { in: ['sent', 'replied', 'agreed', 'partially_received'] }, sentAt: { lte: cutoff } },
    select: { id: true },
  });
  const done: { no: string; status: string }[] = [];
  for (const { id } of stale) {
    await prisma.$transaction(async (tx: Tx) => {
      const po = await (tx as any).purchaseOrder.findUnique({ where: { id }, include: { lines: true } });
      if (!['sent', 'replied', 'agreed', 'partially_received'].includes(po.status)) return;
      const reason = `ค้างเกิน ${days} วัน — ยกเลิกยอดค้างอัตโนมัติ`;
      const open = po.lines.filter((l: any) => !l.closed);
      for (const l of open) await (tx as any).poLine.update({ where: { id: l.id }, data: { closed: true, closeReason: reason } });
      await audit(tx, 'system', 'PO', po.no, 'ยกเลิกยอดค้างอัตโนมัติ', {
        days, lines: open.map((l: any) => ({ proId: l.proId, remaining: remainingBase({ qtyBase: n(l.qtyBase), freeBase: n(l.freeBase), netPrice: n(l.netPrice), receivedBase: n(l.receivedBase), closed: false }) })),
      });
      // ส่วนที่รับแล้วเก็บไว้ → ปิดใบ; ยังไม่ได้รับเลย → ยกเลิก (spec ข้อ 4)
      const to = po.lines.some((l: any) => n(l.receivedBase) > 0) ? 'closed' : 'cancelled';
      await (tx as any).purchaseOrder.update({ where: { id }, data: { status: to, closedAt: now, closeReason: reason } });
      await audit(tx, 'system', 'PO', po.no, LABEL[to as 'closed'], { from: po.status, to, reason });
      const fin = await (tx as any).purchaseOrder.findUnique({ where: { id }, select: { no: true, status: true } });
      done.push(fin);
    });
  }
  return done;
}

@Injectable()
export class AutoCancelJob implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private log = new Logger('AutoCancel');
  constructor(private prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.AUTO_CANCEL_DISABLED === 'true') return;
    setTimeout(() => this.run().catch((e) => this.log.warn(e.message)), 30_000);
    this.timer = setInterval(() => this.run().catch((e) => this.log.warn(e.message)), 3600_000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  async run() {
    const s = await loadSettings(this.prisma);
    if (!s.po_auto_cancel_days) return [];
    const done = await autoCancelStale(this.prisma, s.po_auto_cancel_days);
    if (done.length) this.log.log(`ยกเลิกยอดค้าง ${done.map((d) => d.no).join(', ')}`);
    return done;
  }
}

@Controller()
export class SettingsController {
  constructor(private prisma: PrismaService, private job: AutoCancelJob) {}

  @Get('settings')
  get() {
    return loadSettings(this.prisma);
  }

  @Can('settings.manage')
  @Put('settings')
  async put(@Body() b: any, @CurrentActor() a: Actor) {
    need(b && typeof b === 'object', 'ไม่มีค่าที่จะบันทึก');
    const before = await loadSettings(this.prisma);
    const changes = Object.entries(b).map(([k, v]) => [k, validate(k, v)] as const);
    await this.prisma.$transaction(async (tx) => {
      for (const [key, value] of changes) {
        // Prisma ไม่รับ null ตรง ๆ ในคอลัมน์ Json — ต้องใช้ JsonNull (ค่า null = "ปิด/ไม่จำกัด" เช่น ปิดยกเลิกอัตโนมัติ ไม่ตั้งวงเงิน)
        const json = value === null ? Prisma.JsonNull : (value as any);
        await tx.appSetting.upsert({ where: { key }, create: { key, value: json, updatedBy: a.username }, update: { value: json, updatedBy: a.username } });
      }
      await audit(tx, a.username, 'SETTING', 'purchasing', 'แก้ค่าตั้ง', { before: Object.fromEntries(changes.map(([k]) => [k, (before as any)[k]])), after: Object.fromEntries(changes) });
    });
    return loadSettings(this.prisma);
  }

  @Get('retro-reasons')
  retroReasons() {
    return RETRO_REASONS;
  }

  // รันงานยกเลิกยอดค้างทันที (ปกติรันเองทุกชั่วโมง)
  @Can('settings.manage')
  @Post('jobs/auto-cancel')
  runAutoCancel() {
    return this.job.run();
  }
}
