import { requireAdmin } from '$lib/server/admin';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
  const supabase = requireAdmin(locals);
  // Both counts at once (each one is a trip to the database).
  const [{ count }, { count: newEnq }] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending').eq('role', 'customer'),
    supabase.from('enquiries').select('id', { count: 'exact', head: true }).eq('status', 'new')
  ]);
  return { pendingCount: count ?? 0, newEnquiries: newEnq ?? 0 };
};
