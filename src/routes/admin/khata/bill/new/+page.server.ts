import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/admin';
import { balances } from '$lib/server/khata';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase = requireAdmin(locals);
  const [{ data: parties }, { data: products }, { data: prices }] = await Promise.all([
    supabase.from('parties').select('id, name, city, phone').order('name').limit(2000),
    supabase.from('products').select('id, name, sku').order('name').limit(5000),
    // Admin's own session (RLS: admins read prices) — used only to pre-fill the rate.
    supabase.from('product_prices').select('product_id, variant_id, price').limit(20000)
  ]);
  // Bills are made by DESIGN: one pick per design (all colours share one price), no colour lines
  // and no stock count. Rate = the design's price (or its colours' price).
  const rateOf = new Map<string, number>();
  for (const pr of prices ?? []) {
    if (!rateOf.has(pr.product_id) || pr.variant_id === null) rateOf.set(pr.product_id, Number(pr.price));
  }
  const picks = (products ?? []).map((p) => ({
    key: p.id as string,
    product_id: p.id as string,
    variant_id: null as string | null,
    sku: p.sku as string,
    colour: '',
    label: `${p.sku} · ${p.name}`,
    stock: null as number | null,
    rate: rateOf.get(p.id) ?? null
  }));
  // Shortcut: names typed by hand on earlier bills (not catalogue designs), newest first, with the
  // last rate (price before any discount) and unit — picked from the suggestion list, they fill in.
  const { data: past } = await supabase
    .from('credit_bill_items')
    .select('description, unit, rate, list_rate, bill:credit_bills(created_at)')
    .is('product_id', null)
    .is('variant_id', null)
    .limit(3000);
  type Past = { description: string; unit: string | null; rate: number; list_rate: number | null; bill: { created_at: string } | null };
  const recent: { name: string; unit: 'pcs' | 'kg'; rate: number }[] = [];
  const seen = new Set<string>();
  for (const it of ((past ?? []) as unknown as Past[]).sort((x, y) => String(y.bill?.created_at ?? '').localeCompare(String(x.bill?.created_at ?? '')))) {
    const k = it.description.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    recent.push({ name: it.description.trim(), unit: it.unit === 'kg' ? 'kg' : 'pcs', rate: Number(it.list_rate ?? it.rate) });
    if (recent.length >= 500) break;
  }

  // Shortcuts typed in the item box ("ns" → "Necklace Set"), edited in Admin > Udhaar khata > Shortcuts.
  const [{ data: shortcuts }, { data: inv }] = await Promise.all([
    supabase.from('bill_shortcuts').select('code, name').limit(500),
    supabase.from('invoice_settings').select('profit_words').eq('id', 1).maybeSingle()
  ]);

  // Edit mode (?edit=<bill id>): the bill's lines come back into the form; the same bill number is kept.
  const editId = url.searchParams.get('edit') ?? '';
  let edit: { id: string; bill_no: string; party_id: string; bill_date: string; notes: string; total: number; items: { description: string; unit: string; qty: number; rate: number; list_rate: number | null; profit: boolean | null }[] } | null = null;
  if (/^[0-9a-z-]{36}$/i.test(editId)) {
    const [{ data: eb }, { data: ei }] = await Promise.all([
      supabase.from('credit_bills').select('id, bill_no, party_id, bill_date, notes, status, total').eq('id', editId).maybeSingle(),
      supabase.from('credit_bill_items').select('description, unit, qty, rate, list_rate, profit, line_no').eq('bill_id', editId).order('line_no')
    ]);
    if (eb && eb.status === 'issued') {
      edit = {
        id: eb.id,
        bill_no: String(eb.bill_no),
        party_id: eb.party_id,
        bill_date: String(eb.bill_date),
        notes: eb.notes ?? '',
        total: Number(eb.total),
        items: (ei ?? []).map((x) => ({ description: x.description, unit: x.unit === 'kg' ? 'kg' : 'pcs', qty: Number(x.qty), rate: Number(x.rate), list_rate: x.list_rate == null ? null : Number(x.list_rate), profit: x.profit ?? null }))
      };
    }
  }

  // Current balance per customer (old balance included) so the form can show "previous balance" and the new total.
  const bal = await balances(supabase);
  const balanceOf = Object.fromEntries([...bal].map(([id, b]) => [id, b.balance]));
  return { edit, parties: parties ?? [], picks, recent, shortcuts: shortcuts ?? [], profitWords: String(inv?.profit_words ?? 'necklace'), balances: balanceOf, party: url.searchParams.get('party') ?? '', today: new Date().toISOString().slice(0, 10) };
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
    const pids = col('item_product');
    const units = col('item_unit');
    const qtys = col('item_qty');
    const rates = col('item_rate');
    const discs = col('item_disc');
    const discTypes = col('item_disc_type');
    const profits = col('item_profit');
    const values = { party_id, bill_date, notes, items: desc.map((d, i) => ({ description: d, variant_id: vids[i], product_id: pids[i] ?? '', unit: units[i] === 'kg' ? 'kg' : 'pcs', qty: qtys[i], rate: rates[i], disc: discs[i] ?? '', discType: 'pct' as const, profit: profits[i] === '1' ? true : profits[i] === '0' ? false : undefined })) };

    let message = '';
    if (!/^[0-9a-f-]{36}$/i.test(party_id)) message = 'Choose the customer.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bill_date)) message ||= 'Choose the bill date.';
    const items: { variant_id?: string; product_id?: string; description: string; unit: string; qty: number; rate: number; list_rate?: number; profit?: boolean }[] = [];
    values.items.forEach((r, i) => {
      if (!r.qty.trim() && !r.rate.trim()) return; // empty row (a new row already says "Necklace Set")
      if (r.variant_id && !r.qty.trim()) return; // a colour of the design with no quantity typed = not in the bill
      const qty = Number(r.qty);
      const rate = Number(r.rate);
      if (!r.description.trim()) message ||= `Line ${i + 1}: write or choose the item.`;
      else if (!(qty > 0)) message ||= `Line ${i + 1}: enter the quantity.`;
      else if (r.unit === 'pcs' && !Number.isInteger(qty)) message ||= `Line ${i + 1}: pieces must be a whole number (use Kg for weight).`;
      else if (!Number.isFinite(rate) || rate < 0 || r.rate.trim() === '') message ||= `Line ${i + 1}: enter the rate.`;
      else {
        // Discount: ₹ off per piece (or per kg) or % off. The bill keeps the old rate and charges the new one.
        // No discount on kg items.
        const d = r.unit === 'kg' || r.disc.trim() === '' ? 0 : Number(r.disc);
        const net = Math.round((r.discType === 'pct' ? rate * (1 - d / 100) : rate - d) * 100) / 100;
        if (!Number.isFinite(d) || d < 0) message ||= `Line ${i + 1}: enter a valid discount.`;
        else if (net < 0 || (r.discType === 'pct' && d > 100)) message ||= `Line ${i + 1}: discount is more than the rate.`;
        else items.push({ ...(/^[0-9a-z-]{36}$/i.test(r.variant_id ?? '') ? { variant_id: r.variant_id } : /^[0-9a-z-]{36}$/i.test(r.product_id ?? '') ? { product_id: r.product_id } : {}), description: r.description.trim().slice(0, 200), unit: r.unit, qty, rate: d > 0 ? net : rate, ...(d > 0 ? { list_rate: rate } : {}), ...(r.profit !== undefined ? { profit: r.unit === 'kg' ? false : r.profit } : {}) });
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

    const editId = String(form.get('edit_id') ?? '');
    if (/^[0-9a-z-]{36}$/i.test(editId)) {
      const { error: ee } = await supabase.rpc('admin_edit_credit_bill', { p: { bill_id: editId, bill_date, notes, items } });
      if (ee) {
        console.error('edit credit bill', ee.code, ee.message);
        const known = /returned items|cancelled bill|catalogue stock|colour lines/i.test(ee.message);
        return fail(400, { values, message: known ? ee.message + '.' : 'The bill could not be saved. Please check the items.' });
      }
      redirect(303, `/admin/khata/bill/${editId}`);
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
