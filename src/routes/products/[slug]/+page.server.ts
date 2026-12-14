import { error } from '@sveltejs/kit';
import { getPrices, listProducts, sortImages, withCardPrices } from '$lib/server/catalog';
import { withChildren } from '$lib/categories';
import type { Product } from '$lib/types';
import type { PageServerLoad } from './$types';

const BASE =
  'id, name, slug, sku, description, category_id, moq, stock_status, stock_quantity, is_published, is_featured, is_new_arrival, is_bestseller, meta_title, meta_description, sort_order, created_at, category:categories(id, name, slug), images:product_images(id, url, alt, sort_order), variants:product_variants(id, name, sku, stock_status, sort_order)';
// Colour data (migration 20261201): per-colour photos, stock quantity, colour code, material.
const BASE_COLOURS = BASE.replace(
  'images:product_images(id, url, alt, sort_order)',
  'images:product_images(id, url, alt, sort_order, variant_id)'
).replace(
  'variants:product_variants(id, name, sku, stock_status, sort_order)',
  'variants:product_variants(id, name, stock_status, sort_order, colour_slug, colour_hex, stock_quantity, material, size, is_active)'
);
const DETAILS = 'colors, sizes, material, finish, stone, weight, set_includes, dimensions, video_url';

export const load: PageServerLoad = async ({ locals, params, parent }) => {
  if (!locals.configured) error(404, 'Product not found');
  const find = (cols: string) =>
    locals.supabase.from('products').select(cols).eq('slug', params.slug).eq('is_published', true).maybeSingle();

  // Newest columns first; fall back if a migration (supabase/setup/run-this-now.sql) is not applied yet.
  let { data, error: err } = await find(`${BASE_COLOURS}, ${DETAILS}`);
  if (err) ({ data, error: err } = await find(`${BASE}, ${DETAILS}`));
  if (err) ({ data, error: err } = await find(BASE));
  if (err) console.error('product', err.message);
  if (!data) error(404, 'Product not found');

  const product = sortImages(data as unknown as Product);
  product.variants = [...(product.variants ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  product.colors ??= [];
  product.sizes ??= [];
  // Visitors only get ACTIVE colours (also enforced by RLS), in the admin's order.
  product.variants = (product.variants ?? []).filter((v) => v.is_active !== false);
  // Colour photos stay with their colour: only that colour's photos, or the shared ones.
  product.images = (product.images ?? []).sort((a, b) => a.sort_order - b.sort_order);

  // Prices are requested with the visitor's own session: RLS returns rows only for approved customers.
  const prices = (await getPrices(locals.supabase, locals.canSeePrices, [product.id]))[product.id] ?? [];

  // Main category of a subcategory (for the breadcrumb), from the visible category list.
  const { categories } = await parent();
  const own = categories.find((c) => c.id === product.category_id) ?? null;
  const mainCategory = own?.parent_id ? (categories.find((c) => c.id === own.parent_id) ?? null) : null;

  // Related designs: same (sub)category first, then the rest of its main category.
  let related: Product[] = [];
  if (product.category_id) {
    related = (await listProducts(locals.supabase, true, { categoryId: product.category_id, limit: 5 })).products.filter((p) => p.id !== product.id);
    const top = mainCategory ?? own;
    if (related.length < 4 && top) {
      const more = (await listProducts(locals.supabase, true, { categoryId: withChildren(categories, top.id), limit: 9 })).products;
      for (const p of more) if (p.id !== product.id && !related.some((r) => r.id === p.id)) related.push(p);
    }
    related = related.slice(0, 4);
  }
  const relatedPrices = await withCardPrices(locals.supabase, locals.canSeePrices, related);

  return { product, prices, related, relatedPrices, mainCategory };
};

