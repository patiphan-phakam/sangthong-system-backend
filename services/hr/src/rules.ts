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

export type DayStatus = 'off' | 'not_yet' | 'present' | 'late' | 'absent' | 'working' | 'incomplete';
export const STATUS_LABEL: Record<DayStatus, string> = { off: 'วันหยุด', not_yet: 'ยังไม่มา', present: 'มา', late: 'สาย', absent: 'ขาด', working: 'กำลังทำงาน', incomplete: 'ไม่ได้ลงออก' };

// สรุปวัน: สาย = เข้าแรก > เวลาเข้า + ผ่อนผัน (นาทีนับจากเวลาเข้า) · ขาด = วันทำงานที่ไม่มีลงเข้าเมื่อพ้นวันแล้ว
// (ใบลา/วันหยุดบริษัทเข้ามาในช่วงที่ 2 และ 4)
export function summarizeDay(date: string, schedule: Schedule | null, punches: PunchLite[], now: Date) {
  const ps = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime());
  const workday = !!schedule && schedule.workDays.includes(isoWeekday(date));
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
  let lateMinutes = 0;
  let earlyLeaveMinutes = 0;
  if (workday && firstIn) {
    const start = bkkAt(date, schedule!.startTime).getTime();
    const diff = Math.floor((firstIn.getTime() - start) / 60000);
    lateMinutes = diff > schedule!.graceMinutes ? diff : 0;
  }
  if (workday && lastOut && ps[ps.length - 1].kind === 'out') {
    const end = bkkAt(date, schedule!.endTime).getTime();
    earlyLeaveMinutes = Math.max(0, Math.ceil((end - lastOut.getTime()) / 60000));
  }
  const dayOver = now.getTime() >= bkkAt(date, '23:59').getTime();
  const last = ps.length ? ps[ps.length - 1].kind : null;
  let status: DayStatus;
  if (!firstIn) status = !workday ? 'off' : dayOver ? 'absent' : 'not_yet';
  else if (last !== 'out') status = dayOver ? 'incomplete' : 'working';
  else status = lateMinutes > 0 ? 'late' : 'present';
  // วันหยุดที่มาทำงาน ไม่นับสาย
  return { date, workday, firstIn, lastOut, lateMinutes, earlyLeaveMinutes, breakMinutes, status, late: lateMinutes > 0, punches: ps.length };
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
