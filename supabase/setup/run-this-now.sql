-- MEHFEEZ JEWELS: run ONCE in Supabase > SQL Editor > New query > Run. Safe to re-run.
-- 1 Dec 2026 update: colour variants (one SKU, own photos/price/stock per colour), stock history, low-stock setting.
--
-- STEP 0 - BACKUP (private schema, not reachable from the website or its API):
create schema if not exists backup_20261201;
create table if not exists backup_20261201.products as table public.products;
create table if not exists backup_20261201.product_variants as table public.product_variants;
create table if not exists backup_20261201.product_images as table public.product_images;
create table if not exists backup_20261201.product_prices as table public.product_prices;
create table if not exists backup_20261201.site_settings as table public.site_settings;
revoke all on schema backup_20261201 from anon, authenticated;

-- ===== supabase/migrations/20261201000001_colour_variants.sql =====
-- =====================================================================
-- Colour variants (1 Dec 2026): ONE design = ONE common SKU (products.sku)
-- = many colours (product_variants rows). Each colour has its own price
-- (product_prices.variant_id, already existed), stock quantity, photos,
-- display order, active flag, and a stock history.
-- Additive and safe to re-run. Existing products/variants/prices are kept.
-- Rollback: see the end of this file.
-- =====================================================================

-- ---------- colour columns on product_variants ----------------------
alter table public.product_variants
  add column if not exists colour_slug text,
  add column if not exists colour_hex text,
  add column if not exists stock_quantity int,
  add column if not exists material text,
  add column if not exists size text,
  add column if not exists description text,
  add column if not exists is_active boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

