// ขั้นตอนที่กำหนดสิทธิ์ได้ของ service fleet (ระบบรถ) — roles = ค่าตั้งต้น (แก้ได้จากหน้าตั้งค่าสิทธิ์)
// '*' = ทุกคนที่ล็อกอิน · อนุมัติซ่อม: "ใครก็ได้ที่มีสิทธิ์ ให้พี่แจ็คก่อน" (VAL-0009 C-06) → ค่าตั้งต้นบทบาทผู้อนุมัติ
import { PermissionDef } from './common/permissions';

export const PERMISSIONS: PermissionDef[] = [
  { key: 'fleet.view', group: 'รถ', label: 'ดูข้อมูลรถ แจ้งเตือน', roles: ['*'] },
  { key: 'vehicle.manage', group: 'รถ', label: 'เพิ่ม/แก้ข้อมูลรถ', roles: ['fleet', 'approver'] },
  { key: 'document.manage', group: 'รถ', label: 'บันทึกเอกสาร ภาษี พ.ร.บ. ประกัน', roles: ['fleet', 'approver'] },
  { key: 'mileage.record', group: 'การใช้รถ', label: 'บันทึกเลขไมล์', roles: ['*'] },
  { key: 'fuel.record', group: 'การใช้รถ', label: 'บันทึกเติมน้ำมัน', roles: ['*'] },
  { key: 'inspection.record', group: 'การใช้รถ', label: 'ตรวจรถก่อนออก', roles: ['*'] },
  { key: 'repair.request', group: 'ซ่อมและบำรุง', label: 'แจ้งซ่อม', roles: ['*'] },
  { key: 'repair.approve', group: 'ซ่อมและบำรุง', label: 'อนุมัติ/ไม่อนุมัติแจ้งซ่อม', roles: ['approver'] },
  { key: 'repair.manage', group: 'ซ่อมและบำรุง', label: 'บันทึกใบซ่อม ค่าใช้จ่าย ปิดงานซ่อม', roles: ['fleet', 'approver'] },
  { key: 'maintenance.record', group: 'ซ่อมและบำรุง', label: 'บันทึกบำรุงตามรอบ', roles: ['fleet', 'approver'] },
  { key: 'incident.manage', group: 'อุบัติเหตุ', label: 'บันทึกอุบัติเหตุ ใบสั่ง ความเสียหาย', roles: ['fleet', 'approver'] },
  { key: 'license.manage', group: 'คนขับ', label: 'บันทึกใบขับขี่', roles: ['fleet', 'approver'] },
  { key: 'report.view', group: 'รายงาน', label: 'ดูรายงานรถ (ต้นทุน ระยะทาง รอบ ซ่อม น้ำมัน)', roles: ['fleet', 'approver'] },
  { key: 'settings.manage', group: 'ตั้งค่า', label: 'ตั้งค่าประเภทรถ เอกสาร/การเตือน รายการบำรุง เช็คลิสต์', roles: ['approver'] },
];
