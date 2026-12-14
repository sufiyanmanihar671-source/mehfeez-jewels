import { error } from '@sveltejs/kit';
import { loadListing } from '$lib/server/listing';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, params, parent }) => {
  const { categories } = await parent();
  const category = categories.find((c) => c.slug === params.slug);
  if (!category) error(404, 'Category not found');
  const main = category.parent_id ? categories.find((c) => c.id === category.parent_id) ?? null : null;
  const subs = categories.filter((c) => c.parent_id === (main ?? category).id);
  // A main category that has subcategories shows only the subcategory boxes (no products).
  if (!main && subs.length) return { category, main, subs, picker: true as const };
  return { category, main, subs, picker: false as const, ...(await loadListing(locals, url, category.id)) };
};
