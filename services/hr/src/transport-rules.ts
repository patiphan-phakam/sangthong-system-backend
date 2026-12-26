// ตารางขนส่ง + เบี้ยกลับเร็ว (VAL-0025 R23-R1–R4, R23-D1 · SRC-0111 Q-0386) — ฟังก์ชันล้วน มี unit test (transport-rules.spec.ts)
// - คู่ = คนขับ + เด็กรถ หรือคนขับ 2 คน (เด็กรถคู่กันเองไม่ได้ — ต้องมีคนขับ) · สลับคู่ทุกเดือน ไม่ซ้ำคู่เดือนก่อน
// - คนใหม่ (จำทางได้น้อย) จับกับคนที่จำทางได้มาก · สายที่คู่ไม่มีใครจำทาง = เตือน
// - เสมอภาครายเดือน: นับเที่ยวต่อคนต่อระดับสาย ใกล้/กลาง/ไกล — ระบบเสนอ คนจัดแก้ได้

export type Tier = 'near' | 'mid' | 'far';
export const TIERS: Tier[] = ['near', 'mid', 'far'];
export const TIER_LABEL: Record<Tier, string> = { near: 'ใกล้', mid: 'กลาง', far: 'ไกล' };
export const TIER_RANK: Record<Tier, number> = { near: 1, mid: 2, far: 3 };

export interface Member { id: string; name: string; role: 'driver' | 'helper' }
// รอบวิ่งของสาย (SRC-0114 ตารางจริง): วัน (ISO 1=จ. … 7=อา.) · ทุกกี่สัปดาห์ (every > 1 นับจากสัปดาห์ของ start)
// crew: auto = ไปคู่ถ้าคู่พอ ไม่พอ = คนเดียว · pair = คู่ · solo = คนเดียว · joinWith = วันนี้รวมเที่ยวกับสายนั้น (คนชุดเดียว นับเที่ยวเดียว)
export type Crew = 'auto' | 'pair' | 'solo';
export interface Run { wd: number; every: number; start?: string | null; crew: Crew; joinWith?: string | null }
export interface Line { tptlId: string; name: string; tier: Tier; schedule: Run[]; fixedIds?: string[] } // fixedIds = คนประจำสาย ไปทุกครั้งที่สายวิ่ง (เพิ่มจากคู่/คนที่ระบบเลือก)
export const CREWS: Crew[] = ['auto', 'pair', 'solo'];

// แปลงจากแบบเดิม (weekdays + solo) — สายที่ยังไม่มี schedule
export function legacySchedule(weekdays: number[], solo: boolean): Run[] {
  return [...new Set(weekdays)].sort().map((wd) => ({ wd, every: 1, crew: solo ? 'solo' : 'auto' }));
}

// ตรวจ/ทำความสะอาด schedule ที่รับมา — คืน null ถ้าผิดรูป
export function cleanSchedule(raw: unknown, selfId: string): Run[] | null {
  if (!Array.isArray(raw) || raw.length > 14) return null;
  const out: Run[] = [];
  const seen = new Set<number>();
  for (const r of raw as any[]) {
    const wd = Number(r?.wd);
    const every = r?.every == null ? 1 : Number(r.every);
    if (!Number.isInteger(wd) || wd < 1 || wd > 7 || seen.has(wd)) return null;
    if (!Number.isInteger(every) || every < 1 || every > 8) return null;
    const crew: Crew = CREWS.includes(r?.crew) ? r.crew : 'auto';
    const start = typeof r?.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.start) ? r.start : null;
    if (every > 1 && !start) return null;
    if (start && isoWeekday(start) !== wd) return null;
    const joinWith = typeof r?.joinWith === 'string' && r.joinWith && r.joinWith !== selfId ? r.joinWith.slice(0, 100) : null;
    seen.add(wd);
    out.push({ wd, every, ...(every > 1 ? { start } : {}), crew, ...(joinWith ? { joinWith } : {}) });
  }
  return out.sort((a, b) => a.wd - b.wd);
}

const weekNo = (date: string) => Math.floor((Date.parse(`${date}T00:00:00Z`) / 864e5 + 3) / 7); // สัปดาห์เริ่มจันทร์
// รอบที่สายวิ่งวันนี้ (null = ไม่วิ่ง)
export function runOn(line: Line, date: string): Run | null {
  const r = line.schedule.find((x) => x.wd === isoWeekday(date));
  if (!r) return null;
  if (r.every > 1 && r.start && (((weekNo(date) - weekNo(r.start)) % r.every) + r.every) % r.every !== 0) return null;
  return r;
}

