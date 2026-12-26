// ขั้นตอนที่กำหนดสิทธิ์ได้ของ service finance — roles = ค่าตั้งต้น (แก้ได้จากหน้าเว็บ)
import { PermissionDef } from './common/permissions';

export const PERMISSIONS: PermissionDef[] = [
  { key: 'payable.view', group: 'เจ้าหนี้และการจ่าย', label: 'ดูเจ้าหนี้', roles: ['finance', 'approver'] },
  { key: 'ap.import', group: 'เจ้าหนี้และการจ่าย', label: 'นำเข้ายอดยกมาเจ้าหนี้จาก MemberSoft', roles: ['finance', 'approver'] },
  { key: 'payment.view', group: 'เจ้าหนี้และการจ่าย', label: 'ดูรายการจ่าย', roles: ['finance', 'payer', 'approver'] },
  { key: 'payment.create', group: 'เจ้าหนี้และการจ่าย', label: 'บันทึกจ่ายเงิน', roles: ['payer', 'approver'] },
  { key: 'billing_note.manage', group: 'เจ้าหนี้และการจ่าย', label: 'รับ/ยกเลิกใบวางบิลจากผู้ขาย', roles: ['finance', 'payer', 'approver'] },
  { key: 'attachment.upload', group: 'เจ้าหนี้และการจ่าย', label: 'แนบหลักฐาน (สลิป เช็ค ใบเสร็จ ใบวางบิล)', roles: ['finance', 'payer', 'approver'] },
  { key: 'supplier_credit.view', group: 'CN บริษัท', label: 'ดู CN บริษัท', roles: ['finance', 'approver'] },
  { key: 'supplier_credit.create', group: 'CN บริษัท', label: 'บันทึกรับ CN', roles: ['finance', 'approver'] },
  { key: 'supplier_credit.allocate', group: 'CN บริษัท', label: 'หัก CN กับเจ้าหนี้', roles: ['finance', 'approver'] },
  { key: 'supplier_credit.close_short', group: 'CN บริษัท', label: 'ปิด CN ที่ยอดไม่ครบ', roles: ['approver'] },
  // ลูกหนี้ (AR-DESIGN-v1 §9) — ar_clerk = ผู้รับออเดอร์/หน้าร้าน, ar_confirmer = ผู้ยืนยันเงินเข้า (พี่เจี๊ยบ), finance = บัญชี, approver = พี่แจ็ค
  { key: 'ar.view', group: 'ลูกหนี้', label: 'ดูลูกหนี้และการรับเงิน', roles: ['finance', 'approver', 'ar_clerk', 'ar_confirmer'] },
  { key: 'ar.receipt.create', group: 'ลูกหนี้', label: 'บันทึกรับเงิน + แนบหลักฐาน', roles: ['finance', 'approver', 'ar_clerk'] },
  { key: 'ar.receipt.confirm', group: 'ลูกหนี้', label: 'ยืนยันเงินเข้า / ไม่ผ่าน (ตัดหนี้ ออกใบเสร็จ)', roles: ['ar_confirmer', 'finance'] },
  { key: 'ar.receipt.void', group: 'ลูกหนี้', label: 'ยกเลิกใบเสร็จที่ยืนยันแล้ว (หนี้กลับ)', roles: ['approver', 'ar_confirmer'] },
  // ลูกหนี้ช่วงที่ 2 (VAL-0016 R16-A4/A5/A10, VAL-0017 R17-A5): คืนเงิน = พี่แจ็คเท่านั้น · หนี้สูญ/ปัดเศษ = พี่แจ็ค
  { key: 'ar.credit.apply', group: 'ลูกหนี้', label: 'หักเงินรับล่วงหน้า / CN กับบิล (และยกเลิกการหัก)', roles: ['finance', 'approver', 'ar_confirmer'] },
  { key: 'ar.refund.request', group: 'ลูกหนี้', label: 'ขอคืนเงินให้ลูกค้า (จากเงินล่วงหน้า/CN) + แนบหลักฐานโอนคืน', roles: ['finance', 'ar_confirmer'] },
  { key: 'ar.refund.approve', group: 'ลูกหนี้', label: 'อนุมัติคืนเงินลูกค้า (คนละคนกับผู้ขอ)', roles: ['approver'] },
  // ลูกหนี้ช่วงที่ 3 (BR-AR-001): อนุมัติเปิดบิลเครดิตเมื่อร้านค้างเกินกำหนด/เกินวงเงิน/ถูกพัก — พี่แจ็ค/พี่เจี๊ยบ
  { key: 'ar.credit.approve', group: 'ลูกหนี้', label: 'อนุมัติเปิดบิลเครดิต (ร้านค้างเกินกำหนด / เกินวงเงิน / ถูกพัก)', roles: ['approver', 'ar_confirmer'] },
  { key: 'ar.writeoff', group: 'ลูกหนี้', label: 'ตัดหนี้สูญ / ปัดเศษส่วนขาด', roles: ['approver'] },
  { key: 'ar.settings', group: 'ลูกหนี้', label: 'ตั้งค่าลูกหนี้ (เพดานปัดเศษ)', roles: ['approver'] },
  { key: 'ar.import', group: 'ลูกหนี้', label: 'นำเข้ายอดยกมาจาก MemberSoft', roles: ['finance', 'approver'] },
  { key: 'budget.view', group: 'งบสั่งซื้อ', label: 'ดูงบและการใช้งบ', roles: ['finance', 'approver'] },
  { key: 'budget.manage', group: 'งบสั่งซื้อ', label: 'ตั้งงบ', roles: ['approver'] },
];
