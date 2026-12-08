/** GST helpers shared by the admin invoice form (live totals) and the invoice page. The database does the final calculation. */

export const STATES: [code: string, name: string][] = [
  ['01', 'Jammu & Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'],
  ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'],
  ['17', 'Meghalaya'], ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'],
  ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'], ['24', 'Gujarat'], ['26', 'Dadra & Nagar Haveli and Daman & Diu'],
  ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'], ['31', 'Lakshadweep'], ['32', 'Kerala'],
  ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman & Nicobar Islands'], ['36', 'Telangana'],
  ['37', 'Andhra Pradesh'], ['38', 'Ladakh'], ['97', 'Other Territory']
];

export const stateName = (code: string) => STATES.find(([c]) => c === code)?.[1] ?? '';

/** The first two digits of a GSTIN are the state code. */
export const stateFromGstin = (gstin: string) => {
  const code = gstin.trim().slice(0, 2);
  return STATES.some(([c]) => c === code) ? code : '';
};

export type LineInput = { qty: number; rate: number; gst: number };
export type LineResult = { amount: number; cgst: number; sgst: number; igst: number };
export type Totals = { lines: LineResult[]; subtotal: number; cgst: number; sgst: number; igst: number; roundOff: number; total: number };

const money = (paise: number) => paise / 100;

/** Same rules as admin_create_invoice(): tax per line, in-state tax split in two, total rounded to the rupee. */
export function calcInvoice(items: LineInput[], intra: boolean): Totals {
  let sub = 0, c = 0, s = 0, i = 0;
  const lines = items.map((it) => {
    const amt = Math.round(it.qty * it.rate * 100);
    const tax = Math.round((amt * it.gst) / 100);
    const lc = intra ? Math.round(tax / 2) : 0;
    const ls = intra ? tax - lc : 0;
    const li = intra ? 0 : tax;
    sub += amt; c += lc; s += ls; i += li;
    return { amount: money(amt), cgst: money(lc), sgst: money(ls), igst: money(li) };
  });
  const exact = sub + c + s + i;
  const total = Math.round(exact / 100) * 100;
  return { lines, subtotal: money(sub), cgst: money(c), sgst: money(s), igst: money(i), roundOff: money(total - exact), total: money(total) };
}

const ONES = 'Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(' ');
const TENS = 'x x Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety'.split(' ');

function below100(n: number) {
  return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
}
function words(n: number) {
  let out = '';
  for (const [size, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']] as const) {
    if (n >= size) {
      out += `${words(Math.floor(n / size))} ${name} `;
      n %= size;
    }
  }
  if (n >= 100) {
    out += `${ONES[Math.floor(n / 100)]} Hundred `;
    n %= 100;
  }
  if (n) out += below100(n);
  return out.trim();
}

/** 40788 -> "Indian Rupees Forty Thousand Seven Hundred Eighty Eight Only" */
export function amountInWords(amount: number): string {
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  const r = rupees === 0 ? 'Zero' : words(rupees);
  return `Indian Rupees ${r}${paise ? ` and ${words(paise)} Paise` : ''} Only`;
}

/** Indian-style number with 2 decimals: 1234567.5 -> "12,34,567.50" */
export const inr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
