import { error, fail } from '@sveltejs/kit';
import { dbFail, requireAdmin } from '$lib/server/admin';
import { fieldErrors, formToObject } from '$lib/server/validation';
import { accountEntries, goodsWithParty, partySchema, paymentSchema, sign, type Party } from '$lib/server/khata';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  const supabase = requireAdmin(locals);
  const { data: party } = await supabase.from('parties').select('*').eq('id', params.id).maybeSingle();
  if (!party) error(404, 'Customer not found');
  const [all, { data: pays }] = await Promise.all([
    accountEntries(supabase, params.id),
    supabase.from('party_payments').select('id, method, reference, notes').eq('party_id', params.id)
  ]);
  const payInfo = new Map((pays ?? []).map((p) => [p.id, p]));

  // Statement: bills (+), payments and returns (−) by date with a running balance. Cancelled rows are shown but not counted.
  let run = 0;
  const lines = all.map((e) => {
    if (!e.cancelled) run += sign(e);
    const pi = e.kind === 'pay' ? payInfo.get(e.id) : undefined;
    return { ...e, plus: e.signed > 0 ? e.signed : 0, minus: e.signed < 0 ? -e.signed : 0, balance: run, method: pi?.method, reference: pi?.reference, notes: pi?.notes };
  });
  const live = all.filter((e) => !e.cancelled);
  const billed = live.filter((e) => e.kind === 'bill').reduce((a, e) => a + e.amount, 0);
  const paid = live.filter((e) => e.kind === 'pay').reduce((a, e) => a + e.amount, 0);
  const returned = live.filter((e) => e.kind === 'return').reduce((a, e) => a + e.amount, 0);

  // Goods still with the customer (given − returned), per bill line.
  const goods = await goodsWithParty(supabase, params.id);
  return { party: party as Party, lines: lines.reverse(), billed, paid, returned, balance: run, goods, today: new Date().toISOString().slice(0, 10) };
};

export const actions: Actions = {
  pay: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const raw = formToObject(await request.formData());
    const parsed = paymentSchema.safeParse(raw);
    if (!parsed.success) return fail(400, { pay: raw, payErrors: fieldErrors(parsed.error) });
    const d = parsed.data;
    const { error: e } = await supabase.rpc('admin_add_payment', {
      p_party: params.id,
      p_amount: d.amount,
      p_date: d.pay_date,
      p_method: d.method,
      p_reference: d.reference,
      p_notes: d.notes
    });
    if (e) return dbFail(e, raw);
    return { paid: d.amount };
  },
  cancelPayment: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const id = String((await request.formData()).get('id') ?? '');
    const { error: e } = await supabase.rpc('admin_cancel_payment', { p_id: id });
    if (e) return dbFail(e);
    return { cancelled: true };
  },
  update: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const raw = formToObject(await request.formData());
    const parsed = partySchema.safeParse(raw);
    if (!parsed.success) {
      const editErrors = fieldErrors(parsed.error);
      return fail(400, { edit: raw, editErrors, message: `Could not save: ${Object.values(editErrors)[0] ?? 'please check the details'}.` });
    }
    const { error: e } = await supabase.from('parties').update({ ...parsed.data, updated_at: new Date().toISOString() }).eq('id', params.id);
    if (e) return dbFail(e, raw);
    return { updated: true };
  }
};
