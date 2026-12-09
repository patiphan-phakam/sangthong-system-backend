import { Controller, Get, Query } from '@nestjs/common';
import { Can } from './common/auth';
import { PrismaService } from './common/prisma.service';

// ประวัติการทำงาน (ใคร ทำอะไร เมื่อไร) — อ่านอย่างเดียว; ตาราง audit_log แก้/ลบไม่ได้
//   ?scope=PRODUCT&scopeRef=<id>  ประวัติรวมของสินค้า/ลูกค้า/ผู้ขาย (รวมหน่วย บาร์โค้ด ราคา ที่อยู่ บัญชี ...)
//   ?entity=&actor=&q=&from=&to=  ค้นทั้งระบบ
@Controller('audit')
export class AuditController {
  constructor(private prisma: PrismaService) {}

  @Get()
  @Can('audit.view')
  async list(
    @Query('scope') scope?: string,
    @Query('scopeRef') scopeRef?: string,
    @Query('entity') entity?: string,
    @Query('actor') actor?: string,
    @Query('q') q?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('take') take?: string,
    @Query('skip') skip?: string,
  ) {
    const at: any = {};
    if (from && !isNaN(Date.parse(from))) at.gte = new Date(from);
    if (to && !isNaN(Date.parse(to))) at.lte = new Date(to);
    const where: any = {
      ...(scope ? { scope: scope.toUpperCase() } : {}),
      ...(scopeRef ? { scopeRef } : {}),
      ...(entity ? { entity: entity.toUpperCase() } : {}),
      ...(actor ? { actor: { contains: actor.trim(), mode: 'insensitive' } } : {}),
      ...(q?.trim() ? { OR: [{ action: { contains: q.trim(), mode: 'insensitive' } }, { entityRef: { contains: q.trim() } }, { scopeRef: { contains: q.trim() } }] } : {}),
      ...(Object.keys(at).length ? { at } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { at: 'desc' }, take: Math.min(Number(take) || 50, 500), skip: Number(skip) || 0 }),
    ]);
    // ชื่อ "เจ้าของเรื่อง" (รหัส + ชื่อ) ให้อ่านรู้เรื่องว่าแก้ของใคร
    const ids = (k: string) => [...new Set(rows.filter((r) => r.scope === k && r.scopeRef && /^[0-9a-f-]{36}$/.test(r.scopeRef)).map((r) => r.scopeRef!))];
    const [ps, cs, ss] = await Promise.all([
      this.prisma.product.findMany({ where: { id: { in: ids('PRODUCT') } }, select: { id: true, code: true, nameTh: true } }),
      this.prisma.customer.findMany({ where: { id: { in: ids('CUSTOMER') } }, select: { id: true, code: true, displayName: true } }),
      this.prisma.supplier.findMany({ where: { id: { in: ids('SUPPLIER') } }, select: { id: true, code: true, party: { select: { legalName: true } } } }),
    ]);
    const names = new Map<string, string>([
      ...ps.map((x) => [`PRODUCT:${x.id}`, `${x.code} ${x.nameTh}`] as [string, string]),
      ...cs.map((x) => [`CUSTOMER:${x.id}`, `${x.code} ${x.displayName}`] as [string, string]),
      ...ss.map((x) => [`SUPPLIER:${x.id}`, `${x.code} ${x.party?.legalName ?? ''}`] as [string, string]),
    ]);
    return { total, rows: rows.map((r) => ({ ...r, id: String(r.id), scopeName: names.get(`${r.scope}:${r.scopeRef}`) ?? null })) };
  }

  // รายชื่อคนที่เคยทำรายการ + ชนิดรายการ (ใช้เป็นตัวกรอง)
  @Get('facets')
  @Can('audit.view')
  async facets() {
    const [actors, entities] = await Promise.all([
      this.prisma.auditLog.groupBy({ by: ['actor'], _count: true, orderBy: { actor: 'asc' } }),
      this.prisma.auditLog.groupBy({ by: ['entity'], _count: true, orderBy: { entity: 'asc' } }),
    ]);
    return { actors: actors.map((x) => x.actor), entities: entities.map((x) => x.entity) };
  }
}
