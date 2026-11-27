// รายงานสินค้าคืนค้างสำหรับผู้แทน (พี่แจ็ค 2026-11-26) — เปิดจากลิงก์ผู้แทนเดิม (PO / ดูสต๊อก)
// เห็นเฉพาะบริษัท+สินค้าในแผนกตัวเอง รวมราคาทุน (ซื้อล่าสุด) เฉพาะรายงานนี้; ต้องกดยืนยันว่าดูแล้วก่อนตอบ PO
import { Body, Controller, Get, NotFoundException, Param, Post, Res } from '@nestjs/common';
import { Public } from './common/auth';
import { audit } from './common/audit';
import { n, need } from './common/http';
import { PrismaService } from './common/prisma.service';
import { findRepLink } from './common/rep-link';
import { ServiceConfig } from './config';
import { ackCovers, repReturns } from './rep-returns';

@Controller()
export class RepReturnsController {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  @Public()
  @Get('public/rep-returns/:token')
  async view(@Param('token') token: string) {
    const link = await findRepLink(this.prisma, token, ['po', 'stock']);
    const r = await repReturns(this.prisma, this.config, link);
    if (!r) return { available: false, rows: [], acked: true };
    const cost = await this.prisma.lastPurchase.findMany({ where: { proId: { in: r.map((x) => x.proId) } } });
    return {
      available: true,
      acked: await ackCovers(this.prisma, link.repId, r.map((x) => x.lineId)),
      rows: r.map((x) => {
        const c = cost.find((y) => y.proId === x.proId);
        const unitCost = c ? n(c.unitPrice) / Math.max(1, c.unitNum) : null;
        return { ...x, cost: unitCost === null ? null : Math.round(unitCost * x.qtyBase * 100) / 100 };
      }),
    };
  }

  @Public()
  @Post('public/rep-returns/:token/ack')
  async ack(@Param('token') token: string, @Body() b: any) {
    const link = await findRepLink(this.prisma, token, ['po', 'stock']);
    const r = await repReturns(this.prisma, this.config, link);
    need(r, 'ดึงรายการของคืนไม่ได้ ลองใหม่อีกครั้ง');
    const seen: string[] = Array.isArray(b.lineIds) ? b.lineIds.map(String) : [];
    need(r!.every((x) => seen.includes(x.lineId)), 'มีรายการของคืนเพิ่ม กรุณาโหลดหน้าใหม่แล้วตรวจอีกครั้ง');
    await this.prisma.$transaction((tx) => audit(tx, `rep:${link.rep.name}`, 'REP_RETURNS_ACK', link.repId, 'ผู้แทนยืนยันว่าดูสินค้าคืนแล้ว', { lineIds: r!.map((x) => x.lineId) }));
    return { ok: true };
  }

  @Public()
  @Get('public/rep-returns/:token/photos/:id')
  async photo(@Param('token') token: string, @Param('id') id: string, @Res() res: any) {
    const link = await findRepLink(this.prisma, token, ['po', 'stock']);
    const r = await repReturns(this.prisma, this.config, link);
    if (!r?.some((x) => x.photoIds.includes(id))) throw new NotFoundException('ไม่พบรูป');
    const out = await fetch(`${this.config.peers.returns}/api/returns/internal/files/${id}`, { headers: { 'x-internal-key': this.config.internalKey } });
    if (!out.ok) throw new NotFoundException('ไม่พบรูป');
    res.setHeader('Content-Type', out.headers.get('content-type') || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(Buffer.from(await out.arrayBuffer()));
  }
}
