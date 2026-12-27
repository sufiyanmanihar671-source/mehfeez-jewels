// Minimal local stand-in for Supabase (PostgREST + Auth) used ONLY for
// end-to-end rendering tests of the SvelteKit app. It mimics the RLS outcome:
// product_prices rows are returned only for the "approved" test token.
import { createServer } from 'node:http';

const PORT = Number(process.env.MOCK_PORT || 54321);
const cat = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Bridal Jewellery', slug: 'bridal-jewellery', description: 'Complete bridal sets.', image_url: null, sort_order: 1, is_active: true };
const cat2 = { id: 'c2222222-2222-4222-8222-222222222222', name: 'Earrings', slug: 'earrings', description: 'Studs and jhumkas.', image_url: null, sort_order: 2, is_active: true, parent_id: null };
const cat3 = { id: 'c3333333-3333-4333-8333-333333333333', name: 'Jhumka', slug: 'jhumka', description: null, image_url: null, sort_order: 1, is_active: true, parent_id: cat2.id };
const product = {
  id: 'p1111111-1111-4111-8111-111111111111', name: 'Royal Kundan Bridal Set', slug: 'royal-kundan-bridal-set', sku: 'MJ-BR-001',
  description: 'Statement bridal necklace set with matching earrings.\n\nHand-finished stone setting.', category_id: cat.id, moq: 6,
  stock_status: 'in_stock', stock_quantity: 120, is_published: true, is_featured: true, is_new_arrival: true, is_bestseller: true,
  meta_title: null, meta_description: null, sort_order: 0, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
  category: { id: cat.id, name: cat.name, slug: cat.slug },
  // ONE design, ONE common SKU, two colours with their own photos and stock (Emerald is sold out).
  images: [
    { id: 'i1111111-1111-4111-8111-111111111111', url: '/samples/kundan-bridal-set.webp', alt: 'Ruby Red', sort_order: 0, variant_id: 'v1111111-1111-4111-8111-111111111111' },
    { id: 'i2222222-2222-4222-8222-222222222222', url: '/samples/ad-choker.webp', alt: 'Emerald', sort_order: 0, variant_id: 'v2222222-2222-4222-8222-222222222222' }
  ],
  variants: [
    { id: 'v1111111-1111-4111-8111-111111111111', name: 'Ruby Red', stock_status: 'in_stock', sort_order: 0, colour_slug: 'ruby-red', colour_hex: '#9B111E', stock_quantity: 25, is_active: true, material: 'Brass' },
    { id: 'v2222222-2222-4222-8222-222222222222', name: 'Emerald', stock_status: 'out_of_stock', sort_order: 1, colour_slug: 'emerald', colour_hex: '#046307', stock_quantity: 0, is_active: true }
  ]
};
const product2 = { ...product, id: 'p2222222-2222-4222-8222-222222222222', name: 'AD Jhumka Earrings', slug: 'ad-jhumka-earrings', sku: 'MJ-ER-014', category_id: cat3.id, category: { id: cat3.id, name: cat3.name, slug: cat3.slug }, variants: [], images: [], is_bestseller: false, stock_status: 'low_stock', stock_quantity: 4 };
const prices = [
  { product_id: product.id, variant_id: null, price: 4850, currency: 'INR', price_note: 'per set' },
  { product_id: product.id, variant_id: product.variants[0].id, price: 5100, currency: 'INR', price_note: null },
  { product_id: product2.id, variant_id: null, price: 690, currency: 'INR', price_note: null }
];
const users = {
  'approved-token': { id: 'u-approved', email: 'approved@test.local', status: 'approved', role: 'customer' },
  'pending-token': { id: 'u-pending', email: 'pending@test.local', status: 'pending', role: 'customer' },
  'admin-token': { id: 'u-admin', email: 'admin@test.local', status: 'approved', role: 'admin' },
  // Signed up with Google: only name + email, no business details yet.
  'google-token': { id: 'u-google', email: 'google@test.local', status: 'pending', role: 'customer', incomplete: true }
};
const profile = (u) => u.incomplete
  ? { id: u.id, email: u.email, full_name: 'Google Buyer', company_name: '', whatsapp: '', country: '', city: '', address: '', business_type: '', gst_number: null, website: null, additional_info: null, status: u.status, role: u.role, created_at: '2026-11-01T00:00:00Z' }
  : ({ id: u.id, email: u.email, full_name: 'Test Buyer', company_name: 'Test Traders', whatsapp: '+971501234567', country: 'United Arab Emirates', city: 'Dubai', address: 'Deira, Dubai', business_type: 'Wholesaler', gst_number: null, website: null, additional_info: null, status: u.status, role: u.role, created_at: '2026-11-01T00:00:00Z' });
