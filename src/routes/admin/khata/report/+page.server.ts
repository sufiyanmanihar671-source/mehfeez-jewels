import { requireAdmin } from '$lib/server/admin';
import { buildReport, type REvent, type RParty } from '$lib/salesReport';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PageServerLoad } from './$types';

/** Every row of a query, 1000 at a time (Supabase returns at most 1000 rows per request). */
async function all<T>(make: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 200000; from += 1000) {
    const { data, error } = await make(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase: SupabaseClient = requireAdmin(locals);
  const now = new Date();
  const current = now.getFullYear();
  const year = Math.min(2100, Math.max(2000, Number(url.searchParams.get('year')) || current));
  const m = Number(url.searchParams.get('month'));
  const month = Number.isInteger(m) && m >= 1 && m <= 12 ? m : 0;
  const partyParam = url.searchParams.get('party') ?? '';
  const party = /^[0-9a-z-]{36}$/i.test(partyParam) ? partyParam : '';

  // Admin's own session; RLS keeps all khata tables admin-only.
  const [parties, bills, pays, rets, items, retItems, costs] = await Promise.all([
    all<RParty>((f, t) => supabase.from('parties').select('id, name, city, opening_balance').order('name').range(f, t)),
    all<{ id: string; party_id: string; bill_date: string; total: number }>((f, t) => supabase.from('credit_bills').select('id, party_id, bill_date, total').eq('status', 'issued').order('id').range(f, t)),
    all<{ party_id: string; pay_date: string; amount: number }>((f, t) => supabase.from('party_payments').select('party_id, pay_date, amount').eq('status', 'received').order('id').range(f, t)),
    all<{ id: string; party_id: string; return_date: string; total: number }>((f, t) => supabase.from('credit_returns').select('id, party_id, return_date, total').eq('status', 'received').order('id').range(f, t)),
    all<{ id: string; bill_id: string; product_id: string | null; variant_id: string | null; qty: number; amount: number }>((f, t) => supabase.from('credit_bill_items').select('id, bill_id, product_id, variant_id, qty, amount').order('id').range(f, t)),
    all<{ return_id: string; bill_item_id: string; qty: number; amount: number }>((f, t) => supabase.from('credit_return_items').select('return_id, bill_item_id, qty, amount').order('return_id').range(f, t)),
    // Cost price per colour (admin-only) — used only to work out profit, never shown.
    all<{ variant_id: string; product_id: string; cost_price: number }>((f, t) => supabase.from('product_costs').select('variant_id, product_id, cost_price').order('variant_id').range(f, t))
  ]);
  const costOf = new Map(costs.map((c) => [c.variant_id, Number(c.cost_price)]));
  // A line billed by design (no colour): the design's cost = average of its colours' cost prices.
  const designSum = new Map<string, { t: number; n: number }>();
  for (const c of costs) {
    const d = designSum.get(c.product_id) ?? { t: 0, n: 0 };
    d.t += Number(c.cost_price);
    d.n += 1;
    designSum.set(c.product_id, d);
  }
  const designCost = (pid: string) => {
    const d = designSum.get(pid);
    return d && d.n ? d.t / d.n : undefined;
  };
  // Profit of one bill line: selling amount − qty × cost (only when the colour has a cost price).
  const lineProfit = new Map<string, { perPc: number | null }>();
  const billProfit = new Map<string, number>();
  for (const i of items) {
    const cost = i.variant_id ? costOf.get(i.variant_id) : i.product_id ? designCost(i.product_id) : undefined;
    const qty = Number(i.qty);
    const perPc = cost === undefined || !(qty > 0) ? null : Number(i.amount) / qty - cost;
    lineProfit.set(i.id, { perPc });
    if (perPc !== null) billProfit.set(i.bill_id, (billProfit.get(i.bill_id) ?? 0) + perPc * qty);
  }
  const returnProfit = new Map<string, number>();
  for (const r of retItems) {
    const perPc = lineProfit.get(r.bill_item_id)?.perPc;
    if (perPc !== null && perPc !== undefined) returnProfit.set(r.return_id, (returnProfit.get(r.return_id) ?? 0) + perPc * Number(r.qty));
  }
  const events: REvent[] = [
    ...bills.map((b) => ({ party_id: b.party_id, date: String(b.bill_date), kind: 'bill' as const, amount: Number(b.total), profit: billProfit.get(b.id) ?? 0 })),
    ...pays.map((p) => ({ party_id: p.party_id, date: String(p.pay_date), kind: 'pay' as const, amount: Number(p.amount) })),
    ...rets.map((r) => ({ party_id: r.party_id, date: String(r.return_date), kind: 'return' as const, amount: Number(r.total), profit: returnProfit.get(r.id) ?? 0 }))
  ];
  const report = buildReport(
    parties.map((p) => ({ ...p, opening_balance: Number(p.opening_balance ?? 0) })),
    events,
    { year, month, party, current }
  );
  return {
    ...report,
    year,
    month,
    party,
    partyName: parties.find((p) => p.id === party)?.name ?? '',
    parties: parties.map((p) => ({ id: p.id, name: p.name, city: p.city })),
    today: now.toISOString().slice(0, 10),
    thisMonth: now.getMonth() + 1,
    current
  };
};
