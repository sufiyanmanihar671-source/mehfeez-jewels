import { fail } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/admin';
import { addProductImages, formImages } from '$lib/server/productForm';
import type { Actions, PageServerLoad } from './$types';

const PAGE = 20;
const isId = (v: unknown) => typeof v === 'string' && /^[0-9a-z-]{36}$/i.test(v);

type Row = {
  id: string;
  name: string;
  sku: string;
  slug: string;
  is_published: boolean;
  variants: { id: string; name: string; sort_order: number }[];
  images: { id: string; url: string; variant_id: string | null; sort_order: number }[];
};

export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase = requireAdmin(locals);
  const show = url.searchParams.get('show') === 'all' ? 'all' : 'draft';
  const q = (url.searchParams.get('q') ?? '').replace(/[%_,()*\\]/g, ' ').trim().slice(0, 60);
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  let query = supabase
    .from('products')
    .select('id, name, sku, slug, is_published, variants:product_variants(id, name, sort_order), images:product_images(id, url, variant_id, sort_order)', { count: 'exact' });
  if (show === 'draft') query = query.eq('is_published', false);
  if (q) query = query.or(`name.ilike.%${q}%,sku.ilike.%${q}%`);
  const { data, count } = await query.order('sku', { ascending: true }).range((page - 1) * PAGE, page * PAGE - 1);
  const designs = ((data ?? []) as unknown as Row[]).map((p) => {
    const imgs = [...(p.images ?? [])].sort((a, b) => a.sort_order - b.sort_order);
    const colours = [...(p.variants ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((v) => {
        const mine = imgs.filter((i) => i.variant_id === v.id);
        return { id: v.id, name: v.name, count: mine.length, thumb: mine[0]?.url ?? null };
      });
    const shared = imgs.filter((i) => !i.variant_id);
    return { id: p.id, name: p.name, sku: p.sku, slug: p.slug, live: p.is_published, colours, shared: shared.length, sharedThumb: shared[0]?.url ?? null };
  });
  return { designs, show, q, page, pages: Math.max(1, Math.ceil((count ?? 0) / PAGE)), total: count ?? 0 };
};

export const actions: Actions = {
  /** A few photos for one colour (the page sends them in small batches). */
  upload: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const productId = form.get('product_id');
    const variantId = form.get('variant_id');
    if (!isId(productId) || !isId(variantId)) return fail(400, { message: 'Colour not found.' });
    const { data: v } = await supabase.from('product_variants').select('id, name').eq('id', variantId).eq('product_id', productId).maybeSingle();
    if (!v) return fail(400, { message: 'Colour not found.' });
    const files = formImages(form);
    if (!files.length) return fail(400, { message: 'Choose one or more photos.' });
    if (files.length > 5) return fail(400, { message: 'Send up to 5 photos at a time.' });
    const err = await addProductImages(supabase, productId as string, files, v.name, v.id);
    if (err) return fail(400, { message: err });
    return { saved: files.length };
  },

  /** Puts a design on the website (or back to draft). */
  publish: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const id = form.get('id');
    if (!isId(id)) return fail(400, { message: 'Design not found.' });
    const live = form.get('live') === '1';
    const { error } = await supabase.from('products').update({ is_published: live }).eq('id', id);
    if (error) return fail(400, { message: 'Could not change this design. Please try again.' });
    return { published: id, live };
  }
};
