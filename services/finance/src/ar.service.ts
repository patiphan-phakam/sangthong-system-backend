// ลูกหนี้ช่วงที่ 1 — ตรรกะที่ใช้ร่วมกันระหว่าง http (ar.controller.ts) กับช่องเหตุการณ์ (finance.controller.ts internal/events)
// แบบ: workspace docs/design/AR-DESIGN-v1.md · ที่มา VAL-0016
import { Injectable } from '@nestjs/common';
import { audit } from './common/audit';
import { n, need } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { arDueDate, round2 } from './rules';

export const AR_SOURCES = ['opening', 'core_bill', 'pos', 'web', 'manual', 'pos_edit'];
// แหล่งที่ลูกหนี้สร้างเอง (ช่วงที่ 2): เงินรับล่วงหน้า (เครดิต) · หนี้เช็คคืน · CN ลูกค้าจากระบบคืน (เครดิต)
export const ADVANCE_SOURCE = 'advance', BOUNCE_SOURCE = 'cheque_return', RETURNS_CN_SOURCE = 'returns_cn', POS_RETURN_SOURCE = 'pos_return', POS_EDIT_SOURCE = 'pos_edit'; // pos_edit = ส่วนต่างจากแก้ไขบิลหน้าร้าน (VAL-0025 R23-E1)
export const ymd = (d: Date | string) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));
export const todayTh = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export const day0 = (s: string) => new Date(s.slice(0, 10) + 'T00:00:00Z');
export const isYmd = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.slice(0, 10)) && !isNaN(day0(s).getTime());

export interface MasterCustomer {
  id: string; code: string; legacyCode: string | null; coreCusId?: string | null; displayName: string; status: string; salesRepUser: string | null;
  typeCode?: string | null; typeName?: string | null; area?: { district: string | null; province: string | null; transportLineRef: string | null } | null;
  credit: { paymentTerm: string; creditLimit: number | null; creditDays: number | null; billingCycle: 'per_bill' | 'monthly'; billingDay: number | null; onHold: boolean } | null;
}

