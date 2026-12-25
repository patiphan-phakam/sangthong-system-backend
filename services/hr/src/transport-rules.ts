// ตารางขนส่ง + เบี้ยกลับเร็ว (VAL-0025 R23-R1–R4, R23-D1 · SRC-0111 Q-0386) — ฟังก์ชันล้วน มี unit test (transport-rules.spec.ts)
// - คู่ = คนขับ + เด็กรถ หรือคนขับ 2 คน (เด็กรถคู่กันเองไม่ได้ — ต้องมีคนขับ) · สลับคู่ทุกเดือน ไม่ซ้ำคู่เดือนก่อน
// - คนใหม่ (จำทางได้น้อย) จับกับคนที่จำทางได้มาก · สายที่คู่ไม่มีใครจำทาง = เตือน
// - เสมอภาครายเดือน: นับเที่ยวต่อคนต่อระดับสาย ใกล้/กลาง/ไกล — ระบบเสนอ คนจัดแก้ได้

export type Tier = 'near' | 'mid' | 'far';
export const TIERS: Tier[] = ['near', 'mid', 'far'];
export const TIER_LABEL: Record<Tier, string> = { near: 'ใกล้', mid: 'กลาง', far: 'ไกล' };
export const TIER_RANK: Record<Tier, number> = { near: 1, mid: 2, far: 3 };

export interface Member { id: string; name: string; role: 'driver' | 'helper' }
export interface Line { tptlId: string; name: string; tier: Tier; weekdays: number[]; solo: boolean } // weekdays ISO 1=จ. … 7=อา. · solo = ปกติไปคนเดียว
export type Pair = [string] | [string, string];

export const pairKey = (a: string, b?: string) => (b ? [a, b].sort().join('|') : a);
const r2 = (x: number) => Math.round(x * 100) / 100;

// เสนอคู่ของเดือน: คนขับเรียงจำทางได้มาก→น้อย จับเด็กรถเรียงน้อย→มาก, คนขับที่เหลือจับกันเอง (มาก↔น้อย), เหลือคนเดียว = ไปคนเดียว
// ห้ามซ้ำคู่เดือนก่อน — ถ้าชน สลับกับคนถัดไปที่ไม่ชน · ไม่มีทางเลี่ยง = ใช้ได้แต่เตือน
export function proposePairs(members: Member[], knows: Map<string, Set<string>>, prev: Set<string>) {
  const k = (id: string) => knows.get(id)?.size ?? 0;
  const drivers = members.filter((m) => m.role === 'driver').sort((a, b) => k(b.id) - k(a.id) || a.name.localeCompare(b.name));
  const helpers = members.filter((m) => m.role === 'helper').sort((a, b) => k(a.id) - k(b.id) || a.name.localeCompare(b.name));
  const pairs: Pair[] = [];
  const warnings: string[] = [];
  const take = (pool: Member[], a: Member) => {
    if (!pool.length) return null;
    const i = pool.findIndex((x) => !prev.has(pairKey(a.id, x.id)));
    const j = i < 0 ? 0 : i;
    if (i < 0) warnings.push(`${a.name} ต้องคู่ซ้ำกับเดือนก่อน (ไม่มีคนอื่นให้จับ)`);
    return pool.splice(j, 1)[0];
  };
  const restDrivers: Member[] = [];
  for (const d of drivers) {
    const h = take(helpers, d);
    if (h) pairs.push([d.id, h.id]);
    else restDrivers.push(d);
  }
  // เด็กรถที่ไม่มีคนขับจับ = ยังไม่มีคู่ (คนจัดเลือกเอง)
  for (const h of helpers) warnings.push(`เด็กรถ ${h.name} ไม่มีคนขับให้จับคู่`);
  // คนขับที่เหลือ: มาก↔น้อย
  while (restDrivers.length > 1) {
    const a = restDrivers.shift()!;
    const pool = [...restDrivers].reverse();
    const b = take(pool, a)!;
    restDrivers.splice(restDrivers.indexOf(b), 1);
    pairs.push([a.id, b.id]);
  }
  if (restDrivers.length) pairs.push([restDrivers[0].id]);
  return { pairs, warnings };
}

export interface Assignment { date: string; tptlId: string; employeeIds: string[] }
export interface Fairness { [employeeId: string]: { near: number; mid: number; far: number; total: number } }

export const emptyFair = () => ({ near: 0, mid: 0, far: 0, total: 0 });

// วันในเดือน YYYY-MM
export function monthDates(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}
export const isoWeekday = (date: string) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

