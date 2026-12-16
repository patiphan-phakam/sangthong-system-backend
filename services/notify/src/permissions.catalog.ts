import { ANY_USER, PermissionDef } from './common/permissions';

// แจ้งเตือนกลางไม่มีงานที่ต้องแยกสิทธิ์ — ใครเห็นเรื่องไหนตัดสินจากสิทธิ์ใน service ต้นทาง (ถาม GET /me ของ service นั้นด้วย token ผู้ใช้)
export const PERMISSIONS: PermissionDef[] = [
  { key: 'notify.view', group: 'แจ้งเตือน', label: 'ดูแจ้งเตือนของตัวเอง / อ่านแล้ว', roles: [ANY_USER] },
  { key: 'notify.manage', group: 'แจ้งเตือน', label: 'ตั้งค่าแจ้งเตือน (ตัวเลขวัน, เปิด/ปิด, กำหนดรายคน)', roles: ['approver'] },
  { key: 'notify.refresh', group: 'แจ้งเตือน', label: 'สั่งดึงแจ้งเตือนใหม่ทันที', roles: [ANY_USER] },
];
