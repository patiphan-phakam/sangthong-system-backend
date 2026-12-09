// ร้านยา: กฎยาควบคุมรายประเภทยาตามกฎหมาย + ตรวจแบบฉลาก (pure — มี unit test)
export type Need = 'off' | 'ask' | 'required';
export const CONTROL_FIELDS = ['buyerName', 'buyerIdNo', 'pharmacist', 'reason'] as const;
export type ControlField = (typeof CONTROL_FIELDS)[number];
export type ControlRule = Record<ControlField, Need>;
export const CONTROL_LABELS: Record<ControlField, string> = { buyerName: 'ชื่อผู้ซื้อ', buyerIdNo: 'เลขบัตรประชาชนผู้ซื้อ', pharmacist: 'เภสัชกรผู้จ่าย', reason: 'เหตุผล/อาการ' };

const rule = (buyerName: Need, buyerIdNo: Need, pharmacist: Need, reason: Need): ControlRule => ({ buyerName, buyerIdNo, pharmacist, reason });
// ค่าเริ่ม (ตกลง 2026-12-09): ยาอันตราย = ถาม (ว่างได้); ควบคุมพิเศษ/วัตถุออกฤทธิ์/ยาเสพติด = บังคับเภสัชกรผู้จ่าย
export const DEFAULT_CONTROL_RULES: Record<string, ControlRule> = {
  DANGEROUS: rule('ask', 'ask', 'ask', 'ask'),
  SPECIAL_CONTROLLED: rule('ask', 'ask', 'required', 'ask'),
  PSYCHOTROPIC: rule('ask', 'ask', 'required', 'ask'),
  NARCOTIC: rule('ask', 'ask', 'required', 'ask'),
};
const RANK: Record<Need, number> = { off: 0, ask: 1, required: 2 };

export function effectiveRules(stored: unknown): Record<string, ControlRule> {
  const out: Record<string, ControlRule> = JSON.parse(JSON.stringify(DEFAULT_CONTROL_RULES));
  if (stored && typeof stored === 'object') for (const [k, v] of Object.entries(stored as any)) out[k] = { ...rule('off', 'off', 'off', 'off'), ...(v as any) };
  return out;
}
export const ruleFor = (rules: Record<string, ControlRule>, legalClass: string | null | undefined): ControlRule | null => {
  const r = legalClass ? rules[legalClass] : null;
  return r && CONTROL_FIELDS.some((f) => r[f] !== 'off') ? r : null;
};
// รวมหลายรายการในบิล → ช่องละค่าที่เข้มที่สุด
export function mergeRules(rs: ControlRule[]): ControlRule | null {
  if (!rs.length) return null;
  const out = rule('off', 'off', 'off', 'off');
  for (const r of rs) for (const f of CONTROL_FIELDS) if (RANK[r[f]] > RANK[out[f]]) out[f] = r[f];
  return out;
}
export function checkRules(v: unknown): { error?: string; data?: Record<string, ControlRule> } {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { error: 'กฎยาควบคุมต้องเป็น { ประเภทยา: { ช่อง: off|ask|required } }' };
  const out: Record<string, ControlRule> = {};
  for (const [k, r] of Object.entries(v as any)) {
    if (!/^[A-Z][A-Z0-9_]{0,29}$/.test(k)) return { error: `รหัสประเภทยาไม่ถูกต้อง: ${k}` };
    if (!r || typeof r !== 'object') return { error: `${k}: ต้องเป็น object` };
    const x = rule('off', 'off', 'off', 'off');
    for (const f of CONTROL_FIELDS) {
      const n = (r as any)[f] ?? 'off';
      if (!(n in RANK)) return { error: `${k}.${f}: off / ask / required` };
      x[f] = n;
    }
    out[k] = x;
  }
  return { data: out };
}
// ค่าที่กรอกตอนขาย → ตรวจช่องบังคับ + เลขบัตร 13 หลัก (ถ้ากรอก)
export function checkControlInput(r: ControlRule, v: any): { error?: string; data?: Record<ControlField, string | null> } {
  const d = {} as Record<ControlField, string | null>;
  for (const f of CONTROL_FIELDS) {
    const s = String(v?.[f] ?? '').trim();
    if (r[f] === 'required' && !s) return { error: `ยาควบคุม: ต้องกรอก${CONTROL_LABELS[f]}` };
    d[f] = r[f] === 'off' || !s ? null : s.slice(0, f === 'reason' ? 300 : f === 'buyerName' ? 200 : 100);
  }
  if (d.buyerIdNo) {
    const id = d.buyerIdNo.replace(/\D/g, '');
    if (id.length !== 13) return { error: 'เลขบัตรประชาชนต้องมี 13 หลัก' };
    const sum = id.slice(0, 12).split('').reduce((s, c, i) => s + Number(c) * (13 - i), 0);
    if ((11 - (sum % 11)) % 10 !== Number(id[12])) return { error: 'เลขบัตรประชาชนไม่ถูกต้อง (หลักตรวจสอบ)' };
    d.buyerIdNo = id;
  }
  return { data: d };
}

// ---------- ฉลากยา ----------
export const LABEL_KEYS = ['shop', 'customer', 'name', 'strength', 'qty', 'usage', 'indication', 'caution', 'storage', 'lot', 'date', 'docNo'] as const;
export function checkTemplate(b: any, partial: boolean): { error?: string; data?: any } {
  const d: any = {};
  if (!partial || b.name !== undefined) { const s = String(b.name ?? '').trim(); if (!s || s.length > 100) return { error: 'ชื่อแบบฉลาก 1–100 ตัวอักษร' }; d.name = s; }
  for (const k of ['widthMm', 'heightMm'] as const)
    if (!partial || b[k] !== undefined) { const n = Number(b[k]); if (!(n >= 15 && n <= 300)) return { error: 'ขนาดฉลาก 15–300 มม.' }; d[k] = n; }
  if (!partial || b.fields !== undefined) {
    if (!Array.isArray(b.fields) || !b.fields.length) return { error: 'ต้องมีช่องที่แสดงอย่างน้อย 1 ช่อง' };
    const seen = new Set<string>();
    const out = [];
    for (const f of b.fields) {
      if (!LABEL_KEYS.includes(f?.key)) return { error: `ไม่รู้จักช่อง ${f?.key}` };
      if (seen.has(f.key)) return { error: `ช่อง ${f.key} ซ้ำ` };
      seen.add(f.key);
      const size = Number(f.size ?? 9);
      if (!(size >= 5 && size <= 30)) return { error: 'ขนาดตัวอักษร 5–30 pt' };
      out.push({ key: f.key, show: f.show !== false, size, bold: !!f.bold });
    }
    d.fields = out;
  }
  if (b.isDefault !== undefined) d.isDefault = !!b.isDefault;
  if (b.active !== undefined) d.active = !!b.active;
  return { data: d };
}
