import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/admin';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase = requireAdmin(locals);
  const [{ data: parties }, { data: products }, { data: variants }, { data: prices }] = await Promise.all([
    supabase.from('parties').select('id, name, city, phone').order('name').limit(2000),
    supabase.from('products').select('id, name, sku').order('name').limit(2000),
    supabase.from('product_variants').select('id, product_id, name, stock_quantity, is_active').order('sort_order').limit(5000),
    // Admin's own session (RLS: admins read prices) — used only to pre-fill the rate.
    supabase.from('product_prices').select('product_id, variant_id, price').limit(10000)
  ]);
  const priceOf = (pid: string, vid: string | null) =>
    prices?.find((p) => p.product_id === pid && p.variant_id === vid)?.price ?? prices?.find((p) => p.product_id === pid && !p.variant_id)?.price ?? null;
  const byId = new Map((products ?? []).map((p) => [p.id, p]));
  // Catalogue picks: one per colour (stock goes down when billed).
  const picks = (variants ?? [])
    .filter((v) => v.is_active !== false && byId.has(v.product_id))
    .map((v) => {
      const p = byId.get(v.product_id)!;
      return {
        variant_id: v.id,
        label: `${p.sku} · ${p.name} · ${v.name}`,
        stock: v.stock_quantity as number | null,
        rate: priceOf(p.id, v.id) === null ? null : Number(priceOf(p.id, v.id))
      };
    });
  return { parties: parties ?? [], picks, party: url.searchParams.get('party') ?? '', today: new Date().toISOString().slice(0, 10) };
};

export const actions: Actions = {
  create: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const party_id = String(form.get('party_id') ?? '');
    const bill_date = String(form.get('bill_date') ?? '');
    const notes = String(form.get('notes') ?? '').slice(0, 500);
    const col = (k: string) => form.getAll(k).map((x) => String(x));
    const desc = col('item_description');
    const vids = col('item_variant');
    const qtys = col('item_qty');
    const rates = col('item_rate');
    const values = { party_id, bill_date, notes, items: desc.map((d, i) => ({ description: d, variant_id: vids[i], qty: qtys[i], rate: rates[i] })) };

    let message = '';
    if (!/^[0-9a-f-]{36}$/i.test(party_id)) message = 'Choose the customer.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bill_date)) message ||= 'Choose the bill date.';
    const items: { variant_id?: string; description: string; qty: number; rate: number }[] = [];
    values.items.forEach((r, i) => {
      if (!r.description.trim() && !r.qty.trim() && !r.rate.trim()) return; // empty row
      const qty = Number(r.qty);
      const rate = Number(r.rate);
      if (!r.description.trim()) message ||= `Line ${i + 1}: write or choose the item.`;
      else if (!Number.isInteger(qty) || qty < 1) message ||= `Line ${i + 1}: quantity must be a whole number.`;
      else if (!Number.isFinite(rate) || rate < 0 || r.rate.trim() === '') message ||= `Line ${i + 1}: enter the rate.`;
      else items.push({ ...(/^[0-9a-f-]{36}$/i.test(r.variant_id ?? '') ? { variant_id: r.variant_id } : {}), description: r.description.trim().slice(0, 200), qty, rate });
    });
    if (!items.length) message ||= 'Add at least one item.';
    if (message) return fail(400, { values, message });

    const { data: id, error } = await supabase.rpc('admin_create_credit_bill', { p: { party_id, bill_date, notes, items } });
    if (error) {
      console.error('credit bill', error.code, error.message);
      const m = /not enough stock: (\d+)/.exec(error.message);
      return fail(400, { values, message: m ? `Not enough stock for one of the items (only ${m[1]} left). Lower the quantity.` : 'The bill could not be saved. Please check the items.' });
    }
    redirect(303, `/admin/khata/bill/${id}`);
  }
};
