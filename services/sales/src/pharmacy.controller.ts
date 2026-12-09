// ร้านยา: ชุดยา, แบบฉลากยา + ข้อมูลฉลากของบิล, กฎยาควบคุม + รายการขายยาควบคุม (ขย.)
import { Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { date, need, optStr, str } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { CONTROL_FIELDS, CONTROL_LABELS, checkRules, checkTemplate, effectiveRules } from './pharmacy';
import { MasterClient, found, isUuid } from './support';

const CTL_KEY = 'pos.control_rules';
const SET_INCLUDE = { items: { orderBy: { idx: 'asc' as const } } };

@Controller()
export class PharmacyController {
  constructor(private prisma: PrismaService, private master: MasterClient) {}

  // ---------- ชุดยา ----------
  // ค้นด้วยชื่อชุด / กลุ่มอาการ / ชื่อหรือรหัสยาในชุด; productId = ชุดที่มียานี้ (ยิงบาร์โค้ดแล้วหาชุด)
  @Get('drug-sets')
  async sets(@Query('q') q?: string, @Query('productId') productId?: string, @Query('all') all?: string) {
    const t = (q || '').trim();
    return this.prisma.drugSet.findMany({
      where: {
        ...(all === '1' ? {} : { active: true }),
        ...(isUuid(productId) ? { items: { some: { productId } } } : {}),
        ...(t ? { OR: [{ name: { contains: t, mode: 'insensitive' } }, { groupName: { contains: t, mode: 'insensitive' } }, { items: { some: { OR: [{ name: { contains: t, mode: 'insensitive' } }, { productCode: t }] } } }] } : {}),
      },
      include: SET_INCLUDE,
      orderBy: [{ groupName: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      take: 100,
    });
  }

  private async setItems(items: unknown) {
    need(Array.isArray(items) && items.length > 0 && items.length <= 50, 'ชุดยาต้องมี 1–50 รายการ');
    const list = (items as any[]).map((x) => {
      need(isUuid(x?.productUnitId), 'productUnitId ไม่ถูกต้อง');
      const qty = Number(x.qty);
      need(qty > 0 && qty < 1e5, 'จำนวนต้องมากกว่า 0');
      return { productUnitId: x.productUnitId as string, qty, labelUsage: optStr(x.labelUsage, 500) };
    });
    // ใช้แค่ชื่อสินค้า/หน่วย (ราคาคิดตอนขาย) — ระบุช่องทางให้ master-data หาระดับราคาได้
    const res = await this.master.resolve({ channel: 'POS', lines: list.map((l) => ({ productUnitId: l.productUnitId, qty: l.qty })) });
    const ids = Array.from(new Set(res.lines.filter((x: any) => x.productId).map((x: any) => x.productId))) as string[];
    const products: any[] = ids.length ? await this.master.products(ids) : [];
    return list.map((l, i) => {
      const r = res.lines[i];
      need(r?.productId, `รายการที่ ${i + 1}: ไม่พบสินค้า/หน่วย`);
      const p = products.find((x) => x.id === r.productId);
      return { idx: i, productUnitId: l.productUnitId, productId: r.productId, productCode: r.productCode, name: String(p?.nameTh || r.productCode).slice(0, 250), unitName: String(r.unit || '').slice(0, 60), qty: l.qty, labelUsage: l.labelUsage };
    });
  }

  @Post('drug-sets')
  @Can('drugset.manage')
  async addSet(@Body() b: any, @CurrentActor() a: Actor) {
    const items = await this.setItems(b?.items);
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.drugSet.create({ data: { name: str(b.name, 'ชื่อชุดยา', 150), groupName: optStr(b.groupName, 100), note: optStr(b.note, 500), sortOrder: Math.trunc(Number(b.sortOrder) || 0), updatedBy: a.username, items: { create: items } }, include: SET_INCLUDE });
      await audit(tx, a.username, 'DRUG_SET', s.id, `เพิ่มชุดยา: ${s.name}`, { items: items.map((x) => `${x.productCode} ×${x.qty} ${x.unitName}`) });
      return s;
    });
  }

  @Put('drug-sets/:id')
  @Can('drugset.manage')
  async editSet(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const items = b?.items !== undefined ? await this.setItems(b.items) : null;
    return this.prisma.$transaction(async (tx) => {
      const old = found(await tx.drugSet.findUnique({ where: { id }, include: SET_INCLUDE }), 'ชุดยา');
      const data: any = { updatedBy: a.username };
      if (b.name !== undefined) data.name = str(b.name, 'ชื่อชุดยา', 150);
      if (b.groupName !== undefined) data.groupName = optStr(b.groupName, 100);
      if (b.note !== undefined) data.note = optStr(b.note, 500);
      if (b.sortOrder !== undefined) data.sortOrder = Math.trunc(Number(b.sortOrder) || 0);
      if (b.active !== undefined) data.active = !!b.active;
      if (items) {
        await tx.drugSetItem.deleteMany({ where: { setId: id } });
        data.items = { create: items };
      }
      const s = await tx.drugSet.update({ where: { id }, data, include: SET_INCLUDE });
      await audit(tx, a.username, 'DRUG_SET', id, `แก้ชุดยา: ${old.name}`, {
        ...(data.name && data.name !== old.name ? { name: { from: old.name, to: data.name } } : {}),
        ...(b.active !== undefined ? { active: !!b.active } : {}),
        ...(items ? { items: { from: old.items.map((x) => `${x.productCode} ×${Number(x.qty)}`), to: items.map((x) => `${x.productCode} ×${x.qty}`) } } : {}),
      });
      return s;
    });
  }

  // ---------- แบบฉลาก ----------
  @Get('label-templates')
  templates(@Query('all') all?: string) {
    return this.prisma.labelTemplate.findMany({ where: all === '1' ? {} : { active: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] });
  }

  private async saveTemplate(tx: Tx, id: string | null, d: any, by: string) {
    if (d.isDefault) await tx.labelTemplate.updateMany({ where: { isDefault: true, ...(id ? { NOT: { id } } : {}) }, data: { isDefault: false } });
    const t = id ? await tx.labelTemplate.update({ where: { id }, data: { ...d, updatedBy: by } }) : await tx.labelTemplate.create({ data: { ...d, updatedBy: by } });
    await audit(tx, by, 'LABEL_TEMPLATE', t.id, id ? `แก้แบบฉลาก: ${t.name}` : `เพิ่มแบบฉลาก: ${t.name}`, d);
    return t;
  }

  @Post('label-templates')
  @Can('pos.settings')
  async addTemplate(@Body() b: any, @CurrentActor() a: Actor) {
    const c = checkTemplate(b || {}, false);
    need(!c.error, c.error!);
    return this.prisma.$transaction((tx) => this.saveTemplate(tx, null, c.data, a.username));
  }

  @Patch('label-templates/:id')
  @Can('pos.settings')
  async editTemplate(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const c = checkTemplate(b || {}, true);
    need(!c.error, c.error!);
    return this.prisma.$transaction(async (tx) => {
      found(await tx.labelTemplate.findUnique({ where: { id } }), 'แบบฉลาก');
      return this.saveTemplate(tx, id, c.data, a.username);
    });
  }

  // ข้อมูลฉลากของบิลที่ชำระแล้ว (พิมพ์ซ้ำ) — เฉพาะรายการที่เป็นยา
  @Get('sales/:id/labels')
  @Can('pos.sell')
  async saleLabels(@Param('id') id: string) {
    need(isUuid(id), 'id ไม่ถูกต้อง');
    const s = found(await this.prisma.sale.findUnique({ where: { id }, include: { lines: { orderBy: { idx: 'asc' } } } }), 'บิล');
    const branch = await this.prisma.branch.findUnique({ where: { id: s.branchId } });
    const ids = Array.from(new Set(s.lines.map((l) => l.productId)));
    const products: any[] = ids.length ? await this.master.products(ids).catch(() => []) : [];
    const items = s.lines
      .map((l) => ({ l, d: products.find((p) => p.id === l.productId)?.drug }))
      .filter((x) => x.d)
      .map(({ l, d }) => ({ name: l.name, strength: d.strength, qty: Number(l.qty), unitName: l.unitName, usage: l.labelUsage ?? d.usage, indication: d.indication, caution: d.caution, storage: d.storageCondition, lotNo: l.lotNo, expDate: l.expDate }));
    return { shop: (branch as any)?.legalName || branch?.name || '', customerName: s.customerName, docNo: s.docNo, date: s.paidAt ?? s.createdAt, items };
  }

  // ---------- ยาควบคุม ----------
  @Get('control-rules')
  async controlRules() {
    const row = await this.prisma.appSetting.findUnique({ where: { key: CTL_KEY } });
    return { rules: effectiveRules(row?.value), fields: CONTROL_FIELDS.map((f) => ({ key: f, label: CONTROL_LABELS[f] })), updatedAt: row?.updatedAt ?? null, updatedBy: row?.updatedBy ?? null };
  }

  @Put('control-rules')
  @Can('pos.settings')
  async putControlRules(@Body() b: any, @CurrentActor() a: Actor) {
    const c = checkRules(b?.rules);
    need(!c.error, c.error!);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: CTL_KEY }, create: { key: CTL_KEY, value: c.data as any, updatedBy: a.username }, update: { value: c.data as any, updatedBy: a.username } });
      await audit(tx, a.username, 'SETTING', CTL_KEY, 'ตั้งกฎยาควบคุม', c.data);
    });
    return this.controlRules();
  }

  // รายการขายยาควบคุม (ทำบัญชี ขย.) — รวมบิลที่ถูกยกเลิก (แสดงสถานะ)
  @Get('controlled-sales')
  @Can('control.report')
  async controlled(@Query('from') from?: string, @Query('to') to?: string, @Query('legalClass') legalClass?: string, @Query('q') q?: string) {
    const f = from ? date(from, 'from') : new Date(Date.now() - 31 * 864e5);
    const t = to ? new Date(date(to, 'to').getTime() + 864e5) : new Date(Date.now() + 864e5);
    const rows = await this.prisma.saleLineControl.findMany({
      where: { at: { gte: f, lt: t }, ...(legalClass ? { legalClass } : {}), ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { productCode: q }, { buyerName: { contains: q, mode: 'insensitive' } }, { docNo: q }] } : {}) },
      orderBy: { at: 'asc' },
      take: 5000,
    });
    const sales = await this.prisma.sale.findMany({ where: { id: { in: Array.from(new Set(rows.map((r) => r.saleId))) } }, select: { id: true, status: true, voidDocNo: true, customerName: true } });
    return rows.map((r) => ({ ...r, qty: Number(r.qty), sale: sales.find((s) => s.id === r.saleId) || null }));
  }
}
