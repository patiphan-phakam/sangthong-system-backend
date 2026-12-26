// อ่านตาราง FoxPro (.DBF) ของ MemberSoft — สำเนาจาก master-data/src/tools/dbf.ts (service ไม่ import ข้ามกัน) — อ่านอย่างเดียว ไม่ใช้ไลบรารีภายนอก
// ภาษาไทยใน MemberSoft = TIS-620/cp874 · ช่องเมโม (M/G/W) ไม่อ่าน (ข้อมูลอยู่ไฟล์ .FPT แยก — การนำเข้าไม่ใช้)
// แถวที่ FoxPro ทำเครื่องหมายลบ ('*') ข้ามเสมอ
import { closeSync, openSync, readSync, statSync } from 'fs';

export interface DbfField { name: string; type: string; len: number; dec: number; off: number }
export interface DbfHeader { records: number; headerLen: number; recordLen: number; updated: string; fields: DbfField[] }
export type DbfRow = Record<string, string | number | boolean | null>;

// cp874: 0x20–0x7E = ASCII, 0xA1–0xFB = U+0E01–U+0E5B, 0x80 = €, 0xA0 = nbsp, ที่เหลือไม่มีตัวอักษร → แทนด้วยช่องว่าง
export function decodeTis620(buf: Buffer, start = 0, end = buf.length): string {
  let s = '';
  for (let i = start; i < end; i++) {
    const b = buf[i];
    if (b < 0x20 || b === 0x7f) s += b === 0 ? '\0' : ' '; // อักขระควบคุมที่หลุดมาในข้อความ → ช่องว่าง (\0 ถูกตัดทีหลัง)
    else if (b < 0x80) s += String.fromCharCode(b);
    else if (b >= 0xa1 && b <= 0xfb) s += String.fromCharCode(0x0e01 + b - 0xa1);
    else if (b === 0x80) s += '€';
    else s += ' ';
  }
  return s;
}

export function parseHeader(buf: Buffer): DbfHeader {
  if (buf.length < 32) throw new Error('ไฟล์สั้นเกินกว่าจะเป็น DBF');
  const records = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recordLen = buf.readUInt16LE(10);
  const yy = buf[1]; // ปีแก้ล่าสุด: FoxPro เก็บ 2 หลัก (26 = 2026) บางโปรแกรมเก็บนับจาก 1900 (126)
  const updated = `${yy >= 100 ? 1900 + yy : yy < 80 ? 2000 + yy : 1900 + yy}-${String(buf[2]).padStart(2, '0')}-${String(buf[3]).padStart(2, '0')}`;
  const fields: DbfField[] = [];
  let off = 1; // ไบต์แรกของแถว = เครื่องหมายลบ
  for (let p = 32; p + 32 <= headerLen && buf[p] !== 0x0d; p += 32) {
    const raw = buf.subarray(p, p + 11);
    const nul = raw.indexOf(0);
    const name = raw.subarray(0, nul < 0 ? 11 : nul).toString('latin1').toUpperCase();
    const type = String.fromCharCode(buf[p + 11]);
    const len = buf[p + 16];
    const dec = buf[p + 17];
    fields.push({ name, type, len, dec, off });
    off += len;
  }
  if (!fields.length || off > recordLen) throw new Error('โครงสร้างหัวไฟล์ DBF ไม่ถูกต้อง');
  return { records, headerLen, recordLen, updated, fields };
}

// ค่าของช่อง → ข้อความ (ตัดช่องว่างท้าย) / ตัวเลข / 'YYYY-MM-DD' / boolean / null (ว่าง)
export function fieldValue(f: DbfField, rec: Buffer): string | number | boolean | null {
  const a = f.off;
  const b = f.off + f.len;
  switch (f.type) {
    case 'C':
    case 'V': {
      const s = decodeTis620(rec, a, b).replace(/\0/g, '').trimEnd();
      return s === '' ? null : s;
    }
    case 'N':
    case 'F': {
      const s = rec.toString('latin1', a, b).replace(/\0/g, '').trim();
      if (!s || /^\*+$/.test(s)) return null;
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    }
    case 'D': {
      const s = rec.toString('latin1', a, b).replace(/\0/g, '').trim();
      return /^\d{8}$/.test(s) && s !== '00000000' ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
    }
    case 'L': {
      const c = String.fromCharCode(rec[a]).toUpperCase();
      return c === 'T' || c === 'Y' ? true : c === 'F' || c === 'N' ? false : null;
    }
    case 'I':
      return f.len === 4 ? rec.readInt32LE(a) : null;
    case 'B':
      return f.len === 8 ? rec.readDoubleLE(a) : null;
    case 'Y':
      return f.len === 8 ? Number(rec.readBigInt64LE(a)) / 10000 : null;
    default:
      return null; // M/G/W (เมโม), T (วันเวลา), 0 (_NullFlags) — ไม่ใช้
  }
}

// อ่านทีละก้อน (ไฟล์ใหญ่หลายร้อย MB ไม่ต้องโหลดทั้งไฟล์) · fields = เลือกเฉพาะช่องที่ต้องใช้ (ชื่อตัวใหญ่)
export function* readDbf(path: string, fields?: string[]): Generator<DbfRow> {
  const fd = openSync(path, 'r');
  try {
    const head = Buffer.alloc(Math.min(65536, statSync(path).size));
    readSync(fd, head, 0, head.length, 0);
    const h = parseHeader(head);
    const want = fields ? new Set(fields.map((x) => x.toUpperCase())) : null;
    const use = h.fields.filter((f) => !want || want.has(f.name));
    if (want) for (const w of want) if (!h.fields.some((f) => f.name === w)) throw new Error(`${path}: ไม่มีช่อง ${w}`);
    const per = Math.max(1, Math.floor((1 << 20) / h.recordLen));
    const buf = Buffer.alloc(per * h.recordLen);
    for (let i = 0; i < h.records; i += per) {
      const n = Math.min(per, h.records - i);
      const got = readSync(fd, buf, 0, n * h.recordLen, h.headerLen + i * h.recordLen);
      const full = Math.floor(got / h.recordLen);
      for (let k = 0; k < full; k++) {
        const rec = buf.subarray(k * h.recordLen, (k + 1) * h.recordLen);
        if (rec[0] === 0x2a) continue; // '*' = ลบแล้ว
        const row: DbfRow = {};
        for (const f of use) row[f.name] = fieldValue(f, rec);
        yield row;
      }
      if (full < n) break; // ไฟล์สั้นกว่าที่หัวไฟล์บอก (ถูกตัด) — หยุดที่แถวสุดท้ายที่ครบ
    }
  } finally {
    closeSync(fd);
  }
}

export function dbfHeader(path: string): DbfHeader {
  const fd = openSync(path, 'r');
  try {
    const head = Buffer.alloc(Math.min(65536, statSync(path).size));
    readSync(fd, head, 0, head.length, 0);
    return parseHeader(head);
  } finally {
    closeSync(fd);
  }
}
