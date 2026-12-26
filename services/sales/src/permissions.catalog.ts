// ขั้นตอนที่กำหนดสิทธิ์ได้ของ service sales — roles = ค่าตั้งต้น (แก้ได้จากหน้าตั้งค่าสิทธิ์)
import { PermissionDef } from './common/permissions';

export const PERMISSIONS: PermissionDef[] = [
  { key: 'pos.sell', group: 'ขายหน้าร้าน', label: 'ขาย / พักบิล / รับชำระ / เปิด-ปิดกะของตัวเอง', roles: ['approver', 'store_manager', 'cashier', 'pharmacist'] },
  { key: 'pos.free_gift', group: 'ขายหน้าร้าน', label: 'ให้ของแถมนอกโปร (ราคา 0 ต้องใส่เหตุผล)', roles: ['approver', 'store_manager'] },
  { key: 'sale.below_cost', group: 'ขายหน้าร้าน', label: 'ขายต่ำกว่าทุน (คีย์ราคา/ส่วนลดจนต่ำกว่าต้นทุน) และปลดล็อกให้คนอื่นที่เครื่อง', roles: ['approver', 'store_manager'] },
  { key: 'sale.void', group: 'ขายหน้าร้าน', label: 'ยกเลิกบิลที่ชำระแล้ว (คืนสต๊อก ออกใบยกเลิก)', roles: ['approver', 'store_manager'] },
  { key: 'sale.edit', group: 'ขายหน้าร้าน', label: 'แก้ไขบิลที่ชำระแล้ว (เลขเดิม เก็บประวัติ ใบ VAT ออกใบลดหนี้/เพิ่มหนี้ให้)', roles: ['approver', 'store_manager'] },
  { key: 'sale.return', group: 'ขายหน้าร้าน', label: 'รับคืนสินค้าบางรายการ / คืนเงิน (ออกใบลดหนี้ คืนสต๊อก)', roles: ['approver', 'store_manager'] },
  { key: 'shift.manage', group: 'ขายหน้าร้าน', label: 'ปิดกะแทนผู้อื่น / ดูกะทุกเครื่อง', roles: ['approver', 'store_manager'] },
  { key: 'loyalty.adjust', group: 'สมาชิก', label: 'ปรับแต้มสมาชิกด้วยมือ (ต้องใส่เหตุผล)', roles: ['approver', 'store_manager'] },
  { key: 'health.view', group: 'สมาชิก', label: 'ดูประวัติแพ้ยา/โรคประจำตัวของลูกค้า (ลง log ทุกครั้ง)', roles: ['approver', 'store_manager', 'pharmacist'] },
  { key: 'health.manage', group: 'สมาชิก', label: 'แก้ประวัติแพ้ยา/โรคประจำตัว', roles: ['approver', 'pharmacist'] },
  { key: 'drugset.manage', group: 'ร้านยา', label: 'สร้าง/แก้ชุดยาตามอาการ', roles: ['approver', 'store_manager', 'pharmacist'] },
  { key: 'control.report', group: 'ร้านยา', label: 'ดูรายการขายยาควบคุม (บัญชี ขย.)', roles: ['approver', 'store_manager', 'pharmacist'] },
  { key: 'pos.report', group: 'ขายหน้าร้าน', label: 'ดูรายงานยอดขายหน้าร้าน (ทุกเครื่อง ทุกพนักงาน ทุน/กำไร)', roles: ['approver', 'store_manager'] },
  { key: 'commission.manage', group: 'ค่าเชียร์', label: 'ตั้ง/ปิดอัตราค่าเชียร์ต่อสินค้า (ร้าน / ผู้แทน)', roles: ['approver', 'store_manager'] },
  { key: 'commission.report', group: 'ค่าเชียร์', label: 'ดูรายงานค่าเชียร์ของทุกคน (ไม่มีสิทธิ์นี้ = เห็นของตัวเอง)', roles: ['approver', 'store_manager'] },
  { key: 'pos.settings', group: 'ตั้งค่า', label: 'ตั้งค่าหน้าร้าน: เครื่อง เลขที่เอกสาร ช่องทางชำระ กะ VAT', roles: ['approver', 'store_manager'] },
  { key: 'audit.view', group: 'ประวัติ', label: 'ดูประวัติการทำงาน (ใครทำอะไร เมื่อไร)', roles: ['*'] },
];
