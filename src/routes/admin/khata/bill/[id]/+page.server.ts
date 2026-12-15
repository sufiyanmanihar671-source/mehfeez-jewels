import { error } from '@sveltejs/kit';
import { dbFail, requireAdmin } from '$lib/server/admin';
import { getSettings } from '$lib/server/settings';
import type { Actions, PageServerLoad } from './$types';

/** How many earlier entries to list on a bill; anything older is one "earlier balance" line. */
const SHOW_EARLIER = 12;

type Entry = { kind: 'bill' | 'pay'; id: string; date: string; at: string; label: string; amount: number };

export const load: PageServerLoad = async ({ locals, params }) => {
  const supabase = requireAdmin(locals);
  const { data: bill } = await supabase.from('credit_bills').select('*').eq('id', params.id).maybeSingle();
  if (!bill) error(404, 'Bill not found');
  const [{ data: items }, { data: party }, settings, { data: bills }, { data: pays }] = await Promise.all([
    supabase.from('credit_bill_items').select('line_no, description, qty, rate, amount').eq('bill_id', params.id).order('line_no'),
    supabase.from('parties').select('id, name, phone, city, address, gstin').eq('id', bill.party_id).maybeSingle(),
    getSettings(supabase, true),
    supabase.from('credit_bills').select('id, bill_no, bill_date, total, status, created_at').eq('party_id', bill.party_id),
    supabase.from('party_payments').select('id, pay_date, amount, method, reference, status, created_at').eq('party_id', bill.party_id)
  ]);

  const METHOD: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank', cheque: 'Cheque', other: 'Other' };
  // The customer's whole account in date order (cancelled entries do not count).
  const all: Entry[] = [
    ...(bills ?? []).filter((b) => b.status === 'issued' || b.id === bill.id).map((b) => ({ kind: 'bill' as const, id: b.id, date: b.bill_date, at: b.created_at, label: `Bill No. ${b.bill_no}`, amount: Number(b.total) })),
    ...(pays ?? []).filter((p) => p.status === 'received').map((p) => ({
      kind: 'pay' as const,
      id: p.id,
      date: p.pay_date,
      at: p.created_at,
      label: `Payment · ${METHOD[p.method] ?? p.method}${p.reference ? ` · ${p.reference}` : ''}`,
      amount: Number(p.amount)
    }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));

  const me = all.findIndex((e) => e.kind === 'bill' && e.id === bill.id);
  const before = all.slice(0, me);
  const nextBill = all.findIndex((e, i) => i > me && e.kind === 'bill');
  const after = all.slice(me + 1, nextBill === -1 ? undefined : nextBill).filter((e) => e.kind === 'pay');
  const sign = (e: Entry) => (e.kind === 'bill' ? e.amount : -e.amount);

  const previous = before.reduce((a, e) => a + sign(e), 0);
  const hidden = before.slice(0, Math.max(0, before.length - SHOW_EARLIER));
  const earlier = { balance: hidden.reduce((a, e) => a + sign(e), 0), count: hidden.length };
  const cancelled = bill.status !== 'issued';
  const thisBill = cancelled ? 0 : Number(bill.total);
  const totalDue = previous + thisBill;
  const paidSince = after.reduce((a, e) => a + e.amount, 0);
  const balanceNow = all.filter((e) => !(e.kind === 'bill' && e.id === bill.id && cancelled)).reduce((a, e) => a + sign(e), 0);

  return {
    bill,
    items: items ?? [],
    party,
    previousLines: before.slice(-SHOW_EARLIER),
    earlier,
    previous,
    totalDue,
    after,
    paidSince,
    afterBalance: totalDue - paidSince,
    hasNextBill: nextBill !== -1,
    balanceNow,
    shop: { phone: settings.contact_phone, address: settings.address, logo: settings.logo_url }
  };
};

export const actions: Actions = {
  cancel: async ({ locals, params }) => {
    const supabase = requireAdmin(locals);
    const { error: e } = await supabase.rpc('admin_cancel_credit_bill', { p_id: params.id });
    if (e) return dbFail(e);
    return { cancelled: true };
  }
};
