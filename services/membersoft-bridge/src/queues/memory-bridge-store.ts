import {
  AckResult,
  BridgeStore,
  CreditData,
  InboundItem,
  InboundRow,
  MovementData,
  SoldLotData,
} from './bridge-store';

type Acked<T> = T & { docNo: string | null; ackCount: number };

// ใช้ใน test เท่านั้น — พฤติกรรมเดียวกับ PrismaBridgeStore แต่เก็บในหน่วยความจำ
export class MemoryBridgeStore implements BridgeStore {
  credits: Acked<CreditData>[] = [];
  movements: Acked<MovementData>[] = [];
  lots: SoldLotData[] = [];

  private ack<T extends { id: string }>(
    rows: Acked<T>[],
    id: string,
    docNo: string,
  ): AckResult {
    const row = rows.find((r) => r.id === id);
    if (!row) return { status: 'not-found' };
    row.ackCount += 1;
    if (row.docNo === null) {
      row.docNo = docNo;
      return { status: 'acked', docNo };
    }
    return { status: 'already', docNo: row.docNo };
  }

  async listPendingCredits(limit: number) {
    return this.credits
      .filter((r) => r.docNo === null)
      .slice(0, limit)
      .map(({ docNo, ackCount, ...r }) => r);
  }
  async ackCredit(id: string, docNo: string) {
    return this.ack(this.credits, id, docNo);
  }
  async enqueueCredit(c: CreditData) {
    if (this.credits.some((r) => r.id === c.id || r.cnNo === c.cnNo)) {
      throw new Error(`duplicate credit ${c.cnNo}`);
    }
    this.credits.push({ ...c, docNo: null, ackCount: 0 });
  }

  async listPendingMovements(limit: number) {
    return this.movements
      .filter((r) => r.docNo === null)
      .slice(0, limit)
      .map(({ docNo, ackCount, ...r }) => r);
  }
  async ackMovement(id: string, docNo: string) {
    return this.ack(this.movements, id, docNo);
  }
  async enqueueMovements(m: MovementData[]) {
    for (const x of m) {
      if (this.movements.some((r) => r.id === x.id)) {
        throw new Error(`duplicate movement ${x.id}`);
      }
      this.movements.push({ ...x, docNo: null, ackCount: 0 });
    }
  }

  async upsertSoldLot(l: SoldLotData) {
    const i = this.lots.findIndex(
      (x) => x.billNo === l.billNo && x.lineNo === l.lineNo && x.lot === l.lot,
    );
    if (i >= 0) this.lots[i] = l;
    else this.lots.push(l);
  }
  async upsertSoldLots(lots: SoldLotData[]) {
    for (const l of lots) await this.upsertSoldLot(l);
  }
  inbound = new Map<string, InboundRow & { dataset: string }>();
  async upsertInbound(dataset: string, items: InboundItem[]) {
    for (const { key, data } of items) this.inbound.set(`${dataset}\n${key}`, { dataset, key, data, updatedAt: new Date() });
  }
  async listInbound(dataset: string, limit: number, offset: number) {
    const all = [...this.inbound.values()].filter((r) => r.dataset === dataset).sort((a, b) => a.key.localeCompare(b.key));
    return { total: all.length, rows: all.slice(offset, offset + limit).map(({ dataset: _d, ...r }) => r) };
  }
  async soldLots(billNo: string) {
    return this.lots.filter((l) => l.billNo === billNo);
  }
}
