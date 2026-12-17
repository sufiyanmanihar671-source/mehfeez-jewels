/**
 * Bulk product upload: read an Excel (.xlsx), CSV file or rows pasted from Excel, one row per
 * COLOUR, and group them into designs (one SKU = one design = many colours).
 * Runs in the browser for the preview; the server checks each design again before saving.
 */

export const TEMPLATE_HEADERS = ['SKU', 'Design name', 'Category', 'Colour', 'Selling price', 'Cost price', 'Stock', 'Material', 'Description'];
// 20 colours = about 27 database calls per design, safely under Cloudflare's 50-per-request limit.
export const MAX_COLOURS = 20;

export type ImportColour = { name: string; price: number | null; cost: number | null; qty: number };
export type ImportDesign = {
  sku: string;
  name: string;
  category: string;
  categoryId: string | null;
  material: string;
  description: string;
  colours: ImportColour[];
  errors: string[];
  rows: number[];
};
export type CategoryOption = { id: string; name: string };

// ---------- reading the table ----------

/** Rows of cells from CSV text or text pasted from Excel (tab-separated). */
export function parseText(text: string): string[][] {
  const clean = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const first = clean.split('\n').find((l) => l.trim()) ?? '';
  const delim = first.includes('\t') ? '\t' : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

/** Rows of the first sheet of an .xlsx file (read in the browser, no extra library). */
export async function parseXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const xml = (s: string | undefined) => (s ? new DOMParser().parseFromString(s, 'application/xml') : null);
  const strings = [...(xml(files['xl/sharedStrings.xml'])?.getElementsByTagName('si') ?? [])].map((si) =>
    [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('')
  );
  // The first sheet in the workbook (not always sheet1.xml).
  let sheetPath = '';
  const wb = xml(files['xl/workbook.xml']);
  const rels = xml(files['xl/_rels/workbook.xml.rels']);
  const firstSheet = wb?.getElementsByTagName('sheet')[0];
  const rid = firstSheet?.getAttribute('r:id') ?? firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  if (rid && rels) {
    const target = [...rels.getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') ?? '';
    sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  }
  if (!files[sheetPath]) sheetPath = Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).sort()[0] ?? '';
  const sheet = xml(files[sheetPath]);
  if (!sheet) throw new Error('No sheet found in this Excel file.');
  const out: string[][] = [];
  for (const r of [...sheet.getElementsByTagName('row')]) {
    const cells: string[] = [];
    for (const c of [...r.getElementsByTagName('c')]) {
      const ref = c.getAttribute('r') ?? '';
      const col = colIndex(ref.replace(/\d+/g, ''));
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      let val = '';
      if (t === 's') val = strings[Number(v)] ?? '';
      else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent ?? '').join('');
      else val = v;
      cells[col >= 0 ? col : cells.length] = val.trim();
    }
    const row = Array.from({ length: cells.length }, (_, i) => cells[i] ?? '');
    if (row.some((x) => x !== '')) out.push(row);
  }
  return out;
}

const colIndex = (letters: string) => (letters ? [...letters.toUpperCase()].reduce((a, ch) => a * 26 + (ch.charCodeAt(0) - 64), 0) - 1 : -1);

/** Minimal ZIP reader (xlsx files are zips). Uses the browser's built-in decompression. */
async function unzip(buf: ArrayBuffer, want: (name: string) => boolean): Promise<Record<string, string>> {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('This file is not a valid Excel (.xlsx) file.');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: Record<string, string> = {};
  for (let k = 0; k < count; k++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.slice(start, start + size);
    if (method === 0) out[name] = dec.decode(data);
    else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out[name] = await new Response(stream).text();
    }
  }
  return out;
}

// ---------- turning rows into designs ----------

const norm = (s: string) => s.toLowerCase().replace(/\s*(›|>|\/)\s*/g, ' › ').replace(/\s+/g, ' ').trim();

