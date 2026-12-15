/**
 * Weekly backup into a folder on the admin's computer (e.g. D:\backup), browser only.
 * Each run makes a dated folder (2026-12-15, then "2026-12-15 (2)" …) with:
 *   - Excel-friendly CSV files (Products, Categories, Customers, Enquiries, GST Bills, …)
 *   - photos\ (product, category, slide and logo photos, named by SKU / colour)
 *   - data.json (everything, for restoring — not meant to be edited)
 * Data comes from /admin/backup (admin-only, read with the admin's own session).
 * Nothing is sent anywhere else; the folder handle stays in this browser (IndexedDB).
 */
import { readyFolder, savedFolder, writeFile, type DirHandle } from './saveFolder';

export const BACKUP_EVERY_DAYS = 7;
const LAST_KEY = 'mehfeez-last-backup';

type Row = Record<string, unknown>;
type Dump = { created_at: string; tables: Record<string, Row[]>; missing: string[] };

export function lastBackup(): Date | null {
  try {
    const v = localStorage.getItem(LAST_KEY);
    return v ? new Date(v) : null;
  } catch {
    return null;
  }
}

export function backupDue(): boolean {
  const last = lastBackup();
  return !last || Date.now() - last.getTime() >= BACKUP_EVERY_DAYS * 24 * 3600 * 1000;
}

/** The backup folder if it is chosen AND usable right now without asking (for the automatic run). */
export async function silentBackupFolder(): Promise<DirHandle | null> {
  const dir = await savedFolder('backup-folder');
  if (!dir) return null;
  try {
    return (await dir.queryPermission({ mode: 'readwrite' })) === 'granted' ? dir : null;
  } catch {
    return null;
  }
}

/** Call first in a click handler: asks for the folder / permission when needed. */
export const askBackupFolder = () => readyFolder('backup-folder');

// ---------- CSV helpers ----------
const cell = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  const s = Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** UTF-8 with BOM so Excel shows ₹ and Hindi correctly. */
function csv(head: string[], rows: unknown[][]): Blob {
  const text = [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  return new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' });
}
const day = (v: unknown) => (typeof v === 'string' ? v.slice(0, 10) : '');
const yes = (v: unknown) => (v ? 'Yes' : 'No');
const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 90) || 'photo';

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function exists(dir: DirHandle, name: string): Promise<boolean> {
  try {
    await dir.getDirectoryHandle(name, { create: false });
    return true;
  } catch {
    return false;
  }
}

export type Progress = (msg: string) => void;
export type BackupResult = { folder: string; files: number; photos: number; failedPhotos: number };

