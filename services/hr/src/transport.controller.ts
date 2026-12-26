// ตารางขนส่ง + เช็กอินกลับถึงร้าน (VAL-0025 R23-R1–R4, R23-D1 · SRC-0111 Q-0386)
// - คนจัด (พี่เจี๊ยบ — สิทธิ์ hr.transport.manage) ตั้งคนในทีม (คนขับ/เด็กรถ), ระดับสาย, "จำทางได้" → เสนอคู่ + ตารางทั้งเดือน → แก้ → ประกาศ
// - ของจริง = งานคนขับในระบบเดิม (core fleet-feed trips) — ใช้นับเสมอภาค/เบี้ยเลี้ยง/เบี้ยกลับเร็ว ไม่ใช่ตาราง
// - เช็กอินกลับถึงร้าน: คนขับกดเอง (มือถือที่อนุมัติ + GPS ในรัศมีจุด ไม่ต้องถ่ายรูป) หรือคนจัดคีย์/แก้/ยกเลิก (ต้องมีเหตุผล) — append-only
import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { ServiceConfig } from './config';
import { keyHash } from './attendance.controller';
import { bkkAt, bkkDate, bkkTime, geoCheck } from './rules';
import { settingsOf, svcToken } from './setup.controller';
import { Assignment, checkRoster, cleanSchedule, fairnessOf, learnSchedule, legacySchedule, Line, Member, monthDates, Pair, pairKey, proposePairs, proposeRoster, rosterFairness, Run, Tier, TIER_RANK, TIERS } from './transport-rules';

// แถว transport_line → Line (สายเก่าที่ยังไม่มี schedule ใช้ weekdays/solo)
export const toLine = (l: any): Line => ({ tptlId: l.tptlId, name: l.name, tier: l.tier as Tier, schedule: Array.isArray(l.schedule) && l.schedule.length ? (l.schedule as Run[]) : legacySchedule(l.weekdays || [], !!l.solo), fixedIds: l.fixedIds || [] });

const dstr = (d: Date) => d.toISOString().slice(0, 10);
const D = (s: string) => new Date(`${s}T00:00:00Z`);
const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const monthOf = (v: unknown) => {
  need(typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v), 'เดือนต้องเป็น YYYY-MM');
  return v as string;
};
const prevMonth = (m: string) => {
  const [y, mm] = m.split('-').map(Number);
  return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
};

async function coreGet(config: ServiceConfig, path: string) {
  if (!config.peers.core) return { data: null as any, error: 'ไม่ได้ตั้ง core ใน PEER_URLS' };
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch(`${config.peers.core}${path}`, { headers: { authorization: `Bearer ${svcToken(config.jwtSecret)}` }, signal: ctl.signal }).finally(() => clearTimeout(t));
    if (!r.ok) return { data: null, error: `อ่านจากระบบเดิมไม่ได้ (${r.status})` };
    return { data: await r.json(), error: null };
  } catch {
    return { data: null, error: 'ต่อระบบเดิมไม่ได้' };
  }
}

// เที่ยวจริงจากระบบเดิม → ต่อคน: วันที่ สาย ยอด จำนวนคน
export async function actualTrips(db: PrismaService, config: ServiceConfig, from: string, to: string) {
  const { data, error } = await coreGet(config, `/api/report/fleet-feed?part=trips&from=${from}&to=${to}`);
  const emps = await db.employee.findMany({ select: { id: true, coreUserId: true } });
  const byCore = new Map(emps.map((e) => [e.coreUserId, e.id]));
  const trips: { date: string; employeeIds: string[]; unknown: string[]; lines: { tptlId: string; name: string }[]; total: number; trId: string | null }[] = [];
  for (const t of Array.isArray(data) ? data : []) {
    const at = t.startDate || t.createdAt;
    if (!at) continue;
    const people = (Array.isArray(t.drivers) ? t.drivers : []).filter((d: any) => d && d.userId);
    trips.push({
      date: bkkDate(new Date(at)),
      employeeIds: people.map((d: any) => byCore.get(String(d.userId))).filter(Boolean) as string[],
      unknown: people.filter((d: any) => !byCore.has(String(d.userId))).map((d: any) => String(d.name || d.userId)),
      lines: Array.isArray(t.lines) ? t.lines.filter((l: any) => l && l.tptlId) : [],
      total: Number(t.totalPrice) || 0,
      trId: t.trId ?? null,
    });
  }
  return { trips, error: data === null ? error : null };
}

// เช็กอินล่าสุดต่อคนต่อวัน (cancel = ไม่มี)
export async function latestCheckins(db: any, employeeIds: string[] | null, from: string, to: string) {
  const rows = await db.returnCheckin.findMany({ where: { ...(employeeIds ? { employeeId: { in: employeeIds } } : {}), workDate: { gte: D(from), lte: D(to) } }, orderBy: [{ createdAt: 'asc' }] });
  const last = new Map<string, any>();
  for (const r of rows) last.set(`${r.employeeId}|${dstr(r.workDate)}`, r);
  return [...last.values()].filter((r) => r.source !== 'cancel');
}

