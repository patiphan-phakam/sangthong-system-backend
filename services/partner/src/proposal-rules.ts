// กฎข้อมูลของ "เสนอสินค้าใหม่" และ "เอกสาร/สัญญา" (ไม่แตะ DB — มี unit test)
import { BadRequestException } from '@nestjs/common';

const bad = (m: string) => new BadRequestException(m);
const s = (v: unknown, max: number): string | null => {
  if (v === undefined || v === null) return null;
  const t = String(v).trim();
  if (!t) return null;
  if (t.length > max) throw bad(`ข้อความยาวเกิน ${max} ตัวอักษร`);
  return t;
};
const req = (v: unknown, label: string, max: number): string => {
  const t = s(v, max);
  if (!t) throw bad(`ใส่${label}`);
  return t;
};
const money = (v: unknown, label: string): number | null => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw bad(`${label} ต้องเป็นตัวเลข 0 ขึ้นไป`);
  return Math.round(n * 100) / 100;
};

export const DRUG_CLASSES = ['household', 'dangerous', 'special_control', 'psychotropic', 'narcotic', 'not_drug'] as const;

export interface ProposalUnit {
  name: string; // เช่น เม็ด แผง กล่อง ลัง
  qty: number | null; // หน่วยนี้ = กี่หน่วยก่อนหน้า (หน่วยแรก = null)
  barcode: string | null;
  cost: number | null; // ราคาทุนที่ร้านซื้อ ต่อหน่วยนี้
  price: number | null; // ราคาขายแนะนำ ต่อหน่วยนี้
}
export interface ProposalData {
  nameTh: string;
  nameEn: string | null;
  genericName: string | null;
  tradeName: string | null;
  category: string | null;
  manufacturer: string | null;
  description: string | null;
  units: ProposalUnit[];
  drug: { registrationNo: string | null; strength: string | null; dosageForm: string | null; drugClass: string | null; indication: string | null; storage: string | null } | null;
  deals: { title: string; detail: string }[];
  extraDiscount: string | null;
  note: string | null;
}

// หน่วยเรียงจากเล็กไปใหญ่ · หน่วยถัดไปต้องบอกว่าเท่ากับกี่หน่วยก่อนหน้า · บาร์โค้ดซ้ำกันไม่ได้
export function cleanProposal(b: any): ProposalData {
  if (!b || typeof b !== 'object') throw bad('ข้อมูลสินค้าไม่ถูกต้อง');
  const units: any[] = Array.isArray(b.units) ? b.units : [];
  if (units.length < 1 || units.length > 6) throw bad('ต้องมีหน่วย 1–6 หน่วย (เรียงจากเล็กไปใหญ่)');
  const seen = new Set<string>();
  const outUnits: ProposalUnit[] = units.map((u, i) => {
    const name = req(u?.name, `ชื่อหน่วยที่ ${i + 1}`, 40);
    let qty: number | null = null;
    if (i > 0) {
      qty = Number(u?.qty);
      if (!Number.isInteger(qty) || qty < 2 || qty > 100000) throw bad(`หน่วย "${name}" ต้องบอกว่าเท่ากับกี่ ${units[i - 1]?.name || 'หน่วยก่อนหน้า'} (จำนวนเต็ม 2 ขึ้นไป)`);
    }
    const barcode = s(u?.barcode, 40);
    if (barcode) {
      if (!/^[0-9A-Za-z-]{4,40}$/.test(barcode)) throw bad(`บาร์โค้ดของหน่วย "${name}" ใช้ได้แค่ตัวเลข/อักษรอังกฤษ`);
      if (seen.has(barcode)) throw bad(`บาร์โค้ด ${barcode} ซ้ำกัน`);
      seen.add(barcode);
    }
    return { name, qty, barcode, cost: money(u?.cost, `ราคาทุนของหน่วย "${name}"`), price: money(u?.price, `ราคาขายแนะนำของหน่วย "${name}"`) };
  });
  const names = outUnits.map((u) => u.name);
  if (new Set(names).size !== names.length) throw bad('ชื่อหน่วยซ้ำกัน');
  const deals: any[] = Array.isArray(b.deals) ? b.deals : [];
  if (deals.length > 10) throw bad('ดีลเปิดตัวได้ไม่เกิน 10 หัวข้อ');
  const d = b.drug && typeof b.drug === 'object' ? b.drug : null;
  const drugClass = d ? s(d.drugClass, 20) : null;
  if (drugClass && !(DRUG_CLASSES as readonly string[]).includes(drugClass)) throw bad('ประเภทยาไม่ถูกต้อง');
  const drug = d
    ? { registrationNo: s(d.registrationNo, 40), strength: s(d.strength, 120), dosageForm: s(d.dosageForm, 80), drugClass, indication: s(d.indication, 1000), storage: s(d.storage, 300) }
    : null;
  return {
    nameTh: req(b.nameTh, 'ชื่อสินค้า (ไทย)', 250),
    nameEn: s(b.nameEn, 250),
    genericName: s(b.genericName, 250),
    tradeName: s(b.tradeName, 250),
    category: s(b.category, 120),
    manufacturer: s(b.manufacturer, 200),
    description: s(b.description, 3000),
    units: outUnits,
    drug: drug && Object.values(drug).some(Boolean) ? drug : null,
    deals: deals.map((x, i) => ({ title: req(x?.title, `หัวข้อดีลที่ ${i + 1}`, 120), detail: req(x?.detail, `รายละเอียดดีล "${x?.title || i + 1}"`, 1500) })),
    extraDiscount: s(b.extraDiscount, 1000),
    note: s(b.note, 1000),
  };
}

export const DOC_KINDS: Record<string, string> = {
  volume_contract: 'สัญญารับยอด',
  distributor_contract: 'สัญญาตัวแทนจำหน่าย',
  license: 'ใบอนุญาต / ใบรับรอง',
  quotation: 'ใบเสนอราคา',
  price_list: 'รายการราคา',
  other: 'อื่น ๆ',
};

const ymd = (v: unknown, label: string): Date | null => {
  if (v === undefined || v === null || v === '') return null;
  const t = String(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(Date.parse(t))) throw bad(`${label} ไม่ถูกต้อง`);
  return new Date(`${t}T00:00:00Z`);
};

export function cleanDocument(b: any) {
  const kind = String(b?.kind || '');
  if (!DOC_KINDS[kind]) throw bad('เลือกชนิดเอกสาร');
  const startDate = ymd(b.startDate, 'วันเริ่ม');
  const endDate = ymd(b.endDate, 'วันสิ้นสุด');
  if (startDate && endDate && endDate < startDate) throw bad('วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
  return { kind, title: req(b.title, 'ชื่อเอกสาร', 200), docNo: s(b.docNo, 80), startDate, endDate, note: s(b.note, 1000) };
}

// ชนิดไฟล์จากเนื้อไฟล์ (ไม่เชื่อนามสกุล/ชนิดที่เบราว์เซอร์ส่งมา)
export function sniff(buf: Buffer): string | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}
export const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
export function safeName(n: unknown, mime: string): string {
  const base = String(n || 'file').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 150).trim() || 'file';
  return /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}.${EXT[mime]}`;
}
