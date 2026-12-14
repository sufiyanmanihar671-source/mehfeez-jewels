import { getSettings } from '$lib/server/settings';
import { categoryPhotoMap, listCategories } from '$lib/server/catalog';
import type { Category } from '$lib/types';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
  const [settings, plain, photos] = await Promise.all([
    getSettings(locals.supabase, locals.configured),
    listCategories(locals.supabase, locals.configured),
    categoryPhotoMap(locals.supabase, locals.configured)
  ]);
  // Photo per category for the phone "Discover" boxes (own image, else a product photo).
  // A main category with no photo and no products of its own borrows one from its subcategories.
  const own = (c: Category) => c.image_url || photos[c.id] || null;
  const categories: Category[] = plain.map((c) => ({
    ...c,
    photo: own(c) || (c.parent_id ? null : plain.filter((s) => s.parent_id === c.id).map(own).find(Boolean)) || null
  }));
  // Never send internal admin notes to the browser.
  const profile = locals.profile ? { ...locals.profile, admin_note: undefined } : null;
  return {
    settings,
    categories,
    configured: locals.configured,
    user: locals.user ? { id: locals.user.id, email: locals.user.email } : null,
    profile,
    canSeePrices: locals.canSeePrices
  };
};
