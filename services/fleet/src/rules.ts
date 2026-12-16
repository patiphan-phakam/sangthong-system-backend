// กฎธุรกิจระบบรถ (VAL-0009) — ฟังก์ชันล้วน ทดสอบได้ใน rules.spec.ts

export type Level = 'ok' | 'soon' | 'due' | 'overdue';

const DAY = 86400000;
export const daysBetween = (from: Date, to: Date) => Math.floor((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / DAY);

export function addMonths(d: Date, months: number): Date {
  const r = new Date(d.getTime());
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + months);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
}

export interface Plan {
  kmInterval: number | null;
  monthInterval: number | null;
}
export interface LastDone {
  doneAt: Date;
  mileage: number | null;
}

// รอบบำรุง: นับจากครั้งล่าสุด (ไม่เคยทำ = นับจากวันได้รถ/ไมล์ 0) — กม. หรือ เดือน ถึงอันไหนก่อน
// ใกล้ถึง = เหลือ ≤ remindKm กม. หรือ ≤ remindDays วัน
export function maintenanceDue(
  plan: Plan,
  last: LastDone | null,
  now: Date,
  currentMileage: number,
  opts: { remindKm: number; remindDays: number; since?: Date | null },
) {
  const baseDate = last?.doneAt ?? opts.since ?? null;
  const baseKm = last?.mileage ?? (last ? null : 0);
  const dueKm = plan.kmInterval && baseKm !== null ? baseKm + plan.kmInterval : null;
  const dueDate = plan.monthInterval && baseDate ? addMonths(baseDate, plan.monthInterval) : null;
  const kmLeft = dueKm !== null ? dueKm - currentMileage : null;
  const daysLeft = dueDate ? daysBetween(now, dueDate) : null;
  const lv = (left: number | null, remind: number): Level => (left === null ? 'ok' : left < 0 ? 'overdue' : left === 0 ? 'due' : left <= remind ? 'soon' : 'ok');
  const order: Level[] = ['ok', 'soon', 'due', 'overdue'];
  const a = lv(kmLeft, opts.remindKm), b = lv(daysLeft, opts.remindDays);
  const level = order.indexOf(a) >= order.indexOf(b) ? a : b;
  return { dueKm, dueDate, kmLeft, daysLeft, level, by: level === 'ok' ? null : order.indexOf(a) >= order.indexOf(b) ? 'km' : 'time' };
}

// เอกสารมีวันหมด: เตือนเมื่อเหลือ ≤ วันแรกในรายการ (เช่น 30) — ระดับ soon; ≤ จุดสุดท้าย (เช่น 7) = due; เลยวัน = overdue
// repeatDays: หลังเลยกำหนดแสดงเตือนเฉพาะวันที่ครบรอบซ้ำ (สำหรับเตือนแบบรายครั้ง) — ในรายการแจ้งเตือนยังคงแสดงตลอด
export function expiryLevel(expiry: Date | null, now: Date, remindDays: number[]): { level: Level; daysLeft: number | null } {
  if (!expiry) return { level: 'ok', daysLeft: null };
  const left = daysBetween(now, expiry);
  if (left < 0) return { level: 'overdue', daysLeft: left };
  const sorted = [...remindDays].filter((x) => x >= 0).sort((a, b) => b - a);
  if (!sorted.length) return { level: left === 0 ? 'due' : 'ok', daysLeft: left };
  if (left <= sorted[sorted.length - 1] || left === 0) return { level: 'due', daysLeft: left };
  if (left <= sorted[0]) return { level: 'soon', daysLeft: left };
  return { level: 'ok', daysLeft: left };
}

// เลขไมล์ผิดปกติ: น้อยกว่าครั้งก่อน หรือเพิ่มเกิน maxPerDay กม./วัน (นับอย่างน้อย 1 วัน) → ต้องยืนยัน
export function mileageAnomaly(prev: { at: Date; mileage: number } | null, at: Date, mileage: number, maxPerDay: number): string | null {
  if (!prev) return null;
  if (mileage < prev.mileage) return `ไมล์ลดลงจาก ${prev.mileage} เป็น ${mileage}`;
  const days = Math.max(1, (at.getTime() - prev.at.getTime()) / DAY);
  const jump = mileage - prev.mileage;
  if (jump > maxPerDay * days) return `ไมล์เพิ่ม ${jump} กม. ใน ${Math.round(days * 10) / 10} วัน (เกิน ${maxPerDay} กม./วัน)`;
  return null;
}

// อัตราสิ้นเปลือง: เติมเต็มถังสองครั้งติดกัน → (ไมล์ต่าง) / (ลิตรของครั้งหลัง + ครั้งไม่เต็มถังระหว่างนั้น)
export interface Fill {
  at: Date;
  mileage: number | null;
  liters: number | null;
  fullTank: boolean;
}
export function fuelEfficiency(fills: Fill[]): { at: Date; km: number; liters: number; kmPerL: number }[] {
  const list = [...fills].filter((f) => f.mileage !== null && f.liters !== null).sort((a, b) => a.at.getTime() - b.at.getTime());
  const out: { at: Date; km: number; liters: number; kmPerL: number }[] = [];
  let start: Fill | null = null;
  let liters = 0;
  for (const f of list) {
    if (start) liters += Number(f.liters);
    if (f.fullTank) {
      if (start && liters > 0 && f.mileage! > start.mileage!) {
        const km = f.mileage! - start.mileage!;
        out.push({ at: f.at, km, liters: Math.round(liters * 100) / 100, kmPerL: Math.round((km / liters) * 100) / 100 });
      }
      start = f;
      liters = 0;
    }
  }
  return out;
}

// ผิดจากค่าเฉลี่ยของคันเกิน pct% (ต้องมีอย่างน้อย 3 ช่วงก่อนหน้า)
export function fuelOutlier(history: number[], latest: number, pct: number): boolean {
  if (history.length < 3) return false;
  const avg = history.reduce((s, x) => s + x, 0) / history.length;
  return avg > 0 && Math.abs(latest - avg) / avg > pct / 100;
}

export const REPAIR_FLOW: Record<string, string[]> = {
  pending: ['approved', 'rejected', 'cancelled'],
  approved: ['in_repair', 'done', 'cancelled'],
  in_repair: ['done'],
  rejected: [],
  done: [],
  cancelled: [],
};
export const canMove = (from: string, to: string) => (REPAIR_FLOW[from] || []).includes(to);

export const lineTotal = (lines: { qty?: number; price?: number }[]) =>
  Math.round(lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.price || 0), 0) * 100) / 100;
