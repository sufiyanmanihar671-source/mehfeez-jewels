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
  const [parties, bills, pays, rets] = await Promise.all([
    all<RParty>((f, t) => supabase.from('parties').select('id, name, city, opening_balance').order('name').range(f, t)),
    all<{ party_id: string; bill_date: string; total: number }>((f, t) => supabase.from('credit_bills').select('party_id, bill_date, total').eq('status', 'issued').order('id').range(f, t)),
    all<{ party_id: string; pay_date: string; amount: number }>((f, t) => supabase.from('party_payments').select('party_id, pay_date, amount').eq('status', 'received').order('id').range(f, t)),
    all<{ party_id: string; return_date: string; total: number }>((f, t) => supabase.from('credit_returns').select('party_id, return_date, total').eq('status', 'received').order('id').range(f, t))
  ]);
  const events: REvent[] = [
    ...bills.map((b) => ({ party_id: b.party_id, date: String(b.bill_date), kind: 'bill' as const, amount: Number(b.total) })),
    ...pays.map((p) => ({ party_id: p.party_id, date: String(p.pay_date), kind: 'pay' as const, amount: Number(p.amount) })),
    ...rets.map((r) => ({ party_id: r.party_id, date: String(r.return_date), kind: 'return' as const, amount: Number(r.total) }))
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
