// ขั้นตอนที่กำหนดสิทธิ์ได้ของ service inventory — roles = ค่าตั้งต้น (แก้ได้จากหน้าเว็บ)
import { PermissionDef } from './common/permissions';

export const PERMISSIONS: PermissionDef[] = [
  { key: 'location.manage', group: 'คลังสินค้า', label: 'เพิ่มจุดวาง', roles: ['receiver', 'approver'] },
  { key: 'cost.manage', group: 'คลังสินค้า', label: 'ตั้งวิธีคิดต้นทุน', roles: ['approver'] },
  { key: 'alert.expiry', group: 'แจ้งเตือน', label: 'เห็นแจ้งเตือนยาใกล้หมดอายุ', roles: ['receiver', 'approver'] },
  { key: 'barcode.add', group: 'บาร์โค้ด', label: 'เพิ่มบาร์โค้ด', roles: ['*'] },
  { key: 'barcode.edit', group: 'บาร์โค้ด', label: 'แก้บาร์โค้ด', roles: ['*'] },
  { key: 'barcode.delete', group: 'บาร์โค้ด', label: 'ลบบาร์โค้ด', roles: ['barcode_delete'] },
];
