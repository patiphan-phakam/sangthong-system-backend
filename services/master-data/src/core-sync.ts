// สินค้าจากข้อมูลหลัก → ตารางเดิมของ core (VAL-0011 P-02: master-data เป็นต้นฉบับสินค้าตั้งแต่ 2026-12-16)
// + จุดวางขายหน้าร้าน (VAL-0011 P-05, SRC-0080: เพิ่มเองได้ · ใช้เรียงใบหยิบ/ตรวจบิล + แสดงใน POS)
//
// ทุกครั้งที่สินค้าเปลี่ยน (Catalog.touch) → แถว core_sync.queued_at = now
// ตัวส่ง (ทุก 5 วินาที, เปิดด้วย CORE_SYNC_ENABLED=true + PEER_URLS core=…) → PUT core /api/product-sync/:proId ทั้งก้อน
// (ชื่อ หน่วย+ตัวคูณ บาร์โค้ด กลุ่มสินค้าเดิม จุดวาง) ด้วย token ของ service เอง (svc-master) · ไม่สำเร็จลองใหม่ เว้นนานขึ้น (สูงสุด 5 นาที)
// สินค้าที่ยังไม่มี core_pro_id → ใช้รหัสใหม่ (code) และสั่ง core ให้ "สร้างเท่านั้น" (มีอยู่แล้ว = error ไม่ทับ)
import { Body, Controller, Get, Injectable, Logger, OnModuleDestroy, OnModuleInit, Param, Patch, Post, Put } from '@nestjs/common';
import { createHmac } from 'crypto';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { found, isUuid } from './support';

export const coreSyncOn = () => process.env.CORE_SYNC_ENABLED === 'true';

// token ของ service เอง (username svc-master) สำหรับเรียก core — core รับเฉพาะ svc-master ที่ product-sync / customer-sync
export function svcToken(secret: string) {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ userId: 'svc-master', username: 'svc-master', exp: Math.floor(Date.now() / 1000) + 300 });
  return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
}

// เรียกใน transaction เดียวกับที่แก้สินค้า
export async function queueCoreSync(tx: Tx, productId: string) {
  await (tx as any).coreSync.upsert({ where: { productId }, create: { productId }, update: { queuedAt: new Date(), attempts: 0 } }); // แก้ใหม่ = ส่งทันที ไม่รอรอบลองใหม่ของ error เก่า
}

// รูปที่ส่งให้ core — แยกเป็นฟังก์ชันเพื่อทดสอบได้
export function corePayload(p: any) {
  const units = (p.units || []).filter((u: any) => u.status === 'active');
  need(units.length, 'ไม่มีหน่วยที่ใช้งาน');
  const name = (u: any) => String(u.label || u.uom?.nameTh || '').trim();
  const out = units.map((u: any) => {
    const f = Number(u.factorToBase);
    need(Number.isInteger(f) && f >= 1, `หน่วย ${name(u)} ตัวคูณ ${f} ไม่ใช่จำนวนเต็ม — ระบบเดิมรับไม่ได้`);
    return { unitName: name(u), unitNum: f };
  });
  need(new Set(out.map((u: any) => u.unitName)).size === out.length, 'ชื่อหน่วยซ้ำกัน — ระบบเดิมแยกหน่วยด้วยชื่อ');
  const barcodes = units.flatMap((u: any) => (u.barcodes || []).filter((b: any) => b.active !== false).map((b: any) => ({ barcode: b.code, unitName: name(u) })));
  // ปิดแล้วในข้อมูลหลัก → ให้ core ลบ (core ไม่ลบบาร์โค้ดที่ข้อมูลหลักไม่รู้จัก)
  const removedBarcodes = [...new Set<string>((p.units || []).flatMap((u: any) => (u.barcodes || []).filter((b: any) => b.active === false).map((b: any) => b.code)))].filter((c) => !barcodes.some((x: any) => x.barcode === c));
  const base = units.find((u: any) => u.isBase) || units[0];
  const act = (base.barcodes || []).filter((b: any) => b.active !== false);
  const primary = act.find((b: any) => b.isPrimary) || act[0];
  const legacy = (p.categories || []).find((c: any) => c.category?.categoryType?.code === 'LEGACY_GROUP');
  return {
    nameThai: p.nameTh,
    nameEnglish: p.nameEn ?? null,
    barcode: primary?.code ?? null,
    ...(legacy ? { typeName: legacy.category.nameTh } : {}),
    units: out,
    barcodes,
    removedBarcodes,
    shelf: p.shelfLocation ? { code: p.shelfLocation.code, name: p.shelfLocation.name, sortOrder: p.shelfLocation.sortOrder, slot: p.shelfSlot ?? 1 } : null,
  };
}

