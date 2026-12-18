import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Put, Req, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard } from 'src/auth/auth.guard';
import { PrismaService } from 'src/prisma/prisma.service';

// รับลูกค้าจากข้อมูลหลัก (service master-data) มาเขียนตาราง customer เดิม — VAL-0014: ข้อมูลหลักเป็นต้นฉบับลูกค้า (เพิ่ม 2026-12-18)
// PUT /api/customer-sync/:cusId  (token ของ service master-data เท่านั้น: username svc-master)
// body: { cusIdMembersoft, fullName?, storeName?, address?, address2?, phone?, lineId?, email?, businessLicense?, storefrontPhoto?,
//         latitude?, longitude?, typeName?, priceKey?, confirm?, reference?, createIfMissing?, dryRun? }
// - field ที่ไม่ส่งมา = ไม่แตะ · ไม่แตะ username / password / coin เด็ดขาด (ecommerce ดูแล — VAL-0015 R15-C1/C2)
// - fullName: เทียบกับ "title first last" เดิม — ตรงกัน = ไม่แตะ, ต่าง = first_name = fullName และล้าง title/last
// - รูปใบอนุญาต/หน้าร้าน: ส่ง null มา = ไม่ลบรูปเดิม (ข้อมูลหลักยังไม่มีรูปของลูกค้าเก่า)
// - typeName → customers_type.name, priceKey → customers_price.price_key (ไม่เจอ = ไม่แตะ + แจ้งใน changes)
// - ไม่มีแถว cus_id นี้: createIfMissing = สร้าง (ปฏิเสธ 409 ถ้ามี cus_id_membersoft เดียวกันอยู่แล้ว — ต้องผูกด้วย /index ก่อน) ไม่งั้น 404
// - dryRun=true: คำนวณแล้ว rollback ไม่เขียน
const TEXT: [string, number][] = [['storeName', 100000], ['address', 100000], ['address2', 100000], ['phone', 100], ['lineId', 100], ['email', 150], ['reference', 100000], ['confirm', 150]];
const norm = (v: any) => String(v ?? '').replace(/\s+/g, ' ').trim();
const has = (b: any, k: string) => b && Object.prototype.hasOwnProperty.call(b, k);

class DryRun extends Error {
  constructor(public result: any) {
    super('dry-run');
  }
}

@Injectable()
export class CustomerSyncService {
  constructor(public prisma: PrismaService) {}

  async apply(cusId: string, b: any) {
    if (!/^[A-Za-z0-9-]{1,60}$/.test(cusId)) throw new BadRequestException('cusId ไม่ถูกต้อง');
    const ms = norm(b?.cusIdMembersoft).slice(0, 100);
    if (!ms) throw new BadRequestException('cusIdMembersoft ต้องมีค่า');
    const dry = b?.dryRun === true;
    const changes: string[] = [];
    const run = this.prisma.$transaction(async (tx) => {
      const old = await tx.customer.findUnique({ where: { cusId } });
      const other = await tx.customer.findFirst({ where: { cusIdMembersoft: ms, NOT: { cusId } }, select: { cusId: true } });
      if (other) throw new ConflictException(`cus_id_membersoft ${ms} เป็นของแถวอื่นใน core (cus_id ${other.cusId}) — ผูกลูกค้าก่อน`);
      if (!old && !b?.createIfMissing) throw new NotFoundException(`ไม่มีลูกค้า cus_id ${cusId} ใน core`);

      const data: any = { cusIdMembersoft: ms };
      for (const [k, max] of TEXT) if (has(b, k)) data[k] = b[k] === null || b[k] === '' ? null : String(b[k]).slice(0, max);
      for (const k of ['businessLicense', 'storefrontPhoto']) if (b?.[k]) data[k] = String(b[k]).slice(0, 150);
      if (has(b, 'latitude') || has(b, 'longitude')) {
        const lat = b.latitude === null ? null : Number(b.latitude);
        const lng = b.longitude === null ? null : Number(b.longitude);
        data.latitude = lat !== null && Number.isFinite(lat) ? lat : null;
        data.longitude = lng !== null && Number.isFinite(lng) ? lng : null;
      }
      if (has(b, 'fullName')) {
        const cur = old ? norm([old.titleName, old.firstName, old.lastName].filter(Boolean).join(' ')) : '';
        if (norm(b.fullName) !== cur) Object.assign(data, { titleName: null, firstName: b.fullName ? norm(b.fullName).slice(0, 200) : null, lastName: null });
      }
      if (b?.typeName) {
        const t = await tx.customersType.findFirst({ where: { name: String(b.typeName) } });
        if (t?.typeNo) data.cusTypeNo = t.typeNo;
        else changes.push(`ไม่พบประเภท "${b.typeName}" ใน core (ไม่แตะ)`);
      }
      if (b?.priceKey) {
        const p = await tx.customersPrice.findFirst({ where: { priceKey: String(b.priceKey) }, orderBy: { id: 'asc' } });
        if (p?.priceNo) data.cusPriceNo = p.priceNo;
        else changes.push(`ไม่พบระดับราคา key ${b.priceKey} ใน core (ไม่แตะ)`);
      }

      if (old) {
        for (const k of Object.keys(data)) {
          const a = (old as any)[k];
          const z = data[k];
          const eq = typeof z === 'number' || typeof a === 'number' ? (a ?? null) === (z ?? null) || (a != null && z != null && Math.abs(Number(a) - Number(z)) < 5e-7) : norm(a) === norm(z);
          if (eq) delete data[k];
          else changes.push(`${k}: ${a ?? '-'} → ${z ?? '-'}`);
        }
        if (Object.keys(data).length) await tx.customer.update({ where: { cusId }, data });
      } else {
        changes.unshift('สร้างลูกค้าใหม่ใน core');
        await tx.customer.create({ data: { cusId, ...data } });
      }
      const out = { created: !old, changes };
      if (dry) throw new DryRun(out);
      return out;
    });
    return run.catch((e) => {
      if (e instanceof DryRun) return { dryRun: true, ...e.result };
      throw e;
    });
  }
}

@Controller('customer-sync')
@UseGuards(AuthGuard)
export class CustomerSyncController {
  constructor(private svc: CustomerSyncService) {}

  private only(req: any) {
    if (req.user?.username !== 'svc-master') throw new ForbiddenException('เฉพาะ service ข้อมูลหลัก (svc-master)');
  }

  // cus_id ↔ cus_id_membersoft ทุกแถว — ข้อมูลหลักใช้ผูกลูกค้าเดิมก่อนเปิดส่ง
  @Get('index')
  index(@Req() req: any) {
    this.only(req);
    return this.svc.prisma.customer.findMany({ select: { cusId: true, cusIdMembersoft: true }, orderBy: { id: 'asc' } });
  }

  @Get(':cusId')
  async state(@Param('cusId') cusId: string, @Req() req: any) {
    this.only(req);
    const c = await this.svc.prisma.customer.findUnique({ where: { cusId } });
    if (!c) return null;
    const { password, ...rest } = c as any; // ไม่ส่งรหัสผ่านออก
    return rest;
  }

  @Put(':cusId')
  put(@Param('cusId') cusId: string, @Body() b: any, @Req() req: any) {
    this.only(req);
    return this.svc.apply(cusId, b);
  }
}

@Module({ controllers: [CustomerSyncController], providers: [CustomerSyncService, PrismaService, JwtService] })
export class CustomerSyncModule {}
