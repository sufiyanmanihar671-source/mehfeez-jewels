import { error, fail, redirect } from '@sveltejs/kit';
import { dbFail, requireAdmin, setCost, setPrice } from '$lib/server/admin';
import { adminCategoryOptions } from '$lib/server/categoryOptions';
import { addProductImages, formImages, saveProduct } from '$lib/server/productForm';
import { fieldErrors, formToObject, variantSchema } from '$lib/server/validation';
import type { Price, Product, StockMovement } from '$lib/types';
import { effect, entryLabel, entryValue, isBillMove, isCount, parseFix } from '$lib/stockEdit';
import type { Actions, PageServerLoad } from './$types';

const VARIANT_COLS = 'id, name, stock_status, sort_order, colour_slug, colour_hex, stock_quantity, material, size, description, is_active';
const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const currencyOf = (form: FormData) => {
  const c = String(form.get('currency') || 'INR').toUpperCase().slice(0, 3);
  return /^[A-Z]{3}$/.test(c) ? c : 'INR';
};

export const load: PageServerLoad = async ({ locals, params }) => {
  const supabase = requireAdmin(locals);
  const read = (variantCols: string) =>
    supabase
      .from('products')
      .select(`*, images:product_images(id, url, alt, sort_order, storage_path, variant_id), variants:product_variants(${variantCols})`)
      .eq('id', params.id)
      .maybeSingle();
  let { data, error: err } = await read(VARIANT_COLS);
  // Colour columns not created yet (supabase/setup/run-this-now.sql not run): load the old way.
  if (err) ({ data } = await supabase.from('products').select('*, images:product_images(id, url, alt, sort_order, storage_path), variants:product_variants(id, name, stock_status, sort_order)').eq('id', params.id).maybeSingle());
  if (!data) error(404, 'Product not found');
  const product = data as unknown as Product;
  product.images = [...(product.images ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  product.variants = [...(product.variants ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  const [{ data: prices }, { data: costs }, { data: cats }, { data: moves }] = await Promise.all([
    supabase.from('product_prices').select('product_id, variant_id, price, currency, price_note').eq('product_id', params.id),
    supabase.from('product_costs').select('variant_id, cost_price').eq('product_id', params.id),
    adminCategoryOptions(supabase).then((data) => ({ data })),
    supabase
      .from('stock_movements')
      .select('id, variant_id, colour_name, movement_type, quantity, previous_stock, new_stock, reason, reference_id, created_at')
      .eq('product_id', params.id)
      .order('created_at', { ascending: false })
      .limit(60)
  ]);
  return {
    product,
    prices: (prices as Price[]) ?? [],
    costs: ((costs ?? []) as { variant_id: string; cost_price: number }[]),
    allCategories: cats ?? [],
    movements: ((moves as StockMovement[]) ?? []) as StockMovement[],
    colourColumns: err === null
  };
};

export const actions: Actions = {
  save: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const result = await saveProduct(supabase, await request.formData(), params.id);
    if ('id' in result) return { saved: true };
    return result;
  },

  // ----- shared photos (used for a colour that has no photos of its own) -----
  uploadImages: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const files = formImages(form);
    if (!files.length) return fail(400, { imageMessage: 'Choose one or more photos to upload.' });
    const alt = String(form.get('alt') ?? '').trim().slice(0, 200) || null;
    const err = await addProductImages(supabase, params.id, files, alt);
    if (err) return fail(400, { imageMessage: err });
    return { imagesSaved: files.length };
  },

  // ----- photos of one colour -----
  uploadVariantImages: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const variantId = String(form.get('variant_id') ?? '');
    const { data: v } = await supabase.from('product_variants').select('id, name').eq('id', variantId).eq('product_id', params.id).maybeSingle();
    if (!v) return fail(400, { variantId, imageMessage: 'Colour not found.' });
    const files = formImages(form);
    if (!files.length) return fail(400, { variantId, imageMessage: 'Choose one or more photos for this colour.' });
    const err = await addProductImages(supabase, params.id, files, `${v.name}`, variantId);
    if (err) return fail(400, { variantId, imageMessage: err });
    return { variantId, imagesSaved: files.length };
  },

  deleteImage: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const id = String((await request.formData()).get('image_id'));
    const { data: img } = await supabase.from('product_images').select('storage_path').eq('id', id).eq('product_id', params.id).maybeSingle();
    if (img?.storage_path) await supabase.storage.from('product-images').remove([img.storage_path]);
    const { error: e } = await supabase.from('product_images').delete().eq('id', id).eq('product_id', params.id);
    if (e) return dbFail(e);
    return { imageDeleted: true };
  },

  /** Make a photo the primary one of ITS OWN gallery (a colour's, or the shared one). */
  coverImage: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const id = String((await request.formData()).get('image_id'));
    const { data: img } = await supabase.from('product_images').select('variant_id').eq('id', id).eq('product_id', params.id).maybeSingle();
    if (!img) return fail(400, { imageMessage: 'Photo not found.' });
    const q = supabase.from('product_images').select('id').eq('product_id', params.id).order('sort_order');
    const { data: imgs } = await (img.variant_id ? q.eq('variant_id', img.variant_id) : q.is('variant_id', null));
    const ordered = [id, ...(imgs ?? []).map((i) => i.id).filter((x) => x !== id)];
    await Promise.all(ordered.map((imgId, i) => supabase.from('product_images').update({ sort_order: i }).eq('id', imgId)));
    return { coverSet: true };
  },

  /** Move a photo one place earlier/later inside its own gallery. */
  moveImage: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const id = String(form.get('image_id'));
    const dir = form.get('dir') === 'up' ? -1 : 1;
    const { data: img } = await supabase.from('product_images').select('variant_id').eq('id', id).eq('product_id', params.id).maybeSingle();
    if (!img) return fail(400, { imageMessage: 'Photo not found.' });
    const q = supabase.from('product_images').select('id').eq('product_id', params.id).order('sort_order').order('created_at');
    const { data: imgs } = await (img.variant_id ? q.eq('variant_id', img.variant_id) : q.is('variant_id', null));
    const ids = (imgs ?? []).map((i) => i.id);
    const at = ids.indexOf(id);
    const to = at + dir;
    if (at < 0 || to < 0 || to >= ids.length) return { imageMoved: true };
    [ids[at], ids[to]] = [ids[to], ids[at]];
    await Promise.all(ids.map((imgId, i) => supabase.from('product_images').update({ sort_order: i }).eq('id', imgId)));
    return { imageMoved: true };
  },

  // ----- colours -----
  addVariant: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const raw = formToObject(form, [], ['is_active']);
    raw.is_active = true;
    const parsed = variantSchema.safeParse(raw);
    if (!parsed.success) return fail(400, { variantErrors: fieldErrors(parsed.error), variantValues: raw });
    const { price, cost_price, ...v } = parsed.data;
    const qtyRaw = String(form.get('stock_quantity') ?? '').trim();
    const qty = qtyRaw === '' ? 0 : Number(qtyRaw);
    if (!Number.isInteger(qty) || qty < 0 || qty > 1_000_000) return fail(400, { variantErrors: { stock_quantity: 'Stock must be a whole number, 0 or more' }, variantValues: raw });
    const { count } = await supabase.from('product_variants').select('id', { count: 'exact', head: true }).eq('product_id', params.id);
    const { data, error: e } = await supabase
      .from('product_variants')
      .insert({ ...v, product_id: params.id, colour_slug: slugOf(v.name), stock_status: qty === 0 ? 'out_of_stock' : 'in_stock', stock_quantity: null, sort_order: count ?? 0 })
      .select('id')
      .single();
    if (e) {
      if (e.code === '23505') return fail(400, { variantErrors: { name: 'This design already has a colour with that name.' }, variantValues: raw });
      return dbFail(e);
    }
    // First stock is booked through the same audited function as every later change.
    const { error: se } = await supabase.rpc('admin_adjust_stock', { p_variant: data.id, p_type: 'set', p_qty: qty, p_reason: 'Opening stock' });
    if (se) return fail(400, { message: `Colour added, but its stock could not be saved: ${se.message}` });
    if (price !== null) {
      const pe = await setPrice(supabase, params.id, data.id, price, currencyOf(form));
      if (pe) return fail(400, { message: pe.message });
    }
    if (cost_price !== null) {
      const ce = await setCost(supabase, params.id, data.id, cost_price);
      if (ce) return fail(400, { message: `Colour added, but its cost price could not be saved: ${ce.message}` });
    }
    return { variantSaved: true, variantId: data.id };
  },

  /** Edits ONE colour only (name, colour code, price, material, size, active). Stock has its own action. */
  updateVariant: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const id = String(form.get('variant_id'));
    const parsed = variantSchema.safeParse(formToObject(form, [], ['is_active']));
    if (!parsed.success) return fail(400, { variantId: id, message: Object.values(fieldErrors(parsed.error))[0] });
    const { price, cost_price, ...v } = parsed.data;
    const { error: e } = await supabase
      .from('product_variants')
      .update({ ...v, colour_slug: slugOf(v.name) })
      .eq('id', id)
      .eq('product_id', params.id);
    if (e) return e.code === '23505' ? fail(400, { variantId: id, message: 'This design already has a colour with that name.' }) : dbFail(e);
    const pe = await setPrice(supabase, params.id, id, price, currencyOf(form));
    if (pe) return fail(400, { variantId: id, message: pe.message });
    const ce = await setCost(supabase, params.id, id, cost_price);
    if (ce) return fail(400, { variantId: id, message: ce.message });
    return { variantSaved: true, variantId: id };
  },

  /** Add / remove / set stock of one colour (history is written by the database function). */
  adjustStock: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const id = String(form.get('variant_id'));
    const type = String(form.get('type'));
    const qty = Number(String(form.get('qty') ?? '').trim());
    const reason = String(form.get('reason') ?? '').trim().slice(0, 300);
    const reference = String(form.get('reference') ?? '').trim().slice(0, 80);
    if (!['add', 'remove', 'set'].includes(type)) return fail(400, { variantId: id, message: 'Choose Add, Remove or Set.' });
    if (!Number.isInteger(qty) || qty < 0 || qty > 1_000_000) return fail(400, { variantId: id, message: 'Quantity must be a whole number, 0 or more.' });
    if (type !== 'set' && qty === 0) return fail(400, { variantId: id, message: 'Enter how many pieces to add or remove.' });
    const { data: own } = await supabase.from('product_variants').select('id').eq('id', id).eq('product_id', params.id).maybeSingle();
    if (!own) return fail(400, { variantId: id, message: 'Colour not found.' });
    const { error: e } = await supabase.rpc('admin_adjust_stock', { p_variant: id, p_type: type, p_qty: qty, p_reason: reason, p_reference: reference || null });
    if (e) return fail(400, { variantId: id, message: e.message.startsWith('not enough stock') ? `Cannot remove ${qty}: only ${e.message.replace(/\D+/g, '')} in stock.` : 'Stock could not be updated. Please try again.' });
    return { stockSaved: true, variantId: id };
  },

  /** Changes the number of a stock history entry, or deletes it. The stock is fixed with a new
   *  line through admin_adjust_stock (history is never rewritten); the entry then shows its new value. */
  editStock: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const id = String(form.get('variant_id'));
    const moveId = String(form.get('movement_id'));
    const del = form.get('mode') === 'delete';
    const qty = del ? null : Number(String(form.get('qty') ?? '').trim());
    if (qty !== null && (!Number.isInteger(qty) || qty < 0 || qty > 1_000_000)) return fail(400, { variantId: id, message: 'Write a whole number, 0 or more.' });
    const { data: own } = await supabase.from('product_variants').select('id, stock_quantity').eq('id', id).eq('product_id', params.id).maybeSingle();
    if (!own || own.stock_quantity == null) return fail(400, { variantId: id, message: 'Colour not found.' });
    const { data: m } = await supabase
      .from('stock_movements')
      .select('id, movement_type, quantity, previous_stock, new_stock, reason, reference_id, created_at')
      .eq('id', moveId)
      .eq('variant_id', id)
      .maybeSingle();
    if (!m) return fail(400, { variantId: id, message: 'Entry not found — reload the page.' });
    if (isBillMove(m)) return fail(400, { variantId: id, message: 'This entry came from a credit bill or goods return — cancel that bill/return instead.' });
    if (parseFix(m.reference_id)) return fail(400, { variantId: id, message: 'Edit the original entry instead.' });
    if (!isCount(m) && qty === 0) return fail(400, { variantId: id, message: 'To remove this entry, use Delete.' });
    const { data: later } = await supabase
      .from('stock_movements')
      .select('id, movement_type, reference_id, created_at')
      .eq('variant_id', id)
      .gt('created_at', m.created_at)
      .order('created_at', { ascending: false });
    // A later stock count (opening stock / Correct stock) replaced everything before it.
    if ((later ?? []).some((x) => isCount(x) && !parseFix(x.reference_id)))
      return fail(400, { variantId: id, message: 'A later stock count replaced this number — edit that later entry instead.' });
    const lastFix = (later ?? []).map((x) => parseFix(x.reference_id)).find((f) => f?.id === m.id);
    const was = lastFix ? lastFix.value : entryValue(m);
    if (was === null) return fail(400, { variantId: id, message: 'This entry is already deleted.' });
    if (qty === was) return { stockSaved: true, variantId: id };
    const target = own.stock_quantity + effect(m, qty) - effect(m, was);
    if (target < 0) return fail(400, { variantId: id, message: `Not possible: stock would go below 0 (only ${own.stock_quantity} left now).` });
    const day = new Date(m.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
    const { error: e } = await supabase.rpc('admin_adjust_stock', {
      p_variant: id,
      p_type: 'set',
      p_qty: target,
      p_reason: (qty === null ? `Deleted entry of ${day} (${entryLabel(m, was)})` : `Edited entry of ${day}: ${entryLabel(m, was)} → ${entryLabel(m, qty)}`).slice(0, 300),
      p_reference: `fix:${m.id}:${qty === null ? 'del' : qty}`
    });
    if (e) return fail(400, { variantId: id, message: 'Could not change the entry. Please try again.' });
    return { stockSaved: true, stockEdited: qty === null ? 'deleted' : 'edited', variantId: id };
  },

  moveVariant: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const form = await request.formData();
    const id = String(form.get('variant_id'));
    const dir = form.get('dir') === 'up' ? -1 : 1;
    const { data } = await supabase.from('product_variants').select('id').eq('product_id', params.id).order('sort_order').order('created_at');
    const ids = (data ?? []).map((r) => r.id);
    const at = ids.indexOf(id);
    const to = at + dir;
    if (at < 0 || to < 0 || to >= ids.length) return { variantMoved: true };
    [ids[at], ids[to]] = [ids[to], ids[at]];
    await Promise.all(ids.map((vid, i) => supabase.from('product_variants').update({ sort_order: i }).eq('id', vid)));
    return { variantMoved: true, variantId: id };
  },

  deleteVariant: async ({ locals, request, params }) => {
    const supabase = requireAdmin(locals);
    const id = String((await request.formData()).get('variant_id'));
    // Remove this colour's photo files too; stock history is kept (it survives without the colour).
    const { data: imgs } = await supabase.from('product_images').select('storage_path').eq('variant_id', id).eq('product_id', params.id);
    const paths = (imgs ?? []).map((i) => i.storage_path).filter((p): p is string => !!p);
    if (paths.length) await supabase.storage.from('product-images').remove(paths);
    const { error: e } = await supabase.from('product_variants').delete().eq('id', id).eq('product_id', params.id);
    if (e) return dbFail(e);
    return { variantDeleted: true };
  },

  delete: async ({ locals, params }) => {
    const supabase = requireAdmin(locals);
    const { data: imgs } = await supabase.from('product_images').select('storage_path').eq('product_id', params.id);
    const paths = (imgs ?? []).map((i) => i.storage_path).filter((p): p is string => !!p);
    if (paths.length) await supabase.storage.from('product-images').remove(paths);
    const { error: e } = await supabase.from('products').delete().eq('id', params.id);
    if (e) return dbFail(e);
    redirect(303, '/admin/products?deleted=1');
  }
};