/** "₹1,250.00", "1250", "Rs 1250" → 1250; empty → null; anything else → NaN. */
export function money(v: string): number | null {
  const s = v.replace(/₹|rs\.?|inr|,|\s/gi, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
}

const HEADER_KEYS: Record<string, keyof typeof COLS> = {
  sku: 'sku', 'design code': 'sku', code: 'sku',
  'design name': 'name', name: 'name', 'product name': 'name', design: 'name',
  category: 'category',
  colour: 'colour', color: 'colour', 'colour name': 'colour', 'color name': 'colour',
  'selling price': 'price', price: 'price', 'wholesale price': 'price', rate: 'price',
  'cost price': 'cost', cost: 'cost',
  stock: 'qty', qty: 'qty', quantity: 'qty', 'stock (pcs)': 'qty', pcs: 'qty',
  material: 'material',
  description: 'description', details: 'description'
};
const COLS = { sku: 0, name: 1, category: 2, colour: 3, price: 4, cost: 5, qty: 6, material: 7, description: 8 };

export function buildDesigns(table: string[][], categories: CategoryOption[], existingSkus: Set<string>): ImportDesign[] {
  if (!table.length) return [];
  // Columns by the header row when there is one, otherwise the template order.
  let cols: Record<keyof typeof COLS, number> = { ...COLS };
  let body = table;
  let firstLine = 1;
  const head = table[0].map((c) => c.toLowerCase().replace(/[*₹()]/g, '').replace(/\s+/g, ' ').trim());
  if (head.some((h) => h === 'sku' || h === 'design code' || h === 'colour' || h === 'color')) {
    const found: Partial<Record<keyof typeof COLS, number>> = {};
    head.forEach((h, i) => {
      const key = HEADER_KEYS[h];
      if (key && found[key] === undefined) found[key] = i;
    });
    cols = { sku: -1, name: -1, category: -1, colour: -1, price: -1, cost: -1, qty: -1, material: -1, description: -1, ...found };
    body = table.slice(1);
    firstLine = 2;
  }
  const cell = (r: string[], k: keyof typeof COLS) => (cols[k] >= 0 ? (r[cols[k]] ?? '').trim() : '');

  const byFull = new Map(categories.map((c) => [norm(c.name), c.id]));
  const byLast = new Map<string, string | null>();
  for (const c of categories) {
    const last = norm(c.name.split('›').pop() ?? c.name);
    byLast.set(last, byLast.has(last) ? null : c.id); // null = the same name under two main categories
  }

  const designs = new Map<string, ImportDesign>();
  body.forEach((r, i) => {
    const line = i + firstLine;
    const sku = cell(r, 'sku').toUpperCase().replace(/\s+/g, '-');
    const name = cell(r, 'name');
    if (!sku && !name && !cell(r, 'colour')) return;
    const key = sku || `__line${line}`;
    let d = designs.get(key);
    if (!d) {
      const category = cell(r, 'category');
      const n = norm(category);
      const categoryId = category ? (byFull.get(n) ?? byLast.get(n) ?? null) : null;
      d = { sku, name, category, categoryId, material: cell(r, 'material'), description: cell(r, 'description'), colours: [], errors: [], rows: [] };
      if (!sku) d.errors.push(`Line ${line}: SKU is missing.`);
      else if (!/^[A-Z0-9._/-]+$/.test(sku) || sku.length > 64) d.errors.push(`SKU “${sku}”: use only letters, numbers and - . _ /`);
      else if (existingSkus.has(sku)) d.errors.push(`SKU ${sku} is already on the website — change it in Products instead.`);
      if (!name) d.errors.push(`Line ${line}: design name is missing.`);
      if (category && !categoryId)
        d.errors.push(byLast.get(n) === null ? `Category “${category}” is in two places — write it as “Main › Sub”.` : `Category “${category}” not found — check the spelling in Admin › Categories.`);
      designs.set(key, d);
    } else {
      if (!d.name && name) d.name = name;
      if (!d.material) d.material = cell(r, 'material');
      if (!d.description) d.description = cell(r, 'description');
    }
    d.rows.push(line);
    const colour = cell(r, 'colour');
    const price = money(cell(r, 'price'));
    const cost = money(cell(r, 'cost'));
    const qtyText = cell(r, 'qty').replace(/,|\s|pcs/gi, '');
    const qty = qtyText === '' ? 0 : Number(qtyText);
    if (!colour) return void d.errors.push(`Line ${line}: colour is missing.`);
    if (d.colours.some((c) => c.name.toLowerCase() === colour.toLowerCase())) return void d.errors.push(`Line ${line}: colour “${colour}” is written twice.`);
    if (Number.isNaN(price)) d.errors.push(`Line ${line}: selling price “${cell(r, 'price')}” is not a number.`);
    if (Number.isNaN(cost)) d.errors.push(`Line ${line}: cost price “${cell(r, 'cost')}” is not a number.`);
    if (!Number.isInteger(qty) || qty < 0 || qty > 1_000_000) d.errors.push(`Line ${line}: stock “${cell(r, 'qty')}” must be a whole number.`);
    d.colours.push({ name: colour.slice(0, 60), price: Number.isNaN(price) ? null : price, cost: Number.isNaN(cost) ? null : cost, qty: Number.isInteger(qty) && qty >= 0 ? qty : 0 });
  });
  for (const d of designs.values()) if (d.colours.length > MAX_COLOURS) d.errors.push(`More than ${MAX_COLOURS} colours — split this design or add the rest later.`);
  return [...designs.values()];
}

/** A blank template (CSV, opens in Excel) with two example rows. */
export function templateCsv(categoryExample = 'Bridal Jewellery'): string {
  const rows = [
    TEMPLATE_HEADERS,
    ['MJ-BR-101', 'Kundan Bridal Necklace Set', categoryExample, 'Ruby Red', '1250', '800', '20', 'Kundan, gold-plated', ''],
    ['MJ-BR-101', 'Kundan Bridal Necklace Set', categoryExample, 'Emerald Green', '1250', '800', '15', '', '']
  ];
  return '﻿' + rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n');
}
