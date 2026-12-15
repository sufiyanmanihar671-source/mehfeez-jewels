import { error } from '@sveltejs/kit';
import { dbFail, requireAdmin } from '$lib/server/admin';
import { getSettings } from '$lib/server/settings';
import { accountEntries, summaryAround } from '$lib/server/khata';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  const supabase = requireAdmin(locals);
  const { data: bill } = await supabase.from('credit_bills').select('*').eq('id', params.id).maybeSingle();
  if (!bill) error(404, 'Bill not found');
  const [{ data: items }, { data: party }, settings, all] = await Promise.all([
    supabase.from('credit_bill_items').select('line_no, description, unit, qty, rate, amount').eq('bill_id', params.id).order('line_no'),
    supabase.from('parties').select('id, name, phone, city, address, gstin').eq('id', bill.party_id).maybeSingle(),
    getSettings(supabase, true),
    accountEntries(supabase, bill.party_id)
  ]);
  return {
    bill,
    items: items ?? [],
    party,
    ...summaryAround(all, 'bill', bill.id),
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
