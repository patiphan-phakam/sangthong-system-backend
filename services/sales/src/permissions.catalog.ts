// ขั้นตอนที่กำหนดสิทธิ์ได้ของ service sales — roles = ค่าตั้งต้น (แก้ได้จากหน้าตั้งค่าสิทธิ์)
import { PermissionDef } from './common/permissions';

export const PERMISSIONS: PermissionDef[] = [
  { key: 'pos.sell', group: 'ขายหน้าร้าน', label: 'ขาย / พักบิล / รับชำระ / เปิด-ปิดกะของตัวเอง', roles: ['approver', 'store_manager', 'cashier', 'pharmacist'] },
  { key: 'sale.void', group: 'ขายหน้าร้าน', label: 'ยกเลิกบิลที่ชำระแล้ว (คืนสต๊อก ออกใบยกเลิก)', roles: ['approver', 'store_manager'] },
  { key: 'shift.manage', group: 'ขายหน้าร้าน', label: 'ปิดกะแทนผู้อื่น / ดูกะทุกเครื่อง', roles: ['approver', 'store_manager'] },
  { key: 'pos.settings', group: 'ตั้งค่า', label: 'ตั้งค่าหน้าร้าน: เครื่อง เลขที่เอกสาร ช่องทางชำระ กะ VAT', roles: ['approver', 'store_manager'] },
  { key: 'audit.view', group: 'ประวัติ', label: 'ดูประวัติการทำงาน (ใครทำอะไร เมื่อไร)', roles: ['*'] },
];
