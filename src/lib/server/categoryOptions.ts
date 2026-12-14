import type { SupabaseClient } from '@supabase/supabase-js';
import { categoryOptions } from '$lib/categories';

/** Admin pickers: every category (hidden too) in tree order, subcategories labelled "Main › Sub". */
export async function adminCategoryOptions(supabase: SupabaseClient) {
  type Row = { id: string; name: string; parent_id?: string | null };
  const first = await supabase.from('categories').select('id, name, parent_id').order('sort_order').order('name');
  let rows = (first.data ?? []) as Row[];
  // Before the subcategories migration: a flat list.
  if (first.error) rows = ((await supabase.from('categories').select('id, name').order('sort_order').order('name')).data ?? []) as Row[];
  return categoryOptions(rows);
}

/** A category id plus its subcategory ids (a main category's products include its subcategories'). */
export async function withSubcategoryIds(supabase: SupabaseClient, id: string): Promise<string[]> {
  const { data, error } = await supabase.from('categories').select('id').eq('parent_id', id);
  return error ? [id] : [id, ...(data ?? []).map((r) => r.id as string)];
}