const SYNC_INCLUDE = {
  units: { include: { uom: true, barcodes: { orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }] } }, orderBy: { factorToBase: 'asc' as const } },
  categories: { include: { category: { include: { categoryType: { select: { code: true } } } } } },
  shelfLocation: true,
};

@Injectable()
export class CoreSyncDispatcher implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private log = new Logger('CoreSync');
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  onModuleInit() {
    if (!coreSyncOn() || !this.config.peers.core) return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.error(e.message)), 5000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private token() {
    return svcToken(this.config.jwtSecret);
  }

  // ส่งสินค้า 1 ตัว (dryRun = ให้ core คำนวณแล้วไม่เขียน) → ผลจาก core
  async send(p: any, dryRun: true): Promise<any>;
  async send(p: any, dryRun: false): Promise<string>;
  async send(p: any, dryRun: boolean): Promise<any> {
    if (!this.config.peers.core) throw new Error('ไม่ได้ตั้ง core ใน PEER_URLS');
    const isNew = !p.coreProId;
    const proId = p.coreProId || p.code;
    const res = await fetch(`${this.config.peers.core}/api/product-sync/${encodeURIComponent(proId)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token()}` },
      body: JSON.stringify({ ...corePayload(p), mustCreate: isNew, dryRun }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`core HTTP ${res.status} ${text.slice(0, 300)}`);
    return dryRun ? { proId, ...JSON.parse(text) } : proId;
  }

  // ลองส่งแบบไม่เขียน — ใช้ตรวจก่อนเปิด CORE_SYNC_ENABLED (ไม่ต้องเปิดก็ใช้ได้)
  async preview(where: any, limit: number) {
    const rows = await (this.prisma as any).product.findMany({ where, include: SYNC_INCLUDE, take: limit, orderBy: { code: 'asc' } });
    const out = { checked: rows.length, unchanged: 0, changed: 0, failed: 0, counts: {} as Record<string, number>, samples: [] as any[] };
    for (const p of rows) {
      try {
        const r = await this.send(p, true);
        if (!r.changes.length) out.unchanged++;
        else {
          out.changed++;
          for (const c of r.changes) {
            const k = c.replace(/[\s:].*$/, '').replace(/\d+/g, '');
            out.counts[k] = (out.counts[k] || 0) + 1;
          }
          if (out.samples.length < 30) out.samples.push({ code: p.code, coreProId: r.proId, nameTh: p.nameTh, changes: r.changes });
        }
      } catch (e) {
        out.failed++;
        if (out.samples.length < 30) out.samples.push({ code: p.code, coreProId: p.coreProId, nameTh: p.nameTh, error: (e as Error).message });
      }
    }
    return out;
  }

  async tick(): Promise<number> {
    if (this.busy || !this.config.peers.core) return 0;
    this.busy = true;
    let sent = 0;
    try {
      const rows: any[] = await this.prisma.$queryRaw`SELECT product_id AS "productId", queued_at::text AS "queuedAt", attempts FROM core_sync
        WHERE (synced_at IS NULL OR synced_at < queued_at)
          AND (attempts = 0 OR tried_at IS NULL OR tried_at < now() - make_interval(secs => LEAST(300, power(2, attempts))::int))
        ORDER BY queued_at LIMIT 50`;
      for (const r of rows) {
        try {
          const p = await (this.prisma as any).product.findUnique({ where: { id: r.productId }, include: SYNC_INCLUDE });
          if (!p) continue;
          const isNew = !p.coreProId;
          const proId = await this.send(p, false);
          if (isNew) await this.prisma.product.update({ where: { id: p.id }, data: { coreProId: proId } });
          // queued_at เป็นข้อความ: เวลาจาก SQL now() ละเอียดถึงไมโครวินาที แต่ Date ของ JS แค่มิลลิวินาที → ถ้าแปลงเป็น Date จะได้ synced_at < queued_at แล้วส่งซ้ำทุกรอบ
          await this.prisma.$executeRaw`UPDATE core_sync SET synced_at = ${r.queuedAt}::timestamptz, attempts = 0, last_error = NULL, tried_at = now() WHERE product_id = ${r.productId}::uuid`;
          sent++;
        } catch (e) {
          await this.prisma.coreSync.update({ where: { productId: r.productId }, data: { attempts: { increment: 1 }, triedAt: new Date(), lastError: String((e as Error).message || e).slice(0, 500) } });
        }
      }
    } finally {
      this.busy = false;
    }
    return sent;
  }
}

