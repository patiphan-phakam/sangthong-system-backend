import { PermissionDef } from './common/permissions';

// สิทธิ์ฝั่งร้านของ service partner (ระบบผู้แทน) — roles = ค่าตั้งต้น แก้ได้จากหน้าตั้งค่าสิทธิ์
// ผู้แทนเองไม่ใช้รายการนี้ (บัญชีผู้แทนแยก — สิ่งที่ผู้แทนทำได้คุมด้วยขอบเขตแผนกที่ purchasing)
export const PERMISSIONS: PermissionDef[] = [
  { key: 'partner.view', group: 'ระบบผู้แทน', label: 'ดูบัญชีผู้แทน / ประกาศ / ประวัติการใช้งาน', roles: ['approver', 'buyer'] },
  { key: 'partner.account.manage', group: 'ระบบผู้แทน', label: 'สร้าง/แก้/ปิดบัญชีผู้แทน ผูกเซลล์ ออกลิงก์ตั้งรหัสผ่าน', roles: ['approver', 'buyer'] },
  { key: 'partner.announcement.manage', group: 'ระบบผู้แทน', label: 'เขียน/แก้/ปิดประกาศถึงผู้แทน', roles: ['approver', 'buyer'] },
];
