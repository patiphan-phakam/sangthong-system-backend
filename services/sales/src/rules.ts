// กฎของการขายหน้าร้านที่ไม่แตะฐานข้อมูล — มี unit test (rules.spec.ts)

export const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

// ---------- เวลาไทย ----------
export interface DateParts { y: number; m: number; d: number }

export function bangkokParts(at: Date): DateParts {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const [y, m, d] = f.split('-').map(Number);
  return { y, m, d };
}

// ---------- เลขที่เอกสาร ----------
// token: {BRANCH} {TERMINAL} {YYYY} {YY} (ค.ศ.) {BBBB} {BB} (พ.ศ.) {MM} {DD} {SEQ} {SEQ:n} (n = จำนวนหลัก 1–9)
export const DOC_TOKENS = ['BRANCH', 'TERMINAL', 'YYYY', 'YY', 'BBBB', 'BB', 'MM', 'DD', 'SEQ'];
const TOKEN = /\{([A-Z]+)(?::(\d))?\}/g;
const YEAR_TOKENS = ['YYYY', 'YY', 'BBBB', 'BB'];

export function patternTokens(pattern: string): string[] {
  return Array.from(pattern.matchAll(TOKEN)).map((m) => m[1]);
}

// รูปแบบต้องทำให้เลขไม่ชนกันเอง: รีเซ็ตรายเดือนต้องมีปี+เดือน, แยกเครื่องต้องมี {TERMINAL} ฯลฯ
export function checkPattern(pattern: string, scope: 'branch' | 'terminal', reset: 'never' | 'year' | 'month' | 'day'): string[] {
  const errors: string[] = [];
  if (typeof pattern !== 'string' || !pattern.trim()) return ['ต้องกรอกรูปแบบ'];
  if (pattern.length > 80) errors.push('รูปแบบยาวเกิน 80 ตัวอักษร');
  const leftover = pattern.replace(TOKEN, '');
  if (/[{}]/.test(leftover)) errors.push('มีวงเล็บปีกกาที่ไม่ใช่ token — ใช้ได้: ' + DOC_TOKENS.map((t) => `{${t}}`).join(' '));
  if (/[^A-Za-z0-9\-_/.#]/.test(leftover)) errors.push('ข้อความคงที่ใช้ได้เฉพาะ A-Z a-z 0-9 - _ / . #');
  const toks = patternTokens(pattern);
  const unknown = toks.filter((t) => !DOC_TOKENS.includes(t));
  if (unknown.length) errors.push(`ไม่รู้จัก token: ${unknown.map((t) => `{${t}}`).join(' ')}`);
  const seqs = toks.filter((t) => t === 'SEQ').length;
  if (seqs !== 1) errors.push('ต้องมี {SEQ} หรือ {SEQ:n} 1 ตัวพอดี');
  const hasYear = toks.some((t) => YEAR_TOKENS.includes(t));
  if (reset === 'year' && !hasYear) errors.push('รีเซ็ตรายปี ต้องมีปีในรูปแบบ ({YYYY} {YY} {BBBB} หรือ {BB}) — ไม่งั้นเลขปีใหม่ชนปีเก่า');
  if (reset === 'month' && !(hasYear && toks.includes('MM'))) errors.push('รีเซ็ตรายเดือน ต้องมีปีและ {MM} ในรูปแบบ');
  if (reset === 'day' && !(hasYear && toks.includes('MM') && toks.includes('DD'))) errors.push('รีเซ็ตรายวัน ต้องมีปี {MM} และ {DD} ในรูปแบบ');
  if (scope === 'terminal' && !toks.includes('TERMINAL')) errors.push('เลขรันแยกต่อเครื่อง ต้องมี {TERMINAL} ในรูปแบบ — ไม่งั้นเลขของสองเครื่องชนกัน');
  return errors;
}

export function periodKey(reset: 'never' | 'year' | 'month' | 'day', p: DateParts): string {
  const mm = String(p.m).padStart(2, '0');
  const dd = String(p.d).padStart(2, '0');
  if (reset === 'year') return `${p.y}`;
  if (reset === 'month') return `${p.y}-${mm}`;
  if (reset === 'day') return `${p.y}-${mm}-${dd}`;
  return '';
}

export function formatDocNo(pattern: string, v: { seq: number; parts: DateParts; branch: string; terminal: string }): string {
  const { y, m, d } = v.parts;
  const be = y + 543;
  return pattern.replace(TOKEN, (_all, t: string, w?: string) => {
    switch (t) {
      case 'BRANCH': return v.branch;
      case 'TERMINAL': return v.terminal;
      case 'YYYY': return String(y);
      case 'YY': return String(y).slice(-2);
      case 'BBBB': return String(be);
      case 'BB': return String(be).slice(-2);
      case 'MM': return String(m).padStart(2, '0');
      case 'DD': return String(d).padStart(2, '0');
      case 'SEQ': return String(v.seq).padStart(w ? Number(w) : 1, '0');
      default: return '';
    }
  });
}

// ---------- ยอดบิล / VAT ----------
export type VatMode = 'inclusive' | 'exclusive' | 'none';

export interface TotalLine {
  qty: number;
  unitPrice: number;
  discountPerUnit: number;
  vatRate: number; // 0 = ยกเว้น VAT
}

export interface Totals {
  lines: { lineTotal: number }[];
  itemsTotal: number; // รวมรายการหลังลดรายแถว
  billDiscount: number;
  beforeVat: number; // มูลค่าสินค้าที่มี VAT ก่อนภาษี
  vatAmount: number;
  exemptAmount: number; // มูลค่าสินค้ายกเว้น VAT
  total: number;
}

// VAT ใน: ราคาที่ขายรวม VAT แล้ว (ถอด VAT ออก) · VAT นอก: บวก VAT ท้ายบิล · ไม่มี VAT: ไม่คิด
// ส่วนลดท้ายบิลกระจายตามสัดส่วนยอดของแต่ละอัตราภาษี
export function computeTotals(lines: TotalLine[], vatMode: VatMode, billDiscount: number): Totals {
  const out = lines.map((l) => ({ lineTotal: r2(l.qty * (l.unitPrice - l.discountPerUnit)) }));
  const itemsTotal = r2(out.reduce((s, l) => s + l.lineTotal, 0));
  const disc = r2(Math.min(Math.max(billDiscount || 0, 0), itemsTotal));
  const byRate = new Map<number, number>();
  lines.forEach((l, i) => byRate.set(vatMode === 'none' ? 0 : l.vatRate, (byRate.get(vatMode === 'none' ? 0 : l.vatRate) || 0) + out[i].lineTotal));
  // กระจายส่วนลด — เศษสตางค์ไปที่กลุ่มสุดท้าย
  const rates = Array.from(byRate.keys()).sort((a, b) => a - b);
  let left = disc;
  const net = new Map<number, number>();
  rates.forEach((rate, i) => {
    const gross = byRate.get(rate)!;
    const share = i === rates.length - 1 ? left : itemsTotal > 0 ? r2((disc * gross) / itemsTotal) : 0;
    left = r2(left - share);
    net.set(rate, r2(gross - share));
  });
  let vat = 0;
  let vatableBase = 0;
  let exempt = 0;
  for (const [rate, amt] of net) {
    if (rate <= 0) {
      exempt = r2(exempt + amt);
      continue;
    }
    if (vatMode === 'inclusive') {
      const v = r2((amt * rate) / (100 + rate));
      vat = r2(vat + v);
      vatableBase = r2(vatableBase + amt - v);
    } else {
      vat = r2(vat + r2((amt * rate) / 100));
      vatableBase = r2(vatableBase + amt);
    }
  }
  const total = r2(vatableBase + vat + exempt);
  return { lines: out, itemsTotal, billDiscount: disc, beforeVat: vatableBase, vatAmount: vat, exemptAmount: exempt, total };
}

// ---------- รับชำระ ----------
export interface PayIn { kind: string; amount: number }

// รวมทุกช่องทางต้อง >= ยอดบิล; จ่ายเกินได้เฉพาะเงินสด (เงินทอน) — คืนยอดที่ตัดบิลของแต่ละช่องทาง
export function settle(total: number, pays: PayIn[]): { error?: string; received: number; change: number; applied: number[] } {
  const amounts = pays.map((p) => r2(Number(p.amount)));
  if (!pays.length) return { error: 'ต้องเลือกช่องทางชำระอย่างน้อย 1 ช่องทาง', received: 0, change: 0, applied: [] };
  if (amounts.some((a) => !(a > 0))) return { error: 'ยอดแต่ละช่องทางต้องมากกว่า 0', received: 0, change: 0, applied: [] };
  const received = r2(amounts.reduce((s, a) => s + a, 0));
  if (received < total) return { error: `รับเงินไม่ครบ ขาดอีก ${r2(total - received).toFixed(2)} บาท`, received, change: 0, applied: [] };
  const change = r2(received - total);
  const cash = r2(pays.reduce((s, p, i) => s + (p.kind === 'cash' ? amounts[i] : 0), 0));
  if (change > cash) return { error: 'รับเกินยอดได้เฉพาะเงินสด (ทอนเงิน) — ยอดโอน/บัตร/QR ต้องไม่เกินยอดที่เหลือ', received, change, applied: [] };
  // หักเงินทอนออกจากเงินสด (ช่องทางสุดท้ายที่เป็นเงินสดก่อน)
  let left = change;
  const applied = [...amounts];
  for (let i = pays.length - 1; i >= 0 && left > 0; i--) {
    if (pays[i].kind !== 'cash') continue;
    const cut = Math.min(applied[i], left);
    applied[i] = r2(applied[i] - cut);
    left = r2(left - cut);
  }
  return { received, change, applied };
}

// ---------- ปุ่มลัด (ตั้งรายคน / ค่าเริ่มของร้าน) ----------
// เก็บเฉพาะ action ที่เปลี่ยนจากค่าในโค้ด: { "pay": ["F12"], "line.delete": [] } — [] = ไม่ใช้ปุ่ม
// รายชื่อ action อยู่ฝั่งหน้าเว็บ (app/lib/pif/pos-keys.ts) ที่นี่ตรวจแค่รูปแบบ
const ACTION_ID = /^[a-z][A-Za-z0-9._:-]{0,59}$/;
const CHORD = /^(?:(?:Ctrl|Alt|Shift|Meta)\+){0,4}[A-Za-z0-9]{1,20}$/;
export function checkKeymap(v: unknown): { error?: string; keys?: Record<string, string[]> } {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return { error: 'ปุ่มลัดต้องเป็น object { action: [ปุ่ม] }' };
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > 150) return { error: 'ปุ่มลัดมากเกินไป' };
  const keys: Record<string, string[]> = {};
  for (const [id, list] of entries) {
    if (!ACTION_ID.test(id)) return { error: `ชื่อคำสั่งไม่ถูกต้อง: ${id}` };
    if (!Array.isArray(list) || list.length > 3) return { error: `${id}: ใส่ได้ไม่เกิน 3 ปุ่ม` };
    for (const c of list) if (typeof c !== 'string' || c.length > 40 || !CHORD.test(c)) return { error: `${id}: ปุ่ม "${String(c)}" ไม่ถูกต้อง` };
    keys[id] = Array.from(new Set(list as string[]));
  }
  return { keys };
}
