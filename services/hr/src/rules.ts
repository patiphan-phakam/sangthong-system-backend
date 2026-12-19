// กฎของการลงเวลา (ไม่ผูก DB — unit test ที่ rules.spec.ts)
// เวลาทั้งหมดคิดเป็นเวลาไทย (UTC+7 ไม่มีเวลาออมแสง)

export const KINDS = ['in', 'break_start', 'break_end', 'out'] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, string> = { in: 'เข้างาน', break_start: 'เริ่มพัก', break_end: 'จบพัก', out: 'ออกงาน' };

const TZ_MS = 7 * 3600 * 1000;

// วันที่ตามเวลาไทย 'YYYY-MM-DD'
export const bkkDate = (d: Date) => new Date(d.getTime() + TZ_MS).toISOString().slice(0, 10);
// 'YYYY-MM-DD' + 'HH:mm' เวลาไทย → Date
export const bkkAt = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+07:00`);
export const bkkTime = (d: Date) => new Date(d.getTime() + TZ_MS).toISOString().slice(11, 16);
// 1 = จันทร์ … 7 = อาทิตย์
export const isoWeekday = (date: string) => {
  const w = new Date(`${date}T00:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
};

// ระยะทางบนผิวโลก (เมตร)
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = 6371000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * r * Math.asin(Math.min(1, Math.sqrt(a))));
}

// เช็กพิกัด: อยู่ในรัศมี (R15-H1) และ GPS แม่นพอ — นอกรัศมี/ไม่มีพิกัด = ไม่รับ (R15-H2)
export function geoCheck(site: { lat: number; lng: number; radiusM: number } | null, pos: { lat?: number | null; lng?: number | null; accuracy?: number | null }, maxAccuracyM: number) {
  if (!site) return { ok: false, reason: 'ยังไม่ได้ตั้งจุดลงเวลา — แจ้ง HR' } as const;
  if (pos.lat === null || pos.lat === undefined || pos.lng === null || pos.lng === undefined || !Number.isFinite(Number(pos.lat)) || !Number.isFinite(Number(pos.lng)))
    return { ok: false, reason: 'ไม่ได้รับตำแหน่ง — เปิด GPS และอนุญาตให้เว็บใช้ตำแหน่ง' } as const;
  const d = distanceM(site.lat, site.lng, Number(pos.lat), Number(pos.lng));
  const acc = pos.accuracy === null || pos.accuracy === undefined ? null : Math.round(Number(pos.accuracy));
  if (acc !== null && acc > maxAccuracyM) return { ok: false, distanceM: d, accuracyM: acc, reason: `GPS ยังไม่แม่น (±${acc} ม.) — ออกไปที่โล่งแล้วลองใหม่` } as const;
  if (d > site.radiusM) return { ok: false, distanceM: d, accuracyM: acc, reason: `อยู่นอกจุดลงเวลา (ห่าง ${d} ม. — ต้องไม่เกิน ${site.radiusM} ม.)` } as const;
  return { ok: true, distanceM: d, accuracyM: acc } as const;
}

// ลำดับที่กดได้ต่อจากรายการล่าสุดของวัน: เข้า → (เริ่มพัก → จบพัก)* → ออก · ออกแล้วเข้าใหม่ได้ (กลับมาทำต่อ)
export function nextKinds(last: Kind | null): Kind[] {
  switch (last) {
    case null:
    case 'out':
      return ['in'];
    case 'in':
    case 'break_end':
      return ['break_start', 'out'];
    case 'break_start':
      return ['break_end', 'out'];
  }
}

export interface Schedule {
  startTime: string;
  endTime: string;
  workDays: number[];
  graceMinutes: number;
}
export interface PunchLite {
  kind: Kind;
  at: Date;
}

export type DayStatus = 'off' | 'holiday' | 'not_yet' | 'present' | 'late' | 'absent' | 'working' | 'incomplete' | 'leave' | 'leave_pending';
export const STATUS_LABEL: Record<DayStatus, string> = { off: 'วันหยุด', holiday: 'วันหยุดบริษัท', not_yet: 'ยังไม่มา', present: 'มา', late: 'สาย', absent: 'ขาด', working: 'กำลังทำงาน', incomplete: 'ไม่ได้ลงออก', leave: 'ลา', leave_pending: 'ลา (รออนุมัติ)' };

// ใบลาที่ครอบวันนั้น (เวลาจริง) — label เช่น "ลาป่วย ครึ่งเช้า"
export interface LeaveLite {
  startAt: Date;
  endAt: Date;
  status: 'approved' | 'pending';
  label: string;
}
export interface Lunch {
  start: string; // HH:mm
  end: string;
}
export const DEFAULT_LUNCH: Lunch = { start: '12:00', end: '13:00' };

