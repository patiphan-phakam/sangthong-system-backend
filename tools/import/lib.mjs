// ตัวช่วยร่วมของสคริปต์นำเข้าข้อมูล MemberSoft (CSV) — อ่านไฟล์ + จับคู่หัวคอลัมน์ไทย/อังกฤษ + รายงานผลแบบ dry-run
import { readFileSync } from 'fs';
import { createHmac } from 'crypto';

// CSV UTF-8 (มี BOM ได้) คั่นด้วย , หรือ tab หรือ ; (ตรวจจากบรรทัดแรก) รองรับ "…" ที่มี , และขึ้นบรรทัดใหม่ในช่อง
export function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = [',', '\t', ';'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (s) => String(s).toLowerCase().replace(/[\s_\-()（）/]+/g, '');

// columns: { key: { names: ['รหัสบริษัท','supplier_code'], required: true } } → [{ _line, key: value }]
export function readTable(file, columns) {
  const rows = parseCsv(readFileSync(file, 'utf8'));
  if (!rows.length) throw new Error(`${file} ว่าง`);
  const head = rows[0].map(norm);
  const index = {};
  const errors = [];
  for (const [key, def] of Object.entries(columns)) {
    const i = head.findIndex((h) => def.names.some((n) => norm(n) === h));
    if (i < 0 && def.required) errors.push(`ไม่พบคอลัมน์ "${def.names[0]}" (ยอมรับ: ${def.names.join(' / ')})`);
    index[key] = i;
  }
  if (errors.length) throw new Error(errors.join('\n') + `\nหัวคอลัมน์ในไฟล์: ${rows[0].join(' | ')}`);
  return rows.slice(1).map((r, n) => {
    const o = { _line: n + 2 };
    for (const key of Object.keys(columns)) o[key] = index[key] >= 0 ? String(r[index[key]] ?? '').trim() : '';
    return o;
  });
}

export const yes = (s) => /^(y|yes|true|1|มี|vat|ใช่)$/i.test(String(s).trim());
export function num(s, label, errs, line, { min = 0, required = true } = {}) {
  if (s === '' || s == null) { if (required) errs.push(`บรรทัด ${line}: ไม่มี ${label}`); return null; }
  const v = Number(String(s).replace(/,/g, ''));
  if (!Number.isFinite(v) || v < min) { errs.push(`บรรทัด ${line}: ${label} "${s}" ไม่ถูกต้อง`); return null; }
  return v;
}
// วันที่: YYYY-MM-DD หรือ DD/MM/YYYY (ปี พ.ศ. > 2400 แปลงเป็น ค.ศ.) → 'YYYY-MM-DD'
export function day(s, label, errs, line, required = true) {
  if (!s) { if (required) errs.push(`บรรทัด ${line}: ไม่มี ${label}`); return null; }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s), y, mo, d;
  if (m) [, y, mo, d] = m; else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) [, d, mo, y] = m;
  else { errs.push(`บรรทัด ${line}: ${label} "${s}" ต้องเป็น YYYY-MM-DD หรือ DD/MM/YYYY`); return null; }
  y = Number(y); if (y > 2400) y -= 543;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (Number.isNaN(Date.parse(iso))) { errs.push(`บรรทัด ${line}: ${label} "${s}" ไม่ใช่วันที่จริง`); return null; }
  return iso;
}

// หน่วยของสินค้าจาก core (ตัวคูณหน่วยย่อย) — ใช้เมื่อไฟล์ไม่ระบุตัวคูณ ต้องมี CORE_JWT_SECRET (ค่าเดียวกับ AUTH_SECRET_KEY ของ core)
export function coreUnits({ coreUrl, secret }) {
  const cache = new Map();
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = () => {
    const h = b64({ alg: 'HS256', typ: 'JWT' }), p = b64({ userId: 'import', username: 'import', exp: Math.floor(Date.now() / 1000) + 3600 });
    return `${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
  };
  return async (proId, unitName) => {
    if (!cache.has(proId)) {
      const r = await fetch(`${coreUrl}/api/product-unit/products/${encodeURIComponent(proId)}`, { headers: { authorization: 'Bearer ' + token() } });
      if (!r.ok) throw new Error(`core ตอบ ${r.status} เมื่อขอหน่วยของ ${proId}`);
      cache.set(proId, (await r.json()).map((u) => ({ unitName: String(u.unitName).trim(), unitNum: Number(u.unitNum) || 1 })));
    }
    return cache.get(proId).find((u) => u.unitName === unitName)?.unitNum ?? null;
  };
}

export function finish(label, errs, summary, apply) {
  if (errs.length) {
    console.log(`\n✗ ${label}: พบ ${errs.length} ปัญหา — ยังไม่เขียนอะไรลงฐานข้อมูล แก้ไฟล์แล้วรันใหม่\n`);
    errs.slice(0, 60).forEach((e) => console.log('  - ' + e));
    if (errs.length > 60) console.log(`  … อีก ${errs.length - 60} รายการ`);
    process.exit(1);
  }
  console.log(`\n${apply ? '✓ นำเข้าแล้ว' : '— ทดลองรัน (dry-run) ไม่ได้เขียนอะไร; เพิ่ม --apply เพื่อนำเข้าจริง'}: ${label}`);
  for (const [k, v] of Object.entries(summary)) console.log(`  ${k}: ${v}`);
}
