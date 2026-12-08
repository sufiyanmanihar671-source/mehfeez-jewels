import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/admin';
import { getSettings } from '$lib/server/settings';
import { fieldErrors, formToObject, invoiceItemSchema, invoiceSchema } from '$lib/server/validation';
import { stateName } from '$lib/gst';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  const supabase = requireAdmin(locals);
  const settings = await getSettings(supabase, true);
  // Earlier customers (so a repeat customer is one tap) and product names (for the item box).
  const { data: past } = await supabase
    .from('invoices')
    .select('buyer_name, buyer_gstin, buyer_state_code, buyer_address, buyer_phone')
    .order('created_at', { ascending: false })
    .limit(200);
  const seen = new Set<string>();
  const buyers = (past ?? []).filter((b) => {
    const k = b.buyer_name.toLowerCase();
    return seen.has(k) ? false : (seen.add(k), true);
  });
  const { data: products } = await supabase.from('products').select('name').order('name').limit(300);
  return {
    gstin: settings.gstin ?? null,
    sellerState: (settings.gstin ?? '').slice(0, 2),
    buyers,
    productNames: (products ?? []).map((p) => p.name),
    today: new Date().toISOString().slice(0, 10)
  };
};

export const actions: Actions = {
  create: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const raw = formToObject(form);
    const rows = form.getAll('item_description').map((_, i) => ({
      description: String(form.getAll('item_description')[i] ?? ''),
      hsn: String(form.getAll('item_hsn')[i] ?? ''),
      qty: String(form.getAll('item_qty')[i] ?? ''),
      rate: String(form.getAll('item_rate')[i] ?? ''),
      gst_rate: String(form.getAll('item_gst')[i] ?? '3')
    }));
    const values = { ...raw, items: rows };

    const parsed = invoiceSchema.safeParse(raw);
    const errors: Record<string, string> = parsed.success ? {} : fieldErrors(parsed.error);
    const items: ReturnType<typeof invoiceItemSchema.parse>[] = [];
    // A completely empty row is ignored; a half-filled one is an error.
    rows.forEach((r, i) => {
      if (!r.description.trim() && !r.qty.trim() && !r.rate.trim()) return;
      const it = invoiceItemSchema.safeParse(r);
      if (it.success) items.push(it.data);
      else errors.items ??= `Item ${i + 1}: ${it.error.issues[0].message}`;
    });
    if (!items.length && !errors.items) errors.items = 'Add at least one item with a quantity and rate';
    if (!parsed.success || Object.keys(errors).length) return fail(400, { values, errors });

    const d = parsed.data;
    const { data: id, error } = await supabase.rpc('admin_create_invoice', {
      p: {
        invoice_date: d.invoice_date,
        buyer_name: d.buyer_name,
        buyer_gstin: d.buyer_gstin,
        buyer_address: d.buyer_address,
        buyer_phone: d.buyer_phone,
        buyer_state_code: d.buyer_state_code,
        buyer_state: stateName(d.buyer_state_code),
        notes: d.notes,
        items
      }
    });
    if (error || !id) {
      console.error('create invoice', error?.code, error?.message);
      return fail(400, { values, errors: {}, message: error?.message?.includes('GST number') ? error.message : 'The invoice could not be saved. Please check the details and try again.' });
    }
    redirect(303, `/admin/invoices/${id}`);
  }
};