// เวลาเริ่มงานจริงของวันนั้นหลังหักใบลาที่ครอบเวลาเข้า (ลาครึ่งเช้า/รายชั่วโมงตอนเช้า → นับสายจากเวลาที่ลาจบ · จบในพักเที่ยง = นับจากเวลาเข้าบ่าย)
function shiftStart(t: number, end: number, leaves: LeaveLite[], lunch: [number, number]) {
  for (let i = 0; i < 10; i++) {
    const l = leaves.find((x) => x.startAt.getTime() <= t && t < x.endAt.getTime());
    if (l) t = l.endAt.getTime();
    else if (t >= lunch[0] && t < lunch[1]) t = lunch[1];
    else break;
  }
  return Math.min(t, end);
}
function shiftEnd(t: number, start: number, leaves: LeaveLite[], lunch: [number, number]) {
  for (let i = 0; i < 10; i++) {
    const l = leaves.find((x) => x.startAt.getTime() < t && t <= x.endAt.getTime());
    if (l) t = l.startAt.getTime();
    else if (t > lunch[0] && t <= lunch[1]) t = lunch[0];
    else break;
  }
  return Math.max(t, start);
}

// สรุปวัน: สาย = เข้าแรก > เวลาเข้า (หลังหักใบลาที่อนุมัติ) + ผ่อนผัน · ขาด = วันทำงานที่ไม่มีลงเข้า และไม่มีใบลาครอบทั้งวัน เมื่อพ้นวันแล้ว
// ใบลารออนุมัติครอบทั้งวัน = "ลา (รออนุมัติ)" ไม่ใช่ขาด (HR-DESIGN 3.5) · วันหยุดบริษัท (H-14) = ไม่ใช่วันทำงาน ไม่มีสาย/ขาด
export function summarizeDay(date: string, schedule: Schedule | null, punches: PunchLite[], now: Date, leaves: LeaveLite[] = [], lunchCfg: Lunch = DEFAULT_LUNCH, holiday: string | null = null) {
  const ps = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime());
  const workday = !holiday && !!schedule && schedule.workDays.includes(isoWeekday(date));
  const ins = ps.filter((p) => p.kind === 'in');
  const outs = ps.filter((p) => p.kind === 'out');
  const firstIn = ins[0]?.at ?? null;
  const lastOut = outs.length ? outs[outs.length - 1].at : null;
  let breakMinutes = 0;
  let bs: Date | null = null;
  for (const p of ps) {
    if (p.kind === 'break_start') bs = p.at;
    else if ((p.kind === 'break_end' || p.kind === 'out') && bs) {
      breakMinutes += Math.round((p.at.getTime() - bs.getTime()) / 60000);
      bs = null;
    }
  }
  const dayStart = bkkAt(date, '00:00').getTime();
  const dayEnd = dayStart + 86400000;
  const onDay = leaves.filter((l) => l.startAt.getTime() < dayEnd && l.endAt.getTime() > dayStart);
  const approved = onDay.filter((l) => l.status === 'approved');
  let lateMinutes = 0;
  let earlyLeaveMinutes = 0;
  let leaveFull = false;
  let leavePendingFull = false;
  if (workday) {
    const s0 = bkkAt(date, schedule!.startTime).getTime();
    const e0 = bkkAt(date, schedule!.endTime).getTime();
    const lunch: [number, number] = [bkkAt(date, lunchCfg.start).getTime(), bkkAt(date, lunchCfg.end).getTime()];
    const s = shiftStart(s0, e0, approved, lunch);
    const e = shiftEnd(e0, s0, approved, lunch);
    leaveFull = approved.length > 0 && s >= e0;
    leavePendingFull = !leaveFull && onDay.length > 0 && shiftStart(s0, e0, onDay, lunch) >= e0;
    if (firstIn && !leaveFull) {
      const diff = Math.floor((firstIn.getTime() - s) / 60000);
      lateMinutes = diff > schedule!.graceMinutes ? diff : 0;
    }
    if (lastOut && ps[ps.length - 1].kind === 'out' && !leaveFull) earlyLeaveMinutes = Math.max(0, Math.ceil((e - lastOut.getTime()) / 60000));
  }
  const dayOver = now.getTime() >= bkkAt(date, '23:59').getTime();
  const last = ps.length ? ps[ps.length - 1].kind : null;
  let status: DayStatus;
  if (!firstIn) status = holiday ? 'holiday' : !workday ? 'off' : leaveFull ? 'leave' : leavePendingFull ? 'leave_pending' : dayOver ? 'absent' : 'not_yet';
  else if (last !== 'out') status = dayOver ? 'incomplete' : 'working';
  else status = lateMinutes > 0 ? 'late' : 'present';
  // วันหยุดที่มาทำงาน ไม่นับสาย
  return { date, workday, holiday, firstIn, lastOut, lateMinutes, earlyLeaveMinutes, breakMinutes, status, late: lateMinutes > 0, punches: ps.length, leaves: onDay.map((l) => (l.status === 'pending' ? `${l.label} (รออนุมัติ)` : l.label)) };
}