// สายที่วิ่งวันนี้ + สายไหนรวมเที่ยวกับสายไหน (สายหลักต้องวิ่งวันนั้นด้วย ไม่งั้นถือว่าวิ่งเอง)
export function linesOn(lines: Line[], date: string) {
  const running = lines.map((l) => ({ line: l, run: runOn(l, date) })).filter((x): x is { line: Line; run: Run } => !!x.run);
  const ids = new Set(running.map((x) => x.line.tptlId));
  const joinOf = new Map<string, string>();
  for (const x of running) {
    let to = x.run.joinWith;
    const guard = new Set([x.line.tptlId]);
    // ตามสายที่รวมต่อกันไปจนถึงสายหลัก (กันวน)
    while (to && ids.has(to) && !guard.has(to)) {
      guard.add(to);
      const next = running.find((y) => y.line.tptlId === to)!.run.joinWith;
      if (!next || !ids.has(next) || guard.has(next)) break;
      to = next;
    }
    if (to && ids.has(to) && to !== x.line.tptlId) joinOf.set(x.line.tptlId, to);
  }
  // วน (ก รวมกับ ข และ ข รวมกับ ก) → รหัสน้อยกว่าเป็นสายหลัก
  for (const [a, b] of [...joinOf]) if (joinOf.has(b)) joinOf.delete(a < b ? a : b);
  return { running, joinOf };
}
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

