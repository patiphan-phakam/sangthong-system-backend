// ขั้นตอนที่กำหนดสิทธิ์ได้ของ service master-data — roles = ค่าตั้งต้น (แก้ได้จากหน้าเว็บ)
// อ่านข้อมูลหลักได้ทุกคนที่ล็อกอิน; การแก้แยกตามกลุ่ม
import { PermissionDef } from './common/permissions';

export const PERMISSIONS: PermissionDef[] = [
  { key: 'cards.view', group: 'Card Data', label: 'ดู Card Data (ยอดขายไขว้ ลูกค้า×ราคา พนักงาน×สินค้า)', roles: ['approver', 'owner', 'catalog', 'pricing'] },
  { key: 'reference.manage', group: 'ข้อมูลอ้างอิง', label: 'แก้หน่วย/ยี่ห้อ/ประเภท/หมวด/ช่องทาง/ระดับราคา', roles: ['approver', 'catalog'] },
  { key: 'product.manage', group: 'สินค้า', label: 'เพิ่ม/แก้สินค้า หน่วย หมวด ข้อมูลยา', roles: ['approver', 'catalog'] },
  { key: 'unit_weight.manage', group: 'สินค้า', label: 'กรอกน้ำหนัก/ขนาดของหน่วย (สุทธิ/รวมกล่อง)', roles: ['approver', 'catalog', 'warehouse'] },
  { key: 'shelf.manage', group: 'สินค้า', label: 'เพิ่ม/แก้จุดวางขายหน้าร้าน และย้ายสินค้าเข้าจุดวาง', roles: ['approver', 'catalog'] },
  { key: 'barcode.manage', group: 'สินค้า', label: 'เพิ่ม/ปิดบาร์โค้ด พิมพ์ป้าย', roles: ['*'] },
  { key: 'price.manage', group: 'ราคา', label: 'ตั้งราคาขายตามระดับ', roles: ['approver', 'pricing'] },
  { key: 'customer_price.manage', group: 'ราคา', label: 'ตั้ง/reset ราคาพิเศษลูกค้า', roles: ['owner'] },
  { key: 'price_alert.ack', group: 'ราคา', label: 'รับทราบแจ้งเตือนราคา (ต่ำกว่าทุน)', roles: ['owner', 'approver'] },
  { key: 'customer.manage', group: 'ลูกค้า', label: 'เพิ่ม/แก้ลูกค้า ที่อยู่ พิกัด กลุ่ม', roles: ['approver', 'customer_admin'] },
  { key: 'customer.approve', group: 'ลูกค้า', label: 'อนุมัติลูกค้าสมัครใหม่ / คำขอแก้ข้อมูลจาก ecommerce (แท็บรออนุมัติ)', roles: ['owner', 'approver', 'customer_admin'] },
  { key: 'customer_location.manage', group: 'ลูกค้า', label: 'ปักหมุดตำแหน่งลูกค้า', roles: ['approver', 'customer_admin', 'transport'] },
  { key: 'customer_credit.manage', group: 'ลูกค้า', label: 'แก้เครดิตลูกค้า', roles: ['owner', 'approver'] },
  { key: 'supplier.manage', group: 'ผู้ขาย', label: 'เพิ่ม/แก้ผู้ขาย สินค้าของผู้ขาย', roles: ['approver', 'buyer'] },
  { key: 'supplier_bank.request', group: 'ผู้ขาย', label: 'ขอเพิ่ม/เปลี่ยนบัญชีธนาคารผู้ขาย', roles: ['approver', 'buyer', 'finance'] },
  { key: 'supplier_bank.approve', group: 'ผู้ขาย', label: 'อนุมัติบัญชีธนาคารผู้ขาย', roles: ['owner', 'approver'] },
  { key: 'feed.manage', group: 'สินค้า', label: 'ตั้งช่องส่งข้อมูลสินค้าให้ MemberSoft/ecommerce (รูปแบบไฟล์)', roles: ['approver', 'catalog'] },
  { key: 'audit.view', group: 'ประวัติ', label: 'ดูประวัติการทำงาน (ใครทำอะไร เมื่อไร)', roles: ['*'] },
];
