import { ANY_USER, PermissionDef } from './common/permissions';

// สิทธิ์ของ service hr — roles = ค่าตั้งต้น (แก้ได้จากหน้าตั้งค่าสิทธิ์) · ผู้ดูแล HR assign ได้ เริ่มต้นพี่แจ็ค (R15-H5: HR_ROLES=hr_admin:jack)
// ลงเวลาของตัวเองได้ทุกคนที่มีทะเบียนพนักงาน (ผูกด้วย username ของระบบเดิม)
export const PERMISSIONS: PermissionDef[] = [
  { key: 'hr.punch', group: 'ลงเวลา', label: 'ลงเวลาของตัวเอง / ขอแก้เวลา / ดูประวัติตัวเอง', roles: [ANY_USER] },
  { key: 'hr.punch.proxy', group: 'ลงเวลา', label: 'ลงเวลาแทนพนักงานที่มาถึงแล้ว (H-03)', roles: ['hr_admin', 'approver'] },
  { key: 'hr.device.approve', group: 'ลงเวลา', label: 'อนุมัติ/ยกเลิกมือถือที่ใช้ลงเวลา', roles: ['hr_admin', 'approver'] },
  { key: 'hr.correction.approve', group: 'ลงเวลา', label: 'อนุมัติคำขอแก้เวลา / ลืมลงเวลา', roles: ['hr_admin', 'approver'] },
  { key: 'hr.attendance.view', group: 'ลงเวลา', label: 'ดูการลงเวลาของทุกคน (วันนี้ ประวัติ รูป พิกัด) + ส่งออก', roles: ['hr_admin', 'approver', 'supervisor'] },
  { key: 'hr.admin', group: 'ตั้งค่า', label: 'ตั้งค่า HR: พนักงาน แผนก ตำแหน่ง เวลางาน จุดลงเวลา วันเก็บรูป', roles: ['hr_admin', 'approver'] },
];
