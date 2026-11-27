import { Prisma, PrismaClient } from '@prisma/client';
import {
  AckResult,
  BridgeStore,
  CreditData,
  InboundItem,
  MovementData,
  MovementType,
  SoldLotData,
} from './bridge-store';

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const dateOnly = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

export class PrismaBridgeStore implements BridgeStore {
  constructor(private readonly prisma: PrismaClient) {}

  // ยืนยันครั้งแรกแบบ atomic เหมือน ReceiptStore: อัปเดตเฉพาะแถวที่ยังไม่ยืนยัน
  private async ackIn(
    table: 'customerCredit' | 'stockMovement',
    id: string,
    docNo: string,
  ): Promise<AckResult> {
    const t = this.prisma[table] as any;
    const first = await t.updateMany({
      where: { id, ackedAt: null },
      data: { ackedAt: new Date(), membersoftDocNo: docNo, ackCount: 1 },
    });
    if (first.count === 1) return { status: 'acked', docNo };
    try {
      const again = await t.update({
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

  async listPendingCredits(limit: number): Promise<CreditData[]> {
    const rows = await this.prisma.customerCredit.findMany({
      where: { ackedAt: null },
      orderBy: { seq: 'asc' },
      take: limit,
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    return rows.map((r) => ({
      id: r.id,
      cnNo: r.cnNo,
      issuedAt: r.issuedAt,
      cusCode: r.cusCode,
      billNo: r.billNo,
      settle: r.settle as CreditData['settle'],
      reason: r.reason,
      deductPct: r.deductPct.toString(),
      total: r.total.toString(),
      vatDoc: r.vatDoc,
      lines: r.lines.map((l) => ({
        lineNo: l.lineNo,
        proId: l.proId,
        unit: l.unit,
        qty: l.qty.toString(),
        unitPrice: l.unitPrice.toString(),
        amount: l.amount.toString(),
      })),
    }));
  }
  ackCredit(id: string, docNo: string) {
    return this.ackIn('customerCredit', id, docNo);
  }
  async enqueueCredit(c: CreditData) {
    await this.prisma.customerCredit.create({
      data: {
        id: c.id,
        cnNo: c.cnNo,
        issuedAt: c.issuedAt,
        cusCode: c.cusCode,
        billNo: c.billNo,
        settle: c.settle,
        reason: c.reason,
        deductPct: new Prisma.Decimal(c.deductPct),
        total: new Prisma.Decimal(c.total),
        vatDoc: c.vatDoc,
        lines: {
          create: c.lines.map((l) => ({
            lineNo: l.lineNo,
            proId: l.proId,
            unit: l.unit,
            qty: new Prisma.Decimal(l.qty),
            unitPrice: new Prisma.Decimal(l.unitPrice),
            amount: new Prisma.Decimal(l.amount),
          })),
        },
      },
    });
  }

  async listPendingMovements(limit: number): Promise<MovementData[]> {
    const rows = await this.prisma.stockMovement.findMany({
      where: { ackedAt: null },
      orderBy: { seq: 'asc' },
      take: limit,
    });
    return rows.map((r) => ({
      id: r.id,
      type: r.type as MovementType,
      occurredAt: r.occurredAt,
      proId: r.proId,
      unit: r.unit,
      qty: r.qty.toString(),
      lot: r.lot,
      exp: day(r.exp),
      refNo: r.refNo,
    }));
  }
  ackMovement(id: string, docNo: string) {
    return this.ackIn('stockMovement', id, docNo);
  }
  async enqueueMovements(m: MovementData[]) {
    await this.prisma.stockMovement.createMany({
      data: m.map((x) => ({
        id: x.id,
        type: x.type,
        occurredAt: x.occurredAt,
        proId: x.proId,
        unit: x.unit,
        qty: new Prisma.Decimal(x.qty),
        lot: x.lot,
        exp: dateOnly(x.exp),
        refNo: x.refNo,
      })),
    });
  }

  async upsertSoldLot(l: SoldLotData) {
    await this.soldLotUpsert(l);
  }
  async upsertSoldLots(lots: SoldLotData[]) {
    await this.prisma.$transaction(lots.map((l) => this.soldLotUpsert(l)));
  }
  private soldLotUpsert(l: SoldLotData) {
    const data = {
      proId: l.proId,
      unit: l.unit,
      qty: new Prisma.Decimal(l.qty),
      exp: dateOnly(l.exp),
    };
    return this.prisma.soldLot.upsert({
      where: {
        billNo_lineNo_lot: { billNo: l.billNo, lineNo: l.lineNo, lot: l.lot },
      },
      create: { billNo: l.billNo, lineNo: l.lineNo, lot: l.lot, ...data },
      update: data,
    });
  }
  async upsertInbound(dataset: string, items: InboundItem[]) {
    await this.prisma.$transaction(
      items.map(({ key, data }) =>
        this.prisma.inboundRecord.upsert({
          where: { dataset_key: { dataset, key } },
          create: { dataset, key, data: data as Prisma.InputJsonValue },
          update: { data: data as Prisma.InputJsonValue },
        }),
      ),
    );
  }
  async listInbound(dataset: string, limit: number, offset: number) {
    const [total, rows] = await Promise.all([
      this.prisma.inboundRecord.count({ where: { dataset } }),
      this.prisma.inboundRecord.findMany({ where: { dataset }, orderBy: { key: 'asc' }, take: limit, skip: offset }),
    ]);
    return { total, rows: rows.map((r) => ({ key: r.key, data: r.data as Record<string, unknown>, updatedAt: r.updatedAt })) };
  }

  async soldLots(billNo: string): Promise<SoldLotData[]> {
    const rows = await this.prisma.soldLot.findMany({
      where: { billNo },
      orderBy: [{ lineNo: 'asc' }, { lot: 'asc' }],
    });
    return rows.map((r) => ({
      billNo: r.billNo,
      lineNo: r.lineNo,
      lot: r.lot,
      proId: r.proId,
      unit: r.unit,
      qty: r.qty.toString(),
      exp: day(r.exp),
    }));
  }
}
