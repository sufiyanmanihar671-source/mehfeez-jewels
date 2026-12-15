/**
 * Khata bill / return lines grouped by design, so a design with several colours is shown once
 * with its colours under it:
 *   TEST-AD-101 · AD Long Necklace Set
 *       Ruby Red   2 × 1,250 = 2,500
 *       White      1 × 1,150 = 1,150
 * Catalogue lines are saved as "SKU · Design name · Colour"; anything else is a plain line.
 */
export type Line = { line_no: number; description: string; unit?: string | null; qty: number | string; rate: number | string; amount: number | string };
export type Group<T extends Line> = { design: string | null; lines: (T & { colour: string | null })[]; qty: number; amount: number; unit: string };

export function splitDescription(description: string): { design: string | null; colour: string | null } {
  const parts = description.split(' · ');
  return parts.length >= 3 ? { design: parts.slice(0, -1).join(' · '), colour: parts[parts.length - 1] } : { design: null, colour: null };
}

export function groupLines<T extends Line>(items: T[]): Group<T>[] {
  const out: Group<T>[] = [];
  for (const it of items) {
    const { design, colour } = splitDescription(it.description);
    const unit = it.unit ?? 'pcs';
    const last = out[out.length - 1];
    if (design && last && last.design === design && last.unit === unit) {
      last.lines.push({ ...it, colour });
      last.qty += Number(it.qty);
      last.amount += Number(it.amount);
    } else {
      out.push({ design, lines: [{ ...it, colour }], qty: Number(it.qty), amount: Number(it.amount), unit });
    }
  }
  return out;
}
