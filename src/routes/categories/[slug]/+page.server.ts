import { error } from '@sveltejs/kit';
import { loadListing } from '$lib/server/listing';
import { withChildren } from '$lib/categories';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, params, parent }) => {
  const { categories } = await parent();
  const category = categories.find((c) => c.slug === params.slug);
  if (!category) error(404, 'Category not found');
  // A main category shows its own products and those of all its subcategories.
  const main = category.parent_id ? categories.find((c) => c.id === category.parent_id) ?? null : null;
  const subs = categories.filter((c) => c.parent_id === (main ?? category).id);
  const ids = main ? category.id : withChildren(categories, category.id);
  return { category, main, subs, ...(await loadListing(locals, url, ids)) };
};
