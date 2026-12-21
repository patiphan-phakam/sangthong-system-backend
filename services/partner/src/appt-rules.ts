// กฎตารางนัด (ไม่แตะ DB) — แบ่งช่วงว่างเป็นช่อง, ตัดช่องที่ไม่ว่าง/อยู่นอกเวลาที่จองได้
// เวลาในระบบเป็นเวลาไทยเสมอ (UTC+7 ไม่มีเวลาออมแสง)
import { need } from './common/http';

export const TZ_OFFSET = '+07:00';
export interface ApptSettings { maxAdvanceDays: number; minLeadHours: number }
// ค่าตั้งต้น (ร้านแก้ได้ที่หน้าตารางนัด): จองล่วงหน้าได้ไม่เกิน 60 วัน, ต้องจองก่อนเวลานัดอย่างน้อย 1 ชม.
export const DEFAULT_SETTINGS: ApptSettings = { maxAdvanceDays: 60, minLeadHours: 1 };

export function cleanSettings(v: any): ApptSettings {
  const int = (x: any, def: number, min: number, max: number) => {
    const n = Math.round(Number(x));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  };
  return { maxAdvanceDays: int(v?.maxAdvanceDays, DEFAULT_SETTINGS.maxAdvanceDays, 1, 365), minLeadHours: int(v?.minLeadHours, DEFAULT_SETTINGS.minLeadHours, 0, 168) };
}

// "2026-12-25" + "09:30" → Date (เวลาไทย)
export function thaiTime(date: unknown, time: unknown, field = 'เวลา'): Date {
  need(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date), `${field}: วันที่ต้องเป็น YYYY-MM-DD`);
  need(typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time), `${field}: เวลาต้องเป็น HH:mm`);
  const d = new Date(`${date}T${time}:00${TZ_OFFSET}`);
  need(!isNaN(d.getTime()), `${field} ไม่ถูกต้อง`);
  return d;
}

// วันที่ไทย (YYYY-MM-DD) ของเวลานั้น
export const thaiDate = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
export const thaiHm = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(11, 16);

export interface Span { startAt: Date; endAt: Date }
export const overlaps = (a: Span, b: Span) => a.startAt < b.endAt && b.startAt < a.endAt;

// ช่องทั้งหมดของช่วงว่าง (ช่องสุดท้ายต้องจบไม่เกินเวลาจบของช่วง)
export function slotsOf(w: { startAt: Date; endAt: Date; slotMinutes: number }): Span[] {
  const out: Span[] = [];
  const step = w.slotMinutes * 60_000;
  for (let t = w.startAt.getTime(); t + step <= w.endAt.getTime(); t += step) out.push({ startAt: new Date(t), endAt: new Date(t + step) });
  return out;
}

// ช่องที่ผู้แทนจองได้: อยู่ในช่วงเวลาที่เปิดให้จอง และไม่ทับนัดที่ยังไม่ยกเลิก
export function freeSlots(w: { startAt: Date; endAt: Date; slotMinutes: number }, taken: Span[], s: ApptSettings, now = new Date()): Span[] {
  const earliest = now.getTime() + s.minLeadHours * 3600_000;
  const latest = now.getTime() + s.maxAdvanceDays * 864e5;
  return slotsOf(w).filter((x) => x.startAt.getTime() >= earliest && x.startAt.getTime() <= latest && !taken.some((t) => overlaps(x, t)));
}

// เวลาเริ่มนี้เป็นช่องหนึ่งของช่วงว่างนั้นไหม
export function slotAt(w: { startAt: Date; endAt: Date; slotMinutes: number }, startAt: Date): Span | null {
  return slotsOf(w).find((x) => x.startAt.getTime() === startAt.getTime()) || null;
}

// ทำซ้ำรายสัปดาห์: ช่วงแรก + อีก n สัปดาห์
export function weekly(first: Span, repeatWeeks: number): Span[] {
  const out: Span[] = [];
  for (let i = 0; i <= repeatWeeks; i++) out.push({ startAt: new Date(first.startAt.getTime() + i * 7 * 864e5), endAt: new Date(first.endAt.getTime() + i * 7 * 864e5) });
  return out;
}
