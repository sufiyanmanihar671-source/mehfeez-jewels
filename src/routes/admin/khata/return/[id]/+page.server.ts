import { error } from '@sveltejs/kit';
import { dbFail, requireAdmin } from '$lib/server/admin';
import { getSettings } from '$lib/server/settings';
import { accountEntries, summaryAround } from '$lib/server/khata';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  const supabase = requireAdmin(locals);
  const { data: ret } = await supabase.from('credit_returns').select('*').eq('id', params.id).maybeSingle();
  if (!ret) error(404, 'Return not found');
  const [{ data: items }, { data: party }, settings, all] = await Promise.all([
    supabase.from('credit_return_items').select('line_no, description, unit, qty, rate, amount, bill_item_id').eq('return_id', params.id).order('line_no'),
    supabase.from('parties').select('id, name, phone, city, address, gstin').eq('id', ret.party_id).maybeSingle(),
    getSettings(supabase, true),
    accountEntries(supabase, ret.party_id)
  ]);
  // Which bill each returned line came from.
  const billItemIds = (items ?? []).map((i) => i.bill_item_id);
  const { data: src } = billItemIds.length
    ? await supabase.from('credit_bill_items').select('id, bill:credit_bills(bill_no)').in('id', billItemIds)
    : { data: [] };
  const billNo = new Map(((src ?? []) as unknown as { id: string; bill: { bill_no: string } | null }[]).map((s) => [s.id, s.bill?.bill_no ?? '']));
  return {
    ret,
    items: (items ?? []).map((i) => ({ ...i, bill_no: billNo.get(i.bill_item_id) ?? '' })),
    party,
    ...summaryAround(all, 'return', ret.id),
    shop: { phone: settings.contact_phone, address: settings.address, logo: settings.logo_url }
  };
};

export const actions: Actions = {
  cancel: async ({ locals, params }) => {
    const supabase = requireAdmin(locals);
    const { error: e } = await supabase.rpc('admin_cancel_credit_return', { p_id: params.id });
    if (e) {
      const m = /not enough stock: (\d+)/.exec(e.message);
      if (m) return { message: `The returned pieces were already sold again (only ${m[1]} in stock), so this return cannot be cancelled.` };
      return dbFail(e);
    }
    return { cancelled: true };
  }
};
