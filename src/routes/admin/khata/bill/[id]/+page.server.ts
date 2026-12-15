import { error } from '@sveltejs/kit';
import { dbFail, requireAdmin } from '$lib/server/admin';
import { getSettings } from '$lib/server/settings';
import { balances } from '$lib/server/khata';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  const supabase = requireAdmin(locals);
  const { data: bill } = await supabase.from('credit_bills').select('*').eq('id', params.id).maybeSingle();
  if (!bill) error(404, 'Bill not found');
  const [{ data: items }, { data: party }, settings, bal] = await Promise.all([
    supabase.from('credit_bill_items').select('line_no, description, qty, rate, amount').eq('bill_id', params.id).order('line_no'),
    supabase.from('parties').select('id, name, phone, city, address, gstin').eq('id', bill.party_id).maybeSingle(),
    getSettings(supabase, true),
    balances(supabase)
  ]);
  return {
    bill,
    items: items ?? [],
    party,
    balance: bal.get(bill.party_id)?.balance ?? 0,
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
