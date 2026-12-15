import { fail } from '@sveltejs/kit';
import { dbFail, requireAdmin, uploadImage } from '$lib/server/admin';
import { categorySchema, fieldErrors, formToObject } from '$lib/server/validation';
import { slugify } from '$lib/format';
import { categoryPhotoMap } from '$lib/server/catalog';
import type { Category } from '$lib/types';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  const supabase = requireAdmin(locals);
  const { data } = await supabase.from('categories').select('*').order('sort_order').order('name');
  const { data: counts } = await supabase.from('products').select('category_id');
  const productCounts: Record<string, number> = {};
  for (const r of counts ?? []) if (r.category_id) productCounts[r.category_id] = (productCounts[r.category_id] ?? 0) + 1;
  // A product photo stands in for categories that have no photo of their own (same as the website).
  const fallback = await categoryPhotoMap(supabase, true);
  return { all: (data as Category[]) ?? [], productCounts, fallback };
};

async function parse(request: Request) {
  const form = await request.formData();
  const raw = formToObject(form, [], ['is_active']);
  if (!raw.slug && typeof raw.name === 'string') raw.slug = slugify(raw.name);
  return { form, raw, parsed: categorySchema.safeParse(raw) };
}

export const actions: Actions = {
  save: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const { form, raw, parsed } = await parse(request);
    if (!parsed.success) return fail(400, { errors: fieldErrors(parsed.error), values: raw, id: raw.id });
    const id = String(form.get('id') ?? '');
    const row: Record<string, unknown> = { ...parsed.data };

    const file = form.get('image');
    if (file instanceof File && file.size > 0) {
      const up = await uploadImage(supabase, 'product-images', file, 'categories');
      if ('error' in up) return fail(400, { message: up.error, values: raw, id });
      row.image_url = up.url;
    }
    if (form.get('remove_image') === 'on') row.image_url = null;

    const write = (r: Record<string, unknown>) =>
      id ? supabase.from('categories').update(r).eq('id', id) : supabase.from('categories').insert(r);
    if (id && row.parent_id === id) return fail(400, { message: 'A category cannot be inside itself.', values: raw, id });
    const { error } = await write(row);
    // Friendly messages from the database check (one level of subcategories only).
    if (error && /subcategor|inside itself|main category/i.test(error.message)) return fail(400, { message: error.message, values: raw, id });
    if (error) return dbFail(error, raw);
    return { saved: true };
  },
  /** Quick photo upload straight from the list. */
  photo: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const id = String(form.get('id') ?? '');
    const file = form.get('image');
    if (!id || !(file instanceof File) || file.size === 0) return fail(400, { message: 'Choose a photo first.' });
    const up = await uploadImage(supabase, 'product-images', file, 'categories');
    if ('error' in up) return fail(400, { message: up.error });
    const { error } = await supabase.from('categories').update({ image_url: up.url }).eq('id', id);
    if (error) return dbFail(error);
    return { photo: true };
  },
  /** Show / hide on the website with one tap. */
  toggle: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const id = String(form.get('id') ?? '');
    const { error } = await supabase.from('categories').update({ is_active: form.get('show') === '1' }).eq('id', id);
    if (error) return dbFail(error);
    return { toggled: true };
  },
  delete: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const id = String((await request.formData()).get('id') ?? '');
    // Products in this category are kept and become "uncategorised" (FK on delete set null).
    const { error } = await supabase.from('categories').delete().eq('id', id);
    if (error) return dbFail(error);
    return { deleted: true };
  },
  move: async ({ locals, request }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const id = String(form.get('id'));
    const how = String(form.get('dir'));
    // Move among its own level: main categories among main ones, subcategories inside their main category.
    const { data: me } = await supabase.from('categories').select('parent_id').eq('id', id).maybeSingle();
    let q = supabase.from('categories').select('id, sort_order');
    q = me?.parent_id ? q.eq('parent_id', me.parent_id) : q.is('parent_id', null);
    const { data } = await q.order('sort_order').order('name');
    const list = data ?? [];
    const i = list.findIndex((c) => c.id === id);
    if (i < 0) return { moved: false };
    if (how === 'top') {
      // Straight to first place; the rest keep their order.
      if (i === 0) return { moved: false };
      list.unshift(...list.splice(i, 1));
    } else {
      const j = i + (how === 'up' ? -1 : 1);
      if (j < 0 || j >= list.length) return { moved: false };
      [list[i], list[j]] = [list[j], list[i]];
    }
    await Promise.all(list.map((c, idx) => supabase.from('categories').update({ sort_order: idx + 1 }).eq('id', c.id)));
    return { moved: true };
  }
};
