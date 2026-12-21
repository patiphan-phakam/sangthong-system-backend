import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Actor, Can, CurrentActor } from './common/auth';
import { audit } from './common/audit';
import { need, num, optStr, str } from './common/http';
import { PrismaService } from './common/prisma.service';
import { deptScope } from './common/rep-link';

// ผู้ขาย แผนก เซลล์ ตั้งค่าการซื้อรายสินค้า (spec ข้อ 2) — ข้อมูลตั้งต้นนำเข้าจากไฟล์ MemberSoft (spec ข้อ 8)
@Controller()
export class MastersController {
  constructor(private prisma: PrismaService) {}

  @Get('suppliers')
  suppliers(@Query('q') q?: string) {
    return this.prisma.supplier.findMany({
      where: q ? { OR: [{ code: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {},
      orderBy: { code: 'asc' },
      include: { departments: { include: { reps: true } } },
    });
  }

  @Can('supplier.manage')
  @Post('suppliers')
  createSupplier(@Body() b: any, @CurrentActor() a: Actor) {
    const payMode = b.payMode === 'monthly' ? 'monthly' : 'per_invoice';
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.supplier.create({
        data: {
          code: str(b.code, 'รหัสผู้ขาย', 40), name: str(b.name, 'ชื่อผู้ขาย'), taxId: optStr(b.taxId, 20),
          creditDays: num(b.creditDays ?? 0, 'เครดิต', { min: 0 }), payMode, vat: b.vat !== false,
          minExpiryMonths: num(b.minExpiryMonths ?? 12, 'อายุขั้นต่ำ', { min: 0 }),
          returnCnBasis: ['net_after_cash', 'net_before_cash', 'list_price'].includes(b.returnCnBasis) ? b.returnCnBasis : 'net_after_cash',
        },
      });
      await audit(tx, a.username, 'SUPPLIER', s.code, 'สร้างผู้ขาย', { name: s.name });
      return s;
    });
  }

  @Can('supplier.manage')
  @Patch('suppliers/:id')
  updateSupplier(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const data: any = {};
    if (b.name !== undefined) data.name = str(b.name, 'ชื่อผู้ขาย');
    if (b.creditDays !== undefined) data.creditDays = num(b.creditDays, 'เครดิต', { min: 0 });
    if (b.payMode !== undefined) data.payMode = b.payMode === 'monthly' ? 'monthly' : 'per_invoice';
    if (b.vat !== undefined) data.vat = !!b.vat;
    if (b.minExpiryMonths !== undefined) data.minExpiryMonths = num(b.minExpiryMonths, 'อายุขั้นต่ำ', { min: 0 });
    if (b.returnCnBasis !== undefined) {
      need(['net_after_cash', 'net_before_cash', 'list_price'].includes(b.returnCnBasis), 'returnCnBasis ไม่ถูกต้อง');
      data.returnCnBasis = b.returnCnBasis;
    }
    if (b.active !== undefined) data.active = !!b.active;
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.supplier.update({ where: { id }, data });
      await audit(tx, a.username, 'SUPPLIER', s.code, 'แก้ผู้ขาย', data);
      return s;
    });
  }

  @Can('supplier.manage')
  @Post('suppliers/:id/departments')
  createDepartment(@Param('id') supplierId: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const d = await tx.department.create({ data: { supplierId, name: str(b.name, 'ชื่อแผนก'), code: optStr(b.code, 40) } });
      await audit(tx, a.username, 'DEPARTMENT', d.id, 'สร้างแผนก', { supplierId, name: d.name });
      return d;
    });
  }

  // แผนกแม่ (ซ้อนหลายชั้น — trigger ตรวจบริษัทเดียวกัน/ห้ามวน) และชื่อ/สถานะ
  @Can('supplier.manage')
  @Patch('departments/:id')
  async updateDepartment(@Param('id') id: string, @Body() b: any, @CurrentActor() a: Actor) {
    const d = await this.prisma.department.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('ไม่พบแผนก');
    const data: any = {};
    if (b.parentId !== undefined) data.parentId = b.parentId ? str(b.parentId, 'แผนกแม่', 60) : null;
    if (b.name !== undefined) data.name = str(b.name, 'ชื่อแผนก');
    if (b.active !== undefined) data.active = !!b.active;
    if (data.parentId) {
      const parent = await this.prisma.department.findUnique({ where: { id: data.parentId } });
      need(parent, 'ไม่พบแผนกแม่');
      need(parent.supplierId === d.supplierId, 'แผนกแม่ต้องอยู่บริษัทเดียวกัน');
      need(!(await deptScope(this.prisma, id, d.supplierId)).includes(data.parentId), 'ตั้งแผนกแม่แบบนี้แล้ววนกลับมาที่ตัวเอง');
    }
    // trigger department_parent_guard ตรวจซ้ำที่ฐานข้อมูล
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.department.update({ where: { id }, data });
      await audit(tx, a.username, 'DEPARTMENT', id, 'แก้แผนก', { before: { parentId: d.parentId, name: d.name, active: d.active }, after: data });
      return r;
    });
  }

  @Can('supplier.reps')
  @Post('departments/:id/reps')
  createRep(@Param('id') departmentId: string, @Body() b: any, @CurrentActor() a: Actor) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.salesRep.create({ data: { departmentId, name: str(b.name, 'ชื่อเซลล์', 120), phone: optStr(b.phone, 30), lineId: optStr(b.lineId, 80) } });
      await audit(tx, a.username, 'REP', r.id, 'เพิ่มเซลล์', { departmentId, name: r.name });
      return r;
    });
  }

  @Get('product-settings')
  settings(@Query('supplierId') supplierId?: string, @Query('departmentId') departmentId?: string) {
    return this.prisma.productPurchaseSetting.findMany({
      where: { ...(supplierId ? { supplierId } : {}), ...(departmentId ? { departmentId } : {}) },
      orderBy: { proId: 'asc' },
      take: 20000,
    });
  }

  @Get('product-settings/:proId')
  setting(@Param('proId') proId: string) {
    return this.prisma.productPurchaseSetting.findUnique({ where: { proId } });
  }

  // พี่แจ็คกำหนดผู้ขาย/แผนก/หน่วยซื้อ (BR-PURCHASE-009) — source = manual
  @Can('product_setting.manage')
  @Put('product-settings/:proId')
  putSetting(@Param('proId') proId: string, @Body() b: any, @CurrentActor() a: Actor) {
    const data = {
      supplierId: str(b.supplierId, 'ผู้ขาย', 60),
      departmentId: optStr(b.departmentId, 60),
      purchaseUnitName: str(b.purchaseUnitName, 'หน่วยซื้อ', 100),
      purchaseUnitNum: Math.max(1, Math.floor(num(b.purchaseUnitNum ?? 1, 'ตัวคูณหน่วยซื้อ', { min: 1 }))),
      minExpiryMonths: b.minExpiryMonths === undefined || b.minExpiryMonths === null || b.minExpiryMonths === '' ? null : Math.floor(num(b.minExpiryMonths, 'อายุขั้นต่ำ', { min: 0 })),
      ropFactor: b.ropFactor === undefined || b.ropFactor === null ? null : num(b.ropFactor, 'ตัวคูณจุดสั่งซื้อ', { min: 0 }),
      coverMonths: b.coverMonths === undefined || b.coverMonths === null ? null : num(b.coverMonths, 'เดือนที่ให้พอขาย', { min: 0 }),
      source: 'manual' as const,
      updatedBy: a.username,
    };
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.productPurchaseSetting.upsert({ where: { proId }, create: { proId, ...data }, update: data });
      await audit(tx, a.username, 'PRODUCT_SETTING', proId, 'ตั้งผู้ขาย/แผนก/หน่วยซื้อ', data);
      return s;
    });
  }

  @Get('reject-reasons')
  rejectReasons() {
    return this.prisma.rejectReason.findMany({ where: { active: true }, orderBy: { sort: 'asc' } });
  }

  @Can('audit.view')
  @Get('audit')
  auditLog(@Query('entity') entity?: string, @Query('ref') ref?: string, @Query('actor') actor?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('limit') limit?: string) {
    return this.prisma.auditLog.findMany({
      where: {
        ...(entity ? { entity } : {}),
        ...(ref ? { entityRef: { contains: ref, mode: 'insensitive' } } : {}),
        ...(actor ? { actor } : {}),
        ...(from || to ? { at: { ...(from ? { gte: new Date(`${from}T00:00:00+07:00`) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59+07:00`) } : {}) } } : {}),
      },
      orderBy: { id: 'desc' },
      take: Math.min(2000, Number(limit) || 300),
    });
  }
}
