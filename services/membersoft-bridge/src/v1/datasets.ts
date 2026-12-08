// กฎตรวจข้อมูลของ REST API v1 — ฟิลด์ที่รับของแต่ละชุดข้อมูล (ฟิลด์อื่นถูกปฏิเสธ กันสะกดผิดแล้วข้อมูลหายเงียบ ๆ)
export interface FieldError {
  index: number;
  field: string;
  message: string;
}

type Check = (v: unknown) => { value?: unknown; error?: string };
interface Field {
  check: Check;
  required?: boolean;
}

const text =
  (max: number, forbid?: RegExp): Check =>
  (v) => {
    if (typeof v !== 'string' || !v.trim()) return { error: 'must be a non-empty string' };
    const s = v.trim();
    if (s.length > max) return { error: `must be at most ${max} characters` };
    if (/[\u0000-\u001f]/.test(s)) return { error: 'must not contain control characters' };
    if (forbid && forbid.test(s)) return { error: 'must not contain ":" or ";"' };
    return { value: s };
  };
const num =
  (o: { min: number; exclusive?: boolean; max?: number; integer?: boolean }): Check =>
  (v) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return { error: 'must be a number' };
    if (o.integer && !Number.isInteger(v)) return { error: 'must be an integer' };
    if (o.exclusive ? v <= o.min : v < o.min) return { error: `must be ${o.exclusive ? '>' : '>='} ${o.min}` };
    if (v > (o.max ?? 1e10)) return { error: `must be <= ${o.max ?? 1e10}` };
    return { value: v };
  };
const date: Check = (v) => {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  if (!m) return { error: 'must be a date YYYY-MM-DD (ค.ศ.)' };
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return { error: 'is not a real date' };
  if (Number(m[1]) < 1990 || Number(m[1]) > 2200) return { error: 'year out of range (use ค.ศ.)' };
  return { value: v };
};
const bool: Check = (v) => (typeof v === 'boolean' ? { value: v } : { error: 'must be true or false' });
const oneOf =
  (...values: string[]): Check =>
  (v) => (values.includes(v as string) ? { value: v } : { error: `must be one of: ${values.join(', ')}` });

const req = (check: Check): Field => ({ check, required: true });
const opt = (check: Check): Field => ({ check });

const FREE_ITEM: Record<string, Field> = {
  productId: req(text(40, /[:;]/)),
  qty: req(num({ min: 0, exclusive: true })),
  unit: req(text(40, /[:;]/)),
  unitFactor: opt(num({ min: 1 })),
};
const listOf =
  (max: number, item: (v: unknown) => string | { value: unknown }): Check =>
  (v) => {
    if (!Array.isArray(v) || v.length > max) return { error: `must be an array of at most ${max} items` };
    const out: unknown[] = [];
    for (let i = 0; i < v.length; i++) {
      const r = item(v[i]);
      if (typeof r === 'string') return { error: `[${i}] ${r}` };
      out.push(r.value);
    }
    return { value: out };
  };
const freeItems = listOf(20, (v) => {
  const { data, errors } = checkObject(v, FREE_ITEM, 0);
  return errors.length ? `${errors[0].field} ${errors[0].message}` : { value: data };
});
const percents = listOf(10, (v) => {
  const r = num({ min: 0, max: 100 })(v);
  return r.error ? r.error : { value: r.value };
});

export interface Dataset {
  fields: Record<string, Field>;
  key: (d: Record<string, any>) => string;
}

const k = (...parts: unknown[]) => parts.map((p) => String(p ?? '').replace(/\|/g, '/')).join('|');

export const SOLD_LOT: Dataset = {
  fields: {
    billNo: req(text(100)),
    lineNo: req(num({ min: 1, integer: true, max: 100000 })),
    productId: req(text(40)),
    unit: opt(text(40)),
    qty: req(num({ min: 0 })),
    lot: req(text(60)),
    expDate: opt(date),
  },
  key: (d) => k(String(d.billNo).replace(/\s+/g, '').toUpperCase(), d.lineNo, d.lot),
};

// ชุดข้อมูลตั้งต้น (พักใน inbound_record)
export const MASTER_DATASETS: Record<string, Dataset> = {
  suppliers: {
    fields: {
      code: req(text(40)),
      name: req(text(200)),
      taxId: opt(text(20)),
      creditDays: opt(num({ min: 0, integer: true, max: 3650 })),
      payMode: opt(oneOf('per_invoice', 'monthly')),
      vat: opt(bool),
    },
    key: (d) => k(d.code),
  },
  departments: {
    fields: {
      supplierCode: req(text(40)),
      name: req(text(120)),
      code: opt(text(40)),
      repName: opt(text(120)),
      phone: opt(text(40)),
      lineId: opt(text(80)),
    },
    key: (d) => k(d.supplierCode, d.name, d.repName),
  },
  'last-purchases': {
    fields: {
      productId: req(text(40)),
      supplierCode: req(text(40)),
      departmentCode: opt(text(40)),
      purchasedAt: req(date),
      unit: req(text(40)),
      unitFactor: opt(num({ min: 1 })),
      unitPrice: req(num({ min: 0 })),
    },
    key: (d) => k(d.productId),
  },
  deals: {
    fields: {
      productId: req(text(40, /[:;]/)),
      name: req(text(120)),
      supplierCode: opt(text(40)),
      minQty: req(num({ min: 0, exclusive: true })),
      unit: req(text(40)),
      unitFactor: opt(num({ min: 1 })),
      listPrice: opt(num({ min: 0 })),
      freeItems: opt(freeItems),
      discountPercents: opt(percents),
      cashDiscountPercent: opt(num({ min: 0, max: 100 })),
      validFrom: opt(date),
      validTo: opt(date),
    },
    key: (d) => k(d.productId, d.name),
  },
  'customer-credit-openings': {
    fields: {
      customerCode: req(text(100)),
      creditNo: req(text(30)),
      date: req(date),
      remaining: req(num({ min: 0, exclusive: true })),
      customerName: opt(text(200)),
      note: opt(text(500)),
    },
    key: (d) => k(d.creditNo),
  },
};

export function checkObject(raw: unknown, fields: Record<string, Field>, index: number) {
  const data: Record<string, any> = {};
  const errors: FieldError[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { data, errors: [{ index, field: '', message: 'must be an object' }] };
  }
  const o = raw as Record<string, unknown>;
  for (const name of Object.keys(o)) {
    if (!Object.prototype.hasOwnProperty.call(fields, name)) errors.push({ index, field: name, message: 'unknown field' });
  }
  for (const [name, f] of Object.entries(fields)) {
    const v = o[name];
    // null หรือข้อความว่าง = ไม่ได้ส่ง
    if (v === undefined || v === null || v === '') {
      if (f.required) errors.push({ index, field: name, message: 'is required' });
      continue;
    }
    const r = f.check(v);
    if (r.error) errors.push({ index, field: name, message: r.error });
    else data[name] = r.value;
  }
  return { data, errors };
}
