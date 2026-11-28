import { requireAdmin } from '$lib/server/admin';
import type { ColorStock, StockStatus } from '$lib/types';
import type { PageServerLoad } from './$types';

/** A product or colour with this many pieces (or fewer) left counts as low stock. */
const LOW_STOCK_QTY = 10;

type StockRow = { id: string; name: string; sku: string; stock_status: StockStatus; stock_quantity: number | null; color_stock?: ColorStock[] };
type LowStock = { id: string; name: string; sku: string; out: boolean; issues: string[] };

function lowStockOf(rows: StockRow[]): LowStock[] {
  const list: LowStock[] = [];
  for (const p of rows) {
    const issues: string[] = [];
    let out = false;
    const check = (label: string, status: StockStatus, qty: number | null) => {
      if (status === 'made_to_order') return;
      if (status === 'out_of_stock' || qty === 0) {
        issues.push(`${label}out of stock`);
        out = true;
      } else if (status === 'low_stock' || (qty !== null && qty <= LOW_STOCK_QTY)) {
        issues.push(qty !== null ? `${label}only ${qty} left` : `${label}limited stock`);
      }
    };
    if (p.color_stock?.length) for (const c of p.color_stock) check(`${c.name}: `, c.status, c.qty);
    else check('', p.stock_status, p.stock_quantity);
    if (issues.length) list.push({ id: p.id, name: p.name, sku: p.sku, out, issues });
  }
  // Out of stock first, then the rest.
  return list.sort((a, b) => Number(b.out) - Number(a.out) || a.name.localeCompare(b.name));
}

export const load: PageServerLoad = async ({ locals }) => {
  const supabase = requireAdmin(locals);
  const stock = async () => {
    const read = (cols: string) => supabase.from('products').select(cols).eq('is_published', true).limit(500);
    let { data, error } = await read('id, name, sku, stock_status, stock_quantity, color_stock');
    // Colour stock column not created yet: fall back to the product-level stock only.
    if (error) ({ data } = await read('id, name, sku, stock_status, stock_quantity'));
    return lowStockOf((data ?? []) as unknown as StockRow[]);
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
  return { stats: (stats ?? {}) as Record<string, number>, pending: pending ?? [], enquiries: enquiries ?? [], lowStock, lowStockQty: LOW_STOCK_QTY };
};