// ล็อกต่อร้าน (ใน transaction) — กันยืนยันรับเงิน 2 รายการของร้านเดียวพร้อมกันจนตัดเกินยอดค้าง
export const lockCustomer = (tx: Tx, code: string) => (tx as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ar:' + code}))`;

// ยอดตัดสุทธิต่อบิล (รวมแถวกลับรายการ)
export async function appliedBy(tx: Tx | PrismaService, invoiceIds: string[]): Promise<Map<string, number>> {
  if (!invoiceIds.length) return new Map();
  const g = await (tx as any).arAllocation.groupBy({ by: ['invoiceId'], where: { invoiceId: { in: invoiceIds } }, _sum: { amount: true } });
  return new Map(g.map((x: any) => [x.invoiceId, round2(n(x._sum.amount))]));
}

export async function refreshInvoices(tx: Tx, ids: string[]) {
  const applied = await appliedBy(tx, ids);
  const rows = await (tx as any).arInvoice.findMany({ where: { id: { in: ids } } });
  for (const r of rows) {
    if (r.status === 'void') continue;
    const left = round2(n(r.amount) - (applied.get(r.id) || 0));
    const status = left <= 0.005 ? 'paid' : left < n(r.amount) - 0.005 ? 'partial' : 'open';
    if (status !== r.status) await (tx as any).arInvoice.update({ where: { id: r.id }, data: { status } });
  }
}

@Injectable()
export class ArService {
  constructor(private prisma: PrismaService, private config: ServiceConfig) {}

  // ลูกค้าจากข้อมูลหลัก (master-data internal/customers/resolve) — ไม่ได้ตั้ง master= = คืน null (ให้ผู้เรียกตัดสินใจ)
  async masterCustomers(q: { codes?: string[]; legacyCodes?: string[]; ids?: string[]; coreIds?: string[]; q?: string }): Promise<MasterCustomer[] | null> {
    const base = this.config.peers.master;
    if (!base) return null;
    const r = await fetch(`${base}/api/master/internal/customers/resolve`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify(q), signal: AbortSignal.timeout(20000),
    });
    need(r.ok, `ข้อมูลหลัก (master-data) ตอบ ${r.status}`);
    return r.json();
  }

  // พัก/ปลดพักร้านในข้อมูลหลัก (เช็คคืน = งดรับออเดอร์) — ไม่สำเร็จไม่ล้มงานลูกหนี้ คืนผลให้หน้าเว็บบอกผู้ใช้
  async holdCustomer(customerId: string, onHold: boolean, reason: string, by: string): Promise<{ ok: boolean; error?: string }> {
    const base = this.config.peers.master;
    if (!base) return { ok: false, error: 'ไม่ได้ตั้ง master= ใน PEER_URLS' };
    try {
      const r = await fetch(`${base}/api/master/internal/customers/${customerId}/hold`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify({ onHold, reason, by }), signal: AbortSignal.timeout(15000),
      });
      return r.ok ? { ok: true } : { ok: false, error: `ข้อมูลหลักตอบ ${r.status}` };
    } catch (e: any) {
      return { ok: false, error: String(e?.message || e).slice(0, 200) };
    }
  }

  // ar.credit: CN ลูกค้าที่ออกในระบบคืน (returns AR_OWNS_CN) → เครดิตของร้าน (kind credit) ใช้หักบิล/คืนเงินที่ลูกหนี้ (R16-A5)
  // payload { source: 'returns_cn', sourceRef, docNo, coreCusId, customerName, date, amount, settle?, by? } · ซ้ำ = ข้าม
  async creditEvent(b: any) {
    const p = b.payload || {};
    need([RETURNS_CN_SOURCE, POS_RETURN_SOURCE, POS_EDIT_SOURCE].includes(p.source) && p.sourceRef && p.docNo, 'ar.credit ต้องมี source returns_cn/pos_return/pos_edit, sourceRef, docNo');
    const amount = round2(Number(p.amount));
    need(amount > 0, 'ar.credit: ยอดต้องมากกว่า 0');
    need(isYmd(p.date), 'ar.credit: date ต้องเป็น YYYY-MM-DD');
    const dup = await this.prisma.arInvoice.findUnique({ where: { source_sourceRef: { source: p.source, sourceRef: String(p.sourceRef) } } });
    if (dup) return { ok: true, duplicate: true, invoiceId: dup.id };
    // returns_cn อ้างลูกค้าด้วย cus_id ของ core · pos_return (ใบรับคืนหน้าร้านของบิลขายเชื่อ) อ้าง customerId ข้อมูลหลัก
    const c = (await this.masterCustomers({ coreIds: p.coreCusId ? [String(p.coreCusId)] : [], ids: p.customerId ? [String(p.customerId)] : [] }))?.[0];
    need(c || p.customerName, 'ar.credit: ไม่พบลูกค้า');
    const d = day0(p.date);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.arInvoice.create({
        data: {
          source: p.source, sourceRef: String(p.sourceRef), kind: 'credit', docNo: String(p.docNo).slice(0, 60), customerId: c?.id ?? null,
          customerCode: c?.code ?? (p.customerCode ? String(p.customerCode).slice(0, 30) : `CORE-${String(p.coreCusId ?? '').slice(0, 25)}`), legacyCode: c?.legacyCode ?? null, customerName: String(c?.displayName ?? p.customerName).slice(0, 250),
          salesRep: c?.salesRepUser ?? null, billDate: d, dueDate: d, amount, note: p.source === POS_EDIT_SOURCE ? String(p.note || 'แก้ไขบิล — ยอดลด').slice(0, 300) : p.source === POS_RETURN_SOURCE ? 'ใบรับคืนหน้าร้าน (บิลขายเชื่อ)' : p.settle === 'collect' ? 'CN ลูกค้า — ร้านขอรับเงินคืน' : 'CN ลูกค้า (ระบบคืนสินค้า)', eventId: b.eventId, createdBy: p.by ? String(p.by).slice(0, 100) : 'system',
        },
      });
      await audit(tx, row.createdBy, 'AR_INVOICE', row.docNo, 'รับ CN ลูกค้าเป็นเครดิตของร้าน', { amount, customerCode: row.customerCode, noMaster: !c });
      return { ok: true, invoiceId: row.id };
    });
  }

  // ยอดที่หักไปแล้วของเครดิตจากแหล่งภายนอก (ระบบคืนใช้ก่อนยกเลิก CN)
  async creditUsed(source: string, sourceRef: string) {
    const inv = await this.prisma.arInvoice.findUnique({ where: { source_sourceRef: { source, sourceRef } } });
    if (!inv) return { found: false, used: 0 };
    return { found: true, used: (await appliedBy(this.prisma, [inv.id])).get(inv.id) || 0, status: inv.status };
  }

  // ar.credit.void: CN ถูกยกเลิกที่ระบบคืน — ยังไม่ใช้ = ยกเลิกเครดิต · ใช้แล้ว = ไม่ทำ + ลง log (ระบบคืนตรวจก่อนส่งอยู่แล้ว)
  async creditVoidEvent(b: any) {
    const p = b.payload || {};
    need(p.source && p.sourceRef, 'ar.credit.void ต้องมี source, sourceRef');
    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.arInvoice.findUnique({ where: { source_sourceRef: { source: p.source, sourceRef: String(p.sourceRef) } } });
      if (!inv) return { ok: true, notFound: true };
      if (inv.status === 'void') return { ok: true, duplicate: true };
      await lockCustomer(tx, inv.customerCode);
      const used = (await appliedBy(tx, [inv.id])).get(inv.id) || 0;
      if (used > 0.005) {
        await audit(tx, p.by || 'system', 'AR_INVOICE', inv.docNo, 'CN ถูกยกเลิกที่ระบบคืน แต่ลูกหนี้หักไปแล้ว — ไม่ยกเลิก', { used });
        return { ok: true, blocked: true };
      }
      await tx.arInvoice.update({ where: { id: inv.id }, data: { status: 'void', voidReason: String(p.reason || 'ยกเลิก CN ที่ระบบคืน').slice(0, 500) } });
      await audit(tx, p.by || 'system', 'AR_INVOICE', inv.docNo, 'ยกเลิกเครดิต (CN ยกเลิก)', { reason: p.reason });
      return { ok: true };
    });
  }

  // ar.invoice: บิลเครดิตจากหน้าร้าน/บิลส่ง/เว็บ → ตั้งหนี้ (ซ้ำ = ข้าม) · บิลเงินสด (เครดิต 0 วัน — VAL-0012 D-05) ไม่เป็นหนี้
  // payload { source, sourceRef, docNo, customerId? | customerCode? | legacyCode?, customerName?, billDate, amount,
  //           creditDays?, billingCycle?, billingDay?, channel?, seller?, by? } — ไม่ส่งเครดิต = ใช้ของข้อมูลหลัก
  async invoiceEvent(b: any) {
    const p = b.payload || {};
    need(AR_SOURCES.includes(p.source) && p.source !== 'opening' && p.sourceRef && p.docNo, 'ar.invoice ต้องมี source, sourceRef, docNo');
    need(isYmd(p.billDate), 'ar.invoice: billDate ต้องเป็น YYYY-MM-DD');
    const amount = round2(Number(p.amount));
    need(amount > 0, 'ar.invoice: ยอดต้องมากกว่า 0');
    const dup = await this.prisma.arInvoice.findUnique({ where: { source_sourceRef: { source: p.source, sourceRef: String(p.sourceRef) } } });
    if (dup) return { ok: true, duplicate: true, invoiceId: dup.id };
    const found = await this.masterCustomers({ ids: p.customerId ? [p.customerId] : [], codes: p.customerCode ? [p.customerCode] : [], legacyCodes: p.legacyCode ? [p.legacyCode] : [] });
    const c = found?.[0];
    need(c || p.customerName, 'ar.invoice: ไม่พบลูกค้าในข้อมูลหลัก');
    // dueLike {source, sourceRef} = หนี้ส่วนเพิ่มของบิลเดิม (แก้ไขบิล) → วันครบกำหนดเท่าหนี้เดิม · ไม่พบหนี้เดิม = คิดตามเครดิตปกติ
    const like = p.dueLike?.source && p.dueLike?.sourceRef ? await this.prisma.arInvoice.findUnique({ where: { source_sourceRef: { source: String(p.dueLike.source), sourceRef: String(p.dueLike.sourceRef) } } }) : null;
    const creditDays = like ? 1 : Number(p.creditDays ?? c?.credit?.creditDays ?? 0) || 0;
    if (creditDays <= 0) return { ok: true, ignored: 'cash' }; // 0 วัน = เงินสด รับเงินทันที
    const billDate = like ? like.billDate : day0(p.billDate);
    const due = like ? like.dueDate : arDueDate(billDate, creditDays, p.billingCycle ?? c?.credit?.billingCycle ?? 'per_bill', p.billingDay ?? c?.credit?.billingDay ?? null);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.arInvoice.create({
        data: {
          source: p.source, sourceRef: String(p.sourceRef), docNo: String(p.docNo).slice(0, 60), customerId: c?.id ?? null, customerCode: c?.code ?? String(p.customerCode || p.legacyCode).slice(0, 30),
          legacyCode: c?.legacyCode ?? (p.legacyCode ? String(p.legacyCode) : null), customerName: String(c?.displayName ?? p.customerName).slice(0, 250), salesRep: c?.salesRepUser ?? null,
          channel: p.channel ? String(p.channel).slice(0, 20) : null, seller: p.seller ? String(p.seller).slice(0, 100) : null,
          billDate, dueDate: due, amount, note: p.note ? String(p.note).slice(0, 300) : null, eventId: b.eventId, createdBy: p.by ? String(p.by).slice(0, 100) : 'system',
        },
      });
      // ใช้การอนุมัติแบบครั้งเดียว (หน้าร้านส่ง approvalId มา) — ใช้ไปแล้ว/ไม่ตรงร้าน = ตั้งหนี้ต่อ แต่บันทึกไว้ (บิลขายไปแล้ว)
      let approval: string | undefined;
      if (p.approvalId && /^[0-9a-f-]{36}$/i.test(String(p.approvalId))) {
        const ap = await tx.arCreditApproval.findUnique({ where: { id: String(p.approvalId) } });
        if (ap && ap.kind === 'once' && ap.status === 'approved' && (!row.customerId || ap.customerId === row.customerId)) {
          await tx.arCreditApproval.update({ where: { id: ap.id }, data: { status: 'used', usedRef: row.docNo, usedAt: new Date() } });
          approval = 'used';
        } else approval = ap ? `ไม่ได้ใช้ (${ap.kind}/${ap.status})` : 'ไม่พบ';
      }
      await audit(tx, row.createdBy, 'AR_INVOICE', row.docNo, 'ตั้งหนี้จากบิลเครดิต', { source: row.source, amount, dueDate: ymd(due), creditDays, approvalId: p.approvalId || undefined, approval });
      return { ok: true, invoiceId: row.id };
    });
  }

  // ar.invoice.void: บิลถูกยกเลิกที่ต้นทาง — ยกเลิกได้เฉพาะบิลที่ยังไม่มียอดตัด (มีแล้ว = 400 ให้ถอนใบเสร็จก่อน)
  async invoiceVoidEvent(b: any) {
    const p = b.payload || {};
    need(p.source && p.sourceRef, 'ar.invoice.void ต้องมี source, sourceRef');
    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.arInvoice.findUnique({ where: { source_sourceRef: { source: p.source, sourceRef: String(p.sourceRef) } } });
      if (!inv) return { ok: true, notFound: true };
      if (inv.status === 'void') return { ok: true, duplicate: true };
      await lockCustomer(tx, inv.customerCode);
      const applied = (await appliedBy(tx, [inv.id])).get(inv.id) || 0;
      need(applied <= 0.005, `บิล ${inv.docNo} มีรับชำระแล้ว ${applied} — ยกเลิกใบเสร็จก่อน`);
      const reason = String(p.reason || 'ยกเลิกบิลที่ต้นทาง').slice(0, 500);
      await tx.arInvoice.update({ where: { id: inv.id }, data: { status: 'void', voidReason: reason } });
      await audit(tx, p.by || 'system', 'AR_INVOICE', inv.docNo, 'ยกเลิกหนี้ (บิลยกเลิก)', { reason });
      return { ok: true };
    });
  }
}
