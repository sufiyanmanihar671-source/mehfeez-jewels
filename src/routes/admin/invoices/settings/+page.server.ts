import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { requireAdmin, uploadImage } from '$lib/server/admin';
import { fieldErrors, formToObject } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

const text = (max: number) => z.string().trim().max(max, `Up to ${max} characters`).optional().transform((v) => (v ? v : null));

const schema = z.object({
  bank_name: text(120),
  bank_branch: text(120),
  bank_account_holder: text(120),
  bank_account_no: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v.replace(/\s/g, '') : null))
    .refine((v) => v === null || /^[0-9]{6,20}$/.test(v), 'Account number: 6 to 20 digits'),
  bank_ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), 'IFSC is 11 characters, like ICIC0001019'),
  upi_id: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[A-Za-z0-9._-]{2,64}@[A-Za-z]{2,32}$/.test(v), 'UPI ID looks like name@bank'),
  terms: text(600)
});

export const load: PageServerLoad = async ({ locals }) => {
  const supabase = requireAdmin(locals);
  const { data } = await supabase.from('invoice_settings').select('*').eq('id', 1).maybeSingle();
  return { current: data ?? null };
};

export const actions: Actions = {
  save: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const raw = formToObject(await request.formData());
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return fail(400, { values: raw, errors: fieldErrors(parsed.error) });
    const { error } = await supabase.from('invoice_settings').update(parsed.data).eq('id', 1);
    if (error) return fail(400, { values: raw, errors: {}, message: 'Could not save. Please check the values.' });
    return { saved: true };
  },
  image: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const field = String(form.get('field'));
    if (field !== 'signature_url' && field !== 'upi_qr_url') return fail(400, { message: 'Invalid field' });
    if (form.get('remove') === '1') {
      await supabase.from('invoice_settings').update({ [field]: null }).eq('id', 1);
      return { saved: true };
    }
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) return fail(400, { message: 'Choose an image.' });
    const up = await uploadImage(supabase, 'site-assets', file, field === 'signature_url' ? 'signature' : 'upi-qr');
    if ('error' in up) return fail(400, { message: up.error });
    const { error } = await supabase.from('invoice_settings').update({ [field]: up.url }).eq('id', 1);
    if (error) return fail(400, { message: 'Could not save the image.' });
    return { saved: true };
  }
};