function shelfFields(b: any, partial: boolean) {
  const d: any = {};
  if (!partial || b.code !== undefined) {
    need(typeof b.code === 'string' && /^[A-Za-z0-9ก-๙_.-]{1,30}$/.test(b.code.trim()), 'รหัสจุดวาง 1–30 ตัว (ตัวอักษร ตัวเลข _ . -)');
    d.code = b.code.trim();
  }
  if (!partial || b.name !== undefined) {
    need(typeof b.name === 'string' && b.name.trim() && b.name.length <= 120, 'ชื่อจุดวางต้องกรอก (ไม่เกิน 120 ตัว)');
    d.name = b.name.trim();
  }
  if (b.sortOrder !== undefined) {
    need(Number.isInteger(b.sortOrder) && b.sortOrder >= 0 && b.sortOrder <= 99999, 'ลำดับเดินหยิบเป็นจำนวนเต็ม 0–99999');
    d.sortOrder = b.sortOrder;
  }
  if (b.active !== undefined) {
    need(typeof b.active === 'boolean', 'active ต้องเป็น true/false');
    d.active = b.active;
  }
  return d;
}

@Controller()
export class CoreSyncController {
  constructor(private prisma: PrismaService, private dispatcher: CoreSyncDispatcher) {}

  // จุดวางขายหน้าร้าน (ทุกคนที่ login อ่านได้ — ใช้ในหน้าสินค้า/POS)
  @Get('shelf-locations')
  async shelves() {
    const rows = await this.prisma.shelfLocation.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], include: { _count: { select: { products: true } } } });
    return rows.map(({ _count, ...r }) => ({ ...r, products: _count.products }));
  }

  @Post('shelf-locations')
  @Can('shelf.manage')
  create(@Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const d = shelfFields(b, false);
      need(!(await tx.shelfLocation.findUnique({ where: { code: d.code } })), `รหัสจุดวาง ${d.code} มีอยู่แล้ว`);
      const row = await tx.shelfLocation.create({ data: d });
      await audit(tx, a.username, 'SHELF', row.id, 'เพิ่มจุดวาง', d);
      return row;
    });
  }

  @Patch('shelf-locations/:id')
  @Can('shelf.manage')
  update(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.shelfLocation.findUnique({ where: { id } }), 'จุดวาง');
      const d = shelfFields(b, true);
      need(Object.keys(d).length, 'ไม่มีอะไรเปลี่ยน');
      if (d.code && d.code !== old.code) need(!(await tx.shelfLocation.findUnique({ where: { code: d.code } })), `รหัสจุดวาง ${d.code} มีอยู่แล้ว`);
      const row = await tx.shelfLocation.update({ where: { id }, data: d });
      await audit(tx, a.username, 'SHELF', id, 'แก้จุดวาง', d);
      // ชื่อ/รหัส/ลำดับเปลี่ยน → สินค้าในจุดนี้ต้องส่ง core ใหม่
      if (d.code || d.name || d.sortOrder !== undefined) {
        const ps = await tx.product.findMany({ where: { shelfLocationId: id }, select: { id: true } });
        for (const p of ps) await queueCoreSync(tx, p.id);
      }
      return row;
    });
  }

  // ย้ายสินค้าไปจุดวาง (null = เอาออก) — ไม่เพิ่ม version สินค้า (ไม่ใช่ข้อมูลหลักที่เอกสารอ้าง)
  @Put('products/:id/shelf')
  @Can('shelf.manage')
  setShelf(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    need(b.shelfLocationId === null || isUuid(b.shelfLocationId), 'shelfLocationId ไม่ถูกต้อง');
    need(b.shelfSlot === undefined || b.shelfSlot === null || (Number.isInteger(b.shelfSlot) && b.shelfSlot >= 1 && b.shelfSlot <= 9999), 'ลำดับในจุดวาง 1–9999');
    return this.prisma.$transaction(async (tx) => {
      found(await tx.product.findUnique({ where: { id } }), 'สินค้า');
      if (b.shelfLocationId) need((await tx.shelfLocation.findUnique({ where: { id: b.shelfLocationId } }))?.active, 'จุดวางไม่มีหรือปิดใช้แล้ว');
      const data = { shelfLocationId: b.shelfLocationId, shelfSlot: b.shelfLocationId ? b.shelfSlot ?? 1 : null };
      await tx.product.update({ where: { id }, data });
      await audit(tx, a.username, 'PRODUCT', id, 'ย้ายจุดวางขาย', data);
      await queueCoreSync(tx, id);
      return tx.product.findUnique({ where: { id }, select: { id: true, shelfLocationId: true, shelfSlot: true, shelfLocation: true } });
    });
  }

  // สถานะการส่งกลับ core
  @Get('core-sync')
  @Can('product.manage')
  async status() {
    const [pending, failing, errors]: any = await Promise.all([
      this.prisma.$queryRaw`SELECT count(*)::int AS n FROM core_sync WHERE synced_at IS NULL OR synced_at < queued_at`,
      this.prisma.$queryRaw`SELECT count(*)::int AS n FROM core_sync WHERE (synced_at IS NULL OR synced_at < queued_at) AND attempts > 0`,
      this.prisma.$queryRaw`SELECT s.product_id AS "productId", p.code, p.name_th AS "nameTh", s.attempts, s.last_error AS "lastError", s.queued_at AS "queuedAt"
        FROM core_sync s JOIN product p ON p.id = s.product_id WHERE s.last_error IS NOT NULL AND (s.synced_at IS NULL OR s.synced_at < s.queued_at) ORDER BY s.queued_at DESC LIMIT 50`,
    ]);
    return { enabled: coreSyncOn(), pending: pending[0].n, failing: failing[0].n, errors };
  }

  // ลองส่งแบบไม่เขียน (core rollback) — { codes?: [รหัสสินค้า], limit? ≤ 500 } · ไม่ระบุ codes = ตามลำดับรหัส
  @Post('core-sync/preview')
  @Can('product.manage')
  preview(@Body() b: any) {
    const codes = Array.isArray(b?.codes) ? b.codes.map(String).slice(0, 500) : null;
    const limit = Math.min(500, Math.max(1, Number(b?.limit) || 50));
    return this.dispatcher.preview({ deletedAt: null, ...(codes ? { OR: [{ code: { in: codes } }, { coreProId: { in: codes } }] } : {}) }, limit);
  }

  // ส่งใหม่ทั้งหมด / เฉพาะที่ error (รีเซ็ตจำนวนครั้ง)
  @Post('core-sync/retry')
  @Can('product.manage')
  async retry(@Body() b: any, @CurrentActor() a: Actor) {
    const n = b?.all
      ? await this.prisma.$executeRaw`INSERT INTO core_sync (product_id) SELECT id FROM product WHERE deleted_at IS NULL ON CONFLICT (product_id) DO UPDATE SET queued_at = now(), attempts = 0`
      : await this.prisma.$executeRaw`UPDATE core_sync SET attempts = 0, queued_at = now() WHERE last_error IS NOT NULL AND (synced_at IS NULL OR synced_at < queued_at)`;
    await this.prisma.$transaction((tx) => audit(tx, a.username, 'CORE_SYNC', '-', b?.all ? 'ส่งสินค้าทั้งหมดไป core ใหม่' : 'ลองส่งที่ error ใหม่', { n }));
    return { queued: n };
  }
}
