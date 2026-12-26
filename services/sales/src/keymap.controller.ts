// ปุ่มลัดหน้าขาย: ตั้งรายคน (ของตัวเองเท่านั้น) + ค่าเริ่มของร้าน (pos.settings)
// ลำดับที่ใช้: ของผู้ใช้ → ค่าเริ่มของร้าน → ค่าในโค้ดหน้าเว็บ — เก็บแค่ action ที่เปลี่ยน
import { BadRequestException, Body, Controller, Get, Put } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { PrismaService } from './common/prisma.service';
import { checkKeymap } from './rules';

const PREF = 'pos.keymap';
const STORE = 'pos.keymap.default';
// ลำดับรายการตอนพิมพ์ (SRC-0115) — ตั้งรายคน ค่าเริ่ม = ตามชั้นวาง
const PRINT_ORDER = 'pos.print_order';
export const PRINT_ORDERS = ['shelf', 'entry', 'name', 'code'] as const;
// รูปแบบบรรทัดในหน้าคีย์บิล (SRC-0121): product = 1 สินค้า 1 บรรทัด มีช่องหน่วยเล็ก/กลาง/ใหญ่ (ค่าเริ่ม) · unit = แยกบรรทัดต่อหน่วย
const LINE_LAYOUT = 'pos.line_layout';
export const LINE_LAYOUTS = ['product', 'unit'] as const;

@Controller('keymap')
export class KeymapController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async get(@CurrentActor() a: Actor) {
    const [mine, store] = await Promise.all([
      this.prisma.userPref.findUnique({ where: { username_key: { username: a.username, key: PREF } } }),
      this.prisma.appSetting.findUnique({ where: { key: STORE } }),
    ]);
    return { username: a.username, user: mine?.value ?? null, userUpdatedAt: mine?.updatedAt ?? null, store: store?.value ?? null, storeUpdatedAt: store?.updatedAt ?? null, storeUpdatedBy: store?.updatedBy ?? null };
  }

  // keys = null → ล้างของตัวเอง กลับไปใช้ค่าเริ่มของร้าน
  @Put('me')
  @Can('pos.sell')
  async putMine(@Body() b: any, @CurrentActor() a: Actor) {
    const keys = b?.keys === null ? null : this.valid(b?.keys);
    return this.prisma.$transaction(async (tx) => {
      const where = { username_key: { username: a.username, key: PREF } };
      const old = await tx.userPref.findUnique({ where });
      if (keys === null) { if (old) await tx.userPref.delete({ where }); }
      else await tx.userPref.upsert({ where, create: { username: a.username, key: PREF, value: keys }, update: { value: keys } });
      await audit(tx, a.username, 'KEYMAP', a.username, keys === null ? 'คืนปุ่มลัดเป็นค่าเริ่มของร้าน' : 'ตั้งปุ่มลัดของตัวเอง', { changed: keys ? Object.keys(keys).length : 0 });
      return { ok: true };
    });
  }

  @Put('default')
  @Can('pos.settings')
  async putStore(@Body() b: any, @CurrentActor() a: Actor) {
    const keys = b?.keys === null ? null : this.valid(b?.keys);
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.appSetting.findUnique({ where: { key: STORE } });
      if (keys === null) { if (old) await tx.appSetting.delete({ where: { key: STORE } }); }
      else await tx.appSetting.upsert({ where: { key: STORE }, create: { key: STORE, value: keys, updatedBy: a.username }, update: { value: keys, updatedBy: a.username } });
      await audit(tx, a.username, 'KEYMAP', 'default', keys === null ? 'คืนปุ่มลัดค่าเริ่มของร้านเป็นค่าของระบบ' : 'ตั้งปุ่มลัดค่าเริ่มของร้าน', { from: old?.value ?? null, to: keys });
      return { ok: true };
    });
  }

  @Get('print-order')
  async getPrintOrder(@CurrentActor() a: Actor) {
    const mine = await this.prisma.userPref.findUnique({ where: { username_key: { username: a.username, key: PRINT_ORDER } } });
    const v = (mine?.value as any)?.order;
    return { order: PRINT_ORDERS.includes(v) ? v : 'shelf', isDefault: !mine };
  }

  // { order: shelf | entry | name | code } ของตัวเอง
  @Put('print-order')
  async putPrintOrder(@Body() b: any, @CurrentActor() a: Actor) {
    if (!PRINT_ORDERS.includes(b?.order)) throw new BadRequestException('ลำดับต้องเป็น shelf / entry / name / code');
    const where = { username_key: { username: a.username, key: PRINT_ORDER } };
    await this.prisma.userPref.upsert({ where, create: { username: a.username, key: PRINT_ORDER, value: { order: b.order } }, update: { value: { order: b.order } } });
    return { order: b.order };
  }

  @Get('line-layout')
  async getLineLayout(@CurrentActor() a: Actor) {
    const mine = await this.prisma.userPref.findUnique({ where: { username_key: { username: a.username, key: LINE_LAYOUT } } });
    const v = (mine?.value as any)?.layout;
    return { layout: LINE_LAYOUTS.includes(v) ? v : 'product', isDefault: !mine };
  }

  // { layout: product | unit } ของตัวเอง
  @Put('line-layout')
  async putLineLayout(@Body() b: any, @CurrentActor() a: Actor) {
    if (!LINE_LAYOUTS.includes(b?.layout)) throw new BadRequestException('รูปแบบต้องเป็น product / unit');
    const where = { username_key: { username: a.username, key: LINE_LAYOUT } };
    await this.prisma.userPref.upsert({ where, create: { username: a.username, key: LINE_LAYOUT, value: { layout: b.layout } }, update: { value: { layout: b.layout } } });
    return { layout: b.layout };
  }

  private valid(v: unknown) {
    const r = checkKeymap(v);
    if (r.error) throw new BadRequestException(r.error);
    return r.keys!;
  }
}