@Controller('transport')
export class TransportController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  private async setup() {
    const [members, lines, knows] = await Promise.all([
      this.prisma.transportMember.findMany({ include: { employee: { select: { id: true, displayName: true, nickname: true, status: true, coreUserId: true } } } }),
      this.prisma.transportLine.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.transportKnows.findMany(),
    ]);
    const knowMap = new Map<string, Set<string>>();
    for (const k of knows) (knowMap.get(k.employeeId) ?? knowMap.set(k.employeeId, new Set()).get(k.employeeId)!).add(k.tptlId);
    const active = members.filter((m) => m.active && m.employee.status === 'active');
    const name = (e: any) => (e.nickname ? `${e.displayName} (${e.nickname})` : e.displayName);
    return {
      members,
      active: active.map((m): Member => ({ id: m.employeeId, name: name(m.employee), role: m.role as any })),
      lines,
      activeLines: lines.filter((l) => l.active).map(toLine),
      knows: knowMap,
      names: new Map(members.map((m) => [m.employeeId, name(m.employee)])),
      roles: new Map(members.map((m) => [m.employeeId, m.role as 'driver' | 'helper'])),
    };
  }

  // วันที่แต่ละคนลา (รอ/อนุมัติ) — ลาเต็มวัน = ไม่ว่าง · ครึ่งวัน/ชั่วโมง = เตือนอย่างเดียว (คืนแยก)
  private async offBy(ids: string[], from: string, to: string) {
    const rows = await this.prisma.leaveRequest.findMany({ where: { employeeId: { in: ids }, status: { in: ['pending', 'approved'] }, startDate: { lte: D(to) }, endDate: { gte: D(from) } }, select: { employeeId: true, startDate: true, endDate: true, unit: true, status: true } });
    const full = new Map<string, Set<string>>();
    const partial = new Map<string, Set<string>>();
    for (const r of rows) {
      const target = r.unit === 'full' ? full : partial;
      for (let d = dstr(r.startDate); d <= dstr(r.endDate); d = dstr(new Date(D(d).getTime() + 864e5))) {
        if (d < from || d > to) continue;
        (target.get(d) ?? target.set(d, new Set()).get(d)!).add(r.employeeId);
      }
    }
    return { full, partial };
  }

  private async holidays(from: string, to: string) {
    return new Set((await this.prisma.holiday.findMany({ where: { date: { gte: D(from), lte: D(to) } }, select: { date: true } })).map((h) => dstr(h.date)));
  }

  private async prevPairs(month: string) {
    const r = await this.prisma.transportRoster.findUnique({ where: { month: prevMonth(month) }, include: { assignments: true } });
    const s = new Set<string>();
    for (const p of ((r?.pairs as any[]) || [])) if (Array.isArray(p) && p.length === 2) s.add(pairKey(p[0], p[1]));
    // คู่ที่ไปจริงในตารางเดือนก่อนด้วย
    for (const a of r?.assignments || []) if (a.employeeIds.length === 2) s.add(pairKey(a.employeeIds[0], a.employeeIds[1]));
    return s;
  }

  // ---------- ตั้งค่า ----------
  @Get('setup')
  @Can('hr.transport.view')
  async getSetup() {
    const s = await this.setup();
    const { data, error } = await coreGet(this.config, '/api/transportation-line/options');
    const coreLines = Array.isArray(data) ? data.map((x: any) => ({ tptlId: String(x.tptlId), name: String(x.name) })) : [];
    return {
      members: s.members.map((m) => ({ employeeId: m.employeeId, role: m.role, active: m.active, employee: m.employee })),
      lines: s.lines,
      coreLines,
      coreError: error,
      knows: [...s.knows.entries()].map(([employeeId, set]) => ({ employeeId, tptlIds: [...set] })),
      tiers: TIERS,
    };
  }

  // { employeeId, role: driver|helper|null (ลบออกจากทีม = active false), active? }
  @Put('members/:employeeId')
  @Can('hr.transport.manage')
  async putMember(@Param('employeeId') employeeId: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(employeeId), 'เลือกพนักงาน');
    const e = await this.prisma.employee.findUnique({ where: { id: employeeId } });
    need(e, 'ไม่พบพนักงาน');
    need(['driver', 'helper'].includes(b?.role), 'บทบาทต้องเป็น คนขับ หรือ เด็กรถ');
    const active = b?.active !== false;
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.transportMember.upsert({ where: { employeeId }, create: { employeeId, role: b.role, active, updatedBy: a.username }, update: { role: b.role, active, updatedBy: a.username } });
      await audit(tx, a.username, 'TRANSPORT', employeeId, `ทีมขนส่ง: ${e.displayName} = ${b.role === 'driver' ? 'คนขับ' : 'เด็กรถ'}${active ? '' : ' (พัก)'}`);
      return row;
    });
  }

  // { name, tier, schedule?: [{wd, every, start?, crew, joinWith?}], fixedIds?: [employeeId], active? } — tptlId = สายใน core
  // (ของเดิม: weekdays + solo — ใช้เมื่อไม่ส่ง schedule) · weekdays/solo เก็บคู่ไว้คำนวณจาก schedule
  @Put('lines/:tptlId')
  @Can('hr.transport.manage')
  async putLine(@Param('tptlId') tptlId: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(/^[\w-]{1,100}$/.test(tptlId), 'รหัสสายไม่ถูกต้อง');
    need(TIERS.includes(b?.tier), 'ระดับสายต้องเป็น ใกล้/กลาง/ไกล');
    const name = str(b?.name, 'ชื่อสาย', 100);
    let schedule: Run[];
    if (b?.schedule !== undefined) {
      const c = cleanSchedule(b.schedule, tptlId);
      need(c, 'รอบวิ่งไม่ถูกต้อง (วันซ้ำ / ทุกกี่สัปดาห์ 1–8 / เว้นสัปดาห์ต้องมีวันเริ่มที่ตรงวัน)');
      schedule = c!;
    } else {
      const weekdays = [...new Set((Array.isArray(b?.weekdays) ? b.weekdays : []).map(Number))].filter((x: any) => Number.isInteger(x) && x >= 1 && x <= 7).sort() as number[];
      schedule = legacySchedule(weekdays, !!b?.solo);
    }
    const lineIds = new Set((await this.prisma.transportLine.findMany({ select: { tptlId: true } })).map((x) => x.tptlId));
    for (const r of schedule) need(!r.joinWith || lineIds.has(r.joinWith), 'สายที่รวมเที่ยวต้องตั้งค่าแล้ว');
    const fixedIds = [...new Set((Array.isArray(b?.fixedIds) ? b.fixedIds : []) as string[])];
    need(fixedIds.length <= 3, 'คนประจำสายได้ไม่เกิน 3 คน');
    if (fixedIds.length) {
      const team = new Set((await this.prisma.transportMember.findMany({ where: { employeeId: { in: fixedIds.filter(isUuid) } }, select: { employeeId: true } })).map((m) => m.employeeId));
      for (const id of fixedIds) need(team.has(id), 'คนประจำสายต้องอยู่ในทีมขนส่ง');
    }
    const weekdays = schedule.map((r) => r.wd);
    const solo = schedule.length > 0 && schedule.every((r) => r.crew === 'solo');
    const data = { name, tier: b.tier, weekdays, solo, schedule: schedule as any, fixedIds, active: b?.active !== false, updatedBy: a.username };
    const WD = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'];
    const CREW: Record<string, string> = { auto: 'อัตโนมัติ', pair: 'คู่', solo: 'คนเดียว' };
    const desc = schedule.map((r) => `${WD[r.wd - 1]}${r.every > 1 ? ` ทุก ${r.every} สัปดาห์` : ''} ${CREW[r.crew]}${r.joinWith ? ` รวมกับ ${r.joinWith}` : ''}`).join(', ') || '-';
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.transportLine.upsert({ where: { tptlId }, create: { tptlId, ...data }, update: data });
      await audit(tx, a.username, 'TRANSPORT', tptlId, `สาย ${name}: ${b.tier} · ${desc}${fixedIds.length ? ` · ประจำ ${fixedIds.length} คน` : ''}${data.active ? '' : ' (ปิด)'}`);
      return row;
    });
  }

  // ตั้งค่าอัตโนมัติจากตารางเดือนที่คีย์ไว้: { month, apply?: boolean, tptlIds?: [] (เฉพาะบางสาย) } — ไม่ส่ง apply = ดูข้อเสนอก่อน
  @Post('lines/learn')
  @Can('hr.transport.manage')
  async learn(@Body() b: any, @CurrentActor() a: Actor) {
    const month = monthOf(b?.month);
    const r = await this.prisma.transportRoster.findUnique({ where: { month }, include: { assignments: true } });
    need(r && r.assignments.length, `ยังไม่มีตารางเดือน ${month} — คีย์ตาราง (หรือลอกจากกระดาษ) แล้วบันทึกก่อน`);
    const dates = monthDates(month);
    const s = await this.setup();
    const assignments = r!.assignments.map((x) => ({ date: dstr(x.date), tptlId: x.tptlId, employeeIds: x.employeeIds }));
    const pairs = (((r!.pairs as any[]) || []).filter((p) => Array.isArray(p)) as Pair[]);
    const only = Array.isArray(b?.tptlIds) && b.tptlIds.length ? new Set<string>(b.tptlIds) : null;
    const learned = learnSchedule({ month, assignments, pairs, holidays: await this.holidays(dates[0], dates[dates.length - 1]) }).filter((x) => !only || only.has(x.tptlId));
    const byId = new Map(s.lines.map((l) => [l.tptlId, l]));
    const items = learned.map((x) => {
      const cur = byId.get(x.tptlId);
      return { ...x, name: cur?.name || x.tptlId, current: cur ? { schedule: toLine(cur).schedule, fixedIds: cur.fixedIds } : null, fixedNames: x.fixedIds.map((id) => s.names.get(id) || id) };
    });
    if (!b?.apply) return { month, items, applied: false };
    return this.prisma.$transaction(async (tx) => {
      let n = 0;
      for (const x of items) {
        const cur = byId.get(x.tptlId);
        if (!cur) continue; // สายที่ยังไม่ได้ตั้งระดับ — ข้าม (ตั้งที่แท็บตั้งค่าก่อน)
        await tx.transportLine.update({ where: { tptlId: x.tptlId }, data: { schedule: x.schedule as any, fixedIds: x.fixedIds, weekdays: x.schedule.map((r) => r.wd), solo: x.schedule.length > 0 && x.schedule.every((r) => r.crew === 'solo'), updatedBy: a.username } });
        n++;
      }
      await audit(tx, a.username, 'TRANSPORT', month, `ตั้งรอบวิ่งอัตโนมัติจากตาราง ${month}: ${n} สาย`);
      return { month, items, applied: true, updated: n };
    });
  }

  // { employeeId, tptlId, knows: boolean }
  @Post('knows')
  @Can('hr.transport.manage')
  async setKnows(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.employeeId), 'เลือกพนักงาน');
    need(typeof b?.tptlId === 'string' && b.tptlId.length <= 100, 'เลือกสาย');
    const m = await this.prisma.transportMember.findUnique({ where: { employeeId: b.employeeId }, include: { employee: true } });
    need(m, 'พนักงานยังไม่อยู่ในทีมขนส่ง');
    return this.prisma.$transaction(async (tx) => {
      if (b.knows) await tx.transportKnows.upsert({ where: { employeeId_tptlId: { employeeId: b.employeeId, tptlId: b.tptlId } }, create: { employeeId: b.employeeId, tptlId: b.tptlId, setBy: a.username }, update: {} });
      else await tx.transportKnows.deleteMany({ where: { employeeId: b.employeeId, tptlId: b.tptlId } });
      await audit(tx, a.username, 'TRANSPORT', b.employeeId, `${m.employee.displayName} ${b.knows ? 'จำทางได้' : 'ยังไม่จำทาง'} สาย ${b.tptlId}`);
      return { ok: true };
    });
  }

  // ---------- ตารางรายเดือน ----------
  @Get('rosters')
  @Can('hr.transport.view')
  async rosters() {
    const rows = await this.prisma.transportRoster.findMany({ orderBy: { month: 'desc' }, take: 24, include: { _count: { select: { assignments: true } } } });
    return rows.map((r) => ({ id: r.id, month: r.month, status: r.status, assignments: r._count.assignments, publishedAt: r.publishedAt, publishedBy: r.publishedBy }));
  }

  @Get('rosters/:month')
  @Can('hr.transport.view')
  async roster(@Param('month') monthRaw: string) {
    const month = monthOf(monthRaw);
    const r = await this.prisma.transportRoster.findUnique({ where: { month }, include: { assignments: { orderBy: [{ date: 'asc' }, { tptlId: 'asc' }] } } });
    const s = await this.setup();
    const dates = monthDates(month);
    const ids = [...s.names.keys()];
    const off = await this.offBy(ids, dates[0], dates[dates.length - 1]);
    const holidays = await this.holidays(dates[0], dates[dates.length - 1]);
    const assignments = (r?.assignments || []).map((x) => ({ id: x.id, date: dstr(x.date), tptlId: x.tptlId, employeeIds: x.employeeIds, note: x.note }));
    const lineMap = new Map(s.lines.map((l) => [l.tptlId, toLine(l)]));
    const warnings = checkRoster({ assignments, lines: lineMap, knows: s.knows, offBy: off.full, names: s.names, prevPairs: await this.prevPairs(month), roles: s.roles });
    for (const a of assignments) for (const id of a.employeeIds) if (off.partial.get(a.date)?.has(id)) warnings.push({ date: a.date, tptlId: a.tptlId, message: `${s.names.get(id) || id} ลาบางช่วงวันนี้` });
    const fairness = rosterFairness(assignments, [...lineMap.values()]);
    return {
      roster: r ? { id: r.id, month: r.month, status: r.status, pairs: r.pairs, note: r.note, publishedAt: r.publishedAt, publishedBy: r.publishedBy, updatedAt: r.updatedAt, updatedBy: r.updatedBy } : null,
      dates, holidays: [...holidays],
      leaves: Object.fromEntries([...off.full.entries()].map(([d, set]) => [d, [...set]])),
      assignments, warnings, fairness,
      members: s.members.map((m) => ({ employeeId: m.employeeId, role: m.role, active: m.active, name: s.names.get(m.employeeId) })),
      lines: s.lines,
    };
  }

  // ระบบเสนอ (ไม่บันทึก): { pairs?: [[id, id?]…] (ไม่ส่ง = เสนอคู่ใหม่), keepFrom?: YYYY-MM-DD (ไม่ทับวันก่อนหน้านี้ — ค่าเริ่ม วันนี้) }
  @Post('rosters/:month/propose')
  @Can('hr.transport.manage')
  async propose(@Param('month') monthRaw: string, @Body() b: any) {
    const month = monthOf(monthRaw);
    const s = await this.setup();
    const dates = monthDates(month);
    const from = dates[0], to = dates[dates.length - 1];
    const ids = s.active.map((m) => m.id);
    const prev = await this.prevPairs(month);
    let pairs: Pair[];
    let pairWarnings: string[] = [];
    if (Array.isArray(b?.pairs) && b.pairs.length) {
      pairs = this.cleanPairs(b.pairs, new Set(ids));
    } else {
      const p = proposePairs(s.active, s.knows, prev);
      pairs = p.pairs;
      pairWarnings = p.warnings;
    }
    const off = await this.offBy(ids, from, to);
    const keepFrom = typeof b?.keepFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.keepFrom) ? b.keepFrom : bkkDate(new Date());
    const existing = await this.prisma.transportRoster.findUnique({ where: { month }, include: { assignments: true } });
    const fixed: Assignment[] = (existing?.assignments || []).filter((a) => dstr(a.date) < keepFrom).map((a) => ({ date: dstr(a.date), tptlId: a.tptlId, employeeIds: a.employeeIds }));
    const r = proposeRoster({ month, lines: s.activeLines, pairs, knows: s.knows, holidays: await this.holidays(from, to), offBy: off.full, names: s.names, roles: s.roles, fixed });
    // วันที่ก่อน keepFrom ไม่เสนอใหม่
    const assignments = [...fixed, ...r.assignments.filter((a) => a.date >= keepFrom)];
    return { pairs, pairWarnings, prevPairs: [...prev], assignments, warnings: r.warnings.filter((w) => w.date >= keepFrom), fairness: r.fairness, keepFrom };
  }

  private cleanPairs(raw: any[], valid: Set<string>): Pair[] {
    const seen = new Set<string>();
    const out: Pair[] = [];
    for (const p of raw) {
      need(Array.isArray(p) && (p.length === 1 || p.length === 2), 'คู่ต้องมี 1–2 คน');
      for (const id of p) {
        need(isUuid(id) && valid.has(id), 'คนในคู่ต้องอยู่ในทีมขนส่ง');
        need(!seen.has(id), 'คนเดียวอยู่หลายคู่ไม่ได้');
        seen.add(id);
      }
      out.push(p as Pair);
    }
    return out;
  }

  // บันทึกทั้งเดือน (แทนที่ทั้งชุด): { pairs, assignments: [{date, tptlId, employeeIds, note?}], note? } — ประกาศแล้วแก้ต่อได้ (ลง log)
  @Put('rosters/:month')
  @Can('hr.transport.manage')
  async save(@Param('month') monthRaw: string, @Body() b: any, @CurrentActor() a: Actor) {
    const month = monthOf(monthRaw);
    const s = await this.setup();
    const all = new Set(s.names.keys());
    const pairs = this.cleanPairs(Array.isArray(b?.pairs) ? b.pairs : [], all);
    const dates = new Set(monthDates(month));
    const lineIds = new Set(s.lines.map((l) => l.tptlId));
    need(Array.isArray(b?.assignments) && b.assignments.length <= 2000, 'รายการตารางไม่ถูกต้อง');
    const key = new Set<string>();
    const rows = b.assignments.map((x: any) => {
      need(dates.has(x?.date), `วันที่ ${x?.date} ไม่อยู่ในเดือน ${month}`);
      need(lineIds.has(x?.tptlId), 'สายยังไม่ได้ตั้งระดับ — ตั้งที่แท็บสายก่อน');
      const ids = [...new Set((Array.isArray(x?.employeeIds) ? x.employeeIds : []) as string[])];
      need(ids.length >= 1 && ids.length <= 3, 'ต่อสายต้องมี 1–3 คน');
      for (const id of ids) need(all.has(id), 'คนในตารางต้องอยู่ในทีมขนส่ง');
      const k = `${x.date}|${x.tptlId}`;
      need(!key.has(k), `สายเดียวกันซ้ำในวัน ${x.date}`);
      key.add(k);
      return { date: D(x.date), tptlId: x.tptlId, employeeIds: ids, note: optStr(x?.note, 300), updatedBy: a.username };
    });
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'roster:' + month}))`;
      const cur = await tx.transportRoster.findUnique({ where: { month } });
      if (b?.expectUpdatedAt && cur && new Date(b.expectUpdatedAt).getTime() !== cur.updatedAt.getTime()) throw new ForbiddenException('มีคนแก้ตารางเดือนนี้ไปก่อน — รีเฟรชแล้วลองใหม่');
      const r = cur
        ? await tx.transportRoster.update({ where: { id: cur.id }, data: { pairs: pairs as any, note: optStr(b?.note, 500), updatedBy: a.username } })
        : await tx.transportRoster.create({ data: { month, pairs: pairs as any, note: optStr(b?.note, 500), createdBy: a.username, updatedBy: a.username } });
      await tx.transportAssignment.deleteMany({ where: { rosterId: r.id } });
      if (rows.length) await tx.transportAssignment.createMany({ data: rows.map((x: any) => ({ ...x, rosterId: r.id })) });
      await audit(tx, a.username, 'TRANSPORT_ROSTER', r.id, `บันทึกตารางขนส่ง ${month}: ${pairs.length} คู่ ${rows.length} รายการ${r.status === 'published' ? ' (แก้หลังประกาศ)' : ''}`);
      return { id: r.id, status: r.status, updatedAt: r.updatedAt };
    });
  }

  @Post('rosters/:month/publish')
  @Can('hr.transport.manage')
  async publish(@Param('month') monthRaw: string, @CurrentActor() a: Actor) {
    const month = monthOf(monthRaw);
    const r = await this.prisma.transportRoster.findUnique({ where: { month }, include: { _count: { select: { assignments: true } } } });
    need(r, 'ยังไม่ได้บันทึกตารางเดือนนี้');
    need(r._count.assignments > 0, 'ตารางยังว่าง');
    return this.prisma.$transaction(async (tx) => {
      const x = await tx.transportRoster.update({ where: { id: r.id }, data: { status: 'published', publishedBy: a.username, publishedAt: new Date() } });
      await audit(tx, a.username, 'TRANSPORT_ROSTER', r.id, `ประกาศตารางขนส่ง ${month}`);
      return { status: x.status, publishedAt: x.publishedAt };
    });
  }

  // ยกเลิกประกาศ (กลับเป็นร่าง — คนขับไม่เห็นจนประกาศใหม่) { reason }
  @Post('rosters/:month/unpublish')
  @Can('hr.transport.manage')
  async unpublish(@Param('month') monthRaw: string, @Body() b: any, @CurrentActor() a: Actor) {
    const month = monthOf(monthRaw);
    const reason = str(b?.reason, 'เหตุผล', 300);
    const r = await this.prisma.transportRoster.findUnique({ where: { month } });
    need(r && r.status === 'published', 'ตารางเดือนนี้ยังไม่ได้ประกาศ');
    return this.prisma.$transaction(async (tx) => {
      await tx.transportRoster.update({ where: { id: r.id }, data: { status: 'draft', publishedBy: null, publishedAt: null, updatedBy: a.username } });
      await audit(tx, a.username, 'TRANSPORT_ROSTER', r.id, `ยกเลิกประกาศตารางขนส่ง ${month}`, { reason });
      return { status: 'draft' };
    });
  }

  // เทียบตารางกับของจริง (โครงรถ/งานคนขับในระบบเดิม) + เสมอภาคจากของจริง
  @Get('rosters/:month/actual')
  @Can('hr.transport.view')
  async actual(@Param('month') monthRaw: string) {
    const month = monthOf(monthRaw);
    const dates = monthDates(month);
    const today = bkkDate(new Date());
    const to = dates[dates.length - 1] < today ? dates[dates.length - 1] : today;
    const s = await this.setup();
    const tierOf = new Map(s.lines.map((l) => [l.tptlId, l.tier as Tier]));
    if (dates[0] > today) return { trips: [], fairness: {}, diffs: [], error: null };
    const { trips, error } = await actualTrips(this.prisma, this.config, dates[0], to);
    const tripTier = (t: { lines: { tptlId: string }[] }) => t.lines.map((l) => tierOf.get(l.tptlId)).filter(Boolean).sort((x, y) => TIER_RANK[y!] - TIER_RANK[x!])[0] || null;
    const fairness = fairnessOf(trips.map((t) => ({ employeeIds: t.employeeIds, tier: tripTier(t) })));
    const r = await this.prisma.transportRoster.findUnique({ where: { month }, include: { assignments: true } });
    const diffs: { date: string; tptlId: string; name: string; planned: string[]; actual: string[] }[] = [];
    for (const a of r?.assignments || []) {
      const d = dstr(a.date);
      if (d > to) continue;
      const got = trips.filter((t) => t.date === d && t.lines.some((l) => l.tptlId === a.tptlId));
      const actual = [...new Set(got.flatMap((t) => t.employeeIds))];
      const same = actual.length === a.employeeIds.length && a.employeeIds.every((id) => actual.includes(id));
      if (!same) diffs.push({ date: d, tptlId: a.tptlId, name: s.lines.find((l) => l.tptlId === a.tptlId)?.name || a.tptlId, planned: a.employeeIds, actual });
    }
    const checkins = await latestCheckins(this.prisma, null, dates[0], to);
    return {
      trips: trips.map((t) => ({ ...t, tier: tripTier(t) })),
      fairness, diffs, error,
      checkins: checkins.map((c) => ({ employeeId: c.employeeId, date: dstr(c.workDate), time: bkkTime(c.at), source: c.source })),
    };
  }

  // ตารางของฉัน (คนขับ/เด็กรถดู — ประกาศแล้วเท่านั้น)
  @Get('me')
  @Can('hr.leave')
  async mine(@CurrentActor() a: Actor, @Query('month') monthRaw?: string) {
    const e = await this.prisma.employee.findUnique({ where: { username: a.username } });
    if (!e) throw new NotFoundException('ยังไม่มีทะเบียนพนักงานของผู้ใช้นี้ — แจ้ง HR');
    const month = monthRaw ? monthOf(monthRaw) : bkkDate(new Date()).slice(0, 7);
    const r = await this.prisma.transportRoster.findUnique({ where: { month }, include: { assignments: { where: { employeeIds: { has: e.id } }, orderBy: { date: 'asc' } } } });
    const today = bkkDate(new Date());
    const ci = await latestCheckins(this.prisma, [e.id], today, today);
    const member = await this.prisma.transportMember.findUnique({ where: { employeeId: e.id } });
    if (!r || r.status !== 'published') return { month, published: false, items: [], member: !!member?.active, checkinToday: ci[0] ? { time: bkkTime(ci[0].at), source: ci[0].source } : null };
    const s = await this.setup();
    return {
      month, published: true, member: !!member?.active,
      items: r.assignments.map((x) => ({ date: dstr(x.date), tptlId: x.tptlId, line: s.lines.find((l) => l.tptlId === x.tptlId)?.name || x.tptlId, tier: s.lines.find((l) => l.tptlId === x.tptlId)?.tier ?? null, with: x.employeeIds.filter((id) => id !== e.id).map((id) => s.names.get(id) || id), note: x.note })),
      checkinToday: ci[0] ? { time: bkkTime(ci[0].at), source: ci[0].source } : null,
    };
  }

  // ---------- เช็กอินกลับถึงร้าน ----------
  // คนขับกดเอง { lat, lng, accuracy, deviceKey } — มือถือที่อนุมัติ + GPS ในรัศมีจุดลงเวลา (ตามค่าตั้งรายคน) · ไม่ผ่าน = 403 + audit CHECKIN_REJECTED
  @Post('checkin')
  @Can('hr.punch')
  async checkin(@Body() b: any, @CurrentActor() a: Actor) {
    const e = await this.prisma.employee.findUnique({ where: { username: a.username }, include: { site: true } });
    if (!e) throw new NotFoundException('ยังไม่มีทะเบียนพนักงานของผู้ใช้นี้ — แจ้ง HR');
    const m = await this.prisma.transportMember.findUnique({ where: { employeeId: e.id } });
    const now = new Date();
    const date = bkkDate(now);
    const checks: any = { at: now.toISOString() };
    const reject = async (reason: string, code: string) => {
      await this.prisma.$transaction((tx) => audit(tx, a.username, 'CHECKIN_REJECTED', e.id, `ไม่รับเช็กอินกลับถึงร้าน: ${reason}`, { ...checks, code }));
      throw new ForbiddenException({ message: reason, code });
    };
    if (!m?.active) await reject('ไม่ได้อยู่ในทีมขนส่ง — แจ้งคนจัดตาราง', 'MEMBER');
    const dev = await this.prisma.device.findUnique({ where: { employeeId_deviceKey: { employeeId: e.id, deviceKey: keyHash(b?.deviceKey) } } });
    checks.device = dev ? dev.status : 'unknown';
    if (dev?.status !== 'active') await reject(dev?.status === 'pending' ? 'มือถือนี้รออนุมัติจาก HR' : 'มือถือนี้ยังไม่ได้ผูก — ผูกที่หน้าลงเวลาก่อน', 'DEVICE');
    const settings = await settingsOf(this.prisma);
    const site = e.site || (settings.defaultSiteId ? await this.prisma.workSite.findUnique({ where: { id: settings.defaultSiteId } }) : null);
    const g = geoCheck(site ? { lat: Number(site.lat), lng: Number(site.lng), radiusM: site.radiusM } : null, { lat: b?.lat ?? null, lng: b?.lng ?? null, accuracy: b?.accuracy ?? null }, settings.maxAccuracyM);
    checks.geo = { ...g, required: e.geoCheck, siteId: site?.id ?? null };
    if (!g.ok && e.geoCheck) await reject(g.reason, 'GEO');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'checkin:' + e.id}))`;
      const last = (await latestCheckins(tx, [e.id], date, date))[0];
      need(!last, `เช็กอินวันนี้แล้ว (${last ? bkkTime(last.at) : ''}) — ผิดให้คนจัดตารางแก้`);
      const lat = Number.isFinite(Number(b?.lat)) && b?.lat !== null ? Math.round(Number(b.lat) * 1e6) / 1e6 : null;
      const row = await tx.returnCheckin.create({ data: { employeeId: e.id, workDate: D(date), at: now, source: 'self', lat, lng: lat === null ? null : Math.round(Number(b.lng) * 1e6) / 1e6, distanceM: (g as any).distanceM ?? null, by: a.username, checks } });
      await audit(tx, a.username, 'CHECKIN', row.id, `กลับถึงร้าน ${bkkTime(now)}`, { distanceM: row.distanceM });
      return { id: row.id, date, time: bkkTime(now), distanceM: row.distanceM };
    });
  }

  // คนจัดคีย์/แก้แทน { employeeId, date, time: HH:mm | null (null = ยกเลิก), note (เหตุผล) }
  @Post('checkins')
  @Can('hr.transport.manage')
  async manual(@Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(b?.employeeId), 'เลือกพนักงาน');
    need(typeof b?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date), 'วันที่ต้องเป็น YYYY-MM-DD');
    const today = bkkDate(new Date());
    need(b.date <= today, 'วันที่ยังไม่ถึง');
    need(b.date >= bkkDate(new Date(Date.now() - 62 * 864e5)), 'ย้อนหลังได้ไม่เกิน 62 วัน');
    const cancel = b?.time === null;
    if (!cancel) need(typeof b?.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time), 'เวลาต้องเป็น HH:mm');
    const note = str(b?.note, 'เหตุผล', 300);
    const e = await this.prisma.employee.findUnique({ where: { id: b.employeeId } });
    need(e, 'ไม่พบพนักงาน');
    const at = cancel ? new Date() : bkkAt(b.date, b.time);
    if (!cancel) need(at.getTime() <= Date.now() + 60_000, 'เวลายังไม่ถึง');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'checkin:' + e.id}))`;
      if (cancel) need((await latestCheckins(tx, [e.id], b.date, b.date)).length, 'วันนี้ไม่มีเช็กอินให้ยกเลิก');
      const row = await tx.returnCheckin.create({ data: { employeeId: e.id, workDate: D(b.date), at, source: cancel ? 'cancel' : 'manual', by: a.username, note } });
      await audit(tx, a.username, 'CHECKIN', row.id, cancel ? `ยกเลิกเช็กอินกลับถึงร้าน ${e.displayName} ${b.date}` : `คีย์เวลากลับถึงร้าน ${e.displayName} ${b.date} ${b.time}`, { note });
      return { id: row.id, source: row.source };
    });
  }

  @Get('checkins')
  @Can('hr.transport.view')
  async checkins(@Query('from') from: string, @Query('to') to: string, @Query('employeeId') employeeId?: string) {
    need(/^\d{4}-\d{2}-\d{2}$/.test(from || '') && /^\d{4}-\d{2}-\d{2}$/.test(to || '') && from <= to, 'ช่วงวันที่ไม่ถูกต้อง');
    need((D(to).getTime() - D(from).getTime()) / 864e5 <= 62, 'ดูได้ครั้งละไม่เกิน 62 วัน');
    const rows = await this.prisma.returnCheckin.findMany({ where: { workDate: { gte: D(from), lte: D(to) }, ...(isUuid(employeeId) ? { employeeId } : {}) }, orderBy: [{ workDate: 'asc' }, { createdAt: 'asc' }], include: { employee: { select: { displayName: true, nickname: true } } } });
    const latest = new Set((await latestCheckins(this.prisma, isUuid(employeeId) ? [employeeId!] : null, from, to)).map((r) => r.id));
    return rows.map((r) => ({ id: r.id, employeeId: r.employeeId, employee: r.employee, date: dstr(r.workDate), time: bkkTime(r.at), source: r.source, distanceM: r.distanceM, by: r.by, note: r.note, createdAt: r.createdAt, current: latest.has(r.id) }));
  }
}

