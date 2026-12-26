// ค่าตั้งหน้าร้าน: ค่าในโค้ด (default) ← สาขา ← เครื่อง (ตัวหลังทับตัวหน้า)
import { BadRequestException } from '@nestjs/common';
import { Tx } from './common/prisma.service';
import { promptPayId } from './rules';

export interface SettingDef { label: string; type: 'enum' | 'bool' | 'text' | 'list'; options?: { value: string; label: string }[]; default: unknown }

export const SETTING_DEFS: Record<string, SettingDef> = {
  vat_mode: { label: 'VAT เริ่มต้นของบิล', type: 'enum', default: 'inclusive', options: [{ value: 'inclusive', label: 'VAT ใน (ราคารวม VAT)' }, { value: 'exclusive', label: 'VAT นอก (บวกท้ายบิล)' }, { value: 'none', label: 'ไม่มี VAT' }] },
  receipt_print: { label: 'พิมพ์ใบเสร็จหลังชำระ', type: 'enum', default: 'ask', options: [{ value: 'auto', label: 'พิมพ์อัตโนมัติ' }, { value: 'ask', label: 'ถามทุกครั้ง' }, { value: 'off', label: 'ไม่พิมพ์' }] },
  shift_mode: { label: 'รูปแบบกะ', type: 'enum', default: 'per_user', options: [{ value: 'per_user', label: 'เปิด-ปิดตามคน (ไม่ผูกเวลา)' }, { value: 'template', label: 'ตามช่วงเวลาที่ตั้งไว้ (เช้า/บ่าย/ดึก)' }] },
  require_shift: { label: 'ต้องเปิดกะก่อนขาย', type: 'bool', default: true },
  shift_cash_count: { label: 'นับเงินตอนปิดกะ', type: 'bool', default: true },
  lot_pick_mode: { label: 'ตัดสต๊อกล็อตไหนก่อน', type: 'enum', default: 'fefo', options: [{ value: 'fefo', label: 'หมดอายุก่อน ออกก่อน (FEFO)' }, { value: 'fifo', label: 'รับก่อน ออกก่อน (FIFO)' }] },
  sales_channel: { label: 'ช่องทางขาย (รหัสใน master-data)', type: 'text', default: 'POS' },
  cash_rounding: { label: 'ปัดเศษเงินสด (เฉพาะบิลที่จ่ายเงินสดล้วน)', type: 'enum', default: 'none', options: [{ value: 'none', label: 'ไม่ปัด' }, { value: 'down_0.25', label: 'ปัดลงเป็น 25 สตางค์' }, { value: 'down_0.50', label: 'ปัดลงเป็น 50 สตางค์' }, { value: 'down_1', label: 'ปัดลงเป็นบาท' }, { value: 'nearest_0.25', label: 'ปัดใกล้สุด 25 สตางค์' }, { value: 'nearest_0.50', label: 'ปัดใกล้สุด 50 สตางค์' }, { value: 'nearest_1', label: 'ปัดใกล้สุดเป็นบาท' }] },
  label_auto: { label: 'พิมพ์ฉลากยาอัตโนมัติหลังชำระ (เฉพาะรายการที่เป็นยา)', type: 'bool', default: false },
  customer_display: { label: 'ใช้จอลูกค้า (หน้าต่างที่ 2)', type: 'bool', default: false },
  promo_channel: { label: 'ช่องทางของโปรของแถม (ตามที่ตั้งในโปร — ว่าง = ไม่ใช้โปรอัตโนมัติ)', type: 'text', default: 'หน้าร้าน' },
  default_price_level: { label: 'ระดับราคาเริ่มต้น (ว่าง = ตามช่องทาง)', type: 'text', default: '' },
  delivery_methods: { label: 'ตัวเลือกการจัดส่ง (หน้าขาย — เพิ่ม/ลด/เรียงได้ · ตัวแรก = ค่าเริ่ม)', type: 'list', default: ['ซื้อหน้าร้าน', 'ขนส่งของร้าน', 'ขนส่งเอกชน', 'มารับเอง', 'ส่งรอบเมือง'] },
  promptpay_id: { label: 'พร้อมเพย์ของร้าน (เบอร์มือถือ / เลข 13 หลัก / e-Wallet — ว่าง = ไม่แสดง QR)', type: 'text', default: '' },
};

export function checkSetting(key: string, value: unknown): unknown {
  const d = SETTING_DEFS[key];
  if (!d) throw new BadRequestException(`ไม่รู้จักค่าตั้ง ${key}`);
  if (d.type === 'bool' && typeof value !== 'boolean') throw new BadRequestException(`${d.label}: ต้องเป็น true/false`);
  if (d.type === 'enum' && !d.options!.some((o) => o.value === value)) throw new BadRequestException(`${d.label}: ค่าที่ใช้ได้ ${d.options!.map((o) => o.value).join(' / ')}`);
  if (d.type === 'text' && (typeof value !== 'string' || value.length > 60)) throw new BadRequestException(`${d.label}: ต้องเป็นข้อความไม่เกิน 60 ตัว`);
  if (d.type === 'list') {
    if (!Array.isArray(value)) throw new BadRequestException(`${d.label}: ต้องเป็นรายการ`);
    const items = [...new Set(value.map((x) => String(x ?? '').trim()).filter(Boolean))];
    if (!items.length || items.length > 20 || items.some((x) => x.length > 40)) throw new BadRequestException(`${d.label}: 1–20 รายการ แต่ละรายการไม่เกิน 40 ตัว`);
    return items;
  }
  if (key === 'promptpay_id') {
    const p = promptPayId(value);
    if (p.error) throw new BadRequestException(`พร้อมเพย์: ${p.error}`);
    return p.value;
  }
  return value;
}

export async function effectiveSettings(db: Tx, branchId: string, terminalId?: string | null): Promise<Record<string, any>> {
  const rows = await (db as any).posSetting.findMany({ where: { OR: [{ scopeType: 'branch', scopeId: branchId }, ...(terminalId ? [{ scopeType: 'terminal', scopeId: terminalId }] : [])] } });
  const out: Record<string, any> = {};
  for (const [k, d] of Object.entries(SETTING_DEFS)) out[k] = d.default;
  for (const r of rows.filter((x: any) => x.scopeType === 'branch')) out[r.key] = r.value;
  for (const r of rows.filter((x: any) => x.scopeType === 'terminal')) out[r.key] = r.value;
  return out;
}
