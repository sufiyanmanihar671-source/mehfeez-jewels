import type { Category } from './types';

export type CategoryNode = Category & { children: Category[] };

/** Main categories (in admin order) each with its subcategories (in admin order). */
export function categoryTree(list: Category[]): CategoryNode[] {
  const mains = list.filter((c) => !c.parent_id);
  return mains.map((m) => ({ ...m, children: list.filter((c) => c.parent_id === m.id) }));
}

/** The category itself plus all its subcategories (for listing products of a main category). */
export function withChildren(list: Category[], id: string): string[] {
  return [id, ...list.filter((c) => c.parent_id === id).map((c) => c.id)];
}

/** Picker options in tree order: "Earrings", "Earrings › Jhumka", … */
export function categoryOptions<T extends { id: string; name: string; parent_id?: string | null }>(list: T[]): { id: string; name: string; sub: boolean }[] {
  const ids = new Set(list.map((c) => c.id));
  const isMain = (c: T) => !c.parent_id || !ids.has(c.parent_id);
  const out: { id: string; name: string; sub: boolean }[] = [];
  for (const m of list.filter(isMain)) {
    out.push({ id: m.id, name: m.name, sub: false });
    for (const s of list.filter((c) => c.parent_id === m.id)) out.push({ id: s.id, name: `${m.name} › ${s.name}`, sub: true });
  }
  return out;
}
