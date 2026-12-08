// ที่เก็บคิว CN ลูกค้า / ยอดคืนเข้าสต๊อก / ล็อตที่ขาย + กันรับเหตุการณ์ซ้ำ
// แยกเป็น interface เหมือน ReceiptStore เพื่อ test โดยไม่ต้องมีฐานข้อมูล — ตัวจริงคือ PrismaBridgeStore

export interface CreditLineData {
  lineNo: number;
  proId: string;
  unit: string;
  qty: string;
  unitPrice: string;
  amount: string;
}

export interface CreditData {
  id: string;
  cnNo: string;
  issuedAt: Date;
  cusCode: string;
  billNo: string | null;
  settle: 'NEXT_BILL' | 'COLLECT';
  reason: string;
  deductPct: string;
  total: string;
  vatDoc: boolean;
  lines: CreditLineData[];
}

export type MovementType = 'RETURN_RESTOCK' | 'SUPPLIER_REPLACEMENT';

export interface MovementData {
  id: string;
  type: MovementType;
  occurredAt: Date;
  proId: string;
  unit: string;
  qty: string;
  lot: string | null;
  exp: string | null; // YYYY-MM-DD
  refNo: string;
}

export interface SoldLotData {
  billNo: string;
  lineNo: number;
  lot: string;
  proId: string;
  unit: string;
  qty: string;
  exp: string | null;
}

export type AckResult =
  | { status: 'acked'; docNo: string }
  | { status: 'already'; docNo: string }
  | { status: 'not-found' };

export interface InboundItem {
  key: string;
  data: Record<string, unknown>;
}

export interface InboundRow extends InboundItem {
  updatedAt: Date;
}

export interface BridgeStore {
  listPendingCredits(limit: number): Promise<CreditData[]>;
  ackCredit(id: string, docNo: string): Promise<AckResult>;
  enqueueCredit(c: CreditData): Promise<void>;

  listPendingMovements(limit: number): Promise<MovementData[]>;
  ackMovement(id: string, docNo: string): Promise<AckResult>;
  enqueueMovements(m: MovementData[]): Promise<void>;

  upsertSoldLot(l: SoldLotData): Promise<void>;
  upsertSoldLots(l: SoldLotData[]): Promise<void>; // ทั้งชุดหรือไม่บันทึกเลย
  soldLots(billNo: string): Promise<SoldLotData[]>;

  upsertInbound(dataset: string, items: InboundItem[]): Promise<void>;
  listInbound(dataset: string, limit: number, offset: number): Promise<{ total: number; rows: InboundRow[] }>;
}

export const BRIDGE_STORE = 'BRIDGE_STORE';

// เลขบิลเทียบโดยไม่สนช่องว่างและตัวพิมพ์ (MemberSoft ส่งเลขบิลมีช่องว่างปน)
export const normBill = (s: string) => s.replace(/\s+/g, '').toUpperCase();
