/**
 * Khata bill / return lines grouped by design, so a design with several colours is shown once
 * with its colours under it:
 *   TEST-AD-101 · AD Long Necklace Set
 *       Ruby Red   2 × 1,250 = 2,500
 *       White      1 × 1,150 = 1,150
 * Catalogue lines are saved as "SKU · Design name · Colour"; anything else is a plain line.
 */
export type Line = { line_no: number; description: string; unit?: string | null; qty: number | string; rate: number | string; amount: number | string; list_rate?: number | string | null };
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

/** Same rate on every colour → that rate, otherwise null (then each colour shows its own rate). */
export const groupRate = <T extends Line>(g: Group<T>) => {
  const r = new Set(g.lines.map((l) => Number(l.rate)));
  return r.size === 1 ? Number(g.lines[0].rate) : null;
};

/** "Ruby Red 100 · Emerald 50" */
export const colourList = <T extends Line>(g: Group<T>) => g.lines.map((l) => `${l.colour} ${Number(l.qty)}`).join(' · ');

/** Rate column text: "1,250.00", or "1,150.00 – 1,250.00" when colours are priced differently. */
export const rateText = <T extends Line>(g: Group<T>, fmt: (n: number) => string) => {
  const r = g.lines.map((l) => Number(l.rate));
  const lo = Math.min(...r);
  const hi = Math.max(...r);
  return lo === hi ? fmt(lo) : `${fmt(lo)} – ${fmt(hi)}`;
};

/** Price before the discount (the rate when there is no discount). */
const listOf = (l: Line) => (l.list_rate === null || l.list_rate === undefined ? Number(l.rate) : Number(l.list_rate));

/** Any line of the group has a discount. */
export const hasDiscount = <T extends Line>(g: Group<T>) => g.lines.some((l) => listOf(l) > Number(l.rate));

/** Rate before the discount: "1,250.00", or a range when colours differ. */
export const listRateText = <T extends Line>(g: Group<T>, fmt: (n: number) => string) => {
  const r = g.lines.map(listOf);
  const lo = Math.min(...r);
  const hi = Math.max(...r);
  return lo === hi ? fmt(lo) : `${fmt(lo)} – ${fmt(hi)}`;
};

/** Discount per piece / kg: "100.00", a range, or '' when none. */
export const discountText = <T extends Line>(g: Group<T>, fmt: (n: number) => string) => {
  const d = g.lines.map((l) => Math.round((listOf(l) - Number(l.rate)) * 100) / 100);
  const lo = Math.min(...d);
  const hi = Math.max(...d);
  if (hi <= 0) return '';
  return lo === hi ? fmt(lo) : `${fmt(lo)} – ${fmt(hi)}`;
};

/** Discount as a percent of the price before the discount: "10%", a range, or '' when none. */
export const discountPctText = <T extends Line>(g: Group<T>) => {
  const d = g.lines.map((l) => {
    const list = listOf(l);
    return list > 0 ? Math.round(((list - Number(l.rate)) / list) * 10000) / 100 : 0;
  });
  const lo = Math.min(...d);
  const hi = Math.max(...d);
  if (hi <= 0) return '';
  const f = (n: number) => `${Number(n.toFixed(2))}%`;
  return lo === hi ? f(lo) : `${f(lo)} – ${f(hi)}`;
};

