import { error } from '@sveltejs/kit';
import { dbFail, requireAdmin } from '$lib/server/admin';
import { getSettings } from '$lib/server/settings';
import { accountEntries, summaryAround, unpaidBefore } from '$lib/server/khata';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  const supabase = requireAdmin(locals);
  const { data: bill } = await supabase.from('credit_bills').select('*').eq('id', params.id).maybeSingle();
  if (!bill) error(404, 'Bill not found');
  const [{ data: items }, { data: party }, settings, all] = await Promise.all([
    supabase.from('credit_bill_items').select('id, line_no, description, unit, qty, rate, list_rate, amount').eq('bill_id', params.id).order('line_no'),
    supabase.from('parties').select('id, name, phone, city, address, gstin').eq('id', bill.party_id).maybeSingle(),
    getSettings(supabase, true),
    accountEntries(supabase, bill.party_id)
  ]);
  // Goods returned from THIS bill's lines (shown on this bill, never again on the next one).
  const itemIds = (items ?? []).map((i) => i.id);
  const { data: back } = itemIds.length
    ? await supabase
        .from('credit_return_items')
        .select('return_id, line_no, description, unit, qty, rate, amount, ret:credit_returns(id, return_no, return_date, status)')
        .in('bill_item_id', itemIds)
    : { data: [] };
  type Back = { return_id: string; line_no: number; description: string; unit: string; qty: number; rate: number; amount: number; ret: { id: string; return_no: string; return_date: string; status: string } | null };
  const byReturn = new Map<string, { id: string; return_no: string; date: string; amount: number; lines: Back[] }>();
  for (const r of (back ?? []) as unknown as Back[]) {
    if (!r.ret || r.ret.status !== 'received') continue;
    const g = byReturn.get(r.return_id) ?? { id: r.ret.id, return_no: r.ret.return_no, date: r.ret.return_date, amount: 0, lines: [] };
    g.amount += Number(r.amount);
    g.lines.push(r);
    byReturn.set(r.return_id, g);
  }
  const returns = [...byReturn.values()].sort((a, b) => a.date.localeCompare(b.date) || Number(a.return_no) - Number(b.return_no));
  const sum = summaryAround(all, 'bill', bill.id);
  // The LATEST bill keeps itself up to date: payments received after it (and goods returned
  // from older bills after it) are listed on it, so its last line is always today's balance.
  // An older bill stays as it was — later payments show on the next bill instead.
  const latest = !sum.hasNextBill && bill.status === 'issued';
  const ownReturnIds = new Set(returns.map((r) => r.id));
  const paidAfter = latest ? sum.after.filter((e) => e.kind === 'pay') : [];
  const otherReturnsAfter = latest ? sum.after.filter((e) => e.kind === 'return' && !ownReturnIds.has(e.id)) : [];
  // On the latest bill, the previous balance is shown as the earlier bills still unpaid.
  const unpaid = latest ? unpaidBefore(all, bill.id) : null;
  return {
    latest,
    unpaid,
    paidAfter,
    otherReturnsAfter,
    returns,
    returnedTotal: returns.reduce((a, r) => a + r.amount, 0),
    bill,
    items: items ?? [],
    party,
    ...sum,
    shop: { phone: settings.contact_phone, address: settings.address, logo: settings.logo_url }
  };
};

export const actions: Actions = {
  cancel: async ({ locals, params }) => {
    const supabase = requireAdmin(locals);
    const { error: e } = await supabase.rpc('admin_cancel_credit_bill', { p_id: params.id });
    if (e) {
      if (/returns first/i.test(e.message)) return { message: 'This bill has goods returns. Cancel those returns first (open them from the customer’s statement).' };
      return dbFail(e);
    }
    return { cancelled: true };
  }
};
