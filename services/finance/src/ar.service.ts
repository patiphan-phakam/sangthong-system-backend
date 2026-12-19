// ลูกหนี้ช่วงที่ 1 — ตรรกะที่ใช้ร่วมกันระหว่าง http (ar.controller.ts) กับช่องเหตุการณ์ (finance.controller.ts internal/events)
// แบบ: workspace docs/design/AR-DESIGN-v1.md · ที่มา VAL-0016
import { Injectable } from '@nestjs/common';
import { audit } from './common/audit';
import { n, need } from './common/http';
import { PrismaService, Tx } from './common/prisma.service';
import { ServiceConfig } from './config';
import { arDueDate, round2 } from './rules';

export const AR_SOURCES = ['opening', 'core_bill', 'pos', 'web', 'manual'];
export const ymd = (d: Date | string) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));
export const todayTh = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export const day0 = (s: string) => new Date(s.slice(0, 10) + 'T00:00:00Z');
export const isYmd = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.slice(0, 10)) && !isNaN(day0(s).getTime());

export interface MasterCustomer {
  id: string; code: string; legacyCode: string | null; displayName: string; status: string; salesRepUser: string | null;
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
  async masterCustomers(q: { codes?: string[]; legacyCodes?: string[]; ids?: string[]; q?: string }): Promise<MasterCustomer[] | null> {
    const base = this.config.peers.master;
    if (!base) return null;
    const r = await fetch(`${base}/api/master/internal/customers/resolve`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': this.config.internalKey }, body: JSON.stringify(q), signal: AbortSignal.timeout(20000),
    });
    need(r.ok, `ข้อมูลหลัก (master-data) ตอบ ${r.status}`);
    return r.json();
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
    const creditDays = Number(p.creditDays ?? c?.credit?.creditDays ?? 0) || 0;
    if (creditDays <= 0) return { ok: true, ignored: 'cash' }; // 0 วัน = เงินสด รับเงินทันที
    const billDate = day0(p.billDate);
    const due = arDueDate(billDate, creditDays, p.billingCycle ?? c?.credit?.billingCycle ?? 'per_bill', p.billingDay ?? c?.credit?.billingDay ?? null);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.arInvoice.create({
        data: {
          source: p.source, sourceRef: String(p.sourceRef), docNo: String(p.docNo).slice(0, 60), customerId: c?.id ?? null, customerCode: c?.code ?? String(p.customerCode || p.legacyCode).slice(0, 30),
          legacyCode: c?.legacyCode ?? (p.legacyCode ? String(p.legacyCode) : null), customerName: String(c?.displayName ?? p.customerName).slice(0, 250), salesRep: c?.salesRepUser ?? null,
          channel: p.channel ? String(p.channel).slice(0, 20) : null, seller: p.seller ? String(p.seller).slice(0, 100) : null,
          billDate, dueDate: due, amount, eventId: b.eventId, createdBy: p.by ? String(p.by).slice(0, 100) : 'system',
        },
      });
      await audit(tx, row.createdBy, 'AR_INVOICE', row.docNo, 'ตั้งหนี้จากบิลเครดิต', { source: row.source, amount, dueDate: ymd(due), creditDays });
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
