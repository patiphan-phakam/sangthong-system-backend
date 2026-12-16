// หน้าตั้งค่าสิทธิ์: อ่าน / บันทึก / ประวัติ — เฉพาะผู้อยู่ในบทบาทผู้อนุมัติ (แยกไฟล์จาก permissions.ts กัน import วนกับ auth.ts)
import { Body, Controller, ForbiddenException, Get, Put } from '@nestjs/common';
import { Actor, CurrentActor } from './auth';
import { ADMIN_ROLE, ANY_USER, PermissionStore, ROLE_LABELS } from './permissions';
import { PrismaService } from './prisma.service';

@Controller('permissions')
export class PermissionsController {
  constructor(private store: PermissionStore, private prisma: PrismaService) {}

  private admin(a: Actor) {
    if (!a.roles.includes(ADMIN_ROLE)) throw new ForbiddenException('ตั้งค่าสิทธิ์ได้เฉพาะผู้อนุมัติ');
  }

  @Get()
  async get(@CurrentActor() a: Actor) {
    this.admin(a);
    const { row, state } = await this.store.read();
    const names = Array.from(new Set([...this.store.defs.flatMap((d) => d.roles), ...Object.keys(state.members), ...Object.values(state.grants).flat()])).filter((r) => r !== ANY_USER);
    const order = Object.keys(ROLE_LABELS); // ผู้อนุมัติขึ้นก่อน บทบาทที่เพิ่มเองต่อท้าย
    const rank = (r: string) => (order.includes(r) ? order.indexOf(r) : order.length);
    names.sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
    return {
      version: row ? row.updatedAt.toISOString() : null,
      updatedBy: row?.updatedBy ?? null,
      roles: names.map((key) => ({ key, label: ROLE_LABELS[key] || key, users: state.members[key] || [] })),
      permissions: this.store.defs.map((d) => ({ key: d.key, group: d.group, label: d.label, roles: state.grants[d.key], defaults: d.roles })),
    };
  }

  @Put()
  async put(@Body() b: any, @CurrentActor() a: Actor) {
    this.admin(a);
    await this.store.save(b, a.username);
    return this.get({ ...a, ...(await this.store.actorFor(a.username)) });
  }

  @Get('history')
  history(@CurrentActor() a: Actor) {
    this.admin(a);
    return this.prisma.auditLog.findMany({ where: { entity: 'PERMISSION' }, orderBy: { id: 'desc' }, take: 50 });
  }
}
