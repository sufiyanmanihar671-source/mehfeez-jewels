// End-to-end check against a running site (wrangler pages dev + mock Supabase):
// guests and pending customers must never receive the wholesale price in any
// response body; approved customers must.
// Usage: node tests/e2e-price.mjs [baseUrl]
import assert from 'node:assert/strict';

const BASE = process.argv[2] || 'http://localhost:8788';
const COOKIE_NAME = 'sb-127-auth-token';

function sessionCookie(token) {
  const session = {
    access_token: token,
    refresh_token: 'r-' + token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'u', email: 'x@test.local', aud: 'authenticated' }
  };
  return `${COOKIE_NAME}=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
}

async function get(path, token) {
  const res = await fetch(BASE + path, { headers: token ? { cookie: sessionCookie(token) } : {}, redirect: 'manual' });
  return { status: res.status, headers: res.headers, body: await res.text() };
}

const PRICE_PATTERNS = [/4,850/, /4850/, /5,100/, /5100/, /690\.00|₹690|"price":690/];
const leaks = (body) => PRICE_PATTERNS.filter((re) => re.test(body)).map(String);

const pages = ['/', '/collections', '/categories/bridal-jewellery', '/products/royal-kundan-bridal-set', '/products/royal-kundan-bridal-set/__data.json', '/__data.json'];
let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log('✔', name);
  } catch (e) {
    failures++;
    console.log('✖', name, '\n   ', e.message);
  }
}

for (const p of pages) {
  await check(`guest: no price in ${p}`, async () => {
    const r = await get(p);
    assert.equal(r.status, 200);
    assert.deepEqual(leaks(r.body), []);
  });
  await check(`pending: no price in ${p}`, async () => {
    const r = await get(p, 'pending-token');
    assert.equal(r.status, 200);
    assert.deepEqual(leaks(r.body), []);
  });
}

await check('guest product page shows login prompt', async () => {
  const r = await get('/products/royal-kundan-bridal-set');
  assert.match(r.body, /Login to see price/);
  assert.match(r.body, /MJ-BR-001/);
  assert.match(r.body, /Min\. ₹5,000/);
});
await check('pending product page shows awaiting-approval message', async () => {
  const r = await get('/products/royal-kundan-bridal-set', 'pending-token');
  assert.match(r.body, /Price after account approval/);
  assert.match(r.body, /Price on WhatsApp/, 'pending buyers can still ask on WhatsApp');
});
await check('approved customer sees wholesale price (per colour)', async () => {
  const r = await get('/products/royal-kundan-bridal-set', 'approved-token');
  assert.match(r.body, /5,100/); // Ruby Red has its own price
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  const e = await get('/products/royal-kundan-bridal-set?variant=emerald', 'approved-token');
  assert.match(e.body, /4,850/); // Emerald uses the design's base price
});
await check('approved customer sees card prices on listing', async () => {
  const r = await get('/collections', 'approved-token');
  assert.match(r.body, /4,850/);
  assert.match(r.body, /690/);
});
await check('product WhatsApp link includes name and SKU', async () => {
  const r = await get('/products/royal-kundan-bridal-set');
  const m = r.body.match(/href="(https:\/\/wa\.me\/919321245814\?text=[^"]+)"/g) ?? [];
  const decoded = m.map((h) => decodeURIComponent(h.replace(/&amp;/g, '&')));
  assert.ok(decoded.some((d) => d.includes('Royal Kundan Bridal Set') && d.includes('MJ-BR-001')), 'no product-specific link');
});
await check('video call request link is present and honest', async () => {
  const r = await get('/');
  assert.match(r.body, /Schedule a Video Call/);
  assert.ok(decodeURIComponent(r.body).includes('I would like to schedule a video call'));
});
await check('admin area redirects guests to login', async () => {
  const r = await get('/admin');
  assert.equal(r.status, 303);
  assert.match(r.headers.get('location') ?? '', /^\/login/);
});
await check('admin area redirects non-admin customers', async () => {
  const r = await get('/admin/products', 'approved-token');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/account');
});
await check('account requires login', async () => {
  const r = await get('/account');
  assert.equal(r.status, 303);
});
await check('robots.txt and sitemap.xml', async () => {
  const rb = await get('/robots.txt');
  assert.match(rb.body, /Disallow: \/admin/);
  assert.match(rb.body, /Sitemap: /);
  const sm = await get('/sitemap.xml');
  assert.match(sm.body, /<urlset/);
  assert.match(sm.body, /\/products\/royal-kundan-bridal-set/);
});
await check('security headers present', async () => {
  const r = await get('/');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.ok(r.headers.get('content-security-policy'));
});
await check('dynamic pages are never shared-cacheable at the edge', async () => {
  for (const p of ['/', '/collections', '/products/royal-kundan-bridal-set']) {
    const g = await get(p);
    assert.match(g.headers.get('cache-control') ?? '', /private/, `guest ${p}`);
    const a = await get(p, 'approved-token');
    assert.match(a.headers.get('cache-control') ?? '', /no-store/, `approved ${p}`);
  }
});
await check('approved customer still sees prices after a guest visited the same URL', async () => {
  await get('/products/royal-kundan-bridal-set');
  const r = await get('/products/royal-kundan-bridal-set', 'approved-token');
  assert.match(r.body, /5,100/);
});
for (const p of ['/admin', '/admin/customers', '/admin/products', '/admin/products/new', '/admin/categories', '/admin/hero', '/admin/enquiries', '/admin/settings']) {
  await check(`admin can open ${p}`, async () => {
    const r = await get(p, 'admin-token');
    assert.equal(r.status, 200);
  });
}
for (const p of ['/about', '/contact', '/categories', '/wholesale-enquiry', '/login', '/register', '/forgot-password', '/privacy', '/terms', '/shipping-policy', '/return-policy', '/collections?show=trending']) {
  await check(`public page ${p} renders`, async () => {
    const r = await get(p);
    assert.equal(r.status, 200);
  });
}
await check('unknown product returns 404', async () => {
  const r = await get('/products/does-not-exist');
  assert.equal(r.status, 404);
});
await check('Continue with Google starts Supabase OAuth with a same-host callback', async () => {
  const r = await get('/auth/google?next=/collections');
  assert.equal(r.status, 303);
  const loc = new URL(r.headers.get('location'));
  assert.match(loc.pathname, /\/auth\/v1\/authorize$/);
  assert.equal(loc.searchParams.get('provider'), 'google');
  assert.match(loc.searchParams.get('redirect_to') ?? '', /^http:\/\/localhost:8788\/auth\/callback\?next=%2Fcollections$/);
  assert.ok(loc.searchParams.get('code_challenge'), 'PKCE challenge missing');
});
await check('OAuth callback without a code goes back to login with an error', async () => {
  const r = await get('/auth/callback');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/login?error=oauth');
});
await check('login and register pages offer Google sign-in', async () => {
  // Google's own button is drawn in the browser; the server renders its container.
  assert.match((await get('/login')).body, /class="gis/);
  assert.match((await get('/register')).body, /class="gis/);
});
await check('Google user without business details is sent to complete profile', async () => {
  const r = await get('/account', 'google-token');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/account/complete');
  const c = await get('/account/complete', 'google-token');
  assert.equal(c.status, 200);
  assert.match(c.body, /Complete your business profile/);
});
await check('Google user without business details never sees prices', async () => {
  const r = await get('/products/royal-kundan-bridal-set', 'google-token');
  assert.deepEqual(leaks(r.body), []);
});
await check('admins are never asked to complete a business profile', async () => {
  const r = await get('/account/complete?next=%2Fadmin', 'admin-token');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/admin');
});
await check('complete profile page skips users who already finished it', async () => {
  const r = await get('/account/complete', 'approved-token');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/account');
});
await check('Google nonce endpoint sets an httpOnly nonce and returns only its hash', async () => {
  const r = await fetch(BASE + '/auth/google/nonce');
  const body = await r.json();
  assert.match(body.nonce, /^[0-9a-f]{64}$/);
  const sc = r.headers.get('set-cookie') ?? '';
  assert.match(sc, /mj_gnonce=/);
  assert.match(sc, /HttpOnly/i);
  assert.ok(!sc.includes(body.nonce), 'raw nonce must differ from the hash given to Google');
});
await check('Google token endpoint rejects requests without a nonce or from other sites', async () => {
  const noNonce = await fetch(BASE + '/auth/google/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: 'x.y.z' }) });
  assert.equal(noNonce.status, 400);
  const foreign = await fetch(BASE + '/auth/google/token', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ credential: 'x.y.z' }) });
  assert.equal(foreign.status, 403);
});
await check('CSP allows only Google sign-in and Google Maps frames', async () => {
  const csp = (await get('/login')).headers.get('content-security-policy') ?? '';
  assert.match(csp, /script-src[^;]*https:\/\/accounts\.google\.com\/gsi\/client/);
  assert.match(csp, /frame-src https:\/\/accounts\.google\.com\/gsi\//);
});
await check('homepage: B2B sections, logo, catalogue + video-call CTAs', async () => {
  const r = await get('/');
  for (const t of ['Latest', 'View All Designs', 'View All Categories', 'Why', 'Book a Video Call', 'Explore by', 'Crafting Jewellery', 'Login to see price', '/brand/mehfeez-jewels-white.png']) {
    assert.ok(r.body.includes(t), `missing: ${t}`);
  }
  // Product cards: guests get one "Login to see price" button; approved buyers get the price instead.
  const approved = await get('/', 'approved-token');
  assert.ok(!approved.body.includes('Login to see price'), 'approved buyers must not be asked to log in');
});
await check('Request Catalogue prefills the enquiry form', async () => {
  const r = await get('/wholesale-enquiry?type=catalogue');
  assert.match(r.body, /Request Wholesale Catalogue/);
  assert.match(r.body, /Please share your latest wholesale catalogue/);
});
await check('no payment gateway / checkout code', async () => {
  for (const p of ['/', '/cart', '/products/royal-kundan-bridal-set']) {
    const r = await get(p, 'approved-token');
    assert.doesNotMatch(r.body, /razorpay|stripe|paypal|checkout|pay now|cash on delivery/i, `${p} must not have payment/checkout`);
  }
});

await check('admin dashboard shows a low stock alert (per colour)', async () => {
  const r = await get('/admin', 'admin-token');
  assert.equal(r.status, 200);
  assert.match(r.body, /Low stock/);
  assert.match(r.body, /AD Jhumka Earrings/);
  assert.match(r.body, /only 4 left/);
  assert.match(r.body, /Emerald: out of stock/);
  assert.ok(!/Ruby Red: (out|only)/.test(r.body), 'a well-stocked colour must not be flagged');
});

await check('colours: swatches, own photos, one SKU, out-of-stock colour cannot be added', async () => {
  const ruby = await get('/products/royal-kundan-bridal-set');
  assert.match(ruby.body, /role="radiogroup"/);
  assert.match(ruby.body, /Ruby Red/);
  assert.match(ruby.body, /Emerald/);
  // Only the photos actually shown (<img src>), not the page's hidden data.
  const shown = (html) => [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]).join(' ');
  assert.match(shown(ruby.body), /kundan-bridal-set\.webp/);
  assert.ok(!/ad-choker\.webp/.test(shown(ruby.body)), "Ruby Red must not show Emerald's photo");
  assert.match(ruby.body, /Add to Enquiry Cart/);
  const green = await get('/products/royal-kundan-bridal-set?variant=emerald');
  assert.match(shown(green.body), /ad-choker\.webp/);
  assert.ok(!/kundan-bridal-set\.webp/.test(shown(green.body)), "Emerald must not show Ruby's photo");
  // stock is not counted any more: every colour can be added to the enquiry cart
  assert.ok(!/out of stock/i.test(green.body), 'no out-of-stock colours');
  assert.match(green.body, /Add to Enquiry Cart/);
  // the SKU is common: it never changes with the colour
  assert.match(ruby.body, /MJ-BR-001/);
  assert.match(green.body, /MJ-BR-001/);
});

await check('Add product form: colours with photos, price and stock; no video/reel field', async () => {
  const r = await get('/admin/products/new', 'admin-token');
  assert.equal(r.status, 200);
  assert.match(r.body, /Add colour/);
  assert.match(r.body, /Colours &amp; photos/);
  assert.ok(!/video link|Instagram reel|name="video_url"/i.test(r.body), 'video/reel field must be gone');
  assert.match(r.body, /One SKU for all colours/);
});

await check('admin product page lists colours (no stock box)', async () => {
  const r = await get('/admin/products/p1111111-1111-4111-8111-111111111111', 'admin-token');
  assert.equal(r.status, 200);
  assert.match(r.body, /Colour variants/);
  assert.match(r.body, /Ruby Red/);
  assert.ok(!/Update stock/.test(r.body), 'no stock box (stock is not counted)');
  const guest = await get('/admin/products/p1111111-1111-4111-8111-111111111111');
  assert.notEqual(guest.status, 200);
});

await check('enquiry cart: page works, product page offers it, no prices on the cart page', async () => {
  const c = await get('/cart', 'approved-token');
  assert.equal(c.status, 200);
  assert.match(c.body, /Enquiry Cart/);
  assert.match(c.body, /noindex/);
  assert.ok(!c.body.includes('4,850') && !c.body.includes('4850'), 'cart page must not contain prices');
  const p = await get('/products/royal-kundan-bridal-set');
  assert.match(p.body, /Add to Enquiry Cart/);
});

await check('GST invoices: admin sees the bill with GST split and bank details; everyone else is kept out', async () => {
  const id = '33333333-3333-4333-8333-333333333333';
  const r = await get(`/admin/invoices/${id}`, 'admin-token');
  assert.equal(r.status, 200);
  assert.match(r.body, /Invoice No\.: 1</);
  assert.match(r.body, /IGST/);
  assert.match(r.body, /Authorized Signatory/);
  const list = await get('/admin/invoices', 'admin-token');
  assert.equal(list.status, 200);
  assert.match(list.body, /ADBHUT SALES/);
  assert.equal((await get('/admin/invoices/new', 'admin-token')).status, 200);
  assert.equal((await get('/admin/invoices/settings', 'admin-token')).status, 200);
  for (const path of [`/admin/invoices/${id}`, '/admin/invoices', '/admin/invoices/new', '/admin/invoices/settings']) {
    for (const token of [undefined, 'approved-token', 'pending-token']) {
      const x = await get(path, token);
      assert.notEqual(x.status, 200, `${path} must not open for ${token ?? 'guests'}`);
      assert.ok(!x.body.includes('ADBHUT') && !x.body.includes('1234567890') && !x.body.includes('09CBXPS9524H1ZN'), `${path} leaked invoice data to ${token ?? 'guests'}`);
    }
  }
});

await check('Backup data: only the admin gets it (never cached); guests and customers are kept out', async () => {
  const r = await get('/admin/backup', 'admin-token');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control') ?? '', /no-store/);
  const j = JSON.parse(r.body);
  assert.ok(j.tables.products.length && j.tables.invoices.length, 'backup must contain products and bills');
  for (const token of [undefined, 'approved-token', 'pending-token']) {
    const x = await get('/admin/backup', token);
    assert.notEqual(x.status, 200, `backup must not open for ${token ?? 'guests'}`);
    assert.ok(!x.body.includes('ADBHUT') && !x.body.includes('cost_price'), `backup leaked to ${token ?? 'guests'}`);
  }
});

await check('Udhaar khata: admin sees balances, statement and bills; guests and customers are kept out', async () => {
  const party = 'a1111111-1111-4111-8111-111111111111';
  const bill = 'b1111111-1111-4111-8111-111111111111';
  const list = await get('/admin/khata', 'admin-token');
  assert.equal(list.status, 200);
  assert.match(list.body, /Raju Jewellers/);
  assert.match(list.body, /10,00,000/);
  const st = await get(`/admin/khata/${party}`, 'admin-token');
  assert.match(st.body, /Bill No\. 1</);
  assert.match(st.body, /UTR998/, 'payments are still loaded for the full statement');
  assert.match(st.body, /Show bills only/, 'the full statement shows by default');
  const b = await get(`/admin/khata/bill/${bill}`, 'admin-token');
  assert.match(b.body, /<th[^>]*>Bill No\.<\/th>\s*<td[^>]*>1<\/td>/);
  assert.match(b.body, /not a GST invoice/);
  assert.match(b.body, /Indian Rupees Ten Lakh Only/, 'amount in words');
  assert.ok(!/Previous balance<\/th>/.test(b.body), 'no previous-balance line when there was nothing due before');
  assert.ok(!/Ruby Red|Emerald/.test(b.body.replace(/<script[\s\S]*?<\/script>/g, '')), 'colours are not shown on the bill');
  assert.match(b.body, /Royal Kundan Bridal Set<\/span><\/td>\s*<td[^>]*>200<\/td>/, 'one line per design with the total quantity');
  assert.match(b.body, /Disc %/, 'discount column (percent) when a line has a discount');
  assert.match(b.body, /Less: Discount/, 'discount total in the bill footer');
  assert.match(b.body, /Total quantity/);
  assert.match(b.body, /9\.09%/, 'discount in percent (500 off 5500)');
  assert.ok(!/Account summary/.test(b.body), 'no long account summary on the bill');
  // bill 2 carries the old 6 lakh forward: previous balance + this bill = 10 lakh
  const b2 = await get('/admin/khata/bill/b2222222-2222-4222-8222-222222222222', 'admin-token');
  assert.match(b2.body, /Previous balance/);
  // latest bill: one line "Previous balance" = what was still due before it (payments already taken off)
  assert.ok(!/Unpaid from earlier bills/.test(b2.body));
  assert.match(b2.body, /Previous balance<\/th><td[^>]*>₹ 6,00,000\.00/);
  assert.ok(!/Received after this bill/.test(b2.body), 'no payment after the latest bill yet');
  assert.match(b2.body, /10,00,000/);
  // Adding a customer with only the fields of the "+ Customer" form (no Note box) must save.
  const add = await fetch(BASE + '/admin/khata?/addParty', {
    method: 'POST',
    headers: { cookie: sessionCookie('admin-token'), 'x-sveltekit-action': 'true', 'content-type': 'application/x-www-form-urlencoded', origin: BASE },
    body: new URLSearchParams({ name: 'Test Shop', phone: '', city: 'Mumbai', gstin: '', address: '', opening_balance: '25000', opening_date: '2026-12-16' })
  });
  const added = await add.json();
  assert.equal(added.type, 'redirect', `add customer must save, got ${JSON.stringify(added).slice(0, 200)}`);
  const nb = await get(`/admin/khata/bill/new?party=${party}`, 'admin-token');
  assert.equal(nb.status, 200);
  assert.match(nb.body, /Previous balance/, 'the bill form shows the customer’s previous balance');
  // Sale-or-return customer: 1,07,500 billed (incl. 2.5 kg), 20,000 paid, 40 pcs returned -> 47,500
  const sana = 'a2222222-2222-4222-8222-222222222222';
  const ss = await get(`/admin/khata/${sana}`, 'admin-token');
  assert.ok(!/Goods with customer/.test(ss.body), 'goods list lives on the Goods return page only');
  const rn = await get(`/admin/khata/return/new?party=${sana}`, 'admin-token');
  assert.equal(rn.status, 200);
  assert.match(rn.body, />60<\/b> pcs/);
  assert.match(rn.body, />2\.5<\/b> kg/);
  const rv = await get('/admin/khata/return/e1111111-1111-4111-8111-111111111111', 'admin-token');
  assert.match(rv.body, /Goods return/);
  assert.match(rv.body, /Indian Rupees Forty Seven Thousand Five Hundred Only/);
  assert.match(rv.body, /87,500/, 'balance before the return');
  assert.match(rv.body, /47,500/, 'balance after the return');
  const b3 = await get('/admin/khata/bill/b3333333-3333-4333-8333-333333333333', 'admin-token');
  assert.match(b3.body, /2\.5 kg/);
  assert.match(b3.body, /40 pcs<\/b> MJ-ER-014/, 'returned quantity is written first');
  assert.ok(!/\/kg/.test(b3.body), 'no /kg after the rate');
  assert.ok(!/Authorised signatory/.test(b3.body), 'no signature on a khata bill');
  assert.match(b3.body, /Returned items<small[^>]*>25 Jan 2027/, 'the return shows on the bill the goods came from');
  assert.match(b3.body, /Received after this bill/, 'the latest bill lists payments received after it');
  assert.match(b3.body, /Payment received<small[^>]*>10 Jan 2027/);
  assert.match(b3.body, /Balance due as on/);
  assert.match(b3.body, /47,500/, '1,07,500 − 40,000 returned − 20,000 paid after the bill');
  for (const path of ['/admin/khata', `/admin/khata/${party}`, `/admin/khata/bill/${bill}`, '/admin/khata/bill/new', `/admin/khata/return/new?party=${sana}`, '/admin/khata/return/e1111111-1111-4111-8111-111111111111']) {
    for (const token of [undefined, 'approved-token', 'pending-token']) {
      const x = await get(path, token);
      assert.notEqual(x.status, 200, `${path} must not open for ${token ?? 'guests'}`);
      assert.ok(!x.body.includes('Raju Jewellers') && !x.body.includes('10,00,000'), `${path} leaked khata to ${token ?? 'guests'}`);
    }
  }
});

await check('admin: credit bill line discount — ₹ or % off, bill keeps the old rate as list rate', async () => {
  const post = (fields) => {
    const fd = new FormData();
    for (const [k, v] of fields) fd.append(k, v);
    return fetch(BASE + '/admin/khata/bill/new?/create', { method: 'POST', headers: { cookie: sessionCookie('admin-token'), 'x-sveltekit-action': 'true', origin: BASE }, body: fd }).then((r) => r.json());
  };
  const base = [['party_id', 'a1111111-1111-4111-8111-111111111111'], ['bill_date', '2026-12-21']];
  const line = (desc, qty, rate, disc, type) => [['item_description', desc], ['item_variant', ''], ['item_unit', 'pcs'], ['item_qty', qty], ['item_rate', rate], ['item_disc', disc], ['item_disc_type', type]];
  // discount is always a percent (even if an old form sends 'rs'): 8% of 1250 → 1150
  const r = await post([...base, ...line('Necklace set', '10', '1250', '8', 'rs'), ...line('Chain', '4', '500', '10', 'pct'), ...line('Ring', '2', '300', '', 'rs')]);
  assert.equal(r.type, 'redirect', JSON.stringify(r).slice(0, 300));
  const w = (await (await fetch('http://127.0.0.1:54321/__writes')).json()).filter((x) => x.table === 'rpc/admin_create_credit_bill').at(-1).rows[0].p.items;
  assert.deepEqual(w.map((i) => [i.rate, i.list_rate ?? null]), [[1150, 1250], [450, 500], [300, null]]);
  // Profit tick: sent as true / false for piece items
  await post([...base, ...line('Mhendi Bracelet', '50', '100', '', 'pct'), ['item_profit', '1'], ...line('Necklace Set', '2', '500', '', 'pct'), ['item_profit', '0']]);
  const pt = (await (await fetch('http://127.0.0.1:54321/__writes')).json()).filter((x) => x.table === 'rpc/admin_create_credit_bill').at(-1).rows[0].p.items;
  assert.deepEqual(pt.map((x) => x.profit), [true, false]);
  // kg items never get a discount
  await post([...base, ['item_description', 'Silver chain'], ['item_variant', ''], ['item_unit', 'kg'], ['item_qty', '2.5'], ['item_rate', '3000'], ['item_disc', '10'], ['item_disc_type', 'pct']]);
  const kgLine = (await (await fetch('http://127.0.0.1:54321/__writes')).json()).filter((x) => x.table === 'rpc/admin_create_credit_bill').at(-1).rows[0].p.items[0];
  assert.deepEqual([kgLine.rate, kgLine.list_rate ?? null], [3000, null], 'no discount on kg');
  const bad = await post([...base, ...line('Ring', '1', '100', '150', 'rs')]);
  assert.equal(bad.type, 'failure', 'discount above the rate is refused');
});

await check('bills by design: the new bill form has one pick per design (no colours) and saves product_id', async () => {
  const nb = await get('/admin/khata/bill/new', 'admin-token');
  assert.equal(nb.status, 200);
  assert.match(nb.body, /MJ-BR-001 · Royal Kundan Bridal Set/);
  assert.ok(!/MJ-BR-001 · Royal Kundan Bridal Set · Ruby Red/.test(nb.body), 'no colour picks');
  const fd = new FormData();
  for (const [k, v] of [['party_id', 'a1111111-1111-4111-8111-111111111111'], ['bill_date', '2026-12-25'], ['item_description', 'MJ-BR-001 · Royal Kundan Bridal Set'], ['item_variant', ''], ['item_product', 'p1111111-1111-4111-8111-111111111111'], ['item_unit', 'pcs'], ['item_qty', '120'], ['item_rate', '4850'], ['item_disc', ''], ['item_disc_type', 'rs']]) fd.append(k, v);
  const r = await fetch(BASE + '/admin/khata/bill/new?/create', { method: 'POST', headers: { cookie: sessionCookie('admin-token'), 'x-sveltekit-action': 'true', origin: BASE }, body: fd }).then((x) => x.json());
  assert.equal(r.type, 'redirect', JSON.stringify(r).slice(0, 200));
  const w = (await (await fetch('http://127.0.0.1:54321/__writes')).json()).filter((x) => x.table === 'rpc/admin_create_credit_bill').at(-1).rows[0].p.items[0];
  assert.equal(w.product_id, 'p1111111-1111-4111-8111-111111111111');
  assert.equal(w.variant_id, undefined);
});

await check('bill shortcuts: page for admins only; the bill form gets the codes; saving a code works', async () => {
  const pg = await get('/admin/khata/shortcuts', 'admin-token');
  assert.equal(pg.status, 200);
  assert.match(pg.body, /Moissanite Kundan/);
  for (const t of [undefined, 'approved-token']) assert.notEqual((await get('/admin/khata/shortcuts', t)).status, 200);
  const nb = await get('/admin/khata/bill/new', 'admin-token');
  assert.match(nb.body, /<b[^>]*>mk<\/b> = Moissanite Kundan/);
  const fd = new FormData();
  fd.set('code', 'KS');
  fd.set('name', 'Kundan  Set');
  const r = await fetch(BASE + '/admin/khata/shortcuts?/save', { method: 'POST', headers: { cookie: sessionCookie('admin-token'), 'x-sveltekit-action': 'true', origin: BASE }, body: fd }).then((x) => x.json());
  assert.equal(r.type, 'success', JSON.stringify(r).slice(0, 200));
  const w = (await (await fetch('http://127.0.0.1:54321/__writes')).json()).filter((x) => x.table === 'bill_shortcuts').at(-1).rows[0];
  assert.deepEqual([w.code, w.name], ['ks', 'Kundan Set'], 'code is lower-case, extra spaces removed');
});

await check('edit a credit bill: button on the bill, form comes back filled, save calls the edit (same bill)', async () => {
  const bill = await get('/admin/khata/bill/b1111111-1111-4111-8111-111111111111', 'admin-token');
  assert.match(bill.body, /Edit bill/);
  const ed = await get('/admin/khata/bill/new?edit=b1111111-1111-4111-8111-111111111111', 'admin-token');
  assert.equal(ed.status, 200);
  assert.match(ed.body, /Edit Bill No\. 1/);
  assert.match(ed.body, /Save changes/);
  const fd = new FormData();
  for (const [k, v] of [['edit_id', 'b1111111-1111-4111-8111-111111111111'], ['party_id', 'a1111111-1111-4111-8111-111111111111'], ['bill_date', '2026-12-01'], ['item_description', 'Necklace Set'], ['item_variant', ''], ['item_product', ''], ['item_unit', 'pcs'], ['item_qty', '10'], ['item_rate', '1000'], ['item_disc', '10'], ['item_disc_type', 'pct'], ['item_profit', '1']]) fd.append(k, v);
  const r = await fetch(BASE + '/admin/khata/bill/new?/create', { method: 'POST', headers: { cookie: sessionCookie('admin-token'), 'x-sveltekit-action': 'true', origin: BASE }, body: fd }).then((x) => x.json());
  assert.equal(r.type, 'redirect', JSON.stringify(r).slice(0, 200));
  assert.match(r.location, /b1111111-1111-4111-8111-111111111111/);
  const w = (await (await fetch('http://127.0.0.1:54321/__writes')).json()).filter((x) => x.table === 'rpc/admin_edit_credit_bill').at(-1).rows[0].p;
  assert.equal(w.bill_id, 'b1111111-1111-4111-8111-111111111111');
  assert.deepEqual([w.items[0].rate, w.items[0].list_rate], [900, 1000]);
});

await check('admin: sales report — month, year and customer-wise sales, received and baaki (admin only)', async () => {
  const dec = await get('/admin/khata/report?year=2026&month=12', 'admin-token');
  assert.equal(dec.status, 200);
  assert.match(dec.body, /December 2026/);
  assert.match(dec.body, /14,00,000/, 'December sales');
  assert.match(dec.body, /4,00,000/, 'December received');
  assert.match(dec.body, /10,00,000/, 'closing baaki');
  // Profit counts when the bill is made. Bill 1: Ruby Red 100 × (5000 − cost 2000) = 3,00,000; Emerald (no cost price)
  // → 40% margin on its price before discount (5500) → cost 3300 → 100 × 1700 = 1,70,000. Bill 2: loose jhumka is
  // marked "Cost not known" → no profit, shown as Sales without cost (4,00,000). December profit 4,70,000 on 14,00,000 = 33.6%.
  assert.match(dec.body, />Profit</);
  assert.ok(!/money received/.test(dec.body));
  assert.match(dec.body, /4,70,000/, 'profit of the December bills');
  assert.match(dec.body, /33\.6%/, 'profit margin');
  assert.match(dec.body, /Sales without profit/);
  // profit only for items named with the profit words (mock: "kundan"); the setting is on the page
  assert.match(dec.body, /Profit tick starts on for items named/);
  assert.match(dec.body, /value="kundan"/);
  assert.match(dec.body, /% margin/);
  assert.ok(!/₹2,000\b/.test(dec.body), 'cost price is never shown');
  const y27 = await get('/admin/khata/report?year=2027', 'admin-token');
  assert.match(y27.body, /Year 2027/);
  assert.match(y27.body, /Kg sales/);
  assert.match(y27.body, /₹7,500/, 'kg items sold in 2027 (2.5 kg × 3000)');
  assert.match(y27.body, /2\.5 kg/);
  assert.match(y27.body, /10,47,500/, 'baaki at the end of 2027 = 10,00,000 + 1,07,500 − 40,000 − 20,000');
  const sana = await get('/admin/khata/report?year=2027&party=a2222222-2222-4222-8222-222222222222', 'admin-token');
  assert.match(sana.body, /Sana Collection/);
  assert.match(sana.body, /47,500/);
  const cust = await get('/admin/khata/report', 'approved-token');
  assert.notEqual(cust.status, 200, 'customers cannot open the report');
  assert.ok(!/14,00,000/.test(cust.body));
});

await check('admin: credit bill above stock warns; ticking "add the extra" adds the missing pieces, then saves', async () => {
  const post = (fields) => {
    const fd = new FormData();
    for (const [k, v] of fields) fd.append(k, v);
    return fetch(BASE + '/admin/khata/bill/new?/create', { method: 'POST', headers: { cookie: sessionCookie('admin-token'), 'x-sveltekit-action': 'true', origin: BASE }, body: fd }).then((r) => r.json());
  };
  const nb = await get('/admin/khata/bill/new', 'admin-token');
  assert.equal(nb.status, 200);
  const party = 'a1111111-1111-4111-8111-111111111111';
  const line = [['party_id', party], ['bill_date', '2026-12-20'], ['item_description', 'MJ-NS-001 · Ruby Red'], ['item_variant', 'v1111111-1111-4111-8111-111111111111'], ['item_unit', 'pcs'], ['item_qty', '28'], ['item_rate', '100']];
  const count = async () => (await (await fetch('http://127.0.0.1:54321/__writes')).json()).filter((w) => w.table === 'rpc/admin_adjust_stock').length;
  const before = await count();
  // without the tick: no extra stock is added (the database still refuses an over-sale)
  await post(line);
  assert.equal(await count(), before, 'no stock added without the tick');
  // with the tick: 28 on the bill, 25 in stock → 3 added, then the bill is created
  const r = await post([...line, ['add_stock', '1']]);
  assert.equal(r.type, 'redirect', JSON.stringify(r).slice(0, 300));
  const writes = await (await fetch('http://127.0.0.1:54321/__writes')).json();
  const add = writes.filter((w) => w.table === 'rpc/admin_adjust_stock').at(-1).rows[0];
  assert.deepEqual([add.p_type, add.p_qty, add.p_variant], ['add', 3, 'v1111111-1111-4111-8111-111111111111']);
  assert.match(add.p_reason, /Extra stock found while billing/);
});

await check('admin: bulk upload creates a draft design with colours, prices, costs and stock', async () => {
  const post = (path, fields, token = 'admin-token') => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    return fetch(BASE + path, { method: 'POST', headers: { cookie: sessionCookie(token), 'x-sveltekit-action': 'true', origin: BASE }, body: fd }).then((r) => r.json());
  };
  const page = await get('/admin/products/import', 'admin-token');
  assert.equal(page.status, 200);
  assert.match(page.body, /Bulk upload/);
  const design = { sku: 'mj-test-901', name: 'Bulk Test Necklace', categoryId: null, material: 'Kundan', description: '', colours: [{ name: 'Ruby Red', price: 1250, cost: 800, qty: 20 }, { name: 'Pearl White', price: 1250, cost: null, qty: 0 }] };
  const r = await post('/admin/products/import?/createOne', { design: JSON.stringify(design) });
  assert.equal(r.type, 'success', `create must succeed, got ${JSON.stringify(r).slice(0, 300)}`);
  const writes = await (await fetch('http://127.0.0.1:54321/__writes')).json();
  const of = (t) => writes.filter((w) => w.table === t).flatMap((w) => w.rows);
  const prod = of('products').find((p) => p.sku === 'MJ-TEST-901');
  assert.ok(prod, 'product row written');
  assert.equal(prod.is_published, false, 'saved as a draft');
  assert.equal(of('product_variants').filter((v) => v.product_id === prod.id).length, 2);
  assert.equal(of('product_prices').filter((v) => v.product_id === prod.id).length, 2);
  assert.equal(of('product_costs').filter((v) => v.product_id === prod.id).length, 1, 'empty cost price is skipped');
  assert.ok(of('rpc/admin_adjust_stock').some((x) => x.p_qty === 20 && x.p_type === 'set'), 'stock goes through admin_adjust_stock');
  // an SKU that already exists is refused
  const dup = await post('/admin/products/import?/createOne', { design: JSON.stringify({ ...design, sku: 'MJ-BR-001' }) });
  assert.equal(dup.type, 'failure');
  // not for customers
  const cust = await post('/admin/products/import?/createOne', { design: JSON.stringify(design) }, 'approved-token');
  assert.notEqual(cust.type, 'success');
  const ph = await get('/admin/products/photos', 'admin-token');
  assert.equal(ph.status, 200);
  assert.match(ph.body, /Add photos/);
  for (const token of [undefined, 'approved-token']) assert.notEqual((await get('/admin/products/photos', token)).status, 200);
  // Stock: any history entry (opening stock too) can be changed or deleted; bill-made ones cannot.
  const pp = await get('/admin/products/p1111111-1111-4111-8111-111111111111', 'admin-token');
  assert.ok(!/Correct stock|tap an entry to change or delete it/.test(pp.body), 'no stock history on the page any more');
  const edit = (fields) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    return fetch(BASE + '/admin/products/p1111111-1111-4111-8111-111111111111?/editStock', { method: 'POST', headers: { cookie: sessionCookie('admin-token'), 'x-sveltekit-action': 'true', origin: BASE }, body: fd }).then((r) => r.json());
  };
  const lastSet = async () => (await (await fetch('http://127.0.0.1:54321/__writes')).json()).filter((w) => w.table === 'rpc/admin_adjust_stock').at(-1).rows[0];
  const v1 = 'v1111111-1111-4111-8111-111111111111';
  let r2 = await edit({ variant_id: v1, movement_id: 'm2222222-2222-4222-8222-222222222222', qty: '3' });
  assert.equal(r2.type, 'success', `edit must work, got ${JSON.stringify(r2).slice(0, 200)}`);
  let w = await lastSet();
  assert.deepEqual([w.p_type, w.p_qty, w.p_reference], ['set', 23, 'fix:m2222222-2222-4222-8222-222222222222:3'], '+5 changed to +3: 25 → 23');
  r2 = await edit({ variant_id: v1, movement_id: 'm1111111-1111-4111-8111-111111111111', qty: '15' });
  assert.equal(r2.type, 'success');
  w = await lastSet();
  assert.equal(w.p_qty, 20, 'opening 20 changed to 15: 25 → 20');
  r2 = await edit({ variant_id: v1, movement_id: 'm2222222-2222-4222-8222-222222222222', mode: 'delete' });
  assert.equal(r2.type, 'success');
  w = await lastSet();
  assert.deepEqual([w.p_qty, w.p_reference], [20, 'fix:m2222222-2222-4222-8222-222222222222:del'], 'deleting +5: 25 → 20');
  r2 = await edit({ variant_id: 'v2222222-2222-4222-8222-222222222222', movement_id: 'm3333333-3333-4333-8333-333333333333', qty: '1' });
  assert.equal(r2.type, 'failure', 'a credit-bill entry is not edited here');
  r2 = await edit({ variant_id: v1, movement_id: 'm1111111-1111-4111-8111-111111111111', qty: '-4' });
  assert.equal(r2.type, 'failure', 'no negative numbers');
  // A deleted customer's old link shows a clear admin message (not the shop's 404).
  const gone = await get('/admin/khata/00000000-0000-4000-8000-000000000999', 'admin-token');
  assert.equal(gone.status, 404);
  assert.match(gone.body, /Back to Udhaar khata/);
  assert.ok(!/Browse collections/.test(gone.body));
  const home = await get('/', undefined);
  assert.match(home.headers.get('permissions-policy') ?? '', /microphone=\(\)/);
  // Photo shoot: one photo per request goes to the chosen colour; customers can't use it.
  const shoot = await get('/admin/products/shoot?all=1', 'admin-token');
  assert.equal(shoot.status, 200);
  assert.match(shoot.body, /Ruby Red/);
  const shot = new FormData();
  shot.set('product_id', 'p1111111-1111-4111-8111-111111111111');
  shot.set('variant_id', 'v1111111-1111-4111-8111-111111111111');
  shot.set('image', new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], 'a.jpg', { type: 'image/jpeg' }));
  const up = await fetch(BASE + '/admin/products/shoot?/upload', { method: 'POST', headers: { cookie: sessionCookie('admin-token'), 'x-sveltekit-action': 'true', origin: BASE }, body: shot }).then((r) => r.json());
  assert.equal(up.type, 'success', `shoot upload must save, got ${JSON.stringify(up).slice(0, 300)}`);
  const w2 = await (await fetch('http://127.0.0.1:54321/__writes')).json();
  assert.ok(w2.some((w) => w.table === 'storage' && w.rows[0].path.includes('products/p1111111-1111-4111-8111-111111111111/v1111111-1111-4111-8111-111111111111/')), 'photo stored under the colour');
  assert.ok(w2.some((w) => w.table === 'product_images' && w.rows[0].variant_id === 'v1111111-1111-4111-8111-111111111111'), 'photo row linked to the colour');
  const pub = await post('/admin/products/shoot?/publishAll', { ids: 'p1111111-1111-4111-8111-111111111111' });
  assert.equal(pub.type, 'success');
  const cu = await fetch(BASE + '/admin/products/shoot?/upload', { method: 'POST', headers: { cookie: sessionCookie('approved-token'), 'x-sveltekit-action': 'true', origin: BASE }, body: shot }).then((r) => r.json());
  assert.notEqual(cu.type, 'success', 'customers cannot upload photos');
  assert.notEqual((await get('/admin/products/shoot', 'approved-token')).status, 200);
});

console.log(failures ? `\n${failures} check(s) failed` : '\nAll end-to-end checks passed');
process.exit(failures ? 1 : 0);
