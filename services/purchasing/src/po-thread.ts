// ประวัติโต้ตอบของ PO กับผู้แทน (ผู้ใช้ 2026-12-11): ส่ง → แก้กลับ → ข้อความ/รูป → ข้อเสนอ → จัดส่ง → ตกลง/ยกเลิก เรียงตามเวลา
// ใช้ชุดเดียวทั้งหน้าร้านและหน้าผู้แทน — ฝั่งผู้แทนตัดของภายในออก (ชื่อพนักงาน, บันทึกในร้าน, เหตุผลที่ไม่ได้เลือกให้เห็น)
import { attach } from './common/attach';
import { n, need } from './common/http';
import { Tx } from './common/prisma.service';
import { attachmentsOf } from './agreements.controller';

export const ROUND_STATUS = ['ok', 'partial', 'wait', 'out']; // ส่งได้ | ส่งได้บางส่วน | รอของเข้า | ไม่มีของ
export const REP_ENTITY = ['po_round', 'po_message', 'promo_proposal'];
const FIELDS = ['qty', 'free', 'price', 'status', 'subProId', 'eta'] as const;
const val = (l: any, f: string) => (['qty', 'free', 'price'].includes(f) ? n(l[f]) : f === 'status' ? l[f] || 'ok' : l[f] || null);

export interface LineChange { key: string; proId: string; unitName: string; kind: 'changed' | 'added' | 'removed'; fields: { field: string; from: any; to: any }[]; reason: string | null }

// สิ่งที่ต่างจากรอบก่อน รายบรรทัด
export function roundChanges(prev: any[], cur: any[]): LineChange[] {
  const before = new Map(prev.map((l) => [l.key, l]));
  const out: LineChange[] = [];
  for (const l of cur) {
    const b = before.get(l.key);
    const base = { key: l.key, proId: l.proId, unitName: l.unitName, reason: l.reason || null };
    if (!b || b.proId !== l.proId) {
      out.push({ ...base, kind: 'added', fields: [{ field: 'qty', from: null, to: n(l.qty) }, { field: 'price', from: null, to: n(l.price) }] });
      continue;
    }
    const gone = val(l, 'status') === 'out';
    // ไม่มีของ = จำนวนเป็น 0 อยู่แล้ว ไม่ต้องแสดงซ้ำ
    const fields = FIELDS.filter((f) => val(b, f) !== val(l, f) && !(gone && (f === 'qty' || f === 'free'))).map((f) => ({ field: f, from: val(b, f), to: val(l, f) }));
    if (fields.length) out.push({ ...base, kind: 'changed', fields });
  }
  const now = new Set(cur.map((l) => l.key));
  for (const l of prev) if (!now.has(l.key)) out.push({ key: l.key, proId: l.proId, unitName: l.unitName, kind: 'removed', fields: [], reason: null });
  return out;
}

// ผู้แทนแก้จำนวน/ราคา/แถม/สถานะ/ยาทดแทน ต้องบอกเหตุผล (ใส่วันส่งอย่างเดียวไม่ต้อง) และลบบรรทัดที่ร้านสั่งเองไม่ได้
export function needReasons(prev: any[], cur: any[]) {
  for (const c of roundChanges(prev, cur)) {
    if (c.kind === 'removed') need(prev.find((l) => l.key === c.key)?.isNew, 'ลบรายการที่ร้านสั่งไม่ได้ — เลือก "ไม่มีของ/ส่งไม่ได้" แทน');
    if (c.kind === 'changed') need(c.reason || c.fields.every((f) => f.field === 'eta'), `${c.proId}: ใส่เหตุผลที่แก้`);
  }
}

export async function addMessage(tx: Tx, m: { poId: string; by: 'shop' | 'rep'; kind?: string; internal?: boolean; text: string | null; fileIds: string[]; actor: string }) {
  const row = await (tx as any).poMessage.create({ data: { poId: m.poId, by: m.by, kind: m.kind || 'message', internal: !!m.internal, text: m.text, actor: m.actor } });
  await attach(tx, 'po_message', row.id, m.fileIds.map((fileId) => ({ fileId, kind: 'other' })), m.actor);
  return row;
}

// การตามล่าสุด + จำนวนครั้ง ต่อ PO
export async function followUpsOf(prisma: any, poIds: string[]) {
  const ids = Array.from(new Set(poIds));
  const out: Record<string, { count: number; at: Date; by: string; text: string | null; internal: boolean }> = {};
  if (!ids.length) return out;
  const rows = await prisma.poMessage.findMany({ where: { poId: { in: ids }, kind: 'follow_up' }, orderBy: { at: 'desc' } });
  for (const r of rows) {
    if (out[r.poId]) out[r.poId].count++;
    else out[r.poId] = { count: 1, at: r.at, by: r.actor, text: r.text, internal: r.internal };
  }
  return out;
}

const REP_STATUS = ['agreed', 'partially_received', 'fully_received', 'closed', 'cancelled'];

