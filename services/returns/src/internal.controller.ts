// ช่องภายใน: จัดซื้ออ่านของคืนที่ค้างกับบริษัท (รายงานผู้แทน) — header x-internal-key, nginx ปิด /internal/ จากภายนอก
import { Controller, Get, NotFoundException, Param, Query, Res, UseGuards } from '@nestjs/common';
import { createReadStream, existsSync } from 'fs';
import { resolve } from 'path';
import { InternalKeyGuard, Public } from './common/auth';
import { n, need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { uploadDir } from './files.controller';

const PENDING = ['wait_supplier', 'at_supplier', 'supplier_ack', 'supplier_decided', 'wait_customer_choice'];

@Public()
@UseGuards(InternalKeyGuard)
@Controller('internal')
export class InternalController {
  constructor(private prisma: PrismaService) {}

  @Get('supplier-pending')
  async pending(@Query('supplierId') supplierId?: string) {
    need(/^[0-9a-f-]{36}$/.test(String(supplierId || '')), 'supplierId ไม่ถูกต้อง');
    const lines = await this.prisma.customerReturnLine.findMany({
      where: { supplierId, status: { in: PENDING as any } },
      include: { rt: true },
      orderBy: { rt: { receivedAt: 'asc' } },
      take: 500,
    });
    const ids = lines.map((l) => l.id);
    const [events, srLines, reasons] = await Promise.all([
      this.prisma.returnEvent.findMany({ where: { lineId: { in: ids } }, select: { lineId: true, fileIds: true } }),
      this.prisma.supplierReturnLine.findMany({ where: { rtLineId: { in: ids } }, include: { sr: { select: { no: true } } } }),
      this.prisma.returnReason.findMany(),
    ]);
    return lines.map((l) => ({
      lineId: l.id,
      rtNo: l.rt.no,
      receivedAt: l.rt.receivedAt,
      shopName: l.rt.cusName,
      proId: l.proId,
      lotNo: l.lotNo,
      expDate: l.expDate,
      qtyBase: n(l.countedBase ?? l.qtyBase),
      unitName: l.unitName,
      unitNum: l.unitNum,
      reason: reasons.find((r) => r.code === l.reason)?.label || l.reason,
      status: l.status,
      srNo: srLines.find((x) => x.rtLineId === l.id)?.sr.no || null,
      photoIds: Array.from(new Set([...((l.photoIds as string[]) || []), ...events.filter((e) => e.lineId === l.id).flatMap((e) => (e.fileIds as any as string[]) || [])])),
    }));
  }

  @Get('files/:id')
  async file(@Param('id') id: string, @Res() res: any) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new NotFoundException();
    const f = await this.prisma.storedFile.findUnique({ where: { id } });
    const full = f && resolve(uploadDir(), f.path);
    if (!f || !full!.startsWith(uploadDir()) || !existsSync(full!)) throw new NotFoundException('ไม่พบไฟล์');
    res.setHeader('Content-Type', f.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    createReadStream(full!).pipe(res);
  }
}
