// ขั้นตอนที่กำหนดสิทธิ์ได้ของ service finance — roles = ค่าตั้งต้น (แก้ได้จากหน้าเว็บ)
import { PermissionDef } from './common/permissions';

export const PERMISSIONS: PermissionDef[] = [
  { key: 'payable.view', group: 'เจ้าหนี้และการจ่าย', label: 'ดูเจ้าหนี้', roles: ['finance', 'approver'] },
  { key: 'payment.view', group: 'เจ้าหนี้และการจ่าย', label: 'ดูรายการจ่าย', roles: ['finance', 'payer', 'approver'] },
  { key: 'payment.create', group: 'เจ้าหนี้และการจ่าย', label: 'บันทึกจ่ายเงิน', roles: ['payer', 'approver'] },
  { key: 'billing_note.manage', group: 'เจ้าหนี้และการจ่าย', label: 'รับ/ยกเลิกใบวางบิลจากผู้ขาย', roles: ['finance', 'payer', 'approver'] },
  { key: 'attachment.upload', group: 'เจ้าหนี้และการจ่าย', label: 'แนบหลักฐาน (สลิป เช็ค ใบเสร็จ ใบวางบิล)', roles: ['finance', 'payer', 'approver'] },
  { key: 'supplier_credit.view', group: 'CN บริษัท', label: 'ดู CN บริษัท', roles: ['finance', 'approver'] },
  { key: 'supplier_credit.create', group: 'CN บริษัท', label: 'บันทึกรับ CN', roles: ['finance', 'approver'] },
  { key: 'supplier_credit.allocate', group: 'CN บริษัท', label: 'หัก CN กับเจ้าหนี้', roles: ['finance', 'approver'] },
  { key: 'supplier_credit.close_short', group: 'CN บริษัท', label: 'ปิด CN ที่ยอดไม่ครบ', roles: ['approver'] },
  { key: 'budget.view', group: 'งบสั่งซื้อ', label: 'ดูงบและการใช้งบ', roles: ['finance', 'approver'] },
  { key: 'budget.manage', group: 'งบสั่งซื้อ', label: 'ตั้งงบ', roles: ['approver'] },
];
