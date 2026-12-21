import { PermissionDef } from './common/permissions';

// สิทธิ์ฝั่งร้านของ service partner (ระบบผู้แทน) — roles = ค่าตั้งต้น แก้ได้จากหน้าตั้งค่าสิทธิ์
// ผู้แทนเองไม่ใช้รายการนี้ (บัญชีผู้แทนแยก — สิ่งที่ผู้แทนทำได้คุมด้วยขอบเขตแผนกที่ purchasing)
export const PERMISSIONS: PermissionDef[] = [
  { key: 'partner.view', group: 'ระบบผู้แทน', label: 'ดูบัญชีผู้แทน / ประกาศ / ประวัติการใช้งาน', roles: ['approver', 'buyer'] },
  { key: 'partner.account.manage', group: 'ระบบผู้แทน', label: 'สร้าง/แก้/ปิดบัญชีผู้แทน ผูกเซลล์ ออกลิงก์ตั้งรหัสผ่าน', roles: ['approver', 'buyer'] },
  { key: 'partner.appointment.view', group: 'ระบบผู้แทน', label: 'ตารางนัด: ดูปฏิทินนัด · ผู้รับนัดลงช่วงว่าง/เลื่อน/ยกเลิก/บันทึกผลนัดของตัวเอง', roles: ['approver', 'buyer'] },
  { key: 'partner.appointment.manage', group: 'ระบบผู้แทน', label: 'ตารางนัด: จัดการผู้รับนัดทุกคน ช่วงว่าง/นัดของทุกคน และค่าตั้ง', roles: ['approver'] },
  { key: 'partner.product.review', group: 'ระบบผู้แทน', label: 'ตรวจสินค้าใหม่ที่ผู้แทนเสนอ (ส่งกลับแก้ / ไม่รับ / รับ — การสร้างสินค้าต้องมีสิทธิ์เพิ่มสินค้าในข้อมูลหลักด้วย)', roles: ['approver', 'buyer'] },
  { key: 'partner.document.manage', group: 'ระบบผู้แทน', label: 'แนบ/แก้/ซ่อนเอกสารและสัญญาของบริษัท', roles: ['approver', 'buyer'] },
  { key: 'partner.announcement.manage', group: 'ระบบผู้แทน', label: 'เขียน/แก้/ปิดประกาศถึงผู้แทน', roles: ['approver', 'buyer'] },
];
