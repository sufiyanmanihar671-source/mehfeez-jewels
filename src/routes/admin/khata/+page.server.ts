import { fail, redirect } from '@sveltejs/kit';
import { dbFail, requireAdmin } from '$lib/server/admin';
import { fieldErrors, formToObject } from '$lib/server/validation';
import { balances, partySchema, type Party } from '$lib/server/khata';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase = requireAdmin(locals);
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 60);
  const show = url.searchParams.get('show') === 'all' ? 'all' : 'due';
  const { data } = await supabase.from('parties').select('*').order('name').limit(2000);
  const bal = await balances(supabase);
  let parties = ((data ?? []) as Party[]).map((p) => ({ ...p, bal: bal.get(p.id) ?? { billed: 0, paid: 0, balance: 0, last_activity: null } }));
  const totalDue = parties.reduce((a, p) => a + Math.max(0, p.bal.balance), 0);
  const dueCount = parties.filter((p) => p.bal.balance > 0).length;
  if (q) {
    const t = q.toLowerCase();
    parties = parties.filter((p) => p.name.toLowerCase().includes(t) || (p.phone ?? '').includes(t) || (p.city ?? '').toLowerCase().includes(t));
  } else if (show === 'due') parties = parties.filter((p) => p.bal.balance !== 0);
  // Biggest balance first, then most recent activity.
  parties.sort((a, b) => b.bal.balance - a.bal.balance || String(b.bal.last_activity ?? '').localeCompare(String(a.bal.last_activity ?? '')));
  return { parties, totalDue, dueCount, allCount: data?.length ?? 0, q, show };
};

export const actions: Actions = {
  addParty: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const raw = formToObject(await request.formData());
    const parsed = partySchema.safeParse(raw);
    if (!parsed.success) {
      const errors = fieldErrors(parsed.error);
      return fail(400, { values: raw, errors, message: `Could not save: ${Object.values(errors)[0] ?? 'please check the details'}.` });
    }
    const { data, error } = await supabase.from('parties').insert(parsed.data).select('id').single();
    if (error) return dbFail(error, raw);
    redirect(303, `/admin/khata/${data.id}`);
  }
};
