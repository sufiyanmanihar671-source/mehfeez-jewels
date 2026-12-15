import { error, fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/admin';
import { goodsWithParty } from '$lib/server/khata';
import type { Actions, PageServerLoad } from './$types';

/** Goods still with the customer: every line of their issued bills minus what already came back. */
export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase = requireAdmin(locals);
  const partyId = url.searchParams.get('party') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(partyId)) error(400, 'Open goods return from a customer’s account.');
  const { data: party } = await supabase.from('parties').select('id, name, city').eq('id', partyId).maybeSingle();
  if (!party) error(404, 'Customer not found');
  const lines = await goodsWithParty(supabase, partyId);
  return { party, lines, today: new Date().toISOString().slice(0, 10) };
};

export const actions: Actions = {
  create: async ({ locals, request, url }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const party_id = url.searchParams.get('party') ?? '';
    const return_date = String(form.get('return_date') ?? '');
    const notes = String(form.get('notes') ?? '').slice(0, 500);
    const ids = form.getAll('item_id').map(String);
    const qtys = form.getAll('item_qty').map(String);
    const entered = Object.fromEntries(ids.map((id, i) => [id, qtys[i] ?? '']));
    const items = ids.map((id, i) => ({ bill_item_id: id, qty: Number(qtys[i]) })).filter((r) => qtys[ids.indexOf(r.bill_item_id)]?.trim() !== '' && r.qty !== 0);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(return_date)) return fail(400, { entered, message: 'Choose the return date.' });
    if (!items.length) return fail(400, { entered, message: 'Enter the quantity that came back for at least one item.' });
    if (items.some((r) => !(r.qty > 0))) return fail(400, { entered, message: 'Quantities must be more than 0.' });

    const { data: id, error: e } = await supabase.rpc('admin_create_credit_return', { p: { party_id, return_date, notes, items } });
    if (e) {
      console.error('credit return', e.code, e.message);
      const m = /only .+ is still with the customer|whole number/.exec(e.message);
      return fail(400, { entered, message: m ? `${e.message.replace(/^Line \d+: /, '')}.` : 'The return could not be saved. Please check the quantities.' });
    }
    redirect(303, `/admin/khata/return/${id}`);
  }
};
