import { fail } from '@sveltejs/kit';
import { requireAdmin, uploadImage } from '$lib/server/admin';
import type { Actions, PageServerLoad } from './$types';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-z-]{36}$/i.test(v);

type Row = {
  id: string;
  name: string;
  sku: string;
  is_published: boolean;
  variants: { id: string; name: string; sort_order: number; is_active?: boolean }[];
  images: { id: string; url: string; variant_id: string | null; sort_order: number }[];
};

/** Photo shoot: every colour of the draft designs, in SKU order, one after another. */
export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase = requireAdmin(locals);
  const all = url.searchParams.get('all') === '1';
  let query = supabase
    .from('products')
    .select('id, name, sku, is_published, variants:product_variants(id, name, sort_order, is_active), images:product_images(id, url, variant_id, sort_order)');
  if (!all) query = query.eq('is_published', false);
  const { data } = await query.order('sku', { ascending: true }).range(0, 999);
  // Number order for SKUs like 1, 2, 10 (plain text order would put 10 before 2).
  const rows = ((data ?? []) as unknown as Row[]).sort((a, b) => a.sku.localeCompare(b.sku, 'en', { numeric: true, sensitivity: 'base' }));
  const items = rows.flatMap((p) => {
    const colours = [...(p.variants ?? [])].filter((v) => v.is_active !== false).sort((a, b) => a.sort_order - b.sort_order);
    return colours.map((v, i) => ({
      productId: p.id,
      sku: p.sku,
      name: p.name,
      live: p.is_published,
      variantId: v.id,
      colour: v.name,
      n: i + 1,
      of: colours.length,
      photos: (p.images ?? []).filter((im) => im.variant_id === v.id).sort((a, b) => a.sort_order - b.sort_order).map((im) => ({ id: im.id, url: im.url }))
    }));
  });
  return { items, all };
};

export const actions: Actions = {
  /** One photo for one colour; returns the saved photo so it can be removed straight away. */
  upload: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const productId = form.get('product_id');
    const variantId = form.get('variant_id');
    const file = form.get('image');
    if (!isId(productId) || !isId(variantId) || !(file instanceof File) || !file.size) return fail(400, { message: 'Photo or colour missing.' });
    const { data: v } = await supabase.from('product_variants').select('id, name').eq('id', variantId).eq('product_id', productId).maybeSingle();
    if (!v) return fail(400, { message: 'Colour not found.' });
    const { count } = await supabase.from('product_images').select('id', { count: 'exact', head: true }).eq('product_id', productId).eq('variant_id', variantId);
    const up = await uploadImage(supabase, 'product-images', file, `products/${productId}/${variantId}`);
    if ('error' in up) return fail(400, { message: up.error });
    const { data: img, error } = await supabase
      .from('product_images')
      .insert({ product_id: productId, variant_id: variantId, url: up.url, storage_path: up.path, alt: v.name, sort_order: count ?? 0 })
      .select('id, url')
      .single();
    if (error || !img) {
      await supabase.storage.from('product-images').remove([up.path]);
      return fail(400, { message: 'The photo could not be saved. Please try again.' });
    }
    return { photo: { id: img.id as string, url: img.url as string } };
  },

  /** Removes a photo taken by mistake. */
  remove: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const id = (await request.formData()).get('image_id');
    if (!isId(id)) return fail(400, { message: 'Photo not found.' });
    const { data: img } = await supabase.from('product_images').select('storage_path').eq('id', id).maybeSingle();
    if (!img) return fail(400, { message: 'Photo not found.' });
    const { error } = await supabase.from('product_images').delete().eq('id', id);
    if (error) return fail(400, { message: 'Could not remove the photo.' });
    if (img.storage_path) await supabase.storage.from('product-images').remove([img.storage_path]);
    return { removed: id };
  },

  /** Puts the given draft designs on the website (only those that have at least one photo). */
  publishAll: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const ids = String((await request.formData()).get('ids') ?? '')
      .split(',')
      .filter(isId)
      .slice(0, 1000);
    if (!ids.length) return fail(400, { message: 'No designs with photos to publish.' });
    let published = 0;
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await supabase.from('products').update({ is_published: true }).in('id', ids.slice(i, i + 100)).eq('is_published', false).select('id');
      if (error) return fail(400, { message: 'Could not publish. Please try again.', published });
      published += data?.length ?? 0;
    }
    return { published };
  }
};
