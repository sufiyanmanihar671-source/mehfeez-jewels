import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin, setCost, setPrice } from '$lib/server/admin';
import { adminCategoryOptions } from '$lib/server/categoryOptions';
import { addProductImages, formImages, saveProduct } from '$lib/server/productForm';
import { formToObject, variantSchema } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  const supabase = requireAdmin(locals);
  return { allCategories: await adminCategoryOptions(supabase) };
};

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

type ColourRow = { index: number; name: string; hex: string; price: string; cost: string; qty: string };

/** Colour rows exactly as typed (kept to refill the form if something is wrong). */
function readRows(form: FormData): ColourRow[] {
  const names = form.getAll('col_name').map(String);
  const hexes = form.getAll('col_hex').map(String);
  const prices = form.getAll('col_price').map(String);
  const costs = form.getAll('col_cost').map(String);
  const qtys = form.getAll('col_qty').map(String);
  return names.map((name, index) => ({ index, name: name.trim(), hex: (hexes[index] ?? '').trim(), price: (prices[index] ?? '').trim(), cost: (costs[index] ?? '').trim(), qty: (qtys[index] ?? '').trim() }));
}

export const actions: Actions = {
  default: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const raw = formToObject(form, ['collections'], ['is_published', 'is_featured', 'is_new_arrival', 'is_bestseller']);
    const rows = readRows(form);
    const filled = rows.filter((r) => r.name);
    const keep = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ ...raw, colRows: rows.map(({ index: _i, ...r }) => r), ...extra });
    // One response shape for every failure (the page reads values, errors and message).
    const bad = (status: number, errors: Record<string, string> = {}, message = '', extra: Record<string, unknown> = {}) =>
      fail(status, { values: keep(extra), errors, message });

    // Check every colour BEFORE anything is saved, so a mistake never leaves a half-made design.
    const seen = new Set<string>();
    const parsed: { row: ColourRow; name: string; hex: string | null; price: number | null; cost: number | null; qty: number }[] = [];
    for (const r of filled) {
      const ok = variantSchema.safeParse({ name: r.name, colour_hex: r.hex, price: r.price, cost_price: r.cost, is_active: true });
      if (!ok.success) return bad(400, { colours: `${r.name}: ${ok.error.issues[0]?.message ?? 'check this colour'}` });
      const key = ok.data.name.toLowerCase();
      if (seen.has(key)) return bad(400, { colours: `The colour “${ok.data.name}” is added twice.` });
      seen.add(key);
      const qty = r.qty === '' ? 0 : Number(r.qty);
      if (!Number.isInteger(qty) || qty < 0 || qty > 1_000_000) return bad(400, { colours: `${r.name}: stock must be a whole number, 0 or more.` });
      parsed.push({ row: r, name: ok.data.name, hex: ok.data.colour_hex, price: ok.data.price, cost: ok.data.cost_price, qty });
    }

    // With colours, stock lives on each colour; the design itself just needs an overall status.
    if (parsed.length) form.set('stock_status', parsed.some((c) => c.qty > 0) ? 'in_stock' : 'out_of_stock');

    const result = await saveProduct(supabase, form, null);
    if (!('id' in result)) {
      const f = result as unknown as { status: number; data?: { values?: Record<string, unknown>; errors?: Record<string, string>; message?: string } };
      return bad(f.status ?? 400, f.data?.errors ?? {}, f.data?.message ?? '', f.data?.values ?? {});
    }
    const productId = result.id;
    const currency = String(form.get('currency') || 'INR').toUpperCase().slice(0, 3);
    let problems = 0;

    for (const [order, c] of parsed.entries()) {
      const { data: v, error: ve } = await supabase
        .from('product_variants')
        .insert({
          product_id: productId,
          name: c.name,
          colour_slug: slugOf(c.name),
          colour_hex: c.hex,
          stock_status: c.qty === 0 ? 'out_of_stock' : 'in_stock',
          stock_quantity: null,
          sort_order: order
        })
        .select('id')
        .single();
      if (ve || !v) {
        problems++;
        continue;
      }
      // Opening stock goes through the same audited function as every later change.
      const { error: se } = await supabase.rpc('admin_adjust_stock', { p_variant: v.id, p_type: 'set', p_qty: c.qty, p_reason: 'Opening stock' });
      if (se) problems++;
      if (c.price !== null) {
        const pe = await setPrice(supabase, productId, v.id, c.price, /^[A-Z]{3}$/.test(currency) ? currency : 'INR');
        if (pe) problems++;
      }
      if (c.cost !== null && (await setCost(supabase, productId, v.id, c.cost))) problems++;
      const files = formImages(form, `col_photos_${c.row.index}`);
      if (files.length && (await addProductImages(supabase, productId, files, c.name, v.id))) problems++;
    }

    // Photos for a design without colours
    const shared = formImages(form, 'images');
    if (shared.length && (await addProductImages(supabase, productId, shared, String(form.get('name') ?? '').trim().slice(0, 200) || null))) problems++;

    redirect(303, `/admin/products/${productId}?created=1${problems ? '&photo_error=1' : ''}`);
  }
};
