import { requireAdmin } from '$lib/server/admin';
import { balances } from '$lib/server/khata';
import type { StockStatus } from '$lib/types';
import type { PageServerLoad } from './$types';

type Colour = { name: string; stock_status: StockStatus; stock_quantity: number | null; is_active?: boolean };
type StockRow = { id: string; name: string; sku: string; stock_status: StockStatus; stock_quantity: number | null; variants?: Colour[] };
type LowStock = { id: string; name: string; sku: string; out: boolean; issues: string[] };

/** Colours (or the design itself when it has no colours) that are out of stock or at/under the threshold. */
function lowStockOf(rows: StockRow[], threshold: number): LowStock[] {
  const list: LowStock[] = [];
  for (const p of rows) {
    const issues: string[] = [];
    let out = false;
    const check = (label: string, status: StockStatus, qty: number | null) => {
      if (status === 'made_to_order') return;
      if (status === 'out_of_stock' || qty === 0) {
        issues.push(`${label}out of stock`);
        out = true;
      } else if (status === 'low_stock' || (qty !== null && qty <= threshold)) {
        issues.push(qty !== null ? `${label}only ${qty} left` : `${label}limited stock`);
      }
    };
    const colours = (p.variants ?? []).filter((c) => c.is_active !== false);
    if (colours.length) for (const c of colours) check(`${c.name}: `, c.stock_status, c.stock_quantity);
    else check('', p.stock_status, p.stock_quantity);
    if (issues.length) list.push({ id: p.id, name: p.name, sku: p.sku, out, issues });
  }
  // Out of stock first, then the rest.
  return list.sort((a, b) => Number(b.out) - Number(a.out) || a.name.localeCompare(b.name));
}

export const load: PageServerLoad = async ({ locals, parent }) => {
  const supabase = requireAdmin(locals);
  const { settings } = await parent();
  const threshold = settings.low_stock_threshold ?? 10;
  const stock = async () => {
    const read = (cols: string) => supabase.from('products').select(cols).eq('is_published', true).limit(500);
    let { data, error } = await read('id, name, sku, stock_status, stock_quantity, variants:product_variants(name, stock_status, stock_quantity, is_active)');
    // Colour columns not created yet: fall back to the design-level stock only.
    if (error) ({ data } = await read('id, name, sku, stock_status, stock_quantity'));
    return lowStockOf((data ?? []) as unknown as StockRow[], threshold);
  };
  const [{ data: stats }, { data: pending }, { data: enquiries }, lowStock] = await Promise.all([
    supabase.rpc('admin_stats'),
    supabase
      .from('profiles')
      .select('id, full_name, company_name, country, created_at')
      .eq('status', 'pending')
      .eq('role', 'customer')
      .order('created_at', { ascending: false })
      .limit(6),
    supabase.from('enquiries').select('id, full_name, business_name, country, status, created_at').order('created_at', { ascending: false }).limit(6),
    stock()
  ]);
  // Udhaar khata: total still to receive (0 before the khata tables exist).
  const khataDue = [...(await balances(supabase)).values()].reduce((a, b) => a + Math.max(0, b.balance), 0);
  return { stats: (stats ?? {}) as Record<string, number>, pending: pending ?? [], enquiries: enquiries ?? [], lowStock, lowStockQty: threshold, khataDue };
};
