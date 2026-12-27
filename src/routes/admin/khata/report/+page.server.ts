import { requireAdmin } from '$lib/server/admin';
import { buildReport, type REvent, type RParty } from '$lib/salesReport';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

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
    all<{ id: string; bill_id: string; product_id: string | null; variant_id: string | null; description: string; unit: string | null; qty: number; rate: number; list_rate: number | null; amount: number; no_cost: boolean | null; profit: boolean | null }>((f, t) => supabase.from('credit_bill_items').select('id, bill_id, product_id, variant_id, description, unit, qty, rate, list_rate, amount, no_cost, profit').order('id').range(f, t)),
    all<{ return_id: string; bill_item_id: string; unit: string | null; qty: number; amount: number }>((f, t) => supabase.from('credit_return_items').select('return_id, bill_item_id, unit, qty, amount').order('return_id').range(f, t)),
    // Cost price per colour (admin-only) — used only to work out profit, never shown.
    all<{ variant_id: string; product_id: string; cost_price: number }>((f, t) => supabase.from('product_costs').select('variant_id, product_id, cost_price').order('variant_id').range(f, t))
  ]);
  // Profit margin % for piece items with no cost price (Admin-only setting, shown on this page).
  const { data: inv } = await supabase.from('invoice_settings').select('profit_margin, profit_words').eq('id', 1).maybeSingle();
  // Profit only for piece items whose name has one of these words (e.g. "necklace"); others are sales only.
  const profitWords = String(inv?.profit_words ?? 'necklace');
  const words = profitWords.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
  const counts = (name: string) => !words.length || words.some((w) => name.toLowerCase().includes(w));
  const margin = inv?.profit_margin === null || inv?.profit_margin === undefined ? 40 : Number(inv.profit_margin);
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
  // Profit of one bill line (per piece): selling rate − cost. Cost = the cost price in Products,
  // else price before discount × (100 − margin)%. Kg lines add no profit; their sale is counted apart.
  const lineProfit = new Map<string, { perPc: number | null; kg: boolean; noCost?: boolean; price?: number }>();
  const billNoCost = new Map<string, number>();
  const billProfit = new Map<string, number>();
  const billKg = new Map<string, { amt: number; qty: number }>();
  for (const i of items) {
    const qty = Number(i.qty);
    if (i.unit === 'kg') {
      lineProfit.set(i.id, { perPc: null, kg: true });
      const k = billKg.get(i.bill_id) ?? { amt: 0, qty: 0 };
      k.amt += Number(i.amount);
      k.qty += qty;
      billKg.set(i.bill_id, k);
      continue;
    }
    // The bill's Profit tick decides; older lines (no tick saved) follow the profit words / "cost not known".
    const salesOnly = i.profit === false || ((i.profit === null || i.profit === undefined) && (i.no_cost || !counts(String(i.description ?? ''))));
    if (salesOnly) {
      // "Cost not known": the sale counts, profit does not.
      lineProfit.set(i.id, { perPc: null, kg: false, noCost: true, price: qty > 0 ? Number(i.amount) / qty : 0 });
      billNoCost.set(i.bill_id, (billNoCost.get(i.bill_id) ?? 0) + Number(i.amount));
      continue;
    }
    const known = i.variant_id ? costOf.get(i.variant_id) : i.product_id ? designCost(i.product_id) : undefined;
    const list = i.list_rate === null || i.list_rate === undefined ? Number(i.rate) : Number(i.list_rate);
    const cost = known ?? list * (1 - margin / 100);
    const perPc = qty > 0 ? Number(i.amount) / qty - cost : null;
    lineProfit.set(i.id, { perPc, kg: false });
    if (perPc !== null) billProfit.set(i.bill_id, (billProfit.get(i.bill_id) ?? 0) + perPc * qty);
  }
  const returnProfit = new Map<string, number>();
  const returnKg = new Map<string, { amt: number; qty: number }>();
  const returnNoCost = new Map<string, number>();
  for (const r of retItems) {
    const lp = lineProfit.get(r.bill_item_id);
    if (lp?.kg || r.unit === 'kg') {
      const k = returnKg.get(r.return_id) ?? { amt: 0, qty: 0 };
      k.amt += Number(r.amount);
      k.qty += Number(r.qty);
      returnKg.set(r.return_id, k);
    } else if (lp?.noCost) returnNoCost.set(r.return_id, (returnNoCost.get(r.return_id) ?? 0) + Number(r.amount));
    else if (lp?.perPc !== null && lp?.perPc !== undefined) returnProfit.set(r.return_id, (returnProfit.get(r.return_id) ?? 0) + lp.perPc * Number(r.qty));
  }
  const events: REvent[] = [
    ...bills.map((b) => ({ party_id: b.party_id, date: String(b.bill_date), kind: 'bill' as const, amount: Number(b.total), profit: billProfit.get(b.id) ?? 0, kgAmount: billKg.get(b.id)?.amt ?? 0, kgQty: billKg.get(b.id)?.qty ?? 0, noCost: billNoCost.get(b.id) ?? 0 })),
    ...pays.map((p) => ({ party_id: p.party_id, date: String(p.pay_date), kind: 'pay' as const, amount: Number(p.amount) })),
    ...rets.map((r) => ({ party_id: r.party_id, date: String(r.return_date), kind: 'return' as const, amount: Number(r.total), profit: returnProfit.get(r.id) ?? 0, kgAmount: returnKg.get(r.id)?.amt ?? 0, kgQty: returnKg.get(r.id)?.qty ?? 0, noCost: returnNoCost.get(r.id) ?? 0 }))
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
    current,
    margin,
    profitWords
  };
};

export const actions: Actions = {
  // Admin sets the default profit margin % (admin-only table).
  margin: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const m = Number(form.get('margin'));
    if (!Number.isFinite(m) || m < 0 || m > 95) return fail(400, { marginError: 'Enter a margin between 0 and 95%.' });
    const { error } = await supabase.from('invoice_settings').update({ profit_margin: Math.round(m * 100) / 100 }).eq('id', 1);
    if (error) return fail(400, { marginError: 'Could not save. Please try again.' });
    const words = String(form.get('words') ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);
    if (form.has('words')) {
      const { error: we } = await supabase.from('invoice_settings').update({ profit_words: words }).eq('id', 1);
      if (we) return fail(400, { marginError: 'Could not save. Please try again.' });
    }
    return { marginSaved: true };
  }
};
