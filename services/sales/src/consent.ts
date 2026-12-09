// ความยินยอมเก็บข้อมูลสุขภาพ (ประวัติแพ้ยา/โรคประจำตัว = ข้อมูลอ่อนไหว PDPA ม.26 ต้องได้รับความยินยอมโดยชัดแจ้ง)
// ข้อความเก็บใน app_setting key `pos.health_consent` {version, text} — แก้ข้อความ = ฉบับใหม่ (version + 1)
// ⚠️ ข้อความเริ่มต้นนี้ร่างโดยผู้พัฒนา — ให้ร้าน/ผู้ดูแลข้อมูลส่วนบุคคล (DPO) ทวนก่อนใช้จริง
export const CONSENT_KEY = 'pos.health_consent';

export const DEFAULT_CONSENT = {
  version: 1,
  text: [
    'ข้าพเจ้ายินยอมให้ร้านเก็บและใช้ข้อมูลประวัติการแพ้ยา โรคประจำตัว และหมายเหตุด้านสุขภาพของข้าพเจ้า',
    'เพื่อใช้ตรวจสอบความปลอดภัยในการจ่ายยาและให้คำแนะนำโดยเภสัชกรเท่านั้น',
    'ข้อมูลนี้เข้าถึงได้เฉพาะพนักงานที่ได้รับสิทธิ์ ทุกการเปิดดู/แก้ไขถูกบันทึกไว้ และจะไม่เปิดเผยแก่บุคคลภายนอกโดยไม่ได้รับความยินยอม เว้นแต่กฎหมายกำหนด',
    'ข้าพเจ้าสามารถขอดู แก้ไข หรือถอนความยินยอมได้ทุกเมื่อที่ร้าน — เมื่อถอนความยินยอม ร้านจะลบข้อมูลสุขภาพของข้าพเจ้า',
  ].join('\n'),
};

export const CONSENT_METHODS = ['verbal', 'signed'] as const;

export function checkConsentText(v: unknown): { error?: string; value?: string } {
  const s = String(v ?? '').trim();
  if (s.length < 20 || s.length > 5000) return { error: 'ข้อความขอความยินยอม 20–5,000 ตัวอักษร' };
  return { value: s };
}

// ข้อมูลความยินยอมที่ส่งมาตอนบันทึก: ต้องอ้างฉบับข้อความปัจจุบัน (กันยินยอมกับข้อความเก่าที่เปิดค้างไว้)
export function checkConsentInput(b: any, currentVersion: number): { error?: string; method?: string } {
  if (!b || typeof b !== 'object') return { error: 'ต้องระบุความยินยอม' };
  if (!CONSENT_METHODS.includes(b.method)) return { error: 'วิธีให้ความยินยอม: verbal (ยินยอมด้วยวาจา) หรือ signed (ลงนามในแบบฟอร์ม)' };
  if (Number(b.version) !== currentVersion) return { error: `ข้อความขอความยินยอมเปลี่ยนเป็นฉบับที่ ${currentVersion} แล้ว — เปิดใหม่แล้วอ่านให้ลูกค้าฟังอีกครั้ง` };
  return { method: b.method };
}

export function consentOf(row: any): { version: number; text: string; updatedAt?: Date; updatedBy?: string | null } {
  const v = row?.value;
  if (v && Number.isInteger(v.version) && typeof v.text === 'string') return { version: v.version, text: v.text, updatedAt: row.updatedAt, updatedBy: row.updatedBy };
  return { ...DEFAULT_CONSENT };
}
