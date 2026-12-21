import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/admin';
import { balances } from '$lib/server/khata';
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
  // Catalogue picks: one per colour (stock goes down when billed); a design without colours is one pick (no stock count).
  const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  const active = (variants ?? []).filter((v) => v.is_active !== false && byId.has(v.product_id));
  const withColours = new Set(active.map((v) => v.product_id));
  const picks = [
    ...active.map((v) => {
      const p = byId.get(v.product_id)!;
      return { key: v.id, variant_id: v.id as string | null, sku: p.sku as string, colour: v.name as string, label: `${p.sku} · ${p.name} · ${v.name}`, stock: v.stock_quantity as number | null, rate: num(priceOf(p.id, v.id)) };
    }),
    ...(products ?? [])
      .filter((p) => !withColours.has(p.id))
      .map((p) => ({ key: p.id, variant_id: null, sku: p.sku as string, colour: '', label: `${p.sku} · ${p.name}`, stock: null, rate: num(priceOf(p.id, null)) }))
  ];
  // Current balance per customer (old balance included) so the form can show "previous balance" and the new total.
  const bal = await balances(supabase);
  const balanceOf = Object.fromEntries([...bal].map(([id, b]) => [id, b.balance]));
  return { parties: parties ?? [], picks, balances: balanceOf, party: url.searchParams.get('party') ?? '', today: new Date().toISOString().slice(0, 10) };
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
    const units = col('item_unit');
    const qtys = col('item_qty');
    const rates = col('item_rate');
    const discs = col('item_disc');
    const discTypes = col('item_disc_type');
    const values = { party_id, bill_date, notes, items: desc.map((d, i) => ({ description: d, variant_id: vids[i], unit: units[i] === 'kg' ? 'kg' : 'pcs', qty: qtys[i], rate: rates[i], disc: discs[i] ?? '', discType: discTypes[i] === 'pct' ? 'pct' : 'rs' })) };

    let message = '';
    if (!/^[0-9a-f-]{36}$/i.test(party_id)) message = 'Choose the customer.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bill_date)) message ||= 'Choose the bill date.';
    const items: { variant_id?: string; description: string; unit: string; qty: number; rate: number; list_rate?: number }[] = [];
    values.items.forEach((r, i) => {
      if (!r.description.trim() && !r.qty.trim() && !r.rate.trim()) return; // empty row
      if (r.variant_id && !r.qty.trim()) return; // a colour of the design with no quantity typed = not in the bill
      const qty = Number(r.qty);
      const rate = Number(r.rate);
      if (!r.description.trim()) message ||= `Line ${i + 1}: write or choose the item.`;
      else if (!(qty > 0)) message ||= `Line ${i + 1}: enter the quantity.`;
      else if (r.unit === 'pcs' && !Number.isInteger(qty)) message ||= `Line ${i + 1}: pieces must be a whole number (use Kg for weight).`;
      else if (!Number.isFinite(rate) || rate < 0 || r.rate.trim() === '') message ||= `Line ${i + 1}: enter the rate.`;
      else {
        // Discount: ₹ off per piece (or per kg) or % off. The bill keeps the old rate and charges the new one.
        const d = r.disc.trim() === '' ? 0 : Number(r.disc);
        const net = Math.round((r.discType === 'pct' ? rate * (1 - d / 100) : rate - d) * 100) / 100;
        if (!Number.isFinite(d) || d < 0) message ||= `Line ${i + 1}: enter a valid discount.`;
        else if (net < 0 || (r.discType === 'pct' && d > 100)) message ||= `Line ${i + 1}: discount is more than the rate.`;
        else items.push({ ...(/^[0-9a-z-]{36}$/i.test(r.variant_id ?? '') ? { variant_id: r.variant_id } : {}), description: r.description.trim().slice(0, 200), unit: r.unit, qty, rate: d > 0 ? net : rate, ...(d > 0 ? { list_rate: rate } : {}) });
      }
    });
    if (!items.length) message ||= 'Add at least one item.';
    if (message) return fail(400, { values, message });

    // More on the bill than in stock: the admin checked the shelf and ticked "add the extra" —
    // the missing pieces go into stock first (through admin_adjust_stock, with history), then the bill.
    if (form.get('add_stock') === '1') {
      const need = new Map<string, number>();
      for (const it of items) if (it.variant_id) need.set(it.variant_id, (need.get(it.variant_id) ?? 0) + it.qty);
      if (need.size) {
        const { data: vs } = await supabase.from('product_variants').select('id, stock_quantity').in('id', [...need.keys()]);
        for (const v of vs ?? []) {
          const extra = (need.get(v.id) ?? 0) - Number(v.stock_quantity ?? 0);
          if (extra <= 0) continue;
          const { error: se } = await supabase.rpc('admin_adjust_stock', { p_variant: v.id, p_type: 'add', p_qty: extra, p_reason: 'Extra stock found while billing' });
          if (se) {
            console.error('bill add stock', se.code, se.message);
            return fail(400, { values, message: 'The extra stock could not be added. Please try again.' });
          }
        }
      }
    }

    const { data: id, error } = await supabase.rpc('admin_create_credit_bill', { p: { party_id, bill_date, notes, items } });
    if (error) {
      console.error('credit bill', error.code, error.message);
      const m = /not enough stock: (\d+)/.exec(error.message);
      return fail(400, { values, message: m ? `Not enough stock for one of the items (only ${m[1]} left). Lower the quantity, or tick “I checked — add the extra to stock”.` : 'The bill could not be saved. Please check the items.' });
    }
    redirect(303, `/admin/khata/bill/${id}`);
  }
};
