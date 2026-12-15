import { error, fail } from '@sveltejs/kit';
import { dbFail, requireAdmin } from '$lib/server/admin';
import { fieldErrors, formToObject } from '$lib/server/validation';
import { partySchema, paymentSchema, type Party } from '$lib/server/khata';
import type { Actions, PageServerLoad } from './$types';

type Bill = { id: string; bill_no: string; bill_date: string; total: number; status: string; created_at: string };
type Payment = { id: string; pay_date: string; amount: number; method: string; reference: string | null; notes: string | null; status: string; created_at: string };

export const load: PageServerLoad = async ({ locals, params }) => {
  const supabase = requireAdmin(locals);
  const { data: party } = await supabase.from('parties').select('*').eq('id', params.id).maybeSingle();
  if (!party) error(404, 'Customer not found');
  const [{ data: bills }, { data: pays }] = await Promise.all([
    supabase.from('credit_bills').select('id, bill_no, bill_date, total, status, created_at').eq('party_id', params.id),
    supabase.from('party_payments').select('id, pay_date, amount, method, reference, notes, status, created_at').eq('party_id', params.id)
  ]);

  // Statement: bills (+) and payments (−) by date, with a running balance. Cancelled rows are shown but not counted.
  type Line = { kind: 'bill' | 'pay'; id: string; date: string; at: string; label: string; plus: number; minus: number; cancelled: boolean; balance: number; method?: string; reference?: string | null; notes?: string | null };
  const lines: Line[] = [
    ...((bills ?? []) as Bill[]).map((b) => ({ kind: 'bill' as const, id: b.id, date: b.bill_date, at: b.created_at, label: `Bill No. ${b.bill_no}`, plus: Number(b.total), minus: 0, cancelled: b.status !== 'issued', balance: 0 })),
    ...((pays ?? []) as Payment[]).map((p) => ({ kind: 'pay' as const, id: p.id, date: p.pay_date, at: p.created_at, label: 'Payment', plus: 0, minus: Number(p.amount), cancelled: p.status !== 'received', balance: 0, method: p.method, reference: p.reference, notes: p.notes }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));
  let run = 0;
  for (const l of lines) {
    if (!l.cancelled) run += l.plus - l.minus;
    l.balance = run;
  }
  const billed = lines.filter((l) => !l.cancelled).reduce((a, l) => a + l.plus, 0);
  const paid = lines.filter((l) => !l.cancelled).reduce((a, l) => a + l.minus, 0);
  return { party: party as Party, lines: lines.reverse(), billed, paid, balance: run, today: new Date().toISOString().slice(0, 10) };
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
    if (!parsed.success) return fail(400, { edit: raw, editErrors: fieldErrors(parsed.error) });
    const { error: e } = await supabase.from('parties').update({ ...parsed.data, updated_at: new Date().toISOString() }).eq('id', params.id);
    if (e) return dbFail(e, raw);
    return { updated: true };
  }
};
