/**
 * Udhaar khata sales report — pure calculations (no database), so they can be tested.
 * Bills (+), goods returns (−) and payments received (−) are counted only when not cancelled.
 * A customer's old balance (from before the khata) counts as before every period.
 */

export type RParty = { id: string; name: string; city: string | null; opening_balance: number };
export type REvent = { party_id: string; date: string; kind: 'bill' | 'return' | 'pay'; amount: number };

export type Totals = {
  opening: number; // balance at the start of the period
  sales: number; // bills issued
  bills: number; // number of bills
  returns: number; // goods returns
  received: number; // payments received
  closing: number; // balance at the end of the period
};

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const round = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');

/** [from, to) as YYYY-MM-DD; month 0 = the whole year. */
export function periodOf(year: number, month: number): [string, string] {
  if (!month) return [`${year}-01-01`, `${year + 1}-01-01`];
  return [`${year}-${pad(month)}-01`, month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`];
}

export function totals(parties: RParty[], events: REvent[], from: string, to: string): Totals {
  const ids = new Set(parties.map((p) => p.id));
  let opening = parties.reduce((a, p) => a + Number(p.opening_balance || 0), 0);
  let sales = 0, bills = 0, returns = 0, received = 0;
  for (const e of events) {
    if (!ids.has(e.party_id)) continue;
    const signed = e.kind === 'bill' ? e.amount : -e.amount;
    if (e.date < from) opening += signed;
    else if (e.date < to) {
      if (e.kind === 'bill') {
        sales += e.amount;
        bills += 1;
      } else if (e.kind === 'return') returns += e.amount;
      else received += e.amount;
    }
  }
  return { opening: round(opening), sales: round(sales), bills, returns: round(returns), received: round(received), closing: round(opening + sales - returns - received) };
}

/** Years that have activity, plus the current year, newest first. */
export function yearsOf(events: REvent[], current: number): number[] {
  const s = new Set<number>([current]);
  for (const e of events) s.add(Number(e.date.slice(0, 4)));
  return [...s].filter((y) => y > 2000).sort((a, b) => b - a);
}

export function buildReport(parties: RParty[], events: REvent[], opts: { year: number; month: number; party: string; current: number }) {
  const scope = opts.party ? parties.filter((p) => p.id === opts.party) : parties;
  const [from, to] = periodOf(opts.year, opts.month);
  const summary = totals(scope, events, from, to);
  const months = MONTHS.map((name, i) => {
    const [f, t] = periodOf(opts.year, i + 1);
    return { month: i + 1, name, ...totals(scope, events, f, t) };
  });
  const years = yearsOf(events, opts.current).map((y) => {
    const [f, t] = periodOf(y, 0);
    return { year: y, ...totals(scope, events, f, t) };
  });
  // Customer-wise for the chosen period (customers with nothing to show are left out).
  const customers = scope
    .map((p) => ({ id: p.id, name: p.name, city: p.city, ...totals([p], events, from, to) }))
    .filter((c) => c.opening || c.sales || c.returns || c.received || c.closing)
    .sort((a, b) => b.closing - a.closing || b.sales - a.sales || a.name.localeCompare(b.name));
  return { from, to, summary, months, years, customers, yearList: yearsOf(events, opts.current) };
}