// เสนอตารางทั้งเดือน (SRC-0114): วันที่ไม่ใช่วันหยุด → สายที่วิ่งวันนั้น (รอบวิ่ง: วัน/ทุกกี่สัปดาห์) → สายที่รวมเที่ยวใช้คนชุดเดียวกับสายหลัก
// คนประจำสายจองก่อน → สายแบบคู่ (ไกลก่อน) ได้คู่ → สาย auto ได้คู่ถ้าคู่ที่เหลือพอทุกสาย ไม่งั้นไปคนเดียว → สายคนเดียวได้คนขับรายคน
// เลือกคู่/คนที่ (1) จำทาง (2) ได้สายระดับนั้นน้อยสุดในเดือน (3) งานรวมน้อยสุด — คนลา (offBy) ตัดออก ถ้าคู่เหลือคนเดียว = ไปคนเดียว + เตือน
export function proposeRoster(opt: {
  month: string;
  lines: Line[];
  pairs: Pair[];
  knows: Map<string, Set<string>>;
  holidays: Set<string>;
  offBy: Map<string, Set<string>>; // date → employeeIds ลา/รอลา
  names: Map<string, string>;
  roles?: Map<string, 'driver' | 'helper'>; // ไม่ส่ง = ทุกคนขับได้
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
    // สายที่รวมเที่ยวกับสายอื่นวันนั้นไม่นับซ้ำ
    if (t && !linesOn(opt.lines, a.date).joinOf.has(a.tptlId)) bump(a.employeeIds, t);
  }
  const out: Assignment[] = [];
  const warnings: { date: string; tptlId?: string; message: string }[] = [];
  const nm = (id: string) => opt.names.get(id) || id;
  const canDrive = (id: string) => !opt.roles || opt.roles.get(id) !== 'helper';
  const knowsLine = (id: string, l: Line) => !!opt.knows.get(id)?.has(l.tptlId);
  const score = (ids: string[], l: Line, i: number) => {
    const know = ids.some((id) => knowsLine(id, l));
    const tierCount = Math.max(...ids.map((id) => fair[id]?.[l.tier] ?? 0));
    const total = Math.max(...ids.map((id) => fair[id]?.total ?? 0));
    return (know ? 0 : 10000) + tierCount * 100 + total + i * 0.001;
  };
  for (const date of monthDates(opt.month)) {
    if (opt.holidays.has(date)) continue;
    const { running, joinOf } = linesOn(opt.lines, date);
    const todo = running.filter((x) => !fixedKey.has(`${date}|${x.line.tptlId}`) && !joinOf.has(x.line.tptlId));
    if (!todo.length) continue;
    const off = opt.offBy.get(date) || new Set<string>();
    const busy = new Set((opt.fixed || []).filter((a) => a.date === date).flatMap((a) => a.employeeIds));
    // คนประจำสาย จองก่อน
    const crewOf = new Map<string, string[]>();
    for (const { line } of todo) {
      const ids: string[] = [];
      for (const id of line.fixedIds || []) {
        if (off.has(id)) warnings.push({ date, tptlId: line.tptlId, message: `คนประจำสาย ${line.name} (${nm(id)}) ลาวันนี้` });
        else if (busy.has(id)) warnings.push({ date, tptlId: line.tptlId, message: `${nm(id)} ประจำหลายสายวันเดียวกัน — ไปสาย ${line.name} ไม่ได้` });
        else {
          ids.push(id);
          busy.add(id);
        }
      }
      crewOf.set(line.tptlId, ids);
    }
    const units = opt.pairs.map((p) => p.filter((id) => !off.has(id) && !busy.has(id))).filter((u) => u.length > 0);
    for (const p of opt.pairs) {
      const gone = p.filter((id) => off.has(id));
      if (gone.length && gone.length < p.length) warnings.push({ date, message: `${gone.map(nm).join(', ')} ลา — คู่เหลือ ${p.filter((id) => !off.has(id)).map(nm).join(', ')} คนเดียว` });
    }
    const byTier = (a: { line: Line }, b: { line: Line }) => TIER_RANK[b.line.tier] - TIER_RANK[a.line.tier] || a.line.name.localeCompare(b.line.name);
    const pairLines = todo.filter((x) => x.run.crew === 'pair').sort(byTier);
    const autoLines = todo.filter((x) => x.run.crew === 'auto').sort(byTier);
    const soloLines = todo.filter((x) => x.run.crew === 'solo').sort(byTier);
    const usedUnit = new Set<number>();
    const taken = new Set<string>();
    const pickUnit = (l: Line) => {
      let best = -1;
      let bestScore = Infinity;
      units.forEach((u, i) => {
        if (usedUnit.has(i)) return;
        const sc = score(u, l, i) + (u.length === 2 ? 0 : 0.5);
        if (sc < bestScore) {
          bestScore = sc;
          best = i;
        }
      });
      return best;
    };
    const giveUnit = (l: Line, i: number) => {
      usedUnit.add(i);
      for (const id of units[i]) taken.add(id);
      crewOf.get(l.tptlId)!.push(...units[i]);
    };
    const missing: Line[] = [];
    for (const { line } of pairLines) {
      const i = pickUnit(line);
      if (i < 0) missing.push(line);
      else giveUnit(line, i);
    }
    // auto: หาจำนวนสายที่ไปคู่ได้มากสุด k โดยคนขับที่เหลือยังพอให้สายที่เหลือ (auto ที่เหลือ + คนเดียว) ไปได้สายละคน → สายไกล k สายแรกไปคู่ ที่เหลือคนเดียว
    const soloNeed = soloLines.length;
    const freeUnits = units.filter((_, x) => !usedUnit.has(x));
    const drivable = freeUnits.flat().filter(canDrive).length;
    // คู่หนึ่งใช้คนขับเท่าที่มีในคู่ (คนขับ + เด็กรถ = 1, คนขับ 2 คน = 2) — ประมาณจากคู่ที่ใช้คนขับน้อยก่อน
    const drvPerUnit = freeUnits.map((u) => u.filter(canDrive).length).sort((x, y) => x - y);
    let k = Math.min(freeUnits.length, autoLines.length);
    while (k > 0 && drivable - drvPerUnit.slice(0, k).reduce((n, x) => n + x, 0) < autoLines.length - k + soloNeed) k--;
    const autoSolo: Line[] = [];
    autoLines.forEach(({ line }, n) => {
      const i = n < k ? pickUnit(line) : -1;
      if (i >= 0) giveUnit(line, i);
      else autoSolo.push(line);
    });
    // คนเดียว: เลือกรายคน (ขับได้) จากคู่ที่ยังไม่ได้งาน — แยกคู่ได้
    for (const line of [...soloLines.map((x) => x.line), ...autoSolo].sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || a.name.localeCompare(b.name))) {
      const crew = crewOf.get(line.tptlId)!; // คนประจำสาย = คนเพิ่ม — ยังต้องมีคนไปตามรอบ (คู่/คนเดียว)
      let best: string | null = null;
      let bestScore = Infinity;
      units.forEach((u, i) => {
        if (usedUnit.has(i) && u.every((id) => taken.has(id))) return;
        for (const id of u) {
          if (taken.has(id) || !canDrive(id)) continue;
          const sc = score([id], line, i);
          if (sc < bestScore) {
            bestScore = sc;
            best = id;
          }
        }
      });
      if (!best) {
        missing.push(line);
        continue;
      }
      taken.add(best);
      crew.push(best);
    }
    for (const l of missing) warnings.push({ date, tptlId: l.tptlId, message: `สาย ${l.name} ไม่มีคนว่าง${(crewOf.get(l.tptlId) || []).length ? ' (มีแต่คนประจำสาย)' : ''}` });
    for (const { line } of todo) {
      const ids = crewOf.get(line.tptlId)!;
      if (!ids.length) continue;
      if (!ids.some((id) => knowsLine(id, line))) warnings.push({ date, tptlId: line.tptlId, message: `สาย ${line.name}: ${ids.map(nm).join(', ')} ยังไม่มีใครจำทาง` });
      out.push({ date, tptlId: line.tptlId, employeeIds: [...ids] });
      bump(ids, line.tier);
    }
    // สายที่รวมเที่ยว = คนชุดเดียวกับสายหลัก (ไม่นับเสมอภาคซ้ำ)
    for (const [sub, main] of joinOf) {
      if (fixedKey.has(`${date}|${sub}`)) continue;
      const m = out.find((a) => a.date === date && a.tptlId === main) || (opt.fixed || []).find((a) => a.date === date && a.tptlId === main);
      if (m) out.push({ date, tptlId: sub, employeeIds: [...m.employeeIds] });
    }
  }
  return { assignments: out, warnings, fairness: fair };
}

