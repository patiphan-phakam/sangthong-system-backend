// รายการเรื่องที่แจ้งเตือนได้ (ใช้ในหน้าตั้งค่า: เปิด/ปิด, กำหนดรายคน) + ตัวเลขที่ตั้งได้ (ส่งให้ service ต้นทางเป็น query ตอนดึง)
// เพิ่มเรื่องใหม่ใน service ต้นทาง → เพิ่มบรรทัดที่นี่ด้วย (ไม่เพิ่มก็แจ้งเตือนได้ แต่ตั้งค่ารายเรื่องไม่ได้)
export interface KindDef { service: string; kind: string; label: string; group: string }
export interface ParamDef { key: string; label: string; def: number; min: number; max: number }

export const KINDS: KindDef[] = [
  { service: 'purchasing', kind: 'po', group: 'จัดซื้อ', label: 'PO รออนุมัติ' },
  { service: 'purchasing', kind: 'po_replied', group: 'จัดซื้อ', label: 'ผู้แทนตอบกลับ PO แล้ว' },
  { service: 'purchasing', kind: 'po_late', group: 'จัดซื้อ', label: 'PO ค้างส่งเกินกำหนด' },
  { service: 'purchasing', kind: 'receipt', group: 'จัดซื้อ', label: 'รับสินค้ารออนุมัติก่อนเข้าสต๊อก' },
  { service: 'purchasing', kind: 'receipt_review', group: 'จัดซื้อ', label: 'ใบรับรอตรวจ / รออนุมัติราคา' },
  { service: 'purchasing', kind: 'deal', group: 'จัดซื้อ', label: 'ผู้แทนส่งดีลรอตรวจ' },
  { service: 'purchasing', kind: 'promo', group: 'จัดซื้อ', label: 'โปรรออนุมัติ' },
  { service: 'purchasing', kind: 'reorder', group: 'คลัง / หน้าร้าน', label: 'สต๊อกต่ำกว่าจุดสั่ง' },
  { service: 'inventory', kind: 'expiry', group: 'คลัง / หน้าร้าน', label: 'ยาใกล้หมดอายุ / หมดอายุแล้วยังขายได้' },
  { service: 'master', kind: 'pos_below_cost', group: 'คลัง / หน้าร้าน', label: 'ขายต่ำกว่าทุนหน้าร้าน' },
  { service: 'master', kind: 'price', group: 'ราคา / ข้อมูลหลัก', label: 'แจ้งเตือนราคา (ตั้งราคา/บิล)' },
  { service: 'master', kind: 'supplier_bank', group: 'ราคา / ข้อมูลหลัก', label: 'บัญชีธนาคารผู้ขายรออนุมัติ' },
  { service: 'finance', kind: 'payable', group: 'การเงิน', label: 'เจ้าหนี้เลยกำหนด / ใกล้ครบกำหนด' },
  { service: 'finance', kind: 'ar_receipt', group: 'การเงิน', label: 'รับเงินลูกหนี้รอยืนยัน' },
  { service: 'finance', kind: 'ar_refund', group: 'การเงิน', label: 'คืนเงินลูกค้ารออนุมัติ' },
  { service: 'finance', kind: 'ar_credit', group: 'การเงิน', label: 'ขออนุมัติขายเชื่อ (ร้านค้างเกินกำหนด / เกินวงเงิน / ถูกพัก)' },
  { service: 'returns', kind: 'credit', group: 'คืนสินค้า', label: 'CN ลูกค้ารอตรวจ / รออนุมัติ' },
  { service: 'returns', kind: 'return_inspect', group: 'คืนสินค้า', label: 'ของคืนจากลูกค้ารอตรวจ' },
  { service: 'returns', kind: 'supplier_no_cn', group: 'คืนสินค้า', label: 'ส่งคืนบริษัทแล้วยังไม่ได้ CN' },
  { service: 'fleet', kind: 'document', group: 'ระบบรถ', label: 'เอกสารรถ (ภาษี พ.ร.บ. ประกัน)' },
  { service: 'fleet', kind: 'maintenance', group: 'ระบบรถ', label: 'รอบบำรุงรักษา' },
  { service: 'fleet', kind: 'license', group: 'ระบบรถ', label: 'ใบขับขี่' },
  { service: 'fleet', kind: 'repair', group: 'ระบบรถ', label: 'แจ้งซ่อมรออนุมัติ' },
  { service: 'fleet', kind: 'fuel', group: 'ระบบรถ', label: 'น้ำมันสิ้นเปลืองผิดปกติ' },
  { service: 'hr', kind: 'hr_device', group: 'HR', label: 'มือถือลงเวลารออนุมัติ' },
  { service: 'hr', kind: 'hr_correction', group: 'HR', label: 'คำขอแก้เวลารออนุมัติ' },
  { service: 'hr', kind: 'hr_leave', group: 'HR', label: 'ใบลารออนุมัติ' },
  { service: 'hr', kind: 'hr_pay', group: 'HR', label: 'เงินเดือน: เปลี่ยนบัญชี / เบิก-กู้ / เบี้ยขยันครั้งแรก / รอบรออนุมัติ' },
  { service: 'partner', kind: 'partner_appt', group: 'ระบบผู้แทน', label: 'นัดผู้แทนใหม่ / ผู้แทนยกเลิกนัด (รอรับทราบ)' },
  { service: 'partner', kind: 'partner_appt_today', group: 'ระบบผู้แทน', label: 'นัดผู้แทนวันนี้' },
  { service: 'partner', kind: 'partner_product', group: 'ระบบผู้แทน', label: 'สินค้าใหม่ที่ผู้แทนเสนอ รอตรวจ' },
  { service: 'partner', kind: 'partner_doc', group: 'ระบบผู้แทน', label: 'เอกสาร/สัญญาที่ผู้แทนแนบ (รอรับทราบ)' },
];

// key = <ชื่อ service ใน PEER_URLS>.<ชื่อ query> — notify ส่ง ?<ชื่อ query>=<ค่า> ไปตอนดึง
export const PARAMS: ParamDef[] = [
  { key: 'finance.soonDays', label: 'เจ้าหนี้: เตือนล่วงหน้าก่อนครบกำหนด (วัน)', def: 7, min: 1, max: 90 },
  { key: 'purchasing.poLateDays', label: 'PO ค้างส่ง: เลยวันนัดส่งกี่วันจึงเตือน', def: 1, min: 0, max: 60 },
  { key: 'returns.noCnDays', label: 'ส่งคืนบริษัทแล้วยังไม่ได้ CN เกิน (วัน)', def: 30, min: 1, max: 365 },
  { key: 'inventory.expiryDays', label: 'ยาใกล้หมดอายุ: เตือนก่อนหมด (วัน)', def: 90, min: 7, max: 730 },
];