do $$ begin
  alter table public.product_variants add constraint product_variants_hex_check
    check (colour_hex is null or colour_hex ~ '^#[0-9A-Fa-f]{6}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.product_variants add constraint product_variants_stock_check
    check (stock_quantity is null or stock_quantity >= 0);  -- never negative
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.product_variants add constraint product_variants_text_len_check
    check (coalesce(char_length(material), 0) <= 120 and coalesce(char_length(size), 0) <= 60 and coalesce(char_length(description), 0) <= 600);
exception when duplicate_object then null; end $$;

-- The SKU belongs to the parent design. A per-colour SKU is no longer used or required.
create unique index if not exists product_variants_product_colour_uidx
  on public.product_variants (product_id, lower(name));
create index if not exists product_variants_active_idx on public.product_variants (product_id, is_active, sort_order);

drop trigger if exists product_variants_touch on public.product_variants;
create trigger product_variants_touch before update on public.product_variants
  for each row execute function public.touch_updated_at();

-- Visitors only see ACTIVE colours of published products (admins see all).
drop policy if exists product_variants_select on public.product_variants;
create policy product_variants_select on public.product_variants for select to anon, authenticated
  using (
    public.is_admin()
    or (is_active and exists (select 1 from public.products p where p.id = product_id and p.is_published))
  );

-- ---------- photos per colour ---------------------------------------
-- variant_id NULL = shared photo of the whole design.
alter table public.product_images
  add column if not exists variant_id uuid references public.product_variants (id) on delete cascade;
create index if not exists product_images_variant_idx on public.product_images (variant_id, sort_order);

-- A photo attached to a colour must belong to the same design.
create or replace function public.check_image_variant()
returns trigger language plpgsql as $$
begin
  if new.variant_id is not null and not exists (
    select 1 from public.product_variants v where v.id = new.variant_id and v.product_id = new.product_id
  ) then
    raise exception 'Photo and colour belong to different designs' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists product_images_variant_check on public.product_images;
create trigger product_images_variant_check before insert or update of variant_id, product_id on public.product_images
  for each row execute function public.check_image_variant();

-- ---------- low stock threshold (admin setting) ---------------------
alter table public.site_settings
  add column if not exists low_stock_threshold int not null default 10;
do $$ begin
  alter table public.site_settings add constraint site_settings_low_stock_check
    check (low_stock_threshold between 0 and 100000);
exception when duplicate_object then null; end $$;

-- ---------- stock history -------------------------------------------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid references public.product_variants (id) on delete set null,
  product_id uuid references public.products (id) on delete set null,
  colour_name text not null default '',
  movement_type text not null check (movement_type in ('initial', 'add', 'remove', 'set')),
  quantity int not null,            -- amount added / removed (for 'set': the new quantity)
  previous_stock int not null,
  new_stock int not null check (new_stock >= 0),
  reason text not null default '',
  reference_id text,                -- e.g. an enquiry or order reference typed by the admin
  admin_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists stock_movements_variant_idx on public.stock_movements (variant_id, created_at desc);
create index if not exists stock_movements_product_idx on public.stock_movements (product_id, created_at desc);

alter table public.stock_movements enable row level security;
drop policy if exists stock_movements_admin_read on public.stock_movements;
create policy stock_movements_admin_read on public.stock_movements for select to authenticated
  using (public.is_admin());
-- No insert/update/delete policies: history is written ONLY by admin_adjust_stock().
revoke all on public.stock_movements from anon, authenticated;
grant select on public.stock_movements to authenticated;

-- ---------- the only way to change stock -----------------------------
-- Locks the colour row, so two admins/requests at the same time cannot oversell
-- or lose an update. Prevents negative stock. Writes the history row atomically.
create or replace function public.admin_adjust_stock(
  p_variant uuid, p_type text, p_qty int, p_reason text default '', p_reference text default null
) returns int
language plpgsql security definer set search_path = public as $$
declare
  v public.product_variants%rowtype;
  prev int;
  nxt int;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_type not in ('add', 'remove', 'set') then
    raise exception 'invalid movement type' using errcode = '22023';
  end if;
  if p_qty is null or p_qty < 0 or p_qty > 1000000 then
    raise exception 'invalid quantity' using errcode = '22023';
  end if;

  select * into v from public.product_variants where id = p_variant for update;
  if not found then raise exception 'colour not found' using errcode = 'P0002'; end if;

  prev := coalesce(v.stock_quantity, 0);
  nxt := case p_type when 'add' then prev + p_qty when 'remove' then prev - p_qty else p_qty end;
  if nxt < 0 then
    raise exception 'not enough stock: % available', prev using errcode = '23514';
  end if;

  update public.product_variants
     set stock_quantity = nxt,
         stock_status = case when nxt = 0 then 'out_of_stock'::public.stock_status
                             else case when stock_status = 'out_of_stock' then 'in_stock'::public.stock_status else stock_status end end
   where id = p_variant;

  insert into public.stock_movements
    (variant_id, product_id, colour_name, movement_type, quantity, previous_stock, new_stock, reason, reference_id, admin_id)
  values
    (p_variant, v.product_id, v.name,
     case when v.stock_quantity is null and p_type = 'set' then 'initial' else p_type end,
     p_qty, prev, nxt, left(coalesce(p_reason, ''), 300), nullif(left(coalesce(p_reference, ''), 80), ''), auth.uid());
  return nxt;
end $$;
revoke all on function public.admin_adjust_stock(uuid, text, int, text, text) from public, anon;
grant execute on function public.admin_adjust_stock(uuid, text, int, text, text) to authenticated;

-- ---------- bring over any colour list entered with the earlier "colour stock" feature ----
insert into public.product_variants (product_id, name, colour_slug, stock_status, stock_quantity, sort_order)
select p.id, c->>'name',
       lower(regexp_replace(c->>'name', '[^a-zA-Z0-9]+', '-', 'g')),
       coalesce(c->>'status', 'in_stock')::public.stock_status,
       nullif(c->>'qty', 'null')::int,
       (row_number() over (partition by p.id order by ord))::int
from public.products p, jsonb_array_elements(p.color_stock) with ordinality as t(c, ord)
where jsonb_typeof(p.color_stock) = 'array' and jsonb_array_length(p.color_stock) > 0
  and coalesce(c->>'name', '') <> ''
on conflict (product_id, lower(name)) do nothing;

-- ---------- ROLLBACK (manual, only if ever needed) -------------------
-- drop function if exists public.admin_adjust_stock(uuid, text, int, text, text);
-- drop table if exists public.stock_movements;
-- alter table public.product_images drop column if exists variant_id;
-- alter table public.site_settings drop column if exists low_stock_threshold;
-- (colour columns on product_variants can stay; they are harmless.)