// ตรวจตารางที่คนจัดแก้แล้ว — คืนคำเตือน (ไม่บล็อก ยกเว้นข้อมูลผิดรูป)
export function checkRoster(opt: { assignments: Assignment[]; lines: Map<string, Line>; knows: Map<string, Set<string>>; offBy: Map<string, Set<string>>; names: Map<string, string>; prevPairs: Set<string>; roles: Map<string, 'driver' | 'helper'> }) {
  const warnings: { date: string; tptlId?: string; message: string }[] = [];
  const nm = (id: string) => opt.names.get(id) || id;
  const perDay = new Map<string, Map<string, { name: string; tptlId: string }>>();
  const lineList = [...opt.lines.values()];
  const joins = new Map<string, Map<string, string>>();
  const joinOn = (date: string) => joins.get(date) ?? joins.set(date, linesOn(lineList, date).joinOf).get(date)!;
  for (const a of opt.assignments) {
    const l = opt.lines.get(a.tptlId);
    const name = l?.name || a.tptlId;
    const day = perDay.get(a.date) ?? perDay.set(a.date, new Map()).get(a.date)!;
    const j = joinOn(a.date);
    for (const id of a.employeeIds) {
      const prev = day.get(id);
      // สายที่รวมเที่ยวกัน (ตามรอบวิ่ง) ไม่นับว่าอยู่ 2 สาย
      const sameTrip = !!prev && (j.get(a.tptlId) === prev.tptlId || j.get(prev.tptlId) === a.tptlId || (j.has(a.tptlId) && j.get(a.tptlId) === j.get(prev.tptlId)));
      if (prev && !sameTrip) warnings.push({ date: a.date, tptlId: a.tptlId, message: `${nm(id)} อยู่ 2 สายในวันเดียว (${prev.name}, ${name})` });
      else if (!prev) day.set(id, { name, tptlId: a.tptlId });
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

// เสมอภาคจากตาราง — สายที่รวมเที่ยวกับสายอื่นวันนั้น (ตามรอบวิ่ง) ไม่นับซ้ำ
export function rosterFairness(assignments: Assignment[], lines: Line[]) {
  const tier = new Map(lines.map((l) => [l.tptlId, l.tier]));
  const joins = new Map<string, Map<string, string>>();
  const joinOn = (date: string) => joins.get(date) ?? joins.set(date, linesOn(lines, date).joinOf).get(date)!;
  return fairnessOf(assignments.filter((a) => !joinOn(a.date).has(a.tptlId)).map((a) => ({ employeeIds: a.employeeIds, tier: tier.get(a.tptlId) ?? null })));
}

const WD_SHORT = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'];
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
const sameSet = (x: string[], y: string[]) => x.length === y.length && [...x].sort().join() === [...y].sort().join();

// "ตั้งค่าอัตโนมัติ" (SRC-0114) — อ่านตารางที่คีย์ไว้ 1 เดือน (เช่น ลอกจากตารางกระดาษ) แล้วเดารอบวิ่งของแต่ละสาย:
// วันที่วิ่ง · ทุกกี่สัปดาห์ (ระยะห่างเป็นจังหวะ เช่น เว้นสัปดาห์) · คู่/คนเดียว (ทุกครั้งของวันนั้น — ปนกัน = อัตโนมัติ)
// · รวมเที่ยว (คนชุดเดียวกับสายอื่นวันเดียวกัน ≥ 80% — รหัสมากกว่ารวมเข้ารหัสน้อยกว่า) · คนประจำสาย (ไม่อยู่ในคู่ของเดือน และไป ≥ 80% ของครั้งที่สายวิ่ง)
// คืนข้อเสนอ — คนจัดดูก่อนกดใช้
export function learnSchedule(opt: { month: string; assignments: Assignment[]; pairs: Pair[]; holidays: Set<string> }) {
  const inPair = new Set(opt.pairs.flat());
  const byLine = new Map<string, Assignment[]>();
  const byDate = new Map<string, Assignment[]>();
  for (const a of opt.assignments) {
    (byLine.get(a.tptlId) ?? byLine.set(a.tptlId, []).get(a.tptlId)!).push(a);
    (byDate.get(a.date) ?? byDate.set(a.date, []).get(a.date)!).push(a);
  }
  const workDays = monthDates(opt.month).filter((d) => !opt.holidays.has(d));
  const out: { tptlId: string; schedule: Run[]; fixedIds: string[]; notes: string[] }[] = [];
  for (const [tptlId, rows] of [...byLine].sort(([a], [b]) => a.localeCompare(b))) {
    const notes: string[] = [];
    const count = new Map<string, number>();
    for (const r of rows) for (const id of r.employeeIds) count.set(id, (count.get(id) || 0) + 1);
    const fixedIds = inPair.size ? [...count].filter(([id, c]) => !inPair.has(id) && c >= Math.ceil(rows.length * 0.8)).map(([id]) => id) : [];
    const schedule: Run[] = [];
    for (let wd = 1; wd <= 7; wd++) {
      const mine = rows.filter((r) => isoWeekday(r.date) === wd).sort((a, b) => a.date.localeCompare(b.date));
      if (!mine.length) continue;
      const possible = workDays.filter((d) => isoWeekday(d) === wd).length;
      let every = 1;
      let start: string | null = null;
      if (mine.length >= 2) {
        const g = mine.slice(1).reduce((acc, r) => gcd(acc, weekNo(r.date) - weekNo(mine[0].date)), 0);
        if (g > 1) {
          every = g;
          start = mine[0].date;
        }
      } else if (possible >= 3) notes.push(`${WD_SHORT[wd - 1]} มีครั้งเดียวในเดือน — ตั้งเป็นทุกสัปดาห์ (แก้ได้)`);
      const sizes = mine.map((r) => r.employeeIds.filter((id) => !fixedIds.includes(id)).length);
      const solo = sizes.filter((n) => n <= 1).length;
      const crew: Crew = solo === sizes.length ? 'solo' : solo === 0 ? 'pair' : 'auto';
      const partners = new Map<string, number>();
      for (const r of mine) for (const o of byDate.get(r.date) || []) if (o.tptlId !== tptlId && sameSet(o.employeeIds, r.employeeIds)) partners.set(o.tptlId, (partners.get(o.tptlId) || 0) + 1);
      const partner = [...partners].filter(([, c]) => c >= Math.ceil(mine.length * 0.8)).map(([id]) => id).sort()[0];
      const joinWith = partner && partner < tptlId ? partner : null;
      schedule.push({ wd, every, ...(start ? { start } : {}), crew, ...(joinWith ? { joinWith } : {}) });
    }
    out.push({ tptlId, schedule, fixedIds, notes });
  }
  return out;
}