export async function runBackup(root: DirHandle, onProgress: Progress = () => {}): Promise<BackupResult> {
  onProgress('Reading data…');
  const res = await fetch('/admin/backup', { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not read the data (are you still logged in as admin?)');
  const dump = (await res.json()) as Dump;
  const t = (name: string) => dump.tables[name] ?? [];

  // A new dated folder; never overwrite an earlier backup.
  const base = stamp(new Date());
  let name = base;
  for (let i = 2; await exists(root, name); i++) name = `${base} (${i})`;
  const dir = await root.getDirectoryHandle(name, { create: true });
  let files = 0;
  const put = async (file: string, blob: Blob) => {
    await writeFile(dir, file, blob);
    files++;
  };

  onProgress('Saving Excel files…');
  const byId = <T extends Row>(rows: T[]) => new Map(rows.map((r) => [String(r.id), r]));
  const cats = byId(t('categories'));
  const products = byId(t('products'));
  const variants = t('product_variants');
  const priceOf = (pid: unknown, vid: unknown) =>
    t('product_prices').find((p) => p.product_id === pid && (p.variant_id ?? null) === (vid ?? null))?.price ?? '';
  const costOf = (vid: unknown) => t('product_costs').find((c) => c.variant_id === vid)?.cost_price ?? '';
  const catName = (id: unknown) => {
    const c = cats.get(String(id));
    if (!c) return '';
    const parent = c.parent_id ? cats.get(String(c.parent_id)) : null;
    return parent ? `${parent.name} › ${c.name}` : String(c.name);
  };

  // Products: one row per colour (or one row for a design without colours).
  const prodRows: unknown[][] = [];
  for (const p of t('products')) {
    const vs = variants.filter((v) => v.product_id === p.id);
    const common = [p.name, p.sku, catName(p.category_id), yes(p.is_published)];
    if (!vs.length) prodRows.push([...common, '', priceOf(p.id, null), '', p.stock_quantity, p.stock_status, p.moq, day(p.created_at)]);
    for (const v of vs)
      prodRows.push([...common, v.name, priceOf(p.id, v.id) || priceOf(p.id, null), costOf(v.id), v.stock_quantity, v.stock_status, p.moq, day(p.created_at)]);
  }
  await put('Products.csv', csv(['Design', 'SKU', 'Category', 'On website', 'Colour', 'Selling price ₹', 'Cost price ₹', 'Stock', 'Stock status', 'Min. qty', 'Added on'], prodRows));

  await put(
    'Categories.csv',
    csv(
      ['Category', 'Subcategory of', 'Web address', 'On website', 'Position'],
      t('categories').map((c) => [c.name, c.parent_id ? (cats.get(String(c.parent_id))?.name ?? '') : '', c.slug, yes(c.is_active), c.sort_order])
    )
  );

  await put(
    'Customers.csv',
    csv(
      ['Name', 'Company', 'Email', 'WhatsApp', 'City', 'Country', 'Business type', 'GST number', 'Status', 'Role', 'Registered'],
      t('profiles').map((c) => [c.full_name, c.company_name, c.email, c.whatsapp, c.city, c.country, c.business_type, c.gst_number, c.status, c.role, day(c.created_at)])
    )
  );

  await put(
    'Enquiries.csv',
    csv(
      ['Date', 'Name', 'Business', 'Email', 'WhatsApp', 'Country', 'Interested in', 'Quantity', 'Message', 'Status', 'Design'],
      t('enquiries').map((e) => [day(e.created_at), e.full_name, e.business_name, e.email, e.whatsapp, e.country, e.categories, e.estimated_quantity, e.message, e.status, products.get(String(e.product_id))?.name ?? ''])
    )
  );

  const bills = byId(t('invoices'));
  await put(
    'GST Bills.csv',
    csv(
      ['Bill no.', 'Date', 'Customer', 'Customer GSTIN', 'State', 'Taxable ₹', 'CGST ₹', 'SGST ₹', 'IGST ₹', 'Round off ₹', 'Total ₹', 'Status'],
      t('invoices').map((b) => [b.invoice_no, b.invoice_date, b.buyer_name, b.buyer_gstin, b.buyer_state, b.subtotal, b.cgst, b.sgst, b.igst, b.round_off, b.total, b.status])
    )
  );
  await put(
    'GST Bill items.csv',
    csv(
      ['Bill no.', 'Line', 'Item', 'HSN', 'Qty', 'Unit', 'Rate ₹', 'GST %', 'Amount ₹'],
      t('invoice_items').map((i) => [bills.get(String(i.invoice_id))?.invoice_no ?? '', i.line_no, i.description, i.hsn, i.qty, i.unit, i.rate, i.gst_rate, i.amount])
    )
  );

  await put(
    'Stock history.csv',
    csv(
      ['Date', 'Design', 'SKU', 'Colour', 'Change', 'Qty', 'Before', 'After', 'Reason'],
      t('stock_movements').map((m) => {
        const p = products.get(String(m.product_id));
        return [String(m.created_at ?? '').slice(0, 16).replace('T', ' '), p?.name ?? '', p?.sku ?? '', m.colour_name, m.movement_type, m.quantity, m.previous_stock, m.new_stock, m.reason];
      })
    )
  );

  // Credit billing: balance per customer, and every bill / payment.
  const parties = byId(t('parties'));
  const bal = new Map<string, { billed: number; paid: number }>();
  const addTo = (id: unknown, k: 'billed' | 'paid', v: unknown) => {
    const b = bal.get(String(id)) ?? { billed: 0, paid: 0 };
    b[k] += Number(v) || 0;
    bal.set(String(id), b);
  };
  for (const b of t('credit_bills')) if (b.status === 'issued') addTo(b.party_id, 'billed', b.total);
  for (const p of t('party_payments')) if (p.status === 'received') addTo(p.party_id, 'paid', p.amount);
  for (const r of t('credit_returns')) if (r.status === 'received') addTo(r.party_id, 'paid', r.total);
  await put(
    'Credit balances.csv',
    csv(
      ['Customer', 'Phone', 'City', 'Old balance ₹', 'Bills ₹', 'Paid + returned ₹', 'Balance ₹'],
      t('parties').map((p) => {
        const b = bal.get(String(p.id)) ?? { billed: 0, paid: 0 };
        const old = Number(p.opening_balance) || 0;
        return [p.name, p.phone, p.city, old, b.billed, b.paid, Math.round((old + b.billed - b.paid) * 100) / 100];
      })
    )
  );
  const entries = [
    ...t('credit_bills').map((b) => [b.bill_date, parties.get(String(b.party_id))?.name ?? '', `Bill ${b.bill_no}`, b.total, '', b.status]),
    ...t('party_payments').map((p) => [p.pay_date, parties.get(String(p.party_id))?.name ?? '', `Payment (${p.method}${p.reference ? ' ' + p.reference : ''})`, '', p.amount, p.status]),
    ...t('credit_returns').map((r) => [r.return_date, parties.get(String(r.party_id))?.name ?? '', `Goods return ${r.return_no}`, '', r.total, r.status])
  ].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  await put('Credit entries.csv', csv(['Date', 'Customer', 'Entry', 'Bill ₹', 'Paid / returned ₹', 'Status'], entries));
  const cbills = byId(t('credit_bills'));
  await put(
    'Credit bill items.csv',
    csv(
      ['Customer', 'Bill no.', 'Line', 'Item', 'Qty', 'Unit', 'Rate ₹', 'Amount ₹'],
      t('credit_bill_items').map((i) => {
        const cb = cbills.get(String(i.bill_id));
        return [parties.get(String(cb?.party_id))?.name ?? '', cb?.bill_no ?? '', i.line_no, i.description, i.qty, i.unit ?? 'pcs', i.rate, i.amount];
      })
    )
  );
  const crets = byId(t('credit_returns'));
  await put(
    'Credit return items.csv',
    csv(
      ['Customer', 'Return no.', 'Date', 'Item', 'Qty', 'Unit', 'Rate ₹', 'Amount ₹', 'Status'],
      t('credit_return_items').map((i) => {
        const r = crets.get(String(i.return_id));
        return [parties.get(String(r?.party_id))?.name ?? '', r?.return_no ?? '', r?.return_date ?? '', i.description, i.qty, i.unit, i.rate, i.amount, r?.status ?? ''];
      })
    )
  );

  await put('data.json', new Blob([JSON.stringify(dump, null, 1)], { type: 'application/json' }));

  // Photos, named so they can be recognised in Windows.
  const photos: { url: string; name: string }[] = [];
  const counter = new Map<string, number>();
  const add = (url: unknown, label: string) => {
    if (typeof url !== 'string' || !url) return;
    const key = safe(label);
    const n = (counter.get(key) ?? 0) + 1;
    counter.set(key, n);
    const ext = (url.split('?')[0].match(/\.(webp|jpe?g|png|avif|gif|svg)$/i)?.[1] ?? 'webp').toLowerCase();
    photos.push({ url, name: `${key} ${n}.${ext}` });
  };
  for (const img of t('product_images')) {
    const p = products.get(String(img.product_id));
    const v = variants.find((x) => x.id === img.variant_id);
    add(img.url, `${p?.sku ?? 'product'} ${v?.name ?? ''}`);
  }
  for (const c of t('categories')) add(c.image_url, `Category ${c.name}`);
  for (const s of t('hero_slides')) {
    add(s.image_url, `Slide ${s.title ?? ''}`);
    add(s.mobile_image_url, `Slide phone ${s.title ?? ''}`);
  }
  for (const s of t('site_settings')) {
    add(s.logo_url, 'Logo');
    add(s.hero_image_url, 'Homepage photo');
  }
  for (const s of t('invoice_settings')) {
    add(s.signature_url, 'Bill signature');
    add(s.upi_qr_url, 'Bill UPI QR');
  }

  let saved = 0;
  let failed = 0;
  if (photos.length) {
    const pdir = await dir.getDirectoryHandle('photos', { create: true });
    for (const ph of photos) {
      onProgress(`Saving photos… ${saved + failed + 1} of ${photos.length}`);
      try {
        const r = await fetch(new URL(ph.url, location.origin), { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        await writeFile(pdir, ph.name, await r.blob());
        saved++;
      } catch {
        failed++;
      }
    }
  }

  try {
    localStorage.setItem(LAST_KEY, new Date().toISOString());
  } catch {
    /* ignore */
  }
  return { folder: `${root.name}\\${name}`, files, photos: saved, failedPhotos: failed };
}
