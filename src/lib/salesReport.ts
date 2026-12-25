/**
 * Udhaar khata sales report — pure calculations (no database), so they can be tested.
 * Bills (+), goods returns (−) and payments received (−) are counted only when not cancelled.
 * A customer's old balance (from before the khata) counts as before every period.
 *
 * Profit is counted when the BILL is made (goods returned take their profit off).
 * Margin = (selling amount − cost) ÷ selling amount, net of goods returns. Cost comes from
 * the cost price in Products; a piece item without one counts cost = price before discount × (100 − margin)%.
 * Kg items never add profit — their sale is shown separately (kgSales).
 */

export type RParty = { id: string; name: string; city: string | null; opening_balance: number };
/** profit: for a bill, its profit (amount − cost of costed lines); for a return, the profit given back. */
export type REvent = { party_id: string; date: string; kind: 'bill' | 'return' | 'pay'; amount: number; profit?: number; kgAmount?: number; kgQty?: number; noCost?: number };

export type Totals = {
  opening: number; // balance at the start of the period
  sales: number; // bills issued
  bills: number; // number of bills
  returns: number; // goods returns
  received: number; // payments received
  profit: number; // profit on the bills of the period (minus goods returned), counted when the bill is made
  kgSales: number; // sale of kg items (bills − returns), shown separately; no profit is counted on kg
  kgQty: number; // kg sold (bills − returns)
  noCostSales: number; // sale of piece items marked "Cost not known" (no profit counted)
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

const order = { bill: 0, return: 1, pay: 2 } as const;

/** Gives every payment its earned profit (margin of that customer's goods billed up to that day). */
export function withPayProfit(events: REvent[]): REvent[] {
  const byParty = new Map<string, REvent[]>();
  for (const e of events) {
    const l = byParty.get(e.party_id) ?? [];
    l.push(e);
    byParty.set(e.party_id, l);
  }
  const out: REvent[] = [];
  for (const list of byParty.values()) {
    let sold = 0;
    let gain = 0;
    for (const e of [...list].sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind])) {
      if (e.kind === 'bill') {
        sold += e.amount;
        gain += e.profit ?? 0;
        out.push(e);
      } else if (e.kind === 'return') {
        sold -= e.amount;
        gain -= e.profit ?? 0;
        out.push(e);
      } else out.push({ ...e, profit: sold > 0 ? (e.amount * gain) / sold : 0 });
    }
  }
  return out;
}

/** Profit margin (%) of the goods billed (net of returns) before `to`, or null when nothing was sold. */
export function marginOf(events: REvent[], to: string): number | null {
  let sold = 0;
  let gain = 0;
  for (const e of events) {
    if (e.date >= to || e.kind === 'pay') continue;
    const s = e.kind === 'bill' ? 1 : -1;
    sold += s * e.amount;
    gain += s * (e.profit ?? 0);
  }
  return sold > 0 ? Math.round((gain / sold) * 1000) / 10 : null;
}

export function totals(parties: RParty[], events: REvent[], from: string, to: string): Totals {
  const ids = new Set(parties.map((p) => p.id));
  let opening = parties.reduce((a, p) => a + Number(p.opening_balance || 0), 0);
  let sales = 0, bills = 0, returns = 0, received = 0, profit = 0, kgSales = 0, kgQty = 0, noCostSales = 0;
  for (const e of events) {
    if (!ids.has(e.party_id)) continue;
    const signed = e.kind === 'bill' ? e.amount : -e.amount;
    if (e.date < from) opening += signed;
    else if (e.date < to) {
      if (e.kind === 'bill') {
        sales += e.amount;
        bills += 1;
        profit += e.profit ?? 0; // profit counts as soon as the bill is made
        kgSales += e.kgAmount ?? 0;
        kgQty += e.kgQty ?? 0;
        noCostSales += e.noCost ?? 0;
      } else if (e.kind === 'return') {
        returns += e.amount;
        profit -= e.profit ?? 0; // goods back: their profit comes off
        kgSales -= e.kgAmount ?? 0;
        kgQty -= e.kgQty ?? 0;
        noCostSales -= e.noCost ?? 0;
      } else received += e.amount;
    }
  }
  return { opening: round(opening), sales: round(sales), bills, returns: round(returns), received: round(received), profit: round(profit), kgSales: round(kgSales), kgQty: Math.round(kgQty * 1000) / 1000, noCostSales: round(noCostSales), closing: round(opening + sales - returns - received) };
}

/** Years that have activity, plus the current year, newest first. */
export function yearsOf(events: REvent[], current: number): number[] {
  const s = new Set<number>([current]);
  for (const e of events) s.add(Number(e.date.slice(0, 4)));
  return [...s].filter((y) => y > 2000).sort((a, b) => b - a);
}

export function buildReport(parties: RParty[], rawEvents: REvent[], opts: { year: number; month: number; party: string; current: number }) {
  const events = rawEvents;
  const scope = opts.party ? parties.filter((p) => p.id === opts.party) : parties;
  const scopeIds = new Set(scope.map((p) => p.id));
  const [from, to] = periodOf(opts.year, opts.month);
  const summary = { ...totals(scope, events, from, to), margin: marginOf(events.filter((e) => scopeIds.has(e.party_id)), to) };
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
    .map((p) => ({ id: p.id, name: p.name, city: p.city, margin: marginOf(events.filter((e) => e.party_id === p.id), to), ...totals([p], events, from, to) }))
    .filter((c) => c.opening || c.sales || c.returns || c.received || c.closing)
    .sort((a, b) => b.closing - a.closing || b.sales - a.sales || a.name.localeCompare(b.name));
  return { from, to, summary, months, years, customers, yearList: yearsOf(events, opts.current) };
}
