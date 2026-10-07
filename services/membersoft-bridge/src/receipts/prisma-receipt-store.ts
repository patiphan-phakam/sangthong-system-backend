import { Prisma, PrismaClient } from '@prisma/client';
import {
  AckResult,
  ReceiptData,
  ReceiptLineData,
  ReceiptStore,
} from './receipt-store';

export class PrismaReceiptStore implements ReceiptStore {
  constructor(private readonly prisma: PrismaClient) {}

  async listPending(limit: number): Promise<ReceiptData[]> {
    const rows = await this.prisma.receipt.findMany({
      where: { ackedAt: null },
      orderBy: { seq: 'asc' },
      take: limit,
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    return rows.map((r) => ({
      id: r.id,
      grnNo: r.grnNo,
      poNo: r.poNo,
      receivedAt: r.receivedAt,
      supplierCode: r.supplierCode,
      invoiceNo: r.invoiceNo,
      vat: r.vat,
      lines: r.lines.map(
        (l): ReceiptLineData => ({
          lineNo: l.lineNo,
          proId: l.proId,
          unit: l.unit,
          qty: l.qty.toString(),
          unitPrice: l.unitPrice.toString(),
          discount: l.discount.toString(),
          lot: l.lot,
          exp: l.exp ? l.exp.toISOString().slice(0, 10) : null,
        }),
      ),
    }));
  }

  async ack(id: string, docNo: string): Promise<AckResult> {
    // ยืนยันครั้งแรกแบบ atomic: อัปเดตเฉพาะแถวที่ยังไม่ยืนยัน
    const first = await this.prisma.receipt.updateMany({
      where: { id, ackedAt: null },
      data: { ackedAt: new Date(), membersoftDocNo: docNo, ackCount: 1 },
    });
    if (first.count === 1) return { status: 'acked', docNo };

    try {
      const again = await this.prisma.receipt.update({
        where: { id },
        data: { ackCount: { increment: 1 } },
        select: { membersoftDocNo: true },
      });
      return { status: 'already', docNo: again.membersoftDocNo ?? '' };
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2025'
      ) {
        return { status: 'not-found' };
      }
      throw e;
    }
  }

  async enqueue(r: ReceiptData): Promise<void> {
    await this.prisma.receipt.create({
      data: {
        id: r.id,
        grnNo: r.grnNo,
        poNo: r.poNo,
        receivedAt: r.receivedAt,
        supplierCode: r.supplierCode,
        invoiceNo: r.invoiceNo,
        vat: r.vat,
        lines: {
          create: r.lines.map((l) => ({
            lineNo: l.lineNo,
            proId: l.proId,
            unit: l.unit,
            qty: new Prisma.Decimal(l.qty),
            unitPrice: new Prisma.Decimal(l.unitPrice),
            discount: new Prisma.Decimal(l.discount),
            lot: l.lot,
            exp: l.exp ? new Date(`${l.exp}T00:00:00Z`) : null,
          })),
        },
      },
    });
  }
}