// เสนอตารางทั้งเดือน: วันที่ไม่ใช่วันหยุด → สายที่วิ่งวันนั้น (ตาม weekdays) → เรียงไกลก่อน → ให้คู่ที่ (1) ยังไม่ได้งานวันนั้น
// (2) มีคนจำทางสายนั้น (3) ได้สายระดับนั้นน้อยสุดในเดือน (4) งานรวมน้อยสุด — คนลา (offBy) ตัดออก ถ้าคู่เหลือคนเดียว = ไปคนเดียว + เตือน
export function proposeRoster(opt: {
  month: string;
  lines: Line[];
  pairs: Pair[];
  knows: Map<string, Set<string>>;
  holidays: Set<string>;
  offBy: Map<string, Set<string>>; // date → employeeIds ลา/รอลา
  names: Map<string, string>;
  fixed?: Assignment[]; // วันที่ผ่านไปแล้ว/ที่คนจัดล็อกไว้ — นับเข้าเสมอภาค ไม่เสนอทับ
}) {
  const fair: Fairness = {};
  const tierOf = new Map(opt.lines.map((l) => [l.tptlId, l.tier]));
  const bump = (ids: string[], t: Tier) => {
    for (const id of ids) {
      const f = (fair[id] ??= emptyFair());
      f[t]++;
      f.total++;
    }
  };
  const fixedKey = new Set((opt.fixed || []).map((a) => `${a.date}|${a.tptlId}`));
  for (const a of opt.fixed || []) {
    const t = tierOf.get(a.tptlId);
    if (t) bump(a.employeeIds, t);
  }
  const out: Assignment[] = [];
  const warnings: { date: string; tptlId?: string; message: string }[] = [];
  const nm = (id: string) => opt.names.get(id) || id;
  for (const date of monthDates(opt.month)) {
    if (opt.holidays.has(date)) continue;
    const wd = isoWeekday(date);
    const lines = opt.lines.filter((l) => l.weekdays.includes(wd) && !fixedKey.has(`${date}|${l.tptlId}`)).sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || a.name.localeCompare(b.name));
    if (!lines.length) continue;
    const off = opt.offBy.get(date) || new Set<string>();
    const busy = new Set((opt.fixed || []).filter((a) => a.date === date).flatMap((a) => a.employeeIds));
    const units = opt.pairs
      .map((p) => p.filter((id) => !off.has(id) && !busy.has(id)))
      .filter((u) => u.length > 0);
    for (const p of opt.pairs) {
      const gone = p.filter((id) => off.has(id));
      if (gone.length && gone.length < p.length) warnings.push({ date, message: `${gone.map(nm).join(', ')} ลา — คู่เหลือ ${p.filter((id) => !off.has(id)).map(nm).join(', ')} คนเดียว` });
    }
    const used = new Set<number>();
    for (const l of lines) {
      let best = -1;
      let bestScore = Infinity;
      units.forEach((u, i) => {
        if (used.has(i)) return;
        const know = u.some((id) => opt.knows.get(id)?.has(l.tptlId));
        const tierCount = Math.max(...u.map((id) => fair[id]?.[l.tier] ?? 0));
        const total = Math.max(...u.map((id) => fair[id]?.total ?? 0));
        const sizeFit = l.solo ? (u.length === 1 ? 0 : 1) : u.length === 2 ? 0 : 1;
        const score = (know ? 0 : 10000) + tierCount * 100 + total + sizeFit * 0.5 + i * 0.001;
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      });
      if (best < 0) {
        warnings.push({ date, tptlId: l.tptlId, message: `สาย ${l.name} ไม่มีคู่ว่าง` });
        continue;
      }
      used.add(best);
      const ids = units[best];
      if (!ids.some((id) => opt.knows.get(id)?.has(l.tptlId))) warnings.push({ date, tptlId: l.tptlId, message: `สาย ${l.name}: ${ids.map(nm).join(', ')} ยังไม่มีใครจำทาง` });
      out.push({ date, tptlId: l.tptlId, employeeIds: [...ids] });
      bump(ids, l.tier);
    }
  }
  return { assignments: out, warnings, fairness: fair };
}

