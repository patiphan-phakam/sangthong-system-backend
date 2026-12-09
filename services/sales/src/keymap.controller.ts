// ปุ่มลัดหน้าขาย: ตั้งรายคน (ของตัวเองเท่านั้น) + ค่าเริ่มของร้าน (pos.settings)
// ลำดับที่ใช้: ของผู้ใช้ → ค่าเริ่มของร้าน → ค่าในโค้ดหน้าเว็บ — เก็บแค่ action ที่เปลี่ยน
import { BadRequestException, Body, Controller, Get, Put } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { PrismaService } from './common/prisma.service';
import { checkKeymap } from './rules';

const PREF = 'pos.keymap';
const STORE = 'pos.keymap.default';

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

  private valid(v: unknown) {
    const r = checkKeymap(v);
    if (r.error) throw new BadRequestException(r.error);
    return r.keys!;
  }
}
