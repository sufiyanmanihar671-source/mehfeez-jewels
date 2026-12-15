# Mehfeez Jewels — project rules for Claude Code

B2B wholesale catalogue for an artificial jewellery manufacturer. SvelteKit 2 (Svelte 5 runes) on Cloudflare Pages, Supabase (Postgres + Auth + Storage).

## Non-negotiables
- Palette (Nov 2026 brand update): Deep Burgundy #650D26 (primary), Dark Burgundy #480819, Burgundy Accent #8B1938, Warm Ivory #FFF9F3, Soft Cream #F8F1E9, text #302323 / #756666, white. Mostly light surfaces; burgundy for buttons, icons, links and a few selected sections only. Never blue, never a gold/golden theme.
- Logo: use the official "Mehfeez / Jewels" files `static/brand/mehfeez-jewels-*.png` (from the brand logo, lettering unchanged) — never redraw or generate a different logo.
- Homepage structure follows the reference ganeshbridal.com layout (hero slider, trust strip, video-call band, arched collections, featured designs, category scroller, styles, B2B band, why-us, showcase, story, CTA) with original Mehfeez content — never copy the reference's text, photos or branding.
- No payment gateway, checkout, COD, coupons or retail discounts. Orders are discussed on WhatsApp. The only cart is the browser-only **Enquiry Cart** (`src/lib/cart.svelte.ts`, `/cart`): a list of designs sent as one WhatsApp message — it never stores or shows prices or totals.
- Wholesale prices live only in `product_prices`, protected by RLS (approved customers + admins). Always query prices with the visitor's own Supabase session (`locals.supabase`). Never add a service-role key, never fetch prices with elevated privileges, never put prices in JSON-LD, meta tags or public endpoints.
- Dynamic pages must never be shared-cacheable (see `src/hooks.server.ts`); the Cloudflare edge cache keys only on URL.
- Every admin load AND action calls `requireAdmin(locals)`.
- Do not invent certifications, awards or business claims in copy. Do not create an alternative logo; the official logo is uploaded in Admin > Settings.

## Workflow after a completed task
1. `npm run validate` (svelte-check + RLS tests + production build) must pass.
2. For changes to pricing, auth or caching, also run the end-to-end check: start the `mock-supabase` and `site` launch configs, then `node tests/e2e-price.mjs`.
3. Ship with `node scripts/ship.mjs "<type>: <meaningful message>"` — it re-validates, refuses secret files, commits and pushes to `main` without force. Cloudflare Pages deploys the pushed commit.
4. Never force-push, never commit `.env`/`.dev.vars`, never overwrite unrelated work.
- Prices are always INR (no currency box). Each colour has just two prices in admin: Selling price (`product_prices`, shown to approved buyers) and Cost price (below). Colours are shown by name only (no colour-code swatches).
- Cost price (what a colour costs Mehfeez) lives only in `product_costs`, admin-only via RLS (never customers, guests, JSON-LD or public endpoints).
- Products: ONE design = ONE common SKU (`products.sku`) = many colours (`product_variants`, never a SKU per colour). Each colour has its own price (`product_prices.variant_id`), photos (`product_images.variant_id`), `stock_quantity`, order and `is_active`. Stock changes ONLY through the `admin_adjust_stock` RPC (row lock, never negative, writes `stock_movements` history) — never update `stock_quantity` directly. There is no order system (orders happen on WhatsApp), so stock is adjusted by an admin.
- GST: the website does NOT add GST to prices — customers see exactly the price the admin entered, and GST is discussed on WhatsApp. The business GSTIN (`site_settings.gstin`, edited in Admin > Settings) is shown in the footer and on the Contact page.
- Database changes go in a new file in `supabase/migrations/` (never edit an applied migration) plus tests in `tests/db.test.js`.
- GST invoices (Admin > Invoices): created only through the `admin_create_invoice` RPC (totals calculated in the database, one gap-free plain number series 1, 2, 3 … that never resets, CGST+SGST in the seller's state otherwise IGST). Invoices are never edited or deleted — only cancelled via `admin_cancel_invoice`. Invoice tables and `invoice_settings` (bank, UPI, signature) are admin-only via RLS; never put bank details in `site_settings` (it is public). Customer bills saved locally go in the git-ignored `bills/` folder.
- Categories: main categories + one level of subcategories (`categories.parent_id`, checked by a trigger). Menus, Discover, homepage boxes and /categories are built from the admin order; a main category that has subcategories shows photo boxes ("All" = every design via ?all=1, plus one per subcategory) instead of products; one without subcategories lists its products. The old Categories/Styles split (`category_group`) is no longer used.
- Backups (Admin > Settings > Backup): the browser saves a dated folder (CSV files + photos + data.json) into a folder the admin picks (File System Access API, Chrome/Edge on a computer), automatically every 7 days when the admin panel is opened there. Data comes from the admin-only `/admin/backup` endpoint, read with the admin's own session (no elevated key), never cached.
