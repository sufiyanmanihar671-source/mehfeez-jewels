import { error } from '@sveltejs/kit';
import { loadListing } from '$lib/server/listing';
import { withChildren } from '$lib/categories';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, params, parent }) => {
  const { categories } = await parent();
  const category = categories.find((c) => c.slug === params.slug);
  if (!category) error(404, 'Category not found');
  const main = category.parent_id ? categories.find((c) => c.id === category.parent_id) ?? null : null;
  const subs = categories.filter((c) => c.parent_id === (main ?? category).id);
  // A main category with subcategories shows only the photo boxes ("All" + each subcategory);
  // its "All" box (?all=1) lists every design of the category and its subcategories.
  const all = !main && subs.length > 0 && url.searchParams.get('all') === '1';
  if (!main && subs.length && !all) return { category, main, subs, all, picker: true as const };
  const ids = all ? withChildren(categories, category.id) : category.id;
  return { category, main, subs, all, picker: false as const, ...(await loadListing(locals, url, ids)) };
};
