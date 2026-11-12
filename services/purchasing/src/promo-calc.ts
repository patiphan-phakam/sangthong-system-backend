// คำนวณผลของโปรจากยอดขายรายเดือน (pure — ทดสอบใน promo-calc.spec.ts)
// ข้อจำกัดตอนนี้: ยอดขายเป็นยอดรวมรายเดือนของสินค้า ไม่ใช่ยอดในบิลที่ได้โปร (รอระบบเปิดบิลของเรา)

export interface PromoLite { id: string; no: string; name: string; start: string; end: string; products: string[] | 'all' }

export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const overlaps = (p: { start: string; end: string }, month: string) => p.start.slice(0, 7) <= month && p.end.slice(0, 7) >= month;

// รายงานยอดขาย "ผลของโปร": ต่อเดือน ยอดของสินค้าที่มีโปร (ส่วนสีส้ม) เทียบยอดปกติ = เฉลี่ยเดือนที่สินค้านั้นไม่มีโปร (ในช่วงรายงาน)
export function promoEffect(months: string[], sales: { proId: string; month: string; amount: number }[], promos: PromoLite[]) {
  const amt = new Map<string, number>(); // proId|month → amount
  const allPro = new Set<string>();
  for (const s of sales) { amt.set(`${s.proId}|${s.month}`, (amt.get(`${s.proId}|${s.month}`) || 0) + s.amount); allPro.add(s.proId); }
  const inPromo = (proId: string, month: string) => promos.some((p) => overlaps(p, month) && (p.products === 'all' || p.products.includes(proId)));
  const avgCache = new Map<string, number | null>();
  const normalOf = (proId: string) => {
    if (avgCache.has(proId)) return avgCache.get(proId)!;
    const free = months.filter((m) => !inPromo(proId, m));
    const v = free.length ? free.reduce((t, m) => t + (amt.get(`${proId}|${m}`) || 0), 0) / free.length : null;
    avgCache.set(proId, v);
    return v;
  };
  return months.map((month) => {
    const active = promos.filter((p) => overlaps(p, month));
    if (!active.length) return { month, promos: [], promoAmount: 0, normalAmount: 0, lift: 0, liftPct: null as number | null };
    const pros = new Set<string>();
    for (const p of active) (p.products === 'all' ? Array.from(allPro) : p.products).forEach((x) => pros.add(x));
    let promoAmount = 0, normalAmount = 0, base = 0;
    for (const proId of pros) {
      const a = amt.get(`${proId}|${month}`) || 0;
      const nrm = normalOf(proId);
      promoAmount += a;
      if (nrm !== null) { normalAmount += nrm; base += a; }
    }
    const lift = base - normalAmount;
    return {
      month,
      promos: active.map((p) => ({ id: p.id, no: p.no, name: p.name })),
      promoAmount: r2(promoAmount),
      normalAmount: r2(normalAmount),
      lift: r2(lift),
      liftPct: normalAmount > 0 ? r2((lift / normalAmount) * 100) : null,
    };
  });
}

export type Verdict = 'go' | 'stop' | 'watch' | 'too_early';
export const VERDICT_LABEL: Record<Verdict, string> = { go: 'ไปต่อ', stop: 'ควรปิด/ปรับเงื่อนไข', watch: 'ดูต่ออีกรอบ', too_early: 'ยังประเมินไม่ได้' };

// วิเคราะห์ 1 โปร (spec sales-promo ข้อ 7) — กำไรและต้นทุนของแถมยังไม่คิด (ต้องใช้ต้นทุนและของแถมที่ให้จริงจากบิล)
export function promoAnalysis(i: { startDate: string; endDate: string; byMonth: Record<string, { amount: number; qtyBase: number }>; baselineMonths: number; growthPct: number; today: string }) {
  const startM = i.startDate.slice(0, 7), endM = i.endDate.slice(0, 7), nowM = i.today.slice(0, 7);
  const a = (m: string) => i.byMonth[m]?.amount || 0;
  const back = (m: string, k: number) => { const [y, mm] = m.split('-').map(Number); return new Date(Date.UTC(y, mm - 1 - k, 1)).toISOString().slice(0, 7); };
  const baseline = Array.from({ length: i.baselineMonths }, (_, k) => back(startM, i.baselineMonths - k));
  const baselineAvg = baseline.reduce((t, m) => t + a(m), 0) / i.baselineMonths;
  const during = monthRange(startM, endM);
  const doneDuring = during.filter((m) => m < nowM); // เดือนที่จบแล้วเท่านั้น
  const duringAvg = doneDuring.length ? doneDuring.reduce((t, m) => t + a(m), 0) / doneDuring.length : null;
  const after = monthRange(back(endM, -1), back(endM, -3)).filter((m) => m < nowM);
  const afterAvg = after.length ? after.reduce((t, m) => t + a(m), 0) / after.length : null;
  const growth = duringAvg !== null && baselineAvg > 0 ? ((duringAvg - baselineAvg) / baselineAvg) * 100 : null;
  let verdict: Verdict;
  if (duringAvg === null) verdict = 'too_early';
  else if (growth === null) verdict = 'watch';
  else if (growth >= i.growthPct) verdict = 'go';
  else if (growth <= 0) verdict = 'stop';
  else verdict = 'watch';
  const series = [...baseline, ...during, ...after].map((m) => ({
    month: m,
    phase: m < startM ? 'before' : m <= endM ? 'during' : 'after',
    amount: r2(a(m)),
    qtyBase: i.byMonth[m]?.qtyBase || 0,
    lastYear: r2(a(back(m, 12))),
    complete: m < nowM,
  }));
  return {
    baselineMonths: baseline,
    baselineAvg: r2(baselineAvg),
    duringAvg: duringAvg === null ? null : r2(duringAvg),
    afterAvg: afterAvg === null ? null : r2(afterAvg),
    growthPct: growth === null ? null : r2(growth),
    extraSales: duringAvg === null ? null : r2((duringAvg - baselineAvg) * doneDuring.length),
    afterDropPct: afterAvg !== null && baselineAvg > 0 ? r2(((afterAvg - baselineAvg) / baselineAvg) * 100) : null,
    verdict,
    verdictLabel: VERDICT_LABEL[verdict],
    threshold: i.growthPct,
    series,
  };
}
