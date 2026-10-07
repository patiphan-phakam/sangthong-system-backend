import { AckResult, ReceiptData, ReceiptStore } from './receipt-store';

// ใช้ใน test เท่านั้น — พฤติกรรมเดียวกับ PrismaReceiptStore แต่เก็บในหน่วยความจำ
export class MemoryReceiptStore implements ReceiptStore {
  private readonly rows: Array<
    ReceiptData & { docNo: string | null; ackCount: number }
  > = [];

  async listPending(limit: number): Promise<ReceiptData[]> {
    return this.rows
      .filter((r) => r.docNo === null)
      .slice(0, limit)
      .map(({ docNo, ackCount, ...r }) => r);
  }

  async ack(id: string, docNo: string): Promise<AckResult> {
    const row = this.rows.find((r) => r.id === id);
    if (!row) return { status: 'not-found' };
    row.ackCount += 1;
    if (row.docNo === null) {
      row.docNo = docNo;
      return { status: 'acked', docNo };
    }
    return { status: 'already', docNo: row.docNo };
  }

  async enqueue(receipt: ReceiptData): Promise<void> {
    if (this.rows.some((r) => r.id === receipt.id)) {
      throw new Error(`duplicate receipt ${receipt.id}`);
    }
    this.rows.push({ ...receipt, docNo: null, ackCount: 0 });
  }
}
