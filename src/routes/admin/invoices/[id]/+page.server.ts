import { error, fail } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/admin';
import { getSettings } from '$lib/server/settings';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  const supabase = requireAdmin(locals);
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) error(404, 'Invoice not found');
  const { data: invoice } = await supabase.from('invoices').select('*').eq('id', params.id).maybeSingle();
  if (!invoice) error(404, 'Invoice not found');
  const { data: items } = await supabase.from('invoice_items').select('*').eq('invoice_id', params.id).order('line_no');
  const settings = await getSettings(supabase, true);
  const { data: bill } = await supabase.from('invoice_settings').select('*').eq('id', 1).maybeSingle();
  return { invoice, items: items ?? [], logo: settings.logo_url ?? '/brand/mehfeez-jewels-burgundy.png', bill: bill ?? null };
};

export const actions: Actions = {
  cancel: async ({ locals, params }) => {
    const supabase = requireAdmin(locals);
    const { error: e } = await supabase.rpc('admin_cancel_invoice', { p_id: params.id });
    if (e) return fail(400, { message: 'The invoice could not be cancelled.' });
    return { cancelled: true };
  }
};
