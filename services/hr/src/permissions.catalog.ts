import { ANY_USER, PermissionDef } from './common/permissions';

// สิทธิ์ของ service hr — roles = ค่าตั้งต้น (แก้ได้จากหน้าตั้งค่าสิทธิ์) · ผู้ดูแล HR assign ได้ เริ่มต้นพี่แจ็ค (R15-H5: HR_ROLES=hr_admin:jack)
// ลงเวลาของตัวเองได้ทุกคนที่มีทะเบียนพนักงาน (ผูกด้วย username ของระบบเดิม)
export const PERMISSIONS: PermissionDef[] = [
  { key: 'hr.punch', group: 'ลงเวลา', label: 'ลงเวลาของตัวเอง / ขอแก้เวลา / ดูประวัติตัวเอง', roles: [ANY_USER] },
  { key: 'hr.punch.proxy', group: 'ลงเวลา', label: 'ลงเวลาแทนพนักงานที่มาถึงแล้ว (H-03)', roles: ['hr_admin', 'approver'] },
  { key: 'hr.device.approve', group: 'ลงเวลา', label: 'อนุมัติ/ยกเลิกมือถือที่ใช้ลงเวลา', roles: ['hr_admin', 'approver'] },
  { key: 'hr.correction.approve', group: 'ลงเวลา', label: 'อนุมัติคำขอแก้เวลา / ลืมลงเวลา', roles: ['hr_admin', 'approver'] },
  { key: 'hr.attendance.view', group: 'ลงเวลา', label: 'ดูการลงเวลาของทุกคน (วันนี้ ประวัติ รูป พิกัด) + ส่งออก', roles: ['hr_admin', 'approver', 'supervisor'] },
  { key: 'hr.leave', group: 'ลา', label: 'ขอลา / ดูยอดวันลาและใบเตือนของตัวเอง', roles: [ANY_USER] },
  { key: 'hr.leave.approve', group: 'ลา', label: 'รับแจ้งเตือนใบลารออนุมัติ (อนุมัติได้เมื่อเป็นผู้อนุมัติของใบนั้น — หัวหน้า/คนที่ตั้งในขั้นอนุมัติ)', roles: ['hr_admin', 'approver', 'supervisor'] },
  { key: 'hr.leave.manage', group: 'ลา', label: 'จัดการการลาทุกคน: ลาแทน อนุมัติ/ยกเลิกแทน ประเภทการลา สิทธิ์วันลารายคน', roles: ['hr_admin', 'approver'] },
  { key: 'hr.warning', group: 'ลา', label: 'ออก / ยกเลิกใบเตือน (H-18)', roles: ['hr_admin', 'approver'] },
  { key: 'hr.holiday', group: 'ตั้งค่า', label: 'ตั้งวันหยุดบริษัท (H-14)', roles: ['hr_admin', 'approver'] },
  { key: 'hr.bonus', group: 'โบนัส', label: 'โบนัสประจำปี: ตั้งรอบ คำนวณ ปรับยอดรายคน ล็อก/เปิดรอบ ส่งออก (H-16)', roles: ['hr_admin', 'approver'] },
  { key: 'hr.pay.view', group: 'เงินเดือน', label: 'ดูข้อมูลเงินเดือน/บัญชีรับเงินรายคน รอบเงินเดือน คำขอเบิก/กู้ + ส่งออกไฟล์ (H-13)', roles: ['approver', 'payroll'] },
  { key: 'hr.pay.manage', group: 'เงินเดือน', label: 'ตั้งเงินเดือน/ค่าแรง ขอเปลี่ยนบัญชี สร้าง/คำนวณรอบ ใส่ภาษีและรายการอื่น ขอเบิกแทน', roles: ['approver', 'payroll'] },
  { key: 'hr.pay.approve', group: 'เงินเดือน', label: 'อนุมัติรอบเงินเดือน/บันทึกจ่าย อนุมัติเปลี่ยนบัญชี (ไม่ใช่คำขอของตัวเอง) เบิก/กู้ และเบี้ยขยันครั้งแรก (R21-S8/S12)', roles: ['approver'] },
  { key: 'hr.transport.view', group: 'ขนส่ง', label: 'ดูตารางขนส่งทั้งเดือน / เทียบของจริง / เช็กอินกลับถึงร้านของทุกคน', roles: ['hr_admin', 'approver', 'transport_planner', 'supervisor'] },
  { key: 'hr.transport.manage', group: 'ขนส่ง', label: 'จัดตารางขนส่ง: ทีม ระดับสาย จำทางได้ คู่ ตาราง ประกาศ + คีย์/แก้เวลากลับถึงร้าน (R23-R1)', roles: ['hr_admin', 'approver', 'transport_planner'] },
  { key: 'hr.admin', group: 'ตั้งค่า', label: 'ตั้งค่า HR: พนักงาน แผนก ตำแหน่ง เวลางาน จุดลงเวลา วันเก็บรูป', roles: ['hr_admin', 'approver'] },
];
