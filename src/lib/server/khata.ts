import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

/** Udhaar khata (credit ledger) — kept separate from GST invoices. Admin-only (RLS). */

export type Party = {
  id: string;
  name: string;
  phone: string | null;
  city: string | null;
  address: string | null;
  gstin: string | null;
  notes: string | null;
  created_at: string;
};
export type Balance = { party_id: string; billed: number; paid: number; balance: number; last_activity: string | null };

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

export const partySchema = z.object({
  name: z.string().trim().min(2, 'Enter the customer or shop name').max(120),
  phone: z
    .string()
    .trim()
    .max(20)
    .refine((v) => !v || /^[+\d][\d\s-]{6,18}$/.test(v), 'Enter a valid phone number')
    .transform((v) => v || null),
  city: opt(80),
  address: opt(300),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || /^[0-9A-Z]{15}$/.test(v), 'GSTIN has 15 letters/numbers')
    .transform((v) => v || null),
  notes: opt(500)
});

export const paymentSchema = z.object({
  amount: z.coerce.number({ message: 'Enter the amount' }).positive('Enter the amount received').max(100000000),
  pay_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date'),
  method: z.enum(['cash', 'upi', 'bank', 'cheque', 'other']),
  reference: opt(80),
  notes: opt(300)
});

export const METHODS: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', other: 'Other' };

/** WhatsApp number: a 10-digit Indian mobile gets 91 in front. */
export function waNumber(phone: string | null): string {
  const d = (phone ?? '').replace(/\D/g, '');
  return d.length === 10 ? `91${d}` : d;
}

export async function balances(supabase: SupabaseClient): Promise<Map<string, Balance>> {
  const { data } = await supabase.from('party_balances').select('*');
  return new Map(
    ((data ?? []) as Balance[]).map((b) => [b.party_id, { ...b, billed: Number(b.billed), paid: Number(b.paid), balance: Number(b.balance) }])
  );
}
