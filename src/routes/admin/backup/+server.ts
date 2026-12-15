import { json } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/admin';
import type { RequestHandler } from './$types';

/**
 * Admin-only backup: every business table, read with the ADMIN'S OWN session (RLS lets
 * admins read everything; no elevated key). The browser saves it into the admin's chosen
 * backup folder. Never cached (hooks.server.ts sets private, no-store on /admin).
 */
const TABLES = [
  'site_settings',
  'categories',
  'products',
  'product_variants',
  'product_prices',
  'product_costs',
  'product_images',
  'stock_movements',
  'hero_slides',
  'profiles',
  'enquiries',
  'invoices',
  'invoice_items',
  'invoice_settings',
  'parties',
  'credit_bills',
  'credit_bill_items',
  'party_payments',
  'credit_returns',
  'credit_return_items'
] as const;

const PAGE = 1000;

export const GET: RequestHandler = async ({ locals }) => {
  const supabase = requireAdmin(locals);
  const tables: Record<string, unknown[]> = {};
  const missing: string[] = [];
  for (const t of TABLES) {
    const rows: unknown[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from(t).select('*').range(from, from + PAGE - 1);
      if (error) {
        missing.push(t);
        break;
      }
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    tables[t] = rows;
  }
  return json(
    { version: 1, created_at: new Date().toISOString(), site: 'mehfeezjewels.com', tables, missing },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
};