// ตรวจตารางที่คนจัดแก้แล้ว — คืนคำเตือน (ไม่บล็อก ยกเว้นข้อมูลผิดรูป)
export function checkRoster(opt: { assignments: Assignment[]; lines: Map<string, Line>; knows: Map<string, Set<string>>; offBy: Map<string, Set<string>>; names: Map<string, string>; prevPairs: Set<string>; roles: Map<string, 'driver' | 'helper'> }) {
  const warnings: { date: string; tptlId?: string; message: string }[] = [];
  const nm = (id: string) => opt.names.get(id) || id;
  const perDay = new Map<string, Map<string, string>>();
  for (const a of opt.assignments) {
    const l = opt.lines.get(a.tptlId);
    const name = l?.name || a.tptlId;
    const day = perDay.get(a.date) ?? perDay.set(a.date, new Map()).get(a.date)!;
    for (const id of a.employeeIds) {
      if (day.has(id)) warnings.push({ date: a.date, tptlId: a.tptlId, message: `${nm(id)} อยู่ 2 สายในวันเดียว (${day.get(id)}, ${name})` });
      else day.set(id, name);
      if (opt.offBy.get(a.date)?.has(id)) warnings.push({ date: a.date, tptlId: a.tptlId, message: `${nm(id)} ลาวันนี้ — เลือกคนแทน` });
    }
    if (!a.employeeIds.some((id) => opt.roles.get(id) === 'driver')) warnings.push({ date: a.date, tptlId: a.tptlId, message: `สาย ${name} ไม่มีคนขับ` });
    if (!a.employeeIds.some((id) => opt.knows.get(id)?.has(a.tptlId))) warnings.push({ date: a.date, tptlId: a.tptlId, message: `สาย ${name}: ไม่มีใครจำทาง` });
    if (a.employeeIds.length === 2 && opt.prevPairs.has(pairKey(a.employeeIds[0], a.employeeIds[1]))) warnings.push({ date: a.date, tptlId: a.tptlId, message: `${a.employeeIds.map(nm).join(' + ')} เป็นคู่เดียวกับเดือนก่อน` });
  }
  return warnings;
}

export function fairnessOf(assignments: { employeeIds: string[]; tier: Tier | null }[]) {
  const fair: Fairness = {};
  for (const a of assignments) {
    if (!a.tier) continue;
    for (const id of a.employeeIds) {
      const f = (fair[id] ??= emptyFair());
      f[a.tier]++;
      f.total++;
    }
  }
  return fair;
}

// เบี้ยกลับเร็ว (R22-D1 หมายเหตุ + R23-D1 + R24-D1): นาทีละ rate นับจากเวลาเช็กอินกลับถึงร้าน ถึง until (18:00)
// หรือเวลาลงออกงานของวันนั้น ถ้าออกก่อน (อะไรถึงก่อน) · ไม่มีเพดานต่อวัน
// เฉพาะวันที่เที่ยวของคนนั้น (ต่อคัน/รอบ) มียอดส่งเกิน minTotal · ไปสองคน = ได้คนละเต็ม · หลายเที่ยว = ใช้เที่ยวที่ยอดสูงสุด
export function earlyReturnDaily(
  s: { perMinute: number; until: string; minTotal: number },
  checkins: { date: string; time: string }[], // HH:mm เวลาไทย (รายการล่าสุดของวัน)
  trips: { date: string; total: number; label: string }[],
  clockOuts: Map<string, string> = new Map(), // date → HH:mm ลงออกงานล่าสุดของวัน (เวลาไทย)
) {
  const [uh, um] = s.until.split(':').map(Number);
  const untilMin = uh * 60 + um;
  const best = new Map<string, { total: number; label: string }>();
  for (const t of trips) {
    const c = best.get(t.date);
    if (!c || t.total > c.total) best.set(t.date, { total: t.total, label: t.label });
  }
  const out: { date: string; amount: number; minutes: number; detail: string }[] = [];
  for (const c of checkins) {
    const t = best.get(c.date);
    if (!t || !(t.total > s.minTotal)) continue;
    const [h, m] = c.time.split(':').map(Number);
    const co = clockOuts.get(c.date);
    let endMin = untilMin;
    let endNote = '';
    if (co) {
      const [oh, om] = co.split(':').map(Number);
      if (oh * 60 + om < untilMin) { endMin = oh * 60 + om; endNote = ` · ออกงาน ${co}`; }
    }
    const minutes = endMin - (h * 60 + m);
    if (minutes <= 0) continue;
    out.push({ date: c.date, minutes, amount: r2(minutes * s.perMinute), detail: `กลับ ${c.time}${endNote} · ${minutes} นาที · ${t.label} ยอด ${Math.round(t.total).toLocaleString('th-TH')}` });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
