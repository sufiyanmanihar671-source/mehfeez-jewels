import { requireAdmin } from '$lib/server/admin';
import type { PageServerLoad } from './$types';

const PAGE = 50;

export const load: PageServerLoad = async ({ locals, url }) => {
  const supabase = requireAdmin(locals);
  const q = (url.searchParams.get('q') ?? '').replace(/[%_,()*\\]/g, ' ').trim().slice(0, 60);
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);

  let query = supabase
    .from('invoices')
    .select('id, invoice_no, invoice_date, buyer_name, buyer_state, buyer_gstin, supply_type, subtotal, cgst, sgst, igst, total, status', { count: 'exact' });
  // A plain number finds that exact bill (so "1" does not also list 10, 11, 21 ...); text searches name / number / GSTIN.
  if (/^\d+$/.test(q)) query = query.eq('invoice_no', String(Number(q)));
  else if (q) query = query.or(`buyer_name.ilike.%${q}%,invoice_no.ilike.%${q}%,buyer_gstin.ilike.%${q}%`);
  const { data, count } = await query
    .order('invoice_date', { ascending: false })
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);

  // This month, for GST returns: taxable value and GST collected on issued (not cancelled) invoices.
  const now = new Date();
  const first = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)).toISOString().slice(0, 10);
  const { data: month } = await supabase
    .from('invoices')
    .select('subtotal, cgst, sgst, igst, total')
    .eq('status', 'issued')
    .gte('invoice_date', first);
  const sum = (k: 'subtotal' | 'cgst' | 'sgst' | 'igst' | 'total') => (month ?? []).reduce((a, r) => a + Number(r[k]), 0);

  return {
    invoices: data ?? [],
    total: count ?? 0,
    q,
    page,
    pages: Math.max(1, Math.ceil((count ?? 0) / PAGE)),
    month: { count: month?.length ?? 0, taxable: sum('subtotal'), gst: sum('cgst') + sum('sgst') + sum('igst'), total: sum('total'), label: now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) }
  };
};
