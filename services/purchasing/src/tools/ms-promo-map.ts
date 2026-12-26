// แปลงโปรของแถม MemberSoft → โปรของระบบนี้ (VAL-0028 / SRC-0124) — ฟังก์ชันล้วน มี unit test (ms-promo-map.spec.ts)
// MemberSoft: MPRD_PRO.P3_1QTY/2/3 = ซื้อครบ (หน่วยขาย) ต่อขั้น · mprd_p3 (P3_FG = ขั้น, ID_FREE, QTY1) = ของแถม · mprod.PRO_FG=3 = เปิดอยู่
// กฎที่ร้านยืนยัน: ซื้อครบนับหน่วยขาย (UNIT_SA × QTY_P_SA) · ของแถมนับหน่วยเล็กสุด (UNIT_TYPE) · ทวีคูณ (repeat) ·
// หลายขั้นได้ขั้นสูงสุดอย่างเดียว (1 ขั้น = 1 โปร, ขั้นสูงได้เลขโปรน้อยกว่า → POS เลือกตามเลขโปร) · ไม่มีวันหมด ·
// ยกมาแบบปิด (draft) ติดป้ายตัวที่เปิดอยู่ · รหัส "แถม…" ยุบเข้าสินค้าตัวจริง (จับคู่ชื่อ / ไฟล์กำหนดเอง)

export interface MsProduct { id: string; name: string; unitType: string; unitSa: string; qtySa: number; proFg: number }
export interface MsProRow { id: string; qty: [number, number, number] }
export interface MsFreeRow { id: string; tier: number; freeId: string; qty: number }

export const msCode = (id: string) => { const t = String(id ?? '').trim(); return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t; };
const norm = (s: string) => String(s ?? '').replace(/[\s()\[\]\-_.*]+/g, '').toLowerCase();

// "แถม X" / "(แถม) X" / "แถม-X" → X
// ชื่อใน MemberSoft มักเป็น "แถม**<ของแถม> / <ยาที่ผูกโปร>**" → ตัด * และส่วนหลัง "/" · "(จบ)" = โปรจบแล้ว (ยังนับเป็นรหัสแถม แต่ไม่มีชื่อให้จับคู่)
export function freebieBase(name: string): string | null {
  const m = String(name ?? '').trim().match(/^[(\[]?\s*แถม\s*[)\]]?\s*[-:]?\s*(.*)$/);
  if (!m) return null;
  const base = m[1].replace(/\*/g, '').split('/')[0].trim();
  return base || '';
}

export interface FreeMatch { freeId: string; freeName: string; realId: string | null; realName: string | null; how: 'not_freebie' | 'name' | 'file' | 'ambiguous' | 'none' }

// รหัส "แถม…" → สินค้าตัวจริง: ไฟล์กำหนดเองก่อน → ชื่อตรงกัน (ไม่สนช่องว่าง/วงเล็บ) ตัวเดียว → ไม่เจอ/หลายตัว = ใช้รหัสเดิม + ลงรายงาน
export function matchFreebies(products: MsProduct[], override: Map<string, string> = new Map()): Map<string, FreeMatch> {
  const byName = new Map<string, MsProduct[]>();
  for (const p of products) if (freebieBase(p.name) === null) { const k = norm(p.name); byName.set(k, [...(byName.get(k) || []), p]); }
  const byId = new Map(products.map((p) => [p.id, p]));
  const out = new Map<string, FreeMatch>();
  for (const p of products) {
    const base = freebieBase(p.name);
    if (base === null) continue;
    const forced = override.get(p.id) ?? override.get(msCode(p.id));
    if (forced !== undefined) {
      const r = byId.get(forced) || products.find((x) => msCode(x.id) === msCode(forced)) || null;
      out.set(p.id, { freeId: p.id, freeName: p.name, realId: r ? r.id : null, realName: r ? r.name : null, how: r ? 'file' : 'none' });
      continue;
    }
    const hit = base ? byName.get(norm(base)) || [] : [];
    out.set(p.id, hit.length === 1
      ? { freeId: p.id, freeName: p.name, realId: hit[0].id, realName: hit[0].name, how: 'name' }
      : { freeId: p.id, freeName: p.name, realId: null, realName: null, how: hit.length > 1 ? 'ambiguous' : 'none' });
  }
  return out;
}