// pos = [{ id, no, createdAt, createdBy }]
export async function threadOf(prisma: any, pos: any[], audience: 'shop' | 'rep', repId?: string): Promise<Record<string, any[]>> {
  const out: Record<string, any[]> = {};
  if (!pos.length) return out;
  const ids = pos.map((p) => p.id);
  const rep = audience === 'rep';
  const where = { poId: { in: ids } };
  const [rounds, messages, proposals, shipments, logs] = await Promise.all([
    prisma.poRound.findMany({ where, orderBy: [{ poId: 'asc' }, { no: 'asc' }] }),
    prisma.poMessage.findMany({ where: { ...where, ...(rep ? { internal: false } : {}) }, orderBy: { at: 'asc' } }),
    prisma.promoProposal.findMany({ where: { ...where, ...(rep ? { repId } : {}) }, orderBy: { createdAt: 'asc' } }),
    prisma.poShipment.findMany({ where, orderBy: { createdAt: 'asc' } }),
    prisma.auditLog.findMany({ where: { entity: 'PO', entityRef: { in: pos.map((p) => p.no) } }, orderBy: { id: 'asc' } }),
  ]);
  const [ra, ma, pa] = await Promise.all([
    attachmentsOf(prisma, 'po_round', rounds.map((r: any) => r.id)),
    attachmentsOf(prisma, 'po_message', messages.map((r: any) => r.id)),
    attachmentsOf(prisma, 'promo_proposal', proposals.map((r: any) => r.id)),
  ]);
  const repNames = new Map<string, string>((await prisma.salesRep.findMany({ where: { id: { in: proposals.map((p: any) => p.repId) } }, select: { id: true, name: true } })).map((r: any) => [r.id, r.name]));
  const files = (xs?: any[]) => (xs || []).map((f) => ({ fileId: f.fileId, mime: f.mime, name: f.name }));
  const who = (actor: string | null) => (!actor ? null : actor.startsWith('rep:') ? actor.slice(4) : rep ? null : actor);

  for (const po of pos) {
    const ev: any[] = [];
    if (!rep) ev.push({ type: 'created', at: po.createdAt, by: 'shop', actor: po.createdBy });
    const mineLogs = logs.filter((l: any) => l.entityRef === po.no);
    for (const l of mineLogs) {
      const to = l.detail?.to;
      if (l.action === 'ปิดยอดค้างรายการ') ev.push({ type: 'line_closed', at: l.at, by: 'shop', actor: who(l.actor), proId: l.detail?.proId, reason: rep ? null : l.detail?.reason || null });
      // ส่งผู้แทน/ผู้แทนตอบ แสดงเป็น "รอบ" อยู่แล้ว
      if (!to || to === 'sent' || to === 'replied' || (rep && !REP_STATUS.includes(to))) continue;
      ev.push({ type: 'status', at: l.at, by: 'shop', actor: who(l.actor), to, reason: !rep || l.detail?.tellRep ? l.detail?.reason || null : null });
    }
    let prev: any[] | null = null;
    for (const r of rounds.filter((x: any) => x.poId === po.id)) {
      const log = mineLogs.find((l: any) => l.action.endsWith(`(รอบ ${r.no})`)) || (r.no === 1 && mineLogs.find((l: any) => l.detail?.to === 'sent'));
      ev.push({ type: 'round', at: r.at, by: r.by, actor: who(log?.actor || null), no: r.no, note: r.no === 1 && r.by === 'shop' ? null : r.note, promo: r.promo, lineCount: r.lines.length, changes: prev ? roundChanges(prev, r.lines) : [], files: files(ra[r.id]) });
      prev = r.lines;
    }
    for (const m of messages.filter((x: any) => x.poId === po.id)) ev.push({ type: m.kind, at: m.at, by: m.by, actor: who(m.actor), text: m.text, internal: m.internal, files: files(ma[m.id]) });
    for (const p of proposals.filter((x: any) => x.poId === po.id)) {
      const name = repNames.get(p.repId) || null;
      ev.push({ type: 'proposal', at: p.createdAt, by: 'rep', actor: name, id: p.id, kind: p.kind, title: p.title, detail: p.detail, proIds: p.proIds, startDate: p.startDate, endDate: p.endDate, status: p.status, files: files(pa[p.id]) });
      if (p.decidedAt) ev.push({ type: 'proposal_decided', at: p.decidedAt, by: 'shop', actor: who(p.decidedBy), title: p.title, status: p.status, reason: p.reason });
    }
    for (const s of shipments.filter((x: any) => x.poId === po.id)) ev.push({ type: 'shipment', at: s.createdAt, by: 'rep', actor: who(s.by), invoiceNo: s.invoiceNo, carrier: s.carrier, trackingNo: s.trackingNo, shippedDate: s.shippedDate, etaDate: s.etaDate, note: s.note });
    out[po.id] = ev.map((e, i) => ({ ...e, i })).sort((x, y) => new Date(x.at).getTime() - new Date(y.at).getTime() || x.i - y.i).map(({ i, ...e }) => e);
  }
  return out;
}
