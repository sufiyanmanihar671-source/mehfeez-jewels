import { fail } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/admin';
import type { Actions, PageServerLoad } from './$types';

/** Bill shortcuts: a code typed in a bill's item box turns into words ("ns" → "Necklace Set"). Admin-only. */
export const load: PageServerLoad = async ({ locals }) => {
  const supabase = requireAdmin(locals);
  const { data } = await supabase.from('bill_shortcuts').select('code, name').order('code');
  return { shortcuts: data ?? [] };
};

const clean = (form: FormData) => ({
  code: String(form.get('code') ?? '').trim().toLowerCase(),
  name: String(form.get('name') ?? '').trim().replace(/\s+/g, ' ')
});
const check = (v: { code: string; name: string }) =>
  !/^[a-z0-9]{1,10}$/.test(v.code) ? 'Code: letters/numbers only, no spaces (up to 10).' : !v.name || v.name.length > 80 ? 'Write the full name (up to 80 letters).' : '';

export const actions: Actions = {
  save: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const v = clean(form);
    const old = String(form.get('old') ?? '').trim().toLowerCase();
    const msg = check(v);
    if (msg) return fail(400, { message: msg, values: v });
    if (old && old !== v.code) await supabase.from('bill_shortcuts').delete().eq('code', old);
    const { error } = await supabase.from('bill_shortcuts').upsert(v, { onConflict: 'code' });
    if (error) return fail(400, { message: 'Could not save. Please try again.', values: v });
    return { saved: v.code };
  },
  remove: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const code = String((await request.formData()).get('code') ?? '').trim().toLowerCase();
    if (!code) return fail(400, { message: 'Choose a shortcut.' });
    const { error } = await supabase.from('bill_shortcuts').delete().eq('code', code);
    if (error) return fail(400, { message: 'Could not delete. Please try again.' });
    return { removed: code };
  }
};