export interface PromoDraft {
  sourceRef: string; legacyActive: boolean; tier: number; productId: string;
  name: string; scopeIds: string[]; minValue: number; unitName: string; unitNum: number;
  freeItems: { proId: string; qty: number; unitName: string; unitNum: number; msFreeId: string }[];
}
export interface MapIssue { productId: string; tier: number | null; problem: string }

export function mapPromos(products: MsProduct[], pro: MsProRow[], free: MsFreeRow[], freeMatch: Map<string, FreeMatch>) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const freeBy = new Map<string, MsFreeRow[]>();
  for (const f of free) { const k = `${f.id}|${f.tier}`; freeBy.set(k, [...(freeBy.get(k) || []), f]); }
  const promos: PromoDraft[] = [];
  const issues: MapIssue[] = [];
  for (const r of pro) {
    const p = byId.get(r.id);
    const tiers = [1, 2, 3].filter((t) => r.qty[t - 1] > 0);
    if (!tiers.length) continue;
    if (!p) { issues.push({ productId: r.id, tier: null, problem: 'ไม่พบสินค้าใน mprod' }); continue; }
    // ขั้นสูงก่อน → ได้เลขโปรน้อยกว่า (POS ใช้ได้ทีละโปรต่อสินค้า เลือกตามเลขโปร = ได้ขั้นสูงสุดที่ถึง)
    for (const t of tiers.sort((a, b) => b - a)) {
      const rows = (freeBy.get(`${r.id}|${t}`) || []).filter((f) => f.freeId && f.qty > 0);
      if (!rows.length) { issues.push({ productId: r.id, tier: t, problem: 'ขั้นนี้ไม่มีของแถม' }); continue; }
      const items: PromoDraft['freeItems'] = [];
      for (const f of rows) {
        const m = freeMatch.get(f.freeId);
        const targetId = m?.realId || f.freeId;
        const target = byId.get(targetId);
        if (!target) { issues.push({ productId: r.id, tier: t, problem: `ของแถม ${f.freeId} ไม่พบใน mprod` }); continue; }
        // ไม่เจอตัวจริง = ของพรีเมียม (แก้วน้ำ กระเป๋า …) ใช้รหัสเดิมเป็นสินค้าของแถมเท่านั้น · ชื่อชนหลายตัว = ให้ร้านเลือกใน --free-map
        if (m && m.how === 'ambiguous') issues.push({ productId: r.id, tier: t, problem: `รหัสแถม ${f.freeId} ชื่อตรงสินค้าหลายตัว — เลือกใน free-matches.csv แล้วส่ง --free-map (ตอนนี้ใช้รหัสเดิม)` });
        const unit = target.unitType || target.unitSa || 'ชิ้น';
        const same = items.find((x) => x.proId === msCode(targetId));
        if (same) same.qty += f.qty; else items.push({ proId: msCode(targetId), qty: f.qty, unitName: unit, unitNum: 1, msFreeId: f.freeId });
      }
      if (!items.length) continue;
      const unitName = p.unitSa || p.unitType || 'ชิ้น';
      const unitNum = p.unitSa && p.qtySa > 0 ? Math.max(1, Math.round(p.qtySa)) : 1;
      const qty = r.qty[t - 1];
      const freeTxt = items.map((x) => `${byId.get(x.msFreeId)?.name ? (freeMatch.get(x.msFreeId)?.realName || byId.get(x.msFreeId)!.name) : x.proId} ${x.qty} ${x.unitName}`).join(', ');
      promos.push({
        sourceRef: `ms:${msCode(r.id)}:${t}`, legacyActive: p.proFg === 3, tier: t, productId: r.id,
        name: `[MS] ${p.name} ซื้อ ${qty} ${unitName} แถม ${freeTxt}`.slice(0, 200),
        scopeIds: [msCode(r.id)], minValue: qty, unitName, unitNum, freeItems: items,
      });
    }
  }
  return { promos, issues };
}
