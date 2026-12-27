// Database security tests: runs the real Supabase migrations inside PGlite
// (in-process Postgres) with a minimal stub of Supabase's auth schema and
// roles, then verifies Row Level Security behaves as required.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const ADMIN = '00000000-0000-0000-0000-00000000000a';
const PENDING = '00000000-0000-0000-0000-00000000000b';
const APPROVED = '00000000-0000-0000-0000-00000000000c';
const REJECTED = '00000000-0000-0000-0000-00000000000d';

const SUPABASE_STUB = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`;

/** Run SQL as a Supabase role (anon / authenticated) with an optional user id. */
async function as(role, uid, sql, params = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec('reset role;');
  }
}

before(async () => {
  await db.exec(SUPABASE_STUB);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql') && !f.includes('storage')).sort()) {
    await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  }
  const users = [
    [ADMIN, 'admin@test.local'], [PENDING, 'pending@test.local'],
    [APPROVED, 'approved@test.local'], [REJECTED, 'rejected@test.local']
  ];
  for (const [id, email] of users) {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [
      id, email, JSON.stringify({ full_name: 'Test ' + email, company_name: 'Co', country: 'India' })
    ]);
  }
  await db.exec(`
    update public.profiles set role = 'admin', status = 'approved' where id = '${ADMIN}';
    update public.profiles set status = 'approved' where id = '${APPROVED}';
    update public.profiles set status = 'rejected' where id = '${REJECTED}';
    insert into public.products (id, name, slug, sku, moq) values
      ('11111111-1111-1111-1111-111111111111', 'AD Necklace', 'ad-necklace', 'MJ-001', 6);
    insert into public.products (id, name, slug, sku, is_published) values
      ('22222222-2222-2222-2222-222222222222', 'Hidden', 'hidden', 'MJ-002', false);
    insert into public.product_prices (product_id, price) values
      ('11111111-1111-1111-1111-111111111111', 1450),
      ('22222222-2222-2222-2222-222222222222', 999);
  `);
});

test('signup trigger creates a pending customer profile', async () => {
  const r = await db.query(`select status, role, full_name from public.profiles where id = $1`, [PENDING]);
  assert.deepEqual(r.rows[0], { status: 'pending', role: 'customer', full_name: 'Test pending@test.local' });
});

test('guests can browse published products but not unpublished ones', async () => {
  const r = await as('anon', null, `select sku from public.products order by sku`);
  assert.deepEqual(r.rows.map((x) => x.sku), ['MJ-001']);
});

test('guests cannot read wholesale prices at all', async () => {
  await assert.rejects(as('anon', null, `select * from public.product_prices`), /permission denied/);
});

test('pending and rejected customers get zero price rows', async () => {
  for (const uid of [PENDING, REJECTED]) {
    const r = await as('authenticated', uid, `select * from public.product_prices`);
    assert.equal(r.rows.length, 0, `uid ${uid} should see no prices`);
  }
});

test('approved customers see prices of published products only', async () => {
  const r = await as('authenticated', APPROVED, `select price::text from public.product_prices`);
  assert.deepEqual(r.rows, [{ price: '1450.00' }]);
});

test('admin sees all prices', async () => {
  const r = await as('authenticated', ADMIN, `select count(*)::int n from public.product_prices`);
  assert.equal(r.rows[0].n, 2);
});

test('customers cannot approve themselves or become admin', async () => {
  await assert.rejects(
    as('authenticated', PENDING, `update public.profiles set status = 'approved' where id = $1`, [PENDING]),
    /protected profile fields/
  );
  await assert.rejects(
    as('authenticated', PENDING, `update public.profiles set role = 'admin' where id = $1`, [PENDING]),
    /protected profile fields/
  );
});

test('customers can edit their own business details', async () => {
  await as('authenticated', PENDING, `update public.profiles set city = 'Dubai' where id = $1`, [PENDING]);
  const r = await db.query(`select city, status from public.profiles where id = $1`, [PENDING]);
  assert.deepEqual(r.rows[0], { city: 'Dubai', status: 'pending' });
});

test('customers cannot read or edit other profiles', async () => {
  const r = await as('authenticated', PENDING, `select id from public.profiles`);
  assert.deepEqual(r.rows.map((x) => x.id), [PENDING]);
  const u = await as('authenticated', PENDING, `update public.profiles set city = 'X' where id = $1 returning id`, [APPROVED]);
  assert.equal(u.rows.length, 0);
});

test('admin can approve customers', async () => {
  await as('authenticated', ADMIN, `update public.profiles set status = 'approved' where id = $1`, [REJECTED]);
  const r = await db.query(`select status, status_changed_at is not null as stamped from public.profiles where id = $1`, [REJECTED]);
  assert.deepEqual(r.rows[0], { status: 'approved', stamped: true });
  await db.query(`update public.profiles set status = 'rejected' where id = $1`, [REJECTED]);
});

test('non-admins cannot write catalogue data or prices', async () => {
  await assert.rejects(
    as('authenticated', APPROVED, `insert into public.products (name, slug, sku) values ('x', 'x', 'X1')`),
    /row-level security/
  );
  const u = await as('authenticated', APPROVED, `update public.product_prices set price = 1 returning id`);
  assert.equal(u.rows.length, 0);
  const s = await as('authenticated', APPROVED, `update public.site_settings set whatsapp_number = '1' returning id`);
  assert.equal(s.rows.length, 0);
});

test('enquiries go through validated, rate-limited RPC only', async () => {
  await assert.rejects(
    as('anon', null, `insert into public.enquiries (full_name, business_name, email, whatsapp, country, message) values ('a','b','c','d','e','f')`),
    /permission denied/
  );
  const payload = {
    full_name: 'Ali Khan', business_name: 'Khan Traders', email: 'ali@example.com',
    whatsapp: '+971 50 123 4567', country: 'United Arab Emirates', categories: ['Bridal Jewellery'],
    estimated_quantity: '200 sets', message: 'Please share your bridal catalogue.'
  };
  const r = await as('anon', null, `select public.submit_enquiry($1::jsonb, 'ip-1') id`, [JSON.stringify(payload)]);
  assert.ok(r.rows[0].id);
  await assert.rejects(
    as('anon', null, `select public.submit_enquiry($1::jsonb, 'ip-1')`, [JSON.stringify({ ...payload, email: 'bad' })]),
    /invalid_email/
  );
  for (let i = 0; i < 4; i++) {
    await as('anon', null, `select public.submit_enquiry($1::jsonb, 'ip-1')`, [JSON.stringify(payload)]);
  }
  await assert.rejects(
    as('anon', null, `select public.submit_enquiry($1::jsonb, 'ip-1')`, [JSON.stringify(payload)]),
    /rate_limited/
  );
  const guestRead = await as('anon', null, `select count(*)::int n from public.enquiries`).catch((e) => e);
  assert.ok(guestRead instanceof Error || guestRead.rows[0].n === 0);
  const adminRead = await as('authenticated', ADMIN, `select count(*)::int n from public.enquiries`);
  assert.equal(adminRead.rows[0].n, 5);
});

test('admin_stats is admin-only', async () => {
  await assert.rejects(as('authenticated', APPROVED, `select public.admin_stats()`), /forbidden/);
  const r = await as('authenticated', ADMIN, `select public.admin_stats() s`);
  assert.equal(r.rows[0].s.customers_total, 3);
});

test('rate limit table is not directly accessible', async () => {
  await assert.rejects(as('anon', null, `select * from public.rate_limits`), /permission denied/);
  await assert.rejects(as('authenticated', APPROVED, `select public.hit_rate_limit('x', 1, '1 hour')`), /permission denied/);
});

test('default categories are seeded with type/style groups', async () => {
  const r = await as('anon', null, `select category_group g, count(*)::int n from public.categories group by 1 order by 1`);
  assert.deepEqual(r.rows, [{ g: 'style', n: 6 }, { g: 'type', n: 8 }]);
});

test('product collection tags accept only known values', async () => {
  await db.query(`update public.products set collections = '{trending,premium}' where sku = 'MJ-001'`);
  const r = await as('anon', null, `select collections from public.products where collections @> '{premium}'`);
  assert.equal(r.rows.length, 1);
  await assert.rejects(db.query(`update public.products set collections = '{fake}' where sku = 'MJ-001'`), /check constraint/);
});

test('product detail fields: saved, public-readable, video link must be https', async () => {
  await db.query(`update public.products set colors = '{Ruby,Emerald}', sizes = '{2.4,2.6}', material = 'Brass', video_url = 'https://youtu.be/x' where sku = 'MJ-001'`);
  const r = await as('anon', null, `select colors, sizes, material from public.products where sku = 'MJ-001'`);
  assert.deepEqual(r.rows[0], { colors: ['Ruby', 'Emerald'], sizes: ['2.4', '2.6'], material: 'Brass' });
  await assert.rejects(db.query(`update public.products set video_url = 'javascript:alert(1)' where sku = 'MJ-001'`), /check constraint/);
});

test('stock per colour: saved as a list, public-readable, must be an array of max 20', async () => {
  await db.query(`update public.products set color_stock = '[{"name":"Ruby","status":"in_stock","qty":40},{"name":"Emerald","status":"out_of_stock","qty":0}]' where sku = 'MJ-001'`);
  const r = await as('anon', null, `select color_stock from public.products where sku = 'MJ-001'`);
  assert.deepEqual(r.rows[0].color_stock.map((c) => c.status), ['in_stock', 'out_of_stock']);
  await assert.rejects(db.query(`update public.products set color_stock = '{"name":"x"}' where sku = 'MJ-001'`), /check constraint/);
  const many = JSON.stringify(Array.from({ length: 21 }, (_, i) => ({ name: 'C' + i, status: 'in_stock', qty: 1 })));
  await assert.rejects(db.query(`update public.products set color_stock = $1 where sku = 'MJ-001'`, [many]), /check constraint/);
});

test('colours: one common SKU, own stock/photos, inactive hidden, unique per design', async () => {
  const P = '11111111-1111-1111-1111-111111111111';
  await db.query(`insert into public.product_variants (product_id, name, colour_slug, colour_hex, stock_quantity) values
    ('${P}', 'Ruby Red', 'ruby-red', '#9B111E', 25), ('${P}', 'Emerald', 'emerald', '#046307', 12)`);
  await db.query(`update public.product_variants set is_active = false where product_id = '${P}' and name = 'Emerald'`);
  const pub = await as('anon', null, `select name from public.product_variants where product_id = '${P}' and colour_slug is not null`);
  assert.deepEqual(pub.rows.map((x) => x.name), ['Ruby Red'], 'visitors see active colours only');
  const adm = await as('authenticated', ADMIN, `select count(*)::int n from public.product_variants where product_id = '${P}' and colour_slug is not null`);
  assert.equal(adm.rows[0].n, 2);
  await assert.rejects(db.query(`insert into public.product_variants (product_id, name) values ('${P}', 'ruby red')`), /unique|duplicate/);
  await assert.rejects(db.query(`insert into public.product_variants (product_id, name, colour_hex) values ('${P}', 'Bad', 'red')`), /check constraint/);
  await assert.rejects(db.query(`update public.product_variants set stock_quantity = -1 where name = 'Ruby Red'`), /check constraint/);
  // photo must belong to the same design as its colour
  const ruby = (await db.query(`select id from public.product_variants where name = 'Ruby Red'`)).rows[0].id;
  await db.query(`insert into public.product_images (product_id, variant_id, url) values ('${P}', '${ruby}', 'https://x/ruby.webp')`);
  await assert.rejects(
    db.query(`insert into public.product_images (product_id, variant_id, url) values ('22222222-2222-2222-2222-222222222222', '${ruby}', 'https://x/bad.webp')`),
    /different designs/
  );
});

test('stock: only admins adjust it, atomically, never negative, history kept per colour', async () => {
  const P = '11111111-1111-1111-1111-111111111111';
  const ids = Object.fromEntries((await db.query(`select name, id from public.product_variants where product_id = '${P}' and colour_slug is not null`)).rows.map((r) => [r.name, r.id]));
  // customers and guests cannot change stock
  await assert.rejects(as('authenticated', APPROVED, `select public.admin_adjust_stock($1, 'add', 5, 'x')`, [ids['Ruby Red']]), /forbidden/);
  await assert.rejects(as('anon', null, `select public.admin_adjust_stock($1, 'add', 5, 'x')`, [ids['Ruby Red']]), /permission denied/);
  const u = await as('authenticated', APPROVED, `update public.product_variants set stock_quantity = 999 where id = $1 returning id`, [ids['Ruby Red']]);
  assert.equal(u.rows.length, 0, 'customers cannot write variants');
  // admin: remove 2 from Ruby only
  const r1 = await as('authenticated', ADMIN, `select public.admin_adjust_stock($1, 'remove', 2, 'Sold on WhatsApp', 'ENQ-1') n`, [ids['Ruby Red']]);
  assert.equal(r1.rows[0].n, 23);
  const emerald = await as('authenticated', ADMIN, `select stock_quantity from public.product_variants where id = $1`, [ids['Emerald']]);
  assert.equal(emerald.rows[0].stock_quantity, 12, 'other colours untouched');
  // cannot oversell
  await assert.rejects(as('authenticated', ADMIN, `select public.admin_adjust_stock($1, 'remove', 24, 'too many')`, [ids['Ruby Red']]), /not enough stock/);
  // restore (cancelled) and set
  await as('authenticated', ADMIN, `select public.admin_adjust_stock($1, 'add', 2, 'Order cancelled', 'ENQ-1')`, [ids['Ruby Red']]);
  await as('authenticated', ADMIN, `select public.admin_adjust_stock($1, 'set', 0, 'Count')`, [ids['Emerald']]);
  const st = await as('authenticated', ADMIN, `select stock_status from public.product_variants where id = $1`, [ids['Emerald']]);
  assert.equal(st.rows[0].stock_status, 'out_of_stock');
  const hist = await as('authenticated', ADMIN, `select movement_type, previous_stock, new_stock from public.stock_movements where variant_id = $1 order by created_at, id`, [ids['Ruby Red']]);
  assert.deepEqual(hist.rows.map((h) => [h.movement_type, h.previous_stock, h.new_stock]), [['remove', 25, 23], ['add', 23, 25]]);
  // history is admin-read-only and cannot be edited
  await assert.rejects(as('anon', null, `select * from public.stock_movements`), /permission denied/);
  const none = await as('authenticated', APPROVED, `select * from public.stock_movements`);
  assert.equal(none.rows.length, 0);
  await assert.rejects(as('authenticated', ADMIN, `delete from public.stock_movements`), /permission denied/);
});

test('GSTIN: public can read it, only a valid 15-character number is stored, only admins write', async () => {
  await as('authenticated', ADMIN, `update public.site_settings set gstin = '27ABCDE1234F1Z5' where id = 1`);
  const r = await as('anon', null, `select gstin from public.site_settings where id = 1`);
  assert.equal(r.rows[0].gstin, '27ABCDE1234F1Z5');
  await assert.rejects(db.query(`update public.site_settings set gstin = 'bad' where id = 1`), /check constraint/);
  const w = await as('authenticated', APPROVED, `update public.site_settings set gstin = '99ZZZZZ9999Z1Z1' where id = 1 returning id`);
  assert.equal(w.rows.length, 0, 'customers cannot change settings');
});

test('hero slides: public sees active only, only admins can write', async () => {
  await as('authenticated', ADMIN, `insert into public.hero_slides (image_url, title, is_active) values ('https://x.supabase.co/a.webp', 'Live', true), ('https://x.supabase.co/b.webp', 'Draft', false)`);
  const pub = await as('anon', null, `select title from public.hero_slides`);
  assert.deepEqual(pub.rows, [{ title: 'Live' }]);
  const adm = await as('authenticated', ADMIN, `select count(*)::int n from public.hero_slides`);
  assert.equal(adm.rows[0].n, 2);
  await assert.rejects(
    as('authenticated', APPROVED, `insert into public.hero_slides (image_url, title) values ('https://x/a', 'Hack')`),
    /row-level security/
  );
  await assert.rejects(
    as('authenticated', ADMIN, `insert into public.hero_slides (image_url, title, cta_href) values ('https://x/a', 'Bad', 'javascript:alert(1)')`),
    /check constraint/
  );
});

test('GST invoices: admin-only, gap-free numbers, CGST+SGST in-state / IGST out of state, never edited or deleted', async () => {
  await as('authenticated', ADMIN, `update public.site_settings set gstin = '27KTWPM0334Q1ZM', address = 'Malad West, Mumbai' where id = 1`);
  const items = [
    { description: 'Bridal Set', hsn: '7117', qty: 60, rate: 300, gst_rate: 3 },
    { description: 'Necklace', hsn: '7117', qty: 180, rate: 120, gst_rate: 3 }
  ];
  const make = (state, name) =>
    as('authenticated', ADMIN, `select public.admin_create_invoice($1::jsonb) id`, [
      JSON.stringify({ invoice_date: '2026-12-08', buyer_name: name, buyer_gstin: '09CBXPS9524H1ZN', buyer_state_code: state, buyer_state: 'x', items })
    ]);

  // other state (Uttar Pradesh 09): IGST 3% -> 39,600 + 1,188 = 40,788
  const a = await make('09', 'Adbhut Sales');
  const ia = (await as('authenticated', ADMIN, `select * from public.invoices where id = $1`, [a.rows[0].id])).rows[0];
  assert.equal(ia.invoice_no, '1');
  assert.equal(ia.supply_type, 'inter');
  assert.equal(Number(ia.subtotal), 39600);
  assert.equal(Number(ia.igst), 1188);
  assert.equal(Number(ia.cgst) + Number(ia.sgst), 0);
  assert.equal(Number(ia.total), 40788);

  // same state (Maharashtra 27): tax split in half, next number, total identical
  const b = await make('27', 'Local Shop');
  const ib = (await as('authenticated', ADMIN, `select * from public.invoices where id = $1`, [b.rows[0].id])).rows[0];
  assert.equal(ib.invoice_no, '2');
  assert.equal(ib.supply_type, 'intra');
  assert.equal(Number(ib.cgst), 594);
  assert.equal(Number(ib.sgst), 594);
  assert.equal(Number(ib.igst), 0);
  assert.equal(Number(ib.total), 40788);

  // simple numbers never reset: a new financial year (April) just continues
  const c = await as('authenticated', ADMIN, `select public.admin_create_invoice($1::jsonb) id`, [
    JSON.stringify({ invoice_date: '2027-04-02', buyer_name: 'Next Year', buyer_state_code: '27', buyer_state: 'Maharashtra', items: [items[0]] })
  ]);
  const ic = (await as('authenticated', ADMIN, `select invoice_no from public.invoices where id = $1`, [c.rows[0].id])).rows[0];
  assert.equal(ic.invoice_no, '3');

  // a failed invoice uses no number (rolled back)
  await assert.rejects(as('authenticated', ADMIN, `select public.admin_create_invoice($1::jsonb)`, [JSON.stringify({ buyer_name: 'Bad', buyer_state_code: '27', buyer_state: 'Maharashtra', items: [] })]), /at least one item/);
  const d = await make('27', 'After failure');
  const idd = (await as('authenticated', ADMIN, `select invoice_no from public.invoices where id = $1`, [d.rows[0].id])).rows[0];
  assert.equal(idd.invoice_no, '4');

  // only admins: customers and visitors see nothing and cannot create
  for (const [role, uid] of [['anon', null], ['authenticated', APPROVED]]) {
    assert.equal((await as(role, uid, `select id from public.invoices`)).rows.length, 0);
    assert.equal((await as(role, uid, `select id from public.invoice_items`)).rows.length, 0);
  }
  await assert.rejects(as('authenticated', APPROVED, `select public.admin_create_invoice('{}'::jsonb)`), /Admins only/);
  await assert.rejects(as('anon', null, `select public.admin_create_invoice('{}'::jsonb)`), /permission denied/);
  await assert.rejects(as('authenticated', APPROVED, `select public.admin_cancel_invoice($1)`, [ia.id]), /Admins only/);

  // nobody edits or deletes an invoice directly, not even an admin
  const upd = await as('authenticated', ADMIN, `update public.invoices set total = 1 where id = $1 returning id`, [ia.id]);
  assert.equal(upd.rows.length, 0);
  const del = await as('authenticated', ADMIN, `delete from public.invoices where id = $1 returning id`, [ia.id]);
  assert.equal(del.rows.length, 0);
  const updi = await as('authenticated', ADMIN, `update public.invoice_items set rate = 1 returning id`);
  assert.equal(updi.rows.length, 0);

  // cancelling keeps the invoice and its number
  await as('authenticated', ADMIN, `select public.admin_cancel_invoice($1)`, [ia.id]);
  const cx = (await as('authenticated', ADMIN, `select status, invoice_no from public.invoices where id = $1`, [ia.id])).rows[0];
  assert.deepEqual(cx, { status: 'cancelled', invoice_no: '1' });

  // the number counters are not readable by anyone directly
  assert.equal((await as('authenticated', ADMIN, `select * from public.invoice_counters`)).rows.length, 0);
});

test('invoice bill details (bank, UPI, signature): admin-only, formats checked', async () => {
  const upd = (set, uid = ADMIN) => as('authenticated', uid, `update public.invoice_settings set ${set} where id = 1 returning id`);
  assert.equal((await upd(`bank_account_no = '101905002126', bank_ifsc = 'ICIC0001019', upi_id = 'mehfeez@icici'`)).rows.length, 1);
  await assert.rejects(upd(`bank_ifsc = 'bad'`), /check constraint/);
  await assert.rejects(upd(`bank_account_no = '12ab'`), /check constraint/);
  await assert.rejects(upd(`upi_id = 'nope'`), /check constraint/);
  await assert.rejects(upd(`signature_url = 'javascript:alert(1)'`), /check constraint/);
  for (const [role, uid] of [['anon', null], ['authenticated', APPROVED]]) {
    assert.equal((await as(role, uid, `select * from public.invoice_settings`)).rows.length, 0, 'bank details are not public');
  }
  assert.equal((await upd(`bank_name = 'x'`, APPROVED)).rows.length, 0, 'customers cannot change them');
});

test('cost price: admin-only (never customers or guests), per colour, never negative', async () => {
  const P = '11111111-1111-1111-1111-111111111111';
  const { rows: [v] } = await db.query(`insert into public.product_variants (product_id, name, colour_slug) values ('${P}', 'Cost Test', 'cost-test') returning id`);
  const put = (uid, cost) => as('authenticated', uid, `insert into public.product_costs (variant_id, product_id, cost_price) values ('${v.id}', '${P}', ${cost})
    on conflict (variant_id) do update set cost_price = excluded.cost_price returning cost_price`);
  assert.equal(Number((await put(ADMIN, 120)).rows[0].cost_price), 120);
  assert.equal(Number((await put(ADMIN, 95.5)).rows[0].cost_price), 95.5, 'admin can change it');
  await assert.rejects(put(ADMIN, -1), /check constraint/);
  for (const [role, uid] of [['anon', null], ['authenticated', APPROVED], ['authenticated', PENDING]]) {
    const r = await as(role, uid, `select * from public.product_costs`).catch(() => ({ rows: [] }));
    assert.equal(r.rows.length, 0, `${uid ?? 'guest'} must not see cost prices`);
  }
  await assert.rejects(put(APPROVED, 1), /row-level security|permission/, 'customers cannot write cost prices');
  const other = '22222222-2222-2222-2222-222222222222';
  const ok = await db.query(`select 1 from public.products where id = '${other}'`);
  if (ok.rows.length) await assert.rejects(as('authenticated', ADMIN, `insert into public.product_costs (variant_id, product_id, cost_price) values ('${v.id}', '${other}', 1)`), /does not belong/);
});

test('subcategories: one level only, public can read the link, only admins write, deleting a main keeps its subs', async () => {
  const mk = (name, parent = null) =>
    as('authenticated', ADMIN, `insert into public.categories (name, slug, parent_id) values ($1, $2, $3) returning id`, [name, name.toLowerCase().replace(/\W+/g, '-'), parent]).then((r) => r.rows[0].id);
  const main = await mk('Sub Test Necklaces');
  const sub = await mk('Sub Test Rani Haar', main);
  const r = await as('anon', null, `select parent_id from public.categories where id = $1`, [sub]);
  assert.equal(r.rows[0].parent_id, main, 'guests can read which main category a subcategory is in');
  await assert.rejects(mk('Sub Test Deep', sub), /cannot have its own subcategories/);
  await assert.rejects(as('authenticated', ADMIN, `update public.categories set parent_id = $1 where id = $1`, [main]), /inside itself/);
  const other = await mk('Sub Test Earrings');
  await assert.rejects(as('authenticated', ADMIN, `update public.categories set parent_id = $1 where id = $2`, [other, main]), /must stay a main category/);
  const c = await as('authenticated', APPROVED, `update public.categories set parent_id = null where id = $1 returning id`, [sub]);
  assert.equal(c.rows.length, 0, 'customers cannot move categories');
  await as('authenticated', ADMIN, `delete from public.categories where id = $1`, [main]);
  const left = await as('anon', null, `select parent_id from public.categories where id = $1`, [sub]);
  assert.equal(left.rows[0].parent_id, null, 'the subcategory is kept and becomes a main category');
});

test('udhaar khata: bills numbered 1, 2, 3 per customer (no GST, gap-free), stock goes down and comes back on cancel, payments lower the balance, admin-only', async () => {
  const P = '11111111-1111-1111-1111-111111111111';
  const adm = (sql, params) => as('authenticated', ADMIN, sql, params);
  const { rows: [party] } = await adm(`insert into public.parties (name, phone, city) values ('Raju Jewellers', '9820000000', 'Surat') returning id`);
  const { rows: [v] } = await db.query(`insert into public.product_variants (product_id, name, colour_slug, stock_quantity) values ('${P}', 'Khata Red', 'khata-red', 10) returning id`);
  const bill = (items) => adm(`select public.admin_create_credit_bill($1::jsonb) id`, [JSON.stringify({ party_id: party.id, bill_date: '2026-12-10', items })]);

  // K-1: 3 pcs from stock + a typed item; total rounded to the rupee
  const b1 = (await bill([{ variant_id: v.id, qty: 3, rate: 450.4 }, { description: 'Loose jhumka', qty: 12, rate: 85 }])).rows[0].id;
  const r1 = (await adm(`select * from public.credit_bills where id = $1`, [b1])).rows[0];
  assert.equal(r1.bill_no, '1');
  assert.equal(Number(r1.subtotal), 2371.2);
  assert.equal(Number(r1.total), 2371);
  const stock = async () => (await db.query(`select stock_quantity from public.product_variants where id = '${v.id}'`)).rows[0].stock_quantity;
  assert.equal(await stock(), 7, 'sold pieces leave the stock');
  const items = (await adm(`select description, stock_taken from public.credit_bill_items where bill_id = $1 order by line_no`, [b1])).rows;
  assert.match(items[0].description, /Khata Red/);
  assert.equal(items[0].stock_taken, true);
  assert.equal(items[1].stock_taken, false);

  // not enough stock: nothing is saved, and the number is not used up
  await assert.rejects(bill([{ variant_id: v.id, qty: 50, rate: 1 }]), /not enough stock/);
  const b2 = (await bill([{ description: 'Bangles', qty: 2, rate: 500 }])).rows[0].id;
  assert.equal((await adm(`select bill_no from public.credit_bills where id = $1`, [b2])).rows[0].bill_no, '2', 'gap-free');
  // another customer starts again at 1
  const { rows: [other] } = await adm(`insert into public.parties (name) values ('Sana Collection') returning id`);
  const o1 = (await adm(`select public.admin_create_credit_bill($1::jsonb) id`, [JSON.stringify({ party_id: other.id, items: [{ description: 'Rings', qty: 1, rate: 10 }] })])).rows[0].id;
  assert.equal((await adm(`select bill_no from public.credit_bills where id = $1`, [o1])).rows[0].bill_no, '1', 'each customer starts at 1');

  // payments against the whole account
  await adm(`select public.admin_add_payment($1, 1000, '2026-12-12', 'cash')`, [party.id]);
  const { rows: [pay2] } = await adm(`select public.admin_add_payment($1, 500, '2026-12-14', 'upi', 'UTR123') id`, [party.id]);
  const bal = async () => Number((await adm(`select balance from public.party_balances where party_id = $1`, [party.id])).rows[0].balance);
  assert.equal(await bal(), 2371 + 1000 - 1500);
  await assert.rejects(adm(`select public.admin_add_payment($1, 0)`, [party.id]), /check constraint/);

  // cancel: payment back on the balance; bill off the balance and stock returned
  await adm(`select public.admin_cancel_payment($1)`, [pay2.id]);
  assert.equal(await bal(), 2371 + 1000 - 1000);
  await adm(`select public.admin_cancel_credit_bill($1)`, [b1]);
  assert.equal(await bal(), 0);
  assert.equal(await stock(), 10, 'cancelled bill puts the pieces back');
  await adm(`select public.admin_cancel_credit_bill($1)`, [b1]);
  assert.equal(await stock(), 10, 'cancelling twice does nothing');

  // never edited or deleted directly
  const e = await adm(`update public.credit_bills set total = 1 where id = $1 returning id`, [b2]).catch(() => ({ rows: [] }));
  assert.equal(e.rows.length, 0);
  const d = await adm(`delete from public.party_payments returning id`).catch(() => ({ rows: [] }));
  assert.equal(d.rows.length, 0);
  // customers and guests see nothing and cannot write
  for (const [role, uid] of [['anon', null], ['authenticated', APPROVED], ['authenticated', PENDING]]) {
    for (const t of ['parties', 'credit_bills', 'credit_bill_items', 'party_payments', 'party_balances']) {
      const r = await as(role, uid, `select * from public.${t}`).catch(() => ({ rows: [] }));
      assert.equal(r.rows.length, 0, `${uid ?? 'guest'} must not see ${t}`);
    }
  }
  await assert.rejects(as('authenticated', APPROVED, `select public.admin_add_payment($1, 10)`, [party.id]), /Admins only|permission/);
  await assert.rejects(as('authenticated', APPROVED, `insert into public.parties (name) values ('Hacker')`), /row-level security|permission/);
});

test('khata: kg items (decimal qty) and goods returns (never more than is with the customer, stock comes back, balance drops)', async () => {
  const P = '11111111-1111-1111-1111-111111111111';
  const adm = (sql, params) => as('authenticated', ADMIN, sql, params);
  const { rows: [party] } = await adm(`insert into public.parties (name) values ('Return Test Traders') returning id`);
  const { rows: [v] } = await db.query(`insert into public.product_variants (product_id, name, colour_slug, stock_quantity) values ('${P}', 'Return Red', 'return-red', 100) returning id`);
  const stock = async () => (await db.query(`select stock_quantity from public.product_variants where id = '${v.id}'`)).rows[0].stock_quantity;
  const bal = async () => Number((await adm(`select balance from public.party_balances where party_id = $1`, [party.id])).rows[0].balance);

  const bill = (await adm(`select public.admin_create_credit_bill($1::jsonb) id`, [JSON.stringify({ party_id: party.id, items: [
    { variant_id: v.id, unit: 'pcs', qty: 100, rate: 1000 },
    { description: 'Silver-plated chain', unit: 'kg', qty: 2.5, rate: 3000 }
  ] })])).rows[0].id;
  assert.equal(Number((await adm(`select total from public.credit_bills where id = $1`, [bill])).rows[0].total), 107500, '100×1000 + 2.5 kg×3000');
  assert.equal(await stock(), 0);
  await assert.rejects(adm(`select public.admin_create_credit_bill($1::jsonb)`, [JSON.stringify({ party_id: party.id, items: [{ description: 'x', unit: 'pcs', qty: 1.5, rate: 1 }] })]), /whole number/);
  await assert.rejects(adm(`select public.admin_create_credit_bill($1::jsonb)`, [JSON.stringify({ party_id: party.id, items: [{ variant_id: v.id, unit: 'kg', qty: 1, rate: 1 }] })]), /sold in pieces/);

  const items = (await adm(`select id, unit from public.credit_bill_items where bill_id = $1 order by line_no`, [bill])).rows;
  const ret = (list) => adm(`select public.admin_create_credit_return($1::jsonb) id`, [JSON.stringify({ party_id: party.id, return_date: '2027-01-25', items: list })]);
  await adm(`select public.admin_add_payment($1, 20000)`, [party.id]);

  // Return 1: 40 pcs + 0.5 kg
  const r1 = (await ret([{ bill_item_id: items[0].id, qty: 40 }, { bill_item_id: items[1].id, qty: 0.5 }])).rows[0].id;
  const rr = (await adm(`select return_no, total from public.credit_returns where id = $1`, [r1])).rows[0];
  assert.equal(rr.return_no, '1');
  assert.equal(Number(rr.total), 41500);
  assert.equal(await stock(), 40, 'returned pieces are back in stock');
  assert.equal(await bal(), 107500 - 20000 - 41500);
  assert.equal(Number((await adm(`select public.credit_item_outstanding($1) q`, [items[0].id])).rows[0].q), 60);

  // cannot return more than is with the customer; nothing is saved then
  await assert.rejects(ret([{ bill_item_id: items[0].id, qty: 61 }]), /only 60 pcs/);
  assert.equal(await stock(), 40);
  // another customer's item cannot be returned here
  const { rows: [other] } = await adm(`insert into public.parties (name) values ('Other Shop') returning id`);
  await assert.rejects(adm(`select public.admin_create_credit_return($1::jsonb)`, [JSON.stringify({ party_id: other.id, items: [{ bill_item_id: items[0].id, qty: 1 }] })]), /not found on this customer/);

  // a bill with returns cannot be cancelled; cancel the return first (stock goes out again)
  await assert.rejects(adm(`select public.admin_cancel_credit_bill($1)`, [bill]), /Cancel those returns first/);
  await adm(`select public.admin_cancel_credit_return($1)`, [r1]);
  assert.equal(await stock(), 0);
  assert.equal(await bal(), 107500 - 20000);
  assert.equal(Number((await adm(`select public.credit_item_outstanding($1) q`, [items[0].id])).rows[0].q), 100);

  // admin-only
  for (const [role, uid] of [['anon', null], ['authenticated', APPROVED]]) {
    for (const t of ['credit_returns', 'credit_return_items']) {
      const r = await as(role, uid, `select * from public.${t}`).catch(() => ({ rows: [] }));
      assert.equal(r.rows.length, 0, `${uid ?? 'guest'} must not see ${t}`);
    }
  }
  await assert.rejects(as('authenticated', APPROVED, `select public.admin_create_credit_return($1::jsonb)`, [JSON.stringify({ party_id: party.id, items: [{ bill_item_id: items[0].id, qty: 1 }] })]), /Admins only|permission/);
});

test('khata opening balance: old dues count in the balance; customers cannot see or set it', async () => {
  const adm = (sql, params) => as('authenticated', ADMIN, sql, params);
  const { rows: [party] } = await adm(`insert into public.parties (name, opening_balance, opening_date) values ('Old Dues Traders', 50000, '2026-11-30') returning id`);
  const bal = async () => Number((await adm(`select balance from public.party_balances where party_id = $1`, [party.id])).rows[0].balance);
  assert.equal(await bal(), 50000);
  await adm(`select public.admin_create_credit_bill($1::jsonb)`, [JSON.stringify({ party_id: party.id, items: [{ description: 'Rings', unit: 'pcs', qty: 10, rate: 100 }] })]);
  await adm(`select public.admin_add_payment($1, 20000)`, [party.id]);
  assert.equal(await bal(), 50000 + 1000 - 20000);
  await adm(`update public.parties set opening_balance = -500 where id = $1`, [party.id]);
  assert.equal(await bal(), -500 + 1000 - 20000, 'an advance (minus) works too');
  const u = await as('authenticated', APPROVED, `update public.parties set opening_balance = 0 where id = $1 returning id`, [party.id]).catch(() => ({ rows: [] }));
  assert.equal(u.rows.length, 0, 'customers cannot change it');
});

test('hardening: trigger functions cannot be called through the API; profile rules unchanged', async () => {
  for (const [role, uid] of [['anon', null], ['authenticated', APPROVED]]) {
    await assert.rejects(as(role, uid, `select public.handle_new_user()`), /permission denied|trigger/);
    await assert.rejects(as(role, uid, `select public.guard_profile_update()`), /permission denied|trigger/);
  }
  // own profile visible, others not; admin sees all
  const own = await as('authenticated', APPROVED, `select id from public.profiles`);
  assert.deepEqual(own.rows.map((r) => r.id), [APPROVED]);
  const all = await as('authenticated', ADMIN, `select id from public.profiles`);
  assert.ok(all.rows.length >= 4);
  const guest = await as('anon', null, `select id from public.profiles`).catch(() => ({ rows: [] }));
  assert.equal(guest.rows.length, 0);
  // a customer cannot edit someone else's profile
  const u = await as('authenticated', APPROVED, `update public.profiles set full_name = 'x' where id = $1 returning id`, [PENDING]);
  assert.equal(u.rows.length, 0);
});

test('khata bill discount: list_rate kept, amount uses the discounted rate, discount never above the rate', async () => {
  const adm = (sql, params) => as('authenticated', ADMIN, sql, params);
  const { rows: [party] } = await adm(`insert into public.parties (name) values ('Discount Traders') returning id`);
  const { rows: [{ id: bill }] } = await adm(`select public.admin_create_credit_bill($1::jsonb) id`, [JSON.stringify({ party_id: party.id, items: [{ description: 'Necklace set', unit: 'pcs', qty: 10, rate: 1150, list_rate: 1250 }, { description: 'Chain', unit: 'pcs', qty: 2, rate: 500, list_rate: 500 }] })]);
  const { rows: items } = await adm(`select rate, list_rate, amount from public.credit_bill_items where bill_id = $1 order by line_no`, [bill]);
  assert.deepEqual(items.map((i) => [Number(i.rate), i.list_rate === null ? null : Number(i.list_rate), Number(i.amount)]), [[1150, 1250, 11500], [500, null, 1000]]);
  const { rows: [b] } = await adm(`select total from public.credit_bills where id = $1`, [bill]);
  assert.equal(Number(b.total), 12500);
  await assert.rejects(adm(`select public.admin_create_credit_bill($1::jsonb)`, [JSON.stringify({ party_id: party.id, items: [{ description: 'X', unit: 'pcs', qty: 1, rate: 100, list_rate: 90 }] })]), /discount cannot be more/);
});

test('price switch: when prices are off, approved customers cannot read prices (admins still can); bills by design link the product', async () => {
  const pub = await as('authenticated', ADMIN, `select id from public.products where is_published limit 1`);
  const pid = pub.rows[0]?.id;
  const count = async (uid) => Number((await as('authenticated', uid, `select count(*) n from public.product_prices`)).rows[0].n);
  const before = await count(APPROVED);
  assert.ok(before > 0, 'approved customer sees prices while the switch is on');
  await as('authenticated', ADMIN, `update public.site_settings set show_prices = false where id = 1`);
  assert.equal(await count(APPROVED), 0, 'switch off: no prices for customers');
  assert.ok((await count(ADMIN)) > 0, 'admins still see prices');
  await as('authenticated', ADMIN, `update public.site_settings set show_prices = true where id = 1`);
  assert.equal(await count(APPROVED), before);

  const adm = (sql, params) => as('authenticated', ADMIN, sql, params);
  const { rows: [party] } = await adm(`insert into public.parties (name) values ('Design Bill Traders') returning id`);
  const { rows: [{ id: bill }] } = await adm(`select public.admin_create_credit_bill($1::jsonb) id`, [JSON.stringify({ party_id: party.id, items: [{ product_id: pid, description: 'SKU · Design', unit: 'pcs', qty: 50, rate: 100 }] })]);
  const { rows: [line] } = await adm(`select product_id, variant_id, stock_taken, amount from public.credit_bill_items where bill_id = $1`, [bill]);
  assert.equal(line.product_id, pid);
  assert.equal(line.variant_id, null);
  assert.equal(line.stock_taken, false);
  assert.equal(Number(line.amount), 5000);
});

test('profit margin setting: admins only, 0–95%', async () => {
  const r = await as('authenticated', ADMIN, `select profit_margin from public.invoice_settings where id = 1`);
  assert.equal(Number(r.rows[0].profit_margin), 40);
  const c = await as('authenticated', APPROVED, `select profit_margin from public.invoice_settings`).catch(() => ({ rows: [] }));
  assert.equal(c.rows.length, 0, 'customers cannot read it');
  await assert.rejects(as('authenticated', ADMIN, `update public.invoice_settings set profit_margin = 120 where id = 1`), /check/);
});

test('bill line "cost not known": saved on piece lines only', async () => {
  const adm = (sql, params) => as('authenticated', ADMIN, sql, params);
  const { rows: [party] } = await adm(`insert into public.parties (name) values ('No Cost Traders') returning id`);
  const { rows: [{ id: bill }] } = await adm(`select public.admin_create_credit_bill($1::jsonb) id`, [JSON.stringify({ party_id: party.id, items: [{ description: 'Loose jhumka', unit: 'pcs', qty: 50, rate: 100, no_cost: true }, { description: 'Kundan set', unit: 'pcs', qty: 10, rate: 1200 }, { description: 'Chain', unit: 'kg', qty: 1.5, rate: 3000, no_cost: true }] })]);
  const { rows } = await adm(`select no_cost from public.credit_bill_items where bill_id = $1 order by line_no`, [bill]);
  assert.deepEqual(rows.map((r) => r.no_cost), [true, false, false]);
});

test('bill shortcuts: admins read and edit, customers and guests cannot', async () => {
  const adm = await as('authenticated', ADMIN, `select code, name from public.bill_shortcuts order by code`);
  assert.ok(adm.rows.some((r) => r.code === 'mk' && r.name === 'Moissanite Kundan'));
  assert.equal(adm.rows.length, 8);
  for (const [role, uid] of [['anon', null], ['authenticated', APPROVED]]) {
    const r = await as(role, uid, `select * from public.bill_shortcuts`).catch(() => ({ rows: [] }));
    assert.equal(r.rows.length, 0);
  }
  await as('authenticated', ADMIN, `insert into public.bill_shortcuts (code, name) values ('ks', 'Kundan Set')`);
  await assert.rejects(as('authenticated', ADMIN, `insert into public.bill_shortcuts (code, name) values ('K S', 'x')`), /check/);
  await assert.rejects(as('authenticated', APPROVED, `insert into public.bill_shortcuts (code, name) values ('zz', 'x')`), /row-level|permission/);
});

test('profit words setting: admin-only, defaults to necklace', async () => {
  const r = await as('authenticated', ADMIN, `select profit_words from public.invoice_settings where id = 1`);
  assert.equal(r.rows[0].profit_words, 'necklace');
  const c = await as('authenticated', APPROVED, `select profit_words from public.invoice_settings`).catch(() => ({ rows: [] }));
  assert.equal(c.rows.length, 0);
});

test('bill line profit tick: saved for piece lines, kg is never profit', async () => {
  const adm = (sql, params) => as('authenticated', ADMIN, sql, params);
  const { rows: [party] } = await adm(`insert into public.parties (name) values ('Profit Tick Traders') returning id`);
  const { rows: [{ id: bill }] } = await adm(`select public.admin_create_credit_bill($1::jsonb) id`, [JSON.stringify({ party_id: party.id, items: [{ description: 'Mhendi Bracelet', unit: 'pcs', qty: 10, rate: 100, profit: true }, { description: 'Necklace Set', unit: 'pcs', qty: 2, rate: 500, profit: false }, { description: 'Chain', unit: 'kg', qty: 1, rate: 3000, profit: true }, { description: 'Old style', unit: 'pcs', qty: 1, rate: 10 }] })]);
  const { rows } = await adm(`select profit from public.credit_bill_items where bill_id = $1 order by line_no`, [bill]);
  assert.deepEqual(rows.map((r) => r.profit), [true, false, false, null]);
});

test('edit credit bill: same number, new lines and total, balance follows; customers cannot; not with returns', async () => {
  const adm = (sql, params) => as('authenticated', ADMIN, sql, params);
  const { rows: [party] } = await adm(`insert into public.parties (name) values ('Edit Bill Traders') returning id`);
  const { rows: [{ id: bill }] } = await adm(`select public.admin_create_credit_bill($1::jsonb) id`, [JSON.stringify({ party_id: party.id, items: [{ description: 'Necklace Set', unit: 'pcs', qty: 10, rate: 1000 }] })]);
  const bal = async () => Number((await adm(`select balance from public.party_balances where party_id = $1`, [party.id])).rows[0].balance);
  assert.equal(await bal(), 10000);
  await adm(`select public.admin_edit_credit_bill($1::jsonb)`, [JSON.stringify({ bill_id: bill, items: [{ description: 'Necklace Set', unit: 'pcs', qty: 10, rate: 900, list_rate: 1000, profit: true }, { description: 'Chain', unit: 'kg', qty: 1, rate: 500 }] })]);
  const { rows: [b] } = await adm(`select bill_no, total, status from public.credit_bills where id = $1`, [bill]);
  assert.deepEqual([b.bill_no, Number(b.total), b.status], ['1', 9500, 'issued']);
  assert.equal(await bal(), 9500);
  const { rows: items } = await adm(`select description, rate, list_rate, profit from public.credit_bill_items where bill_id = $1 order by line_no`, [bill]);
  assert.equal(items.length, 2);
  assert.equal(items[0].profit, true);
  await assert.rejects(as('authenticated', APPROVED, `select public.admin_edit_credit_bill($1::jsonb)`, [JSON.stringify({ bill_id: bill, items: [{ description: 'x', unit: 'pcs', qty: 1, rate: 1 }] })]), /Admins only|permission/);
  // with a return it cannot be edited
  const { rows: [it] } = await adm(`select id from public.credit_bill_items where bill_id = $1 and unit = 'pcs'`, [bill]);
  await adm(`select public.admin_create_credit_return($1::jsonb)`, [JSON.stringify({ party_id: party.id, items: [{ bill_item_id: it.id, qty: 1 }] })]);
  await assert.rejects(adm(`select public.admin_edit_credit_bill($1::jsonb)`, [JSON.stringify({ bill_id: bill, items: [{ description: 'x', unit: 'pcs', qty: 1, rate: 1 }] })]), /returned items/);
});