const settings = { id: 1, gstin: '27KTWPM0334Q1ZM', whatsapp_number: '919321245814', whatsapp_message: 'Hello Mehfeez Jewels, I am interested in your wholesale jewellery collections.', video_call_number: '919321245814', video_call_message: 'Hello Mehfeez Jewels, I would like to schedule a video call to discuss your jewellery collections, wholesale pricing and bulk order requirements.', video_call_enabled: true, contact_phone: '+91 93212 45814', contact_email: null, address: 'Room No. 4, Malad West, Chincholi Bunder Road, Opposite Vivanta Hospital, Mumbai – 400064, Maharashtra, India.', business_hours: null, instagram_url: null, facebook_url: null, logo_url: null, hero_title: 'Artificial Jewellery, Crafted for Wholesale', hero_subtitle: 'Manufacturer and wholesale supplier for retailers and distributors worldwide.', hero_image_url: null };
export const enquiries = [];

// GST invoice (admin-only, like the RLS policies)
const INVOICE_ID = '33333333-3333-4333-8333-333333333333';
// Udhaar khata sample (admin-only)
const partyA = { id: 'a1111111-1111-4111-8111-111111111111', name: 'Raju Jewellers', phone: '9820012345', city: 'Surat', address: null, gstin: null, notes: null, created_at: '2026-12-01T10:00:00Z' };
const partyB = { id: 'a2222222-2222-4222-8222-222222222222', name: 'Sana Collection', phone: null, city: 'Pune', address: null, gstin: null, notes: null, created_at: '2026-12-02T10:00:00Z' };
// Raju: bill 1 ₹10 lakh (1 Dec), paid ₹2 lakh (5 Dec) + ₹2 lakh (12 Dec), then bill 2 ₹4 lakh (15 Dec) -> ₹10 lakh baaki
const creditBill = { id: 'b1111111-1111-4111-8111-111111111111', bill_no: '1', n: 1, party_id: partyA.id, bill_date: '2026-12-01', status: 'issued', subtotal: 1000000, round_off: 0, total: 1000000, notes: null, created_at: '2026-12-01T10:00:00Z' };
const creditBill2 = { id: 'b2222222-2222-4222-8222-222222222222', bill_no: '2', n: 2, party_id: partyA.id, bill_date: '2026-12-15', status: 'issued', subtotal: 400000, round_off: 0, total: 400000, notes: null, created_at: '2026-12-15T10:00:00Z' };
// Sana (sale or return): bill 1 = 100 sets + 2.5 kg chain, paid 20,000, returned 40 sets -> 47,500 left
const creditBill3 = { id: 'b3333333-3333-4333-8333-333333333333', bill_no: '1', n: 3, party_id: 'a2222222-2222-4222-8222-222222222222', bill_date: '2027-01-01', status: 'issued', subtotal: 107500, round_off: 0, total: 107500, notes: null, created_at: '2027-01-01T10:00:00Z' };
const creditItems = [
  { id: 'd1111111-1111-4111-8111-111111111111', bill_id: creditBill.id, product_id: 'p1111111-1111-4111-8111-111111111111', variant_id: 'v1111111-1111-4111-8111-111111111111', line_no: 1, description: 'MJ-BR-001 · Royal Kundan Bridal Set · Ruby Red', unit: 'pcs', qty: 100, rate: 5000, amount: 500000 },
  { id: 'd5555555-5555-4555-8555-555555555555', bill_id: creditBill.id, product_id: 'p1111111-1111-4111-8111-111111111111', list_rate: 5500, line_no: 2, description: 'MJ-BR-001 · Royal Kundan Bridal Set · Emerald', unit: 'pcs', qty: 100, rate: 5000, amount: 500000 },
  { id: 'd2222222-2222-4222-8222-222222222222', bill_id: creditBill2.id, no_cost: true, line_no: 1, description: 'Loose jhumka', unit: 'pcs', qty: 1000, rate: 400, amount: 400000 },
  { id: 'd3333333-3333-4333-8333-333333333333', bill_id: creditBill3.id, line_no: 1, description: 'MJ-ER-014 · AD Jhumka Earrings', unit: 'pcs', qty: 100, rate: 1000, amount: 100000 },
  { id: 'd4444444-4444-4444-8444-444444444444', bill_id: creditBill3.id, line_no: 2, description: 'Silver-plated chain', unit: 'kg', qty: 2.5, rate: 3000, amount: 7500 }
];
const creditReturn = { id: 'e1111111-1111-4111-8111-111111111111', return_no: '1', party_id: 'a2222222-2222-4222-8222-222222222222', return_date: '2027-01-25', status: 'received', total: 40000, notes: null, created_at: '2027-01-25T10:00:00Z' };
const creditReturnItems = [{ return_id: creditReturn.id, line_no: 1, bill_item_id: 'd3333333-3333-4333-8333-333333333333', description: 'MJ-ER-014 · AD Jhumka Earrings', unit: 'pcs', qty: 40, rate: 1000, amount: 40000 }];
const payments = [
  { id: 'c1111111-1111-4111-8111-111111111111', party_id: partyA.id, pay_date: '2026-12-05', amount: 200000, method: 'cash', reference: null, notes: null, status: 'received', created_at: '2026-12-05T10:00:00Z' },
  { id: 'c2222222-2222-4222-8222-222222222222', party_id: partyA.id, pay_date: '2026-12-12', amount: 200000, method: 'upi', reference: 'UTR998', notes: null, status: 'received', created_at: '2026-12-12T10:00:00Z' },
  { id: 'c3333333-3333-4333-8333-333333333333', party_id: 'a2222222-2222-4222-8222-222222222222', pay_date: '2027-01-10', amount: 20000, method: 'cash', reference: null, notes: null, status: 'received', created_at: '2027-01-10T10:00:00Z' }
];
const partyBalances = [
  { party_id: partyA.id, billed: 1400000, paid: 400000, balance: 1000000, last_activity: '2026-12-15' },
  { party_id: partyB.id, billed: 107500, paid: 20000, balance: 47500, last_activity: '2027-01-25', returned: 40000 }
];
const eqf = (list, q, keys) => list.filter((r) => keys.every((k) => !q[k] || String(r[k]) === q[k].replace('eq.', '')));

