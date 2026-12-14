import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { requireAdmin, setPrice } from '$lib/server/admin';
import { adminCategoryOptions, withSubcategoryIds } from '$lib/server/categoryOptions';
import type { Actions, PageServerLoad } from './$types';

const PAGE = 50;

export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase = requireAdmin(locals);
  const q = (url.searchParams.get('q') ?? '').replace(/[%_,()*\\]/g, ' ').trim().slice(0, 60);
  const category = url.searchParams.get('category') ?? '';
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const status = ['live', 'draft'].includes(url.searchParams.get('status') ?? '') ? (url.searchParams.get('status') as string) : '';
  const sort = url.searchParams.get('sort') === 'oldest' ? 'oldest' : 'newest';

  const catIds = /^[0-9a-f-]{36}$/i.test(category) ? await withSubcategoryIds(supabase, category) : [];
  const build = (cols: string) => {
    let query = supabase.from('products').select(cols, { count: 'exact' });
    if (q) query = query.or(`name.ilike.%${q}%,sku.ilike.%${q}%`);
    if (category === 'none') query = query.is('category_id', null);
    else if (catIds.length) query = query.in('category_id', catIds);
    if (status) query = query.eq('is_published', status === 'live');
    return query.order('created_at', { ascending: sort === 'oldest' }).range((page - 1) * PAGE, page * PAGE - 1);
  };
  const BASE = 'id, name, slug, sku, stock_status, stock_quantity, is_published, is_featured, created_at, category:categories(name), images:product_images(url, sort_order, variant_id), prices:product_prices(price, currency, variant_id)';
  let { data, count, error } = await build(`${BASE}, variants:product_variants(id, name, stock_quantity, stock_status, is_active)`);
  // Colour columns not created yet: list without them.
  if (error) ({ data, count } = await build(BASE.replace(', variant_id)', ')')));
  const categories = await adminCategoryOptions(supabase);

  return { products: (data ?? []) as unknown as Record<string, any>[], total: count ?? 0, q, category, status, sort, page, pages: Math.max(1, Math.ceil((count ?? 0) / PAGE)), allCategories: categories ?? [] };
};

const quickSchema = z.object({
  id: z.string().uuid(),
  price: z.string().trim().optional(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('INR'),
  stock_status: z.enum(['in_stock', 'low_stock', 'out_of_stock', 'made_to_order']),
  stock_quantity: z.string().trim().optional()
});

export const actions: Actions = {
  quick: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const parsed = quickSchema.safeParse(Object.fromEntries(await request.formData()));
    if (!parsed.success) return fail(400, { message: 'Check the price and stock values.' });
    const d = parsed.data;
    const qty = d.stock_quantity ? Number(d.stock_quantity) : null;
    if (qty !== null && (!Number.isInteger(qty) || qty < 0)) return fail(400, { message: 'Stock quantity must be a whole number.' });

    const { error } = await supabase.from('products').update({ stock_status: d.stock_status, stock_quantity: qty }).eq('id', d.id);
    if (error) return fail(400, { message: error.message });

    const price = d.price ? Number(d.price) : null;
    if (price !== null && (!Number.isFinite(price) || price < 0)) return fail(400, { message: 'Price must be a positive number.' });
    const { data: current } = await supabase.from('product_prices').select('price_note').eq('product_id', d.id).is('variant_id', null).maybeSingle();
    const pe = await setPrice(supabase, d.id, null, price, d.currency, current?.price_note ?? null);
    if (pe) return fail(400, { message: pe.message });
    return { quickSaved: d.id };
  }
};