// ---------- ใบลา ----------
export type LeaveUnit = 'full' | 'half' | 'hour';
export const UNIT_LABEL: Record<LeaveUnit, string> = { full: 'เต็มวัน', half: 'ครึ่งวัน', hour: 'รายชั่วโมง' };
const addDays = (date: string, n: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
export function eachDate(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export interface LeaveInput {
  unit: LeaveUnit;
  startDate: string;
  endDate: string;
  halfPart?: 'am' | 'pm' | null;
  startTime?: string | null;
  endTime?: string | null;
}

// ช่วงเวลาจริงของใบลา (ใช้กันใบซ้อน + สรุปวัน) และจำนวนวันที่หักสิทธิ์ — เต็มวันนับเฉพาะวันทำงานตามเวลางาน ไม่นับวันหยุดบริษัท
// ครึ่งเช้า = 00:00–เริ่มพักเที่ยง · ครึ่งบ่าย = เริ่มพักเที่ยง–24:00 · รายชั่วโมง = ชั่วโมง ÷ ชั่วโมงทำงานต่อวัน
export function leaveSpan(x: LeaveInput, schedule: Schedule | null, hoursPerDay: number, lunch: Lunch = DEFAULT_LUNCH, holidays: ReadonlySet<string> = new Set()) {
  const isWork = (d: string) => !holidays.has(d) && !!schedule && schedule.workDays.includes(isoWeekday(d));
  if (x.unit === 'full') {
    const days = eachDate(x.startDate, x.endDate).filter(isWork).length;
    return { startAt: bkkAt(x.startDate, '00:00'), endAt: bkkAt(addDays(x.endDate, 1), '00:00'), days, hours: null as number | null, error: days ? null : 'ช่วงที่เลือกไม่มีวันทำงาน' };
  }
  if (x.startDate !== x.endDate) return { startAt: new Date(0), endAt: new Date(0), days: 0, hours: null, error: 'ลาครึ่งวัน/รายชั่วโมงต้องเป็นวันเดียว' };
  if (!isWork(x.startDate)) return { startAt: new Date(0), endAt: new Date(0), days: 0, hours: null, error: holidays.has(x.startDate) ? 'วันที่เลือกเป็นวันหยุดบริษัท' : 'วันที่เลือกไม่ใช่วันทำงาน' };
  if (x.unit === 'half') {
    const am = x.halfPart === 'am';
    return { startAt: am ? bkkAt(x.startDate, '00:00') : bkkAt(x.startDate, lunch.start), endAt: am ? bkkAt(x.startDate, lunch.start) : bkkAt(addDays(x.startDate, 1), '00:00'), days: 0.5, hours: null, error: x.halfPart === 'am' || x.halfPart === 'pm' ? null : 'เลือกครึ่งเช้าหรือครึ่งบ่าย' };
  }
  const st = bkkAt(x.startDate, String(x.startTime));
  const en = bkkAt(x.startDate, String(x.endTime));
  const minutes = Math.round((en.getTime() - st.getTime()) / 60000);
  const hours = Math.round((minutes / 60) * 100) / 100;
  const err = !(minutes > 0) ? 'เวลาสิ้นสุดต้องหลังเวลาเริ่ม' : minutes > hoursPerDay * 60 ? `ลารายชั่วโมงได้ไม่เกิน ${hoursPerDay} ชั่วโมง/วัน — ใช้ลาครึ่งวัน/เต็มวันแทน` : null;
  return { startAt: st, endAt: en, days: Math.round((hours / hoursPerDay) * 1000) / 1000, hours, error: err };
}

// วันที่ "ครบ N ปี" นับจากวันเริ่มงาน (เริ่ม 29 ก.พ. → ปีที่ไม่มี 29 ก.พ. ใช้ 28 ก.พ.)
export const anniversary = (startDate: string, years: number) => {
  const y = Number(startDate.slice(0, 4)) + years;
  const md = startDate.slice(5);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return `${y}-${md === '02-29' && !leap ? '02-28' : md}`;
};

// ปีหักสิทธิ์วันลาของวันที่ date (VAL-0017 R15-H11)
// calendar = ปีปฏิทิน · anniversary = นับรอบวันเริ่มงาน (เช่น เริ่ม 2024-05-10 → ปี 2025 = 2025-05-10..2026-05-09) · ไม่มีวันเริ่มงาน = ใช้ปีปฏิทิน
export function leaveYear(basis: string, startDate: string | null, date: string) {
  const y0 = Number(date.slice(0, 4));
  if (basis !== 'anniversary' || !startDate) return { year: y0, from: `${y0}-01-01`, to: `${y0}-12-31`, basis: 'calendar' as const };
  let k = y0 - Number(startDate.slice(0, 4));
  if (date < anniversary(startDate, k)) k -= 1;
  if (k < 0) k = 0;
  const from = anniversary(startDate, k);
  return { year: Number(from.slice(0, 4)), from, to: addDays(anniversary(startDate, k + 1), -1), basis: 'anniversary' as const };
}

// data URL รูป → bytes (รับเฉพาะ jpeg/png/webp ไม่เกิน maxBytes)
export function decodePhoto(dataUrl: unknown, maxBytes: number) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > maxBytes) return null;
  const ok = m[1] === 'jpeg' ? buf[0] === 0xff && buf[1] === 0xd8 : m[1] === 'png' ? buf[0] === 0x89 && buf[1] === 0x50 : buf.subarray(8, 12).toString() === 'WEBP';
  return ok ? { ext: m[1] === 'jpeg' ? 'jpg' : m[1], buf } : null;
}
