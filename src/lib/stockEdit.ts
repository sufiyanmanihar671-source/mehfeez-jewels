/**
 * Editing or deleting a stock history entry.
 * History is never rewritten: a fix is a NEW stock line (through admin_adjust_stock) whose
 * reference is "fix:<entry id>:<new number | del>". The page shows the entry with its new value.
 */
type Move = { id: string; movement_type: string; quantity: number; previous_stock: number; new_stock: number; reason: string | null; reference_id: string | null };

export const FIX_RE = /^fix:([0-9a-z-]{36}):(del|\d+)$/i;

/** The entry a fix line belongs to, and its new number (null = deleted). */
export function parseFix(ref: string | null | undefined): { id: string; value: number | null } | null {
  const m = FIX_RE.exec(ref ?? '');
  return m ? { id: m[1], value: m[2].toLowerCase() === 'del' ? null : Number(m[2]) } : null;
}

/** Stock lines written by credit bills / goods returns: fixed by cancelling the bill or return. */
export const isBillMove = (m: Pick<Move, 'reason' | 'reference_id'>) =>
  /^khata/i.test(m.reference_id ?? '') || /^(khata|credit bill|sold on credit bill)/i.test(m.reason ?? '');

/** Opening stock and "Correct stock" lines are counts (Set N); the others are + or − amounts. */
export const isCount = (m: Pick<Move, 'movement_type'>) => m.movement_type === 'set' || m.movement_type === 'initial';

/** The number the admin typed for this entry: pieces added/removed, or the counted stock. */
export const entryValue = (m: Move) => (isCount(m) ? m.new_stock : m.quantity);

/** How much the entry changed the stock if its number were `value` (null = entry deleted). */
export function effect(m: Move, value: number | null): number {
  if (value === null) return 0;
  if (isCount(m)) return value - m.previous_stock;
  return m.movement_type === 'remove' ? -value : value;
}

/** Short label: "+5", "−3", "Set 20". */
export function entryLabel(m: Pick<Move, 'movement_type'>, value: number): string {
  return isCount(m) ? `Set ${value}` : m.movement_type === 'remove' ? `−${value}` : `+${value}`;
}
