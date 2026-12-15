import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { audit } from './common/audit';
import { need, n } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { CoreClient } from './core';
import { Level, expiryLevel, fuelEfficiency, fuelOutlier, maintenanceDue, mileageAnomaly } from './rules';

export interface Reminders {
  maintenanceKm: number;
  maintenanceDays: number;
  licenseDays: number[];
  mileageJumpPerDay: number;
  fuelDeviationPct: number;
}
const DEFAULT_REM: Reminders = { maintenanceKm: 1000, maintenanceDays: 14, licenseDays: [60, 30, 7], mileageJumpPerDay: 1000, fuelDeviationPct: 20 };
const RANK: Record<Level, number> = { ok: 0, soon: 1, due: 2, overdue: 3 };

export interface Alert {
  kind: 'document' | 'maintenance' | 'license' | 'repair' | 'fuel' | 'sync';
  level: Level | 'info';
  vehicleId?: string;
  vehicleName?: string;
  title: string;
  detail: string;
  daysLeft?: number | null;
  kmLeft?: number | null;
  ref?: string;
}

@Injectable()
export class FleetService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Fleet');
  private timer: NodeJS.Timeout | null = null;
  private syncing = false;
  lastSync: { at: Date | null; ok: boolean; message: string } = { at: null, ok: true, message: 'ยังไม่ได้ดึง' };

  constructor(private prisma: PrismaService, private core: CoreClient) {}

  // ดึงจาก core ทุก 5 นาที (รถ ไมล์ เติมน้ำมัน รายการบำรุงเดิม) — ปิดด้วย FLEET_SYNC_DISABLED=true
  onModuleInit() {
    if (process.env.FLEET_SYNC_DISABLED === 'true' || !this.core.base) return;
    setTimeout(() => this.syncFromCore('system').catch(() => undefined), 5000);
    this.timer = setInterval(() => this.syncFromCore('system').catch(() => undefined), 5 * 60 * 1000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async reminders(): Promise<Reminders> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: 'reminders' } });
    return { ...DEFAULT_REM, ...((row?.value as any) || {}) };
  }

  async vehicle(id: string, db: any = this.prisma) {
    need(/^[0-9a-f-]{36}$/.test(id), 'รหัสรถไม่ถูกต้อง');
    const v = await db.vehicle.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('ไม่พบรถ');
    return v;
  }

  // ---------- เขียนกลับ core ----------
  // รถที่ยังไม่มีใน core → สร้าง; มีแล้ว → PATCH · ไม่สำเร็จเก็บ syncError ไว้แสดง (ข้อมูลใน fleet ยังบันทึก)
  async pushCar(id: string) {
    const v = await this.prisma.vehicle.findUnique({ where: { id } });
    if (!v || !this.core.base) return;
    try {
      const body = this.core.carPayload(v);
      if (v.coreCarId) await this.core.call('PATCH', `/car/${encodeURIComponent(v.coreCarId)}`, body);
      else {
        const created: any = await this.core.call('POST', '/car', body);
        need(created?.carId, 'core ไม่คืน carId');
        await this.prisma.vehicle.update({ where: { id }, data: { coreCarId: created.carId } });
      }
      await this.prisma.vehicle.update({ where: { id }, data: { syncedAt: new Date(), syncError: null } });
    } catch (e) {
      await this.prisma.vehicle.update({ where: { id }, data: { syncError: String(e.message || e).slice(0, 300) } });
      this.log.warn(`เขียนกลับ core ไม่สำเร็จ ${v.name}: ${e.message}`);
    }
  }

  // ---------- เลขไมล์ ----------
  // ผิดปกติ (ลดลง/กระโดด) ต้องส่ง confirm=true ถึงบันทึก · ไมล์มากกว่าเดิม → อัปเดตรถ (+ เขียนกลับ core เมื่อกรอกเอง)
  async recordMileage(tx: Tx, vehicleId: string, mileage: number, at: Date, source: string, by: string, opts: { confirm?: boolean; note?: string | null } = {}) {
    need(Number.isInteger(mileage) && mileage >= 0 && mileage < 10_000_000, 'เลขไมล์ไม่ถูกต้อง');
    const rem = await this.reminders();
    const prev = await tx.mileageReading.findFirst({ where: { vehicleId, at: { lte: at } }, orderBy: { at: 'desc' } });
    const anomaly = mileageAnomaly(prev ? { at: prev.at, mileage: prev.mileage } : null, at, mileage, rem.mileageJumpPerDay);
    if (anomaly && source !== 'core') need(opts.confirm, `เลขไมล์ผิดปกติ: ${anomaly} — ตรวจแล้วกดยืนยันอีกครั้ง`);
    const row = await tx.mileageReading.create({ data: { vehicleId, at, mileage, source, anomaly, note: opts.note ?? null, by } });
    const v = await tx.vehicle.findUnique({ where: { id: vehicleId } });
    let raised = false;
    if (v && mileage > v.mileage) {
      await tx.vehicle.update({ where: { id: vehicleId }, data: { mileage, mileageAt: at } });
      raised = true;
    }
    return { row, anomaly, raised };
  }

  // ---------- ดึงจาก core ----------
  async syncFromCore(actor: string) {
    if (this.syncing) return { skipped: true };
    this.syncing = true;
    const out = { cars: 0, newCars: 0, items: 0, records: 0, refuels: 0, mileage: 0 };
    try {
      // 1) รถ: core → fleet (รถใหม่ที่สร้างจากหน้าเดิม = เพิ่มเข้า fleet; ชื่อ/ทะเบียนที่ fleet มีแล้วไม่ทับ — fleet เป็นเจ้าของ)
      const cars: any[] = await this.core.feed('cars');
      for (const c of cars) {
        out.cars++;
        const ex = await this.prisma.vehicle.findUnique({ where: { coreCarId: c.carId } });
        const km = Math.max(0, Math.round(n(c.mileage)));
        if (!ex) {
          await this.prisma.vehicle.create({
            data: { coreCarId: c.carId, name: c.carName || c.registration || 'รถ', registration: c.registration, brand: c.brand, model: c.model, mileage: km, mileageAt: c.updatedAt ? new Date(c.updatedAt) : null, status: c.status === false ? 'inactive' : 'active', syncedAt: new Date() },
          });
          out.newCars++;
        } else if (km > ex.mileage) {
          await this.prisma.vehicle.update({ where: { id: ex.id }, data: { mileage: km, mileageAt: c.updatedAt ? new Date(c.updatedAt) : new Date() } });
        }
      }
      const byCar = new Map((await this.prisma.vehicle.findMany({ where: { coreCarId: { not: null } }, select: { id: true, coreCarId: true } })).map((v) => [v.coreCarId!, v.id]));

      // 2) รายการบำรุง + บันทึกเดิม (car_activity / car_activity_log)
      const act: any = await this.core.feed('activities');
      for (const it of act.items || []) {
        const unit = String(it.unit || '');
        const data = { name: String(it.name).slice(0, 100), kmInterval: unit === 'miles' ? n(it.interval) || null : null, monthInterval: unit === 'month' ? n(it.interval) || null : null };
        const ex = await this.prisma.maintenanceItem.findFirst({ where: { OR: [{ coreAcId: it.acId }, { name: data.name }] } });
        if (!ex) {
          await this.prisma.maintenanceItem.create({ data: { ...data, coreAcId: it.acId } });
          out.items++;
        } else if (!ex.coreAcId) await this.prisma.maintenanceItem.update({ where: { id: ex.id }, data: { coreAcId: it.acId } });
      }
      const items = new Map((await this.prisma.maintenanceItem.findMany({ where: { coreAcId: { not: null } } })).map((i) => [i.coreAcId!, i.id]));
      for (const l of act.logs || []) {
        const vid = byCar.get(l.carId), iid = items.get(l.acId);
        if (!vid || !iid || (await this.prisma.maintenanceRecord.findUnique({ where: { coreAclId: l.aclId } }))) continue;
        const km = parseInt(String(l.carMiles || '').replace(/[^0-9]/g, ''), 10);
        await this.prisma.maintenanceRecord.create({
          data: { vehicleId: vid, itemId: iid, doneAt: new Date(l.createdAt), mileage: Number.isFinite(km) ? km : null, note: [l.detail, l.note].filter(Boolean).join(' · ') || null, coreAclId: l.aclId, createdBy: l.username || 'core' },
        });
        out.records++;
      }

      // 3) เติมน้ำมันจากหน้าคนขับ (ไม่มีลิตร — กรอกเพิ่มได้ในหน้าน้ำมัน)
      const lastFuel = await this.prisma.fuelLog.findFirst({ where: { source: 'core' }, orderBy: { at: 'desc' } });
      const since = new Date((lastFuel?.at.getTime() ?? Date.now() - 400 * 864e5) - 864e5).toISOString();
      const refuels: any[] = await this.core.feed('refuels', { since });
      for (const r of refuels) {
        const vid = byCar.get(r.carId);
        if (!vid || (await this.prisma.fuelLog.findUnique({ where: { coreRefuelId: r.id } }))) continue;
        await this.prisma.fuelLog.create({
          data: { vehicleId: vid, at: new Date(r.at), amount: n(r.amount), mileage: r.mileage ?? null, liters: null, fullTank: false, driverName: r.driverName || null, source: 'core', coreRefuelId: r.id, by: r.by || 'core' },
        });
        out.refuels++;
      }

      // 4) ไมล์จากขึ้นรถ/คนขับ (เก็บเฉพาะค่าที่ใหม่กว่าค่าล่าสุดของ core ในตาราง)
      const lastCore = await this.prisma.mileageReading.findFirst({ where: { source: 'core' }, orderBy: { at: 'desc' } });
      const ms: any[] = await this.core.feed('mileage', { since: new Date((lastCore?.at.getTime() ?? Date.now() - 60 * 864e5) - 3600e3).toISOString() });
      for (const m of ms) {
        const vid = byCar.get(m.carId);
        if (!vid || !Number.isInteger(m.mileage) || m.mileage <= 0) continue;
        const at = new Date(m.at);
        if (await this.prisma.mileageReading.findFirst({ where: { vehicleId: vid, at, mileage: m.mileage } })) continue;
        await this.prisma.$transaction((tx) => this.recordMileage(tx, vid, m.mileage, at, 'core', `core:${m.kind}`));
        out.mileage++;
      }
      this.lastSync = { at: new Date(), ok: true, message: `รถ ${out.cars} (ใหม่ ${out.newCars}) · รายการบำรุง +${out.items} · บันทึกบำรุง +${out.records} · น้ำมัน +${out.refuels} · ไมล์ +${out.mileage}` };
      if (out.newCars || out.items || out.records || out.refuels) await audit(this.prisma, actor, 'SYNC', 'core', 'ดึงข้อมูลรถจาก core', out);
      return out;
    } catch (e) {
      this.lastSync = { at: new Date(), ok: false, message: String(e.message || e).slice(0, 300) };
      this.log.warn(`ดึงจาก core ไม่สำเร็จ: ${e.message}`);
      throw e;
    } finally {
      this.syncing = false;
    }
  }

  // ---------- รอบบำรุงของรถ ----------
  // แผน: รายคัน (vehicleId) ชนะ แม่แบบประเภท (typeId) ชนะ ค่าในรายการ; active=false = ไม่ใช้
  async maintenanceFor(vehicles: any[], now = new Date()) {
    const rem = await this.reminders();
    const items = await this.prisma.maintenanceItem.findMany({ where: { active: true }, orderBy: { name: 'asc' } });
    const plans = await this.prisma.maintenancePlan.findMany();
    const ids = vehicles.map((v) => v.id);
    const recs = ids.length ? await this.prisma.maintenanceRecord.findMany({ where: { vehicleId: { in: ids } }, orderBy: { doneAt: 'desc' } }) : [];
    const out = new Map<string, any[]>();
    for (const v of vehicles) {
      const rows: any[] = [];
      for (const it of items) {
        const p = plans.find((x) => x.itemId === it.id && x.vehicleId === v.id) || plans.find((x) => x.itemId === it.id && !x.vehicleId && x.typeId && x.typeId === v.typeId);
        if (p && !p.active) continue;
        const plan = { kmInterval: p?.kmInterval ?? it.kmInterval, monthInterval: p?.monthInterval ?? it.monthInterval };
        if (!plan.kmInterval && !plan.monthInterval) continue;
        const last = recs.find((r) => r.vehicleId === v.id && r.itemId === it.id) || null;
        const due = maintenanceDue(plan, last ? { doneAt: last.doneAt, mileage: last.mileage } : null, now, v.mileage, { remindKm: rem.maintenanceKm, remindDays: rem.maintenanceDays, since: v.acquiredAt });
        rows.push({ itemId: it.id, name: it.name, ...plan, scope: p?.vehicleId ? 'vehicle' : p?.typeId ? 'type' : 'item', lastDoneAt: last?.doneAt ?? null, lastMileage: last?.mileage ?? null, ...due });
      }
      out.set(v.id, rows);
    }
    return out;
  }

  // ---------- แจ้งเตือน (คำนวณสด ไม่เก็บ) ----------
  async alerts(now = new Date()): Promise<Alert[]> {
    const rem = await this.reminders();
    const vehicles = await this.prisma.vehicle.findMany({ where: { status: { notIn: ['sold'] } }, orderBy: { name: 'asc' } });
    const vname = new Map(vehicles.map((v) => [v.id, `${v.name}${v.registration ? ` (${v.registration})` : ''}`]));
    const out: Alert[] = [];
    // เอกสาร: ฉบับล่าสุดที่ยังไม่ถูกต่ออายุ ของแต่ละชนิดที่มีวันหมด
    const types = await this.prisma.documentType.findMany({ where: { active: true, hasExpiry: true } });
    const docs = await this.prisma.vehicleDocument.findMany({ where: { replacedBy: null, typeCode: { in: types.map((t) => t.code) }, vehicleId: { in: vehicles.map((v) => v.id) } }, orderBy: { expiryDate: 'desc' } });
    const seen = new Set<string>();
    for (const d of docs) {
      const key = `${d.vehicleId}|${d.typeCode}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const t = types.find((x) => x.code === d.typeCode)!;
      const e = expiryLevel(d.expiryDate, now, t.remindDays);
      if (e.level === 'ok') continue;
      out.push({ kind: 'document', level: e.level, vehicleId: d.vehicleId, vehicleName: vname.get(d.vehicleId), title: `${t.name}${e.level === 'overdue' ? ' หมดอายุแล้ว' : ' ใกล้หมดอายุ'}`, detail: `หมด ${d.expiryDate?.toISOString().slice(0, 10)}${e.daysLeft !== null ? ` (${e.daysLeft >= 0 ? `อีก ${e.daysLeft} วัน` : `เลยมา ${-e.daysLeft} วัน`})` : ''}`, daysLeft: e.daysLeft, ref: d.id });
    }
    // รถใช้งานที่ยังไม่มีเอกสารบังคับ (ภาษี/พ.ร.บ.)
    for (const v of vehicles.filter((x) => x.status === 'active')) {
      for (const code of ['tax', 'compulsory']) {
        const t = types.find((x) => x.code === code);
        if (t && !seen.has(`${v.id}|${code}`)) out.push({ kind: 'document', level: 'soon', vehicleId: v.id, vehicleName: vname.get(v.id), title: `ยังไม่ได้บันทึก${t.name}`, detail: 'บันทึกวันหมดอายุเพื่อให้ระบบเตือน' });
      }
    }
    // รอบบำรุง
    const due = await this.maintenanceFor(vehicles.filter((v) => v.status !== 'inactive'), now);
    for (const [vid, rows] of due) {
      for (const r of rows.filter((x) => x.level !== 'ok')) {
        const parts = [r.kmLeft !== null ? (r.kmLeft >= 0 ? `อีก ${r.kmLeft.toLocaleString()} กม.` : `เลย ${(-r.kmLeft).toLocaleString()} กม.`) : null, r.daysLeft !== null ? (r.daysLeft >= 0 ? `อีก ${r.daysLeft} วัน` : `เลย ${-r.daysLeft} วัน`) : null].filter(Boolean);
        out.push({ kind: 'maintenance', level: r.level, vehicleId: vid, vehicleName: vname.get(vid), title: `${r.name}${r.level === 'overdue' ? ' เลยรอบ' : ' ถึงรอบ'}`, detail: parts.join(' / '), daysLeft: r.daysLeft, kmLeft: r.kmLeft, ref: r.itemId });
      }
    }
    // ใบขับขี่
    for (const l of await this.prisma.driverLicense.findMany({ where: { expiryDate: { not: null } } })) {
      const e = expiryLevel(l.expiryDate, now, rem.licenseDays);
      if (e.level !== 'ok') out.push({ kind: 'license', level: e.level, title: `ใบขับขี่ ${l.name}${e.level === 'overdue' ? ' หมดอายุแล้ว' : ' ใกล้หมดอายุ'}`, detail: `หมด ${l.expiryDate!.toISOString().slice(0, 10)}`, daysLeft: e.daysLeft, ref: l.id });
    }
    // แจ้งซ่อมรออนุมัติ / กำลังซ่อม
    for (const r of await this.prisma.repair.findMany({ where: { status: { in: ['pending', 'approved', 'in_repair'] } }, orderBy: { reportedAt: 'asc' } })) {
      out.push({ kind: 'repair', level: r.status === 'pending' ? 'due' : 'info', vehicleId: r.vehicleId, vehicleName: vname.get(r.vehicleId), title: r.status === 'pending' ? `แจ้งซ่อมรออนุมัติ ${r.no}` : r.status === 'approved' ? `อนุมัติซ่อมแล้ว รอส่งซ่อม ${r.no}` : `กำลังซ่อม ${r.no}`, detail: r.symptom.slice(0, 120), ref: r.id });
    }
    // น้ำมันผิดปกติ (ช่วงล่าสุดต่างจากค่าเฉลี่ยของคันเกินกำหนด)
    const fuels = await this.prisma.fuelLog.findMany({ where: { liters: { not: null }, mileage: { not: null } }, orderBy: { at: 'asc' } });
    for (const v of vehicles) {
      const eff = fuelEfficiency(fuels.filter((f) => f.vehicleId === v.id).map((f) => ({ at: f.at, mileage: f.mileage, liters: n(f.liters), fullTank: f.fullTank })));
      if (eff.length >= 4) {
        const last = eff[eff.length - 1];
        const hist = eff.slice(0, -1).map((x) => x.kmPerL);
        if (fuelOutlier(hist, last.kmPerL, rem.fuelDeviationPct)) {
          const avg = Math.round((hist.reduce((s, x) => s + x, 0) / hist.length) * 100) / 100;
          out.push({ kind: 'fuel', level: 'soon', vehicleId: v.id, vehicleName: vname.get(v.id), title: 'อัตราสิ้นเปลืองผิดปกติ', detail: `ล่าสุด ${last.kmPerL} กม./ลิตร (เฉลี่ย ${avg})` });
        }
      }
    }
    for (const v of vehicles.filter((x) => x.syncError)) out.push({ kind: 'sync', level: 'info', vehicleId: v.id, vehicleName: vname.get(v.id), title: 'เขียนข้อมูลรถกลับระบบเดิมไม่สำเร็จ', detail: v.syncError!.slice(0, 160) });
    const rank = (a: Alert) => (a.level === 'info' ? 0.5 : RANK[a.level as Level]);
    return out.sort((a, b) => rank(b) - rank(a) || (a.daysLeft ?? 9e9) - (b.daysLeft ?? 9e9));
  }
}
