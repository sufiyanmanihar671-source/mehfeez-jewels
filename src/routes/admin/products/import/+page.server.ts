import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { requireAdmin } from '$lib/server/admin';
import { adminCategoryOptions } from '$lib/server/categoryOptions';
import { saveProduct } from '$lib/server/productForm';
import { slugify } from '$lib/format';
import { MAX_COLOURS } from '$lib/productImport';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  const supabase = requireAdmin(locals);
  const [categories, { data: skus }] = await Promise.all([adminCategoryOptions(supabase), supabase.from('products').select('sku').range(0, 9999)]);
  return { categories: categories.map((c) => ({ id: c.id, name: c.name })), skus: (skus ?? []).map((s) => String(s.sku).toUpperCase()) };
};

const money = z.number().min(0).max(10_000_000).nullable();
const designSchema = z.object({
  sku: z.string().trim().toUpperCase().min(1).max(64).regex(/^[A-Z0-9._/-]+$/),
  name: z.string().trim().min(1).max(200),
  categoryId: z.string().regex(/^[0-9a-f-]{36}$/i).nullable(),
  material: z.string().trim().max(120).default(''),
  description: z.string().trim().max(5000).default(''),
  colours: z
    .array(z.object({ name: z.string().trim().min(1).max(60), price: money, cost: money, qty: z.number().int().min(0).max(1_000_000) }))
    .min(1)
    .max(MAX_COLOURS)
});

export const actions: Actions = {
  /** Creates ONE design (as a draft) with its colours, prices, cost prices and opening stock.
   *  The page sends designs one by one, so each request stays small. */
  createOne: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    let raw: unknown;
    try {
      raw = JSON.parse(String(form.get('design') ?? ''));
    } catch {
      return fail(400, { message: 'The design could not be read.' });
    }
    const parsed = designSchema.safeParse(raw);
    if (!parsed.success) return fail(400, { message: 'Please check this design’s details (SKU, name, colours, prices, stock).' });
    const d = parsed.data;
    const names = new Set<string>();
    for (const c of d.colours) {
      const k = slugify(c.name);
      if (!k || names.has(k)) return fail(400, { message: `Colour “${c.name}” is written twice.` });
      names.add(k);
    }

    // A readable web address; if another design already uses it, add the SKU.
    const base = slugify(d.name) || slugify(d.sku);
    const { data: taken } = await supabase.from('products').select('id').eq('slug', base).maybeSingle();
    const slug = taken ? `${base}-${slugify(d.sku)}` : base;

    const pf = new FormData();
    pf.set('name', d.name);
    pf.set('slug', slug);
    pf.set('sku', d.sku);
    pf.set('description', d.description);
    if (d.categoryId) pf.set('category_id', d.categoryId);
    if (d.material) pf.set('material', d.material);
    pf.set('stock_status', d.colours.some((c) => c.qty > 0) ? 'in_stock' : 'out_of_stock');
    // is_published is left out = saved as a draft (not on the website yet).
    const saved = await saveProduct(supabase, pf, null);
    if (!('id' in saved)) {
      const f = saved as unknown as { data?: { message?: string; errors?: Record<string, string> } };
      const msg = f.data?.message ?? Object.values(f.data?.errors ?? {})[0] ?? 'The design could not be saved.';
      return fail(400, { message: /already in use/.test(msg) ? `SKU ${d.sku} is already on the website.` : msg });
    }
    const productId = saved.id;

    const { data: vars, error: ve } = await supabase
      .from('product_variants')
      .insert(
        d.colours.map((c, i) => ({
          product_id: productId,
          name: c.name,
          colour_slug: slugify(c.name),
          stock_status: c.qty === 0 ? 'out_of_stock' : 'in_stock',
          stock_quantity: null,
          sort_order: i
        }))
      )
      .select('id, name');
    if (ve || !vars?.length) {
      await supabase.from('products').delete().eq('id', productId); // never leave a half-made design
      return fail(400, { message: 'The colours could not be saved, so this design was not added.' });
    }
    const idOf = new Map(vars.map((v) => [String(v.name).toLowerCase(), v.id as string]));
    let problems = 0;
    const prices = d.colours.filter((c) => c.price !== null).map((c) => ({ product_id: productId, variant_id: idOf.get(c.name.toLowerCase()), price: c.price, currency: 'INR' }));
    if (prices.length && (await supabase.from('product_prices').insert(prices)).error) problems++;
    const costs = d.colours.filter((c) => c.cost !== null).map((c) => ({ product_id: productId, variant_id: idOf.get(c.name.toLowerCase()), cost_price: c.cost }));
    if (costs.length && (await supabase.from('product_costs').upsert(costs, { onConflict: 'variant_id' })).error) problems++;
    // Opening stock goes through the audited stock function, like every later change.
    for (const c of d.colours) {
      const { error } = await supabase.rpc('admin_adjust_stock', { p_variant: idOf.get(c.name.toLowerCase()), p_type: 'set', p_qty: c.qty, p_reason: 'Opening stock (bulk upload)' });
      if (error) problems++;
    }
    return { ok: true, id: productId, sku: d.sku, problems };
  }
};
