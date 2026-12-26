import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

/** Udhaar khata (credit ledger) — kept separate from GST invoices. Admin-only (RLS). */

export type Party = {
  id: string;
  name: string;
  phone: string | null;
  city: string | null;
  address: string | null;
  gstin: string | null;
  notes: string | null;
  opening_balance: number;
  opening_date: string | null;
  created_at: string;
};
export type Balance = { party_id: string; billed: number; paid: number; balance: number; last_activity: string | null };

/** A form field that may be missing from the form (treated as empty). */
const text = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (v === undefined || v === null ? '' : v), schema);
const opt = (max: number) =>
  text(
    z
      .string()
      .trim()
      .max(max)
      .transform((v) => v || null)
  );

export const partySchema = z.object({
  name: text(z.string().trim().min(2, 'Enter the customer or shop name').max(120)),
  phone: text(
    z
      .string()
      .trim()
      .max(20)
      .refine((v) => !v || /^[+\d][\d\s-]{6,18}$/.test(v), 'Enter a valid phone number')
      .transform((v) => v || null)
  ),
  city: opt(80),
  address: opt(300),
  gstin: text(
    z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => !v || /^[0-9A-Z]{15}$/.test(v), 'GSTIN has 15 letters/numbers')
      .transform((v) => v || null)
  ),
  notes: opt(500),
  // Old dues from before the khata was started (+ owes us, − advance), as on a date.
  opening_balance: z.preprocess((v) => (v === '' || v === undefined || v === null ? 0 : v), z.coerce.number({ message: 'Enter the old balance in ₹' }).min(-100000000).max(100000000)),
  opening_date: z.preprocess((v) => (v === '' || v === undefined ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date').nullable())
});

export const paymentSchema = z.object({
  amount: z.coerce.number({ message: 'Enter the amount' }).positive('Enter the amount received').max(100000000),
  pay_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date'),
  method: z.enum(['cash', 'upi', 'bank', 'cheque', 'other']),
  reference: opt(80),
  notes: opt(300)
});

export const METHODS: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', other: 'Other' };

/** WhatsApp number: a 10-digit Indian mobile gets 91 in front. */
export function waNumber(phone: string | null): string {
  const d = (phone ?? '').replace(/\D/g, '');
  return d.length === 10 ? `91${d}` : d;
}

export async function balances(supabase: SupabaseClient): Promise<Map<string, Balance>> {
  const { data } = await supabase.from('party_balances').select('*');
  return new Map(
    ((data ?? []) as Balance[]).map((b) => [b.party_id, { ...b, billed: Number(b.billed), paid: Number(b.paid), balance: Number(b.balance) }])
  );
}

/** One line of a customer's account: a bill (+), a payment (−) or a goods return (−). */
export type Entry = { kind: 'opening' | 'bill' | 'pay' | 'return'; id: string; date: string; at: string; label: string; amount: number; signed: number; cancelled: boolean };

const METHOD_SHORT: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank', cheque: 'Cheque', other: 'Other' };

/** The customer's whole account in date order (cancelled rows included, flagged). */
export async function accountEntries(supabase: SupabaseClient, partyId: string): Promise<Entry[]> {
  const [{ data: party }, { data: bills }, { data: pays }, { data: rets }] = await Promise.all([
    supabase.from('parties').select('opening_balance, opening_date, created_at').eq('id', partyId).maybeSingle(),
    supabase.from('credit_bills').select('id, bill_no, bill_date, total, status, created_at').eq('party_id', partyId),
    supabase.from('party_payments').select('id, pay_date, amount, method, reference, status, created_at').eq('party_id', partyId),
    supabase.from('credit_returns').select('id, return_no, return_date, total, status, created_at').eq('party_id', partyId)
  ]);
  const opening = Number(party?.opening_balance ?? 0);
  const list: Omit<Entry, 'signed'>[] = [
    ...(opening
      ? [{ kind: 'opening' as const, id: 'opening', date: '', at: '0000', label: opening < 0 ? 'Opening balance (advance, old account)' : 'Opening balance (old account)', amount: opening, cancelled: false }]
      : []),
    ...(bills ?? []).map((b) => ({ kind: 'bill' as const, id: b.id, date: b.bill_date, at: b.created_at, label: `Bill No. ${b.bill_no}`, amount: Number(b.total), cancelled: b.status !== 'issued' })),
    ...(pays ?? []).map((p) => ({
      kind: 'pay' as const,
      id: p.id,
      date: p.pay_date,
      at: p.created_at,
      label: `Payment · ${METHOD_SHORT[p.method] ?? p.method}${p.reference ? ` · ${p.reference}` : ''}`,
      amount: Number(p.amount),
      cancelled: p.status !== 'received'
    })),
    ...(rets ?? []).map((r) => ({ kind: 'return' as const, id: r.id, date: r.return_date, at: r.created_at, label: `Goods return No. ${r.return_no}`, amount: Number(r.total), cancelled: r.status !== 'received' }))
  ];
  // The opening balance always comes first, whatever its date.
  return list
    .sort((a, b) => (a.kind === 'opening' ? -1 : b.kind === 'opening' ? 1 : a.date.localeCompare(b.date) || a.at.localeCompare(b.at)))
    .map((e) => ({ ...e, signed: e.kind === 'bill' || e.kind === 'opening' ? e.amount : -e.amount }));
}

/** + adds to what the customer owes, − lowers it. */
export const sign = (e: Entry) => e.signed;

/**
 * Account summary around one bill or return, kept short so a bill always fits on A4:
 * the previous bill and the payments/returns after it are listed; everything older is one
 * "Balance brought forward" line (at most `show` lines are listed). Then the document itself,
 * and payments/returns after it until the next bill.
 */
export function summaryAround(all: Entry[], kind: 'bill' | 'return', id: string, show = 8) {
  const live = all.filter((e) => !e.cancelled || (e.kind === kind && e.id === id));
  const me = live.findIndex((e) => e.kind === kind && e.id === id);
  const self = live[me];
  const before = live.slice(0, me);
  const nextBill = live.findIndex((e, i) => i > me && e.kind === 'bill');
  const after = live.slice(me + 1, nextBill === -1 ? undefined : nextBill);
  const previous = before.reduce((a, e) => a + sign(e), 0);
  let lastBill = -1;
  before.forEach((e, k) => {
    if (e.kind === 'bill') lastBill = k;
  });
  const from = Math.max(lastBill === -1 ? 0 : lastBill, before.length - show, 0);
  const hidden = before.slice(0, from);
  const selfAmount = self && !self.cancelled ? sign(self) : 0;
  const totalDue = previous + selfAmount;
  const afterBalance = totalDue + after.reduce((a, e) => a + sign(e), 0);
  const balanceNow = all.filter((e) => !e.cancelled).reduce((a, e) => a + sign(e), 0);
  // For the printed bill: the balance up to the previous bill (or the old balance), then the
  // payments and goods returns received since then, listed one by one.
  // Goods returns are shown on the bill they came from, so here only PAYMENTS since the last bill
  // are listed; any return is already inside the previous balance.
  let lastBillAt = -1;
  before.forEach((e, k) => {
    if (e.kind === 'bill' || e.kind === 'opening') lastBillAt = k;
  });
  const since = before.slice(lastBillAt + 1).filter((e) => e.kind === 'pay');
  const base = before.reduce((a, e) => a + sign(e), 0) + since.reduce((a, e) => a + e.amount, 0);
  return {
    base,
    since,
    previousLines: before.slice(from),
    earlier: { balance: hidden.reduce((a, e) => a + sign(e), 0), count: hidden.length },
    previous,
    totalDue,
    after,
    afterBalance,
    hasNextBill: nextBill !== -1,
    balanceNow
  };
}

/** Goods still with a customer: lines of their issued bills minus what came back on non-cancelled returns. */
export async function goodsWithParty(supabase: SupabaseClient, partyId: string) {
  const { data: bills } = await supabase.from('credit_bills').select('id, bill_no, bill_date').eq('party_id', partyId).eq('status', 'issued');
  const billIds = (bills ?? []).map((b) => b.id);
  if (!billIds.length) return [];
  const [{ data: items }, { data: rets }] = await Promise.all([
    supabase.from('credit_bill_items').select('id, bill_id, description, unit, qty, rate').in('bill_id', billIds),
    supabase.from('credit_returns').select('id').eq('party_id', partyId).eq('status', 'received')
  ]);
  const retIds = (rets ?? []).map((r) => r.id);
  const { data: back } = retIds.length ? await supabase.from('credit_return_items').select('bill_item_id, qty').in('return_id', retIds) : { data: [] };
  const returned = new Map<string, number>();
  for (const r of (back ?? []) as { bill_item_id: string; qty: number }[]) returned.set(r.bill_item_id, (returned.get(r.bill_item_id) ?? 0) + Number(r.qty));
  const billOf = new Map((bills ?? []).map((b) => [b.id, b]));
  return (items ?? [])
    .map((i) => {
      const b = billOf.get(i.bill_id)!;
      const given = Number(i.qty);
      const backQty = returned.get(i.id) ?? 0;
      return { id: i.id, bill_id: String(i.bill_id), bill_no: String(b.bill_no), bill_date: String(b.bill_date), description: String(i.description), unit: String(i.unit ?? 'pcs'), given, back: backQty, left: Math.round((given - backQty) * 1000) / 1000, rate: Number(i.rate) };
    })
    .filter((l) => l.left > 0)
    .sort((a, b) => a.bill_date.localeCompare(b.bill_date) || Number(a.bill_no) - Number(b.bill_no));
}

/**
 * Earlier bills still not fully paid, as on the given bill. Money received (payments and goods
 * returns) is counted against the OLDEST amount first: old balance, then Bill 1, Bill 2 …
 * Returns the unpaid part of each (only those with something left), oldest first.
 */
export function unpaidBefore(all: Entry[], billId: string) {
  const live = all.filter((e) => !e.cancelled);
  const me = live.findIndex((e) => e.kind === 'bill' && e.id === billId);
  const before = me === -1 ? live : live.slice(0, me);
  const debts: { id: string; label: string; date: string; amount: number; left: number }[] = [];
  let credit = 0;
  for (const e of before) {
    if (e.kind === 'bill' || (e.kind === 'opening' && e.amount > 0)) debts.push({ id: e.id, label: e.kind === 'opening' ? 'Old balance' : e.label, date: e.date, amount: e.amount, left: e.amount });
    else if (e.kind === 'opening') credit += -e.amount; // an old advance
    else credit += e.amount; // payment or goods return
  }
  for (const d of debts) {
    const use = Math.min(d.left, credit);
    d.left = Math.round((d.left - use) * 100) / 100;
    credit -= use;
  }
  return { bills: debts.filter((d) => d.left > 0.009), advance: Math.round(credit * 100) / 100 };
}