const invoice = {
  id: INVOICE_ID, invoice_no: '1', fy: '26-27', invoice_date: '2026-12-08', status: 'issued',
  seller_name: 'Mehfeez Jewels', seller_gstin: '27KTWPM0334Q1ZM', seller_address: 'Room No. 4, Moriya Niwas, Malad West, Mumbai - 400064', seller_phone: '+91 93212 45814', seller_state_code: '27',
  buyer_name: 'ADBHUT SALES (KANPUR)', buyer_address: '33/117, Biharilal Purna Complex, Shop No 53, Topi Bazar, Kanpur', buyer_gstin: '09CBXPS9524H1ZN', buyer_phone: '6306529698', buyer_state_code: '09', buyer_state: 'Uttar Pradesh',
  supply_type: 'inter', subtotal: 39600, cgst: 0, sgst: 0, igst: 1188, round_off: 0, total: 40788, notes: null, created_at: '2026-12-08T10:00:00Z'
};
const invoiceItems = [
  { id: 'i1', invoice_id: INVOICE_ID, line_no: 1, description: 'Bridal Set', hsn: '7117', unit: 'pcs', qty: 60, rate: 300, gst_rate: 3, amount: 18000, cgst: 0, sgst: 0, igst: 540 },
  { id: 'i2', invoice_id: INVOICE_ID, line_no: 2, description: 'Necklace', hsn: '7117', unit: 'pcs', qty: 180, rate: 120, gst_rate: 3, amount: 21600, cgst: 0, sgst: 0, igst: 648 }
];
const invoiceSettings = { id: 1, bank_name: 'Bank of Baroda', bank_branch: 'Mumbai - Malad', bank_account_no: '1234567890', bank_ifsc: 'BARB0TEST01', bank_account_holder: 'Mehfeez Jewels (test)', upi_id: 'test@upi', signature_url: 'https://oowhlrwxftiqyomhedod.supabase.co/storage/v1/object/public/site-assets/signature/2b441350-72e1-4f34-9d8d-e3a235bbeec0.png', upi_qr_url: null, terms: 'Thank you for doing business with us.', profit_margin: 40, profit_words: 'kundan' };

