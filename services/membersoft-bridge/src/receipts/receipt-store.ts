// ที่เก็บคิวใบรับสินค้า — แยกเป็น interface เพื่อให้ test controller ได้โดยไม่ต้องมีฐานข้อมูล
// ตัวจริงคือ PrismaReceiptStore (prisma-receipt-store.ts)

export interface ReceiptLineData {
  lineNo: number;
  proId: string;
  unit: string;
  qty: string; // ตัวเลขเป็นข้อความ เพื่อไม่ให้ทศนิยมเพี้ยน
  unitPrice: string;
  discount: string;
  lot: string | null;
  exp: string | null; // YYYY-MM-DD
}

export interface ReceiptData {
  id: string;
  grnNo: string;
  poNo: string | null;
  receivedAt: Date;
  supplierCode: string;
  invoiceNo: string | null;
  vat: boolean;
  lines: ReceiptLineData[];
}

export type AckResult =
  | { status: 'acked'; docNo: string }
  | { status: 'already'; docNo: string } // ยืนยันไปแล้ว — ส่ง docNo ที่บันทึกครั้งแรกกลับ
  | { status: 'not-found' };

export interface ReceiptStore {
  // รายการที่ MemberSoft ยังไม่ยืนยัน เรียงตามลำดับที่เข้าคิว
  listPending(limit: number): Promise<ReceiptData[]>;
  ack(id: string, docNo: string): Promise<AckResult>;
  // ใช้โดยระบบจัดซื้อ/สคริปต์ seed — ไม่เปิดเป็น HTTP ให้ MemberSoft
  enqueue(receipt: ReceiptData): Promise<void>;
}

export const RECEIPT_STORE = 'RECEIPT_STORE';