const writes = [];

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const user = users[token];
  const accept = req.headers.accept || '';
  const single = accept.includes('vnd.pgrst.object');
  const q = Object.fromEntries(url.searchParams);
  let body = '';
  for await (const c of req) body += c;

  if (url.pathname === '/auth/v1/user') return user ? send(res, 200, { id: user.id, email: user.email, email_confirmed_at: '2026-11-01T00:00:00Z', aud: 'authenticated', role: 'authenticated' }) : send(res, 401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' });

  const table = url.pathname.replace('/rest/v1/', '');
  // Writes used by the bulk upload: remembered so the e2e test can check them (admin only).
  if (url.pathname === '/__writes') return send(res, 200, writes);
  if (url.pathname.startsWith('/storage/v1/object/')) {
    if (user?.role !== 'admin') return send(res, 403, { statusCode: '403', error: 'Unauthorized', message: 'denied' });
    writes.push({ table: 'storage', rows: [{ method: req.method, path: url.pathname, size: body.length }] });
    return send(res, 200, req.method === 'DELETE' ? [] : { Key: url.pathname.replace('/storage/v1/object/', ''), Id: 'obj' });
  }
  if ((req.method === 'PATCH' || req.method === 'DELETE') && ['products', 'product_images'].includes(table)) {
    if (user?.role !== 'admin') return send(res, 401, { code: '42501', message: 'permission denied' });
    writes.push({ table: `${req.method} ${table}`, rows: [{ query: q, body: body ? JSON.parse(body) : null }] });
    const ids = (q.id ?? '').startsWith('in.(') ? q.id.slice(4, -1).split(',') : q.id ? [q.id.replace('eq.', '')] : [];
    return send(res, 200, ids.map((id) => ({ id })));
  }
  if (req.method === 'GET' && table === 'product_images' && q.id) return user?.role === 'admin' ? send(res, 200, { storage_path: 'products/x/y.webp' }) : send(res, 406, { code: 'PGRST116', message: 'no rows' });
  if (req.method === 'POST' && ['products', 'product_variants', 'product_prices', 'product_costs', 'product_images', 'rpc/admin_adjust_stock', 'rpc/admin_create_credit_bill', 'rpc/admin_edit_credit_bill', 'bill_shortcuts'].includes(table)) {
    if (user?.role !== 'admin') return send(res, 401, { code: '42501', message: 'permission denied' });
    const data = JSON.parse(body || 'null');
    const list = (Array.isArray(data) ? data : [data]).map((r, i) => ({ id: `${table.slice(0, 3)}${writes.length}-${i}-0000-4000-8000-000000000000`.slice(0, 36), ...r }));
    if (table === 'products' && list.some((r) => [product.sku, product2.sku].includes(r.sku))) return send(res, 409, { code: '23505', message: 'duplicate key value violates unique constraint "products_sku_key"' });
    writes.push({ table, rows: list });
    if (table === 'rpc/admin_create_credit_bill') return send(res, 200, 'b9999999-9999-4999-8999-999999999999');
    if (table.startsWith('rpc/')) return send(res, 200, null);
    return single ? send(res, 201, list[0]) : send(res, 201, list);
  }
  let rows = [];
  if (table === 'site_settings') rows = [settings];
  else if (table === 'categories') rows = [cat, cat2, cat3].filter((r) => !q.parent_id || (q.parent_id === 'is.null' ? !r.parent_id : r.parent_id === q.parent_id.replace('eq.', '')));
  else if (table === 'products') {
    rows = [product, product2];
    if (q.slug) rows = rows.filter((r) => r.slug === q.slug.replace('eq.', ''));
    if (q.id) rows = rows.filter((r) => r.id === q.id.replace('eq.', ''));
    if (q.category_id) rows = rows.filter((r) => (q.category_id.startsWith('in.(') ? q.category_id.slice(4, -1).split(',') : [q.category_id.replace('eq.', '')]).includes(r.category_id));
  } else if (table === 'product_prices') {
    // Simulates RLS: anon -> permission denied, non-approved -> zero rows.
    if (!user) return send(res, 401, { code: '42501', message: 'permission denied for table product_prices' });
    rows = user.status === 'approved' ? prices : [];
  } else if (table === 'profiles') rows = user ? [profile(user)] : [];
  else if (table === 'invoices') rows = (user?.role === 'admin' ? [invoice] : []).filter((r) => !q.invoice_no || r.invoice_no === q.invoice_no.replace('eq.', ''));
  else if (table === 'invoice_items') rows = user?.role === 'admin' ? invoiceItems : [];
  else if (table === 'product_costs') rows = user?.role === 'admin' ? [{ variant_id: 'v1111111-1111-4111-8111-111111111111', cost_price: 2000 }] : [];
  else if (table === 'invoice_settings') rows = user?.role === 'admin' ? [invoiceSettings] : [];
  else if (table === 'product_variants') rows = user?.role === 'admin' && !q.product_id ? product.variants.map((v) => ({ ...v, product_id: product.id })).filter((v) => !q.id || (q.id.startsWith('in.(') ? q.id.slice(4, -1).split(',').includes(v.id) : v.id === q.id.replace('eq.', ''))) : user?.role === 'admin' && q.id && q.product_id === `eq.${product.id}` ? product.variants.filter((v) => v.id === q.id.replace('eq.', '')) : [];
  else if (table === 'enquiries') rows = [];
  else if (table === 'stock_movements')
    rows = user?.role === 'admin'
      ? [
          { id: 'm2222222-2222-4222-8222-222222222222', variant_id: 'v1111111-1111-4111-8111-111111111111', colour_name: 'Ruby Red', movement_type: 'add', quantity: 5, previous_stock: 20, new_stock: 25, reason: 'Stock received', reference_id: null, created_at: '2026-12-10T10:00:00Z' },
          { id: 'm1111111-1111-4111-8111-111111111111', variant_id: 'v1111111-1111-4111-8111-111111111111', colour_name: 'Ruby Red', movement_type: 'set', quantity: 20, previous_stock: 0, new_stock: 20, reason: 'Opening stock', reference_id: null, created_at: '2026-12-01T10:00:00Z' },
          { id: 'm3333333-3333-4333-8333-333333333333', variant_id: 'v2222222-2222-4222-8222-222222222222', colour_name: 'Emerald', movement_type: 'remove', quantity: 3, previous_stock: 3, new_stock: 0, reason: 'Khata bill 2 – Raju', reference_id: 'khata Raju #2', created_at: '2026-12-11T10:00:00Z' }
        ].filter((m) => (!q.variant_id || m.variant_id === q.variant_id.replace('eq.', '')) && (!q.id || m.id === q.id.replace('eq.', '')) && (!q.created_at || !q.created_at.startsWith('gt.') || m.created_at > q.created_at.slice(3)))
      : [];
  else if (table === 'parties') rows = user?.role === 'admin' ? eqf([partyA, partyB], q, ['id']) : [];
  else if (table === 'party_balances') rows = user?.role === 'admin' ? partyBalances : [];
  else if (table === 'credit_bills') rows = user?.role === 'admin' ? eqf([creditBill, creditBill2, creditBill3], q, ['id', 'party_id']) : [];
  else if (table === 'credit_bill_items') rows = user?.role === 'admin' ? creditItems.filter((r) => (q.product_id !== 'is.null' || !r.product_id) && (q.variant_id !== 'is.null' || !r.variant_id) && (!q.bill_id || (q.bill_id.startsWith('in.(') ? q.bill_id.slice(4, -1).split(',').includes(r.bill_id) : r.bill_id === q.bill_id.replace('eq.', ''))) && (!q.id || (q.id.startsWith('in.(') ? q.id.slice(4, -1).split(',').includes(r.id) : r.id === q.id.replace('eq.', '')))).map((r) => ({ ...r, bill: { bill_no: [creditBill, creditBill2, creditBill3].find((b) => b.id === r.bill_id)?.bill_no } })) : [];
  else if (table === 'bill_shortcuts') rows = user?.role === 'admin' ? [{ code: 'mk', name: 'Moissanite Kundan' }, { code: 'ns', name: 'Necklace Set' }, { code: 'ad', name: 'American Diamond' }] : [];
  else if (table === 'credit_returns') rows = user?.role === 'admin' ? eqf([creditReturn], q, ['id', 'party_id']) : [];
  else if (table === 'credit_return_items') {
    const inList = (v, x) => (v.startsWith('in.(') ? v.slice(4, -1).split(',').includes(x) : x === v.replace('eq.', ''));
    rows = user?.role === 'admin'
      ? creditReturnItems
          .filter((r) => (!q.return_id || inList(q.return_id, r.return_id)) && (!q.bill_item_id || inList(q.bill_item_id, r.bill_item_id)))
          .map((r) => ({ ...r, ret: creditReturn }))
      : [];
  }
  else if (table === 'party_payments') rows = user?.role === 'admin' ? eqf(payments, q, ['party_id']) : [];
  else if (table === 'rpc/submit_enquiry') {
    enquiries.push(JSON.parse(body));
    return send(res, 200, 'e-1');
  }

  if (q.limit) rows = rows.slice(0, Number(q.limit));
  if (single) return rows.length ? send(res, 200, rows[0]) : send(res, 406, { code: 'PGRST116', message: 'no rows' });
  send(res, 200, rows, { 'Content-Range': `0-${Math.max(0, rows.length - 1)}/${rows.length}` });
}).listen(PORT, () => console.log(`mock supabase on ${PORT}`));
