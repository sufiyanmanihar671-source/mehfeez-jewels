-- =====================================================================
-- GST invoices (4 Dec 2026): the admin bills customers from Admin > Invoices.
--  * Numbers run in one gap-free series per financial year: MJ/26-27/0001
--  * Invoices are never edited or deleted - a wrong one is CANCELLED (GST rule)
--  * Seller details are copied into each invoice, so old bills never change
--  * Intra-state sale (same state as the seller) -> CGST + SGST, otherwise IGST
--  * Totals are calculated here, inside the database, in one transaction
--  * Only admins can read these tables; every write goes through the RPCs below
-- Rollback: drop function admin_create_invoice, admin_cancel_invoice; drop tables invoice_items, invoices, invoice_counters.
-- =====================================================================

create table if not exists public.invoice_counters (
  fy text primary key,
  last_no int not null default 0
);
alter table public.invoice_counters enable row level security;  -- no policy = nobody but the RPC can touch it

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null unique,
  fy text not null,
  invoice_date date not null default current_date,
  status text not null default 'issued' check (status in ('issued', 'cancelled')),
  -- seller snapshot
  seller_name text not null,
  seller_gstin text not null,
  seller_address text not null,
  seller_phone text,
  seller_state_code text not null,
  -- buyer
  buyer_name text not null check (char_length(buyer_name) between 2 and 160),
  buyer_address text check (buyer_address is null or char_length(buyer_address) <= 400),
  buyer_gstin text check (buyer_gstin is null or buyer_gstin ~ '^[0-9A-Z]{15}$'),
  buyer_phone text check (buyer_phone is null or char_length(buyer_phone) <= 20),
  buyer_state_code text not null check (buyer_state_code ~ '^[0-9]{2}$'),
  buyer_state text not null,
  supply_type text not null check (supply_type in ('intra', 'inter')),
  -- totals
  subtotal numeric(12, 2) not null,
  cgst numeric(12, 2) not null default 0,
  sgst numeric(12, 2) not null default 0,
  igst numeric(12, 2) not null default 0,
  round_off numeric(12, 2) not null default 0,
  total numeric(12, 2) not null,
  notes text check (notes is null or char_length(notes) <= 1000),
  cancelled_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists invoices_date_idx on public.invoices (invoice_date desc, created_at desc);

create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  line_no int not null,
  description text not null check (char_length(description) between 1 and 200),
  hsn text check (hsn is null or hsn ~ '^[0-9]{4,8}$'),
  unit text not null default 'pcs',
  qty numeric(12, 3) not null check (qty > 0),
  rate numeric(12, 2) not null check (rate >= 0),
  gst_rate numeric(5, 2) not null check (gst_rate between 0 and 28),
  amount numeric(12, 2) not null,
  cgst numeric(12, 2) not null default 0,
  sgst numeric(12, 2) not null default 0,
  igst numeric(12, 2) not null default 0
);
create index if not exists invoice_items_invoice_idx on public.invoice_items (invoice_id, line_no);

alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;

-- Read: admins only. No insert/update/delete policy: nothing can be changed except through the RPCs.
drop policy if exists invoices_admin_read on public.invoices;
create policy invoices_admin_read on public.invoices for select to authenticated using (public.is_admin());
drop policy if exists invoice_items_admin_read on public.invoice_items;
create policy invoice_items_admin_read on public.invoice_items for select to authenticated using (public.is_admin());

-- ---------- create an invoice (all or nothing) ----------------------
create or replace function public.admin_create_invoice(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  s record;
  v_id uuid;
  v_date date;
  v_fy text;
  v_year int;
  v_n int;
  v_no text;
  v_seller_state text;
  v_buyer_state text;
  v_supply text;
  it jsonb;
  i int := 0;
  v_qty numeric;
  v_rate numeric;
  v_rt numeric;
  v_amt numeric;
  v_tax numeric;
  v_c numeric;
  v_s numeric;
  v_i numeric;
  t_sub numeric := 0;
  t_c numeric := 0;
  t_s numeric := 0;
  t_i numeric := 0;
  v_total numeric;
  v_rounded numeric;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select * into s from public.site_settings where id = 1;
  if s.gstin is null then
    raise exception 'Add your GST number in Admin > Settings first';
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'Add at least one item';
  end if;
  if jsonb_array_length(p -> 'items') > 50 then
    raise exception 'An invoice can have up to 50 items';
  end if;

  v_date := coalesce(nullif(p ->> 'invoice_date', '')::date, current_date);
  v_year := case when extract(month from v_date) >= 4 then extract(year from v_date)::int else extract(year from v_date)::int - 1 end;
  v_fy := right(v_year::text, 2) || '-' || right((v_year + 1)::text, 2);

  v_seller_state := left(s.gstin, 2);
  v_buyer_state := p ->> 'buyer_state_code';
  v_supply := case when v_buyer_state = v_seller_state then 'intra' else 'inter' end;

  -- next number in this financial year (rolled back together with the invoice if anything fails)
  insert into public.invoice_counters as c (fy, last_no) values (v_fy, 1)
    on conflict (fy) do update set last_no = c.last_no + 1
    returning last_no into v_n;
  v_no := 'MJ/' || v_fy || '/' || lpad(v_n::text, 4, '0');

  insert into public.invoices (
    invoice_no, fy, invoice_date, seller_name, seller_gstin, seller_address, seller_phone, seller_state_code,
    buyer_name, buyer_address, buyer_gstin, buyer_phone, buyer_state_code, buyer_state, supply_type,
    subtotal, total, notes
  ) values (
    v_no, v_fy, v_date, 'Mehfeez Jewels', s.gstin, s.address, s.contact_phone, v_seller_state,
    p ->> 'buyer_name', nullif(p ->> 'buyer_address', ''), nullif(p ->> 'buyer_gstin', ''), nullif(p ->> 'buyer_phone', ''),
    v_buyer_state, p ->> 'buyer_state', v_supply,
    0, 0, nullif(p ->> 'notes', '')
  ) returning id into v_id;

  for it in select * from jsonb_array_elements(p -> 'items') loop
    i := i + 1;
    v_qty := (it ->> 'qty')::numeric;
    v_rate := (it ->> 'rate')::numeric;
    v_rt := coalesce(nullif(it ->> 'gst_rate', '')::numeric, 3);
    v_amt := round(v_qty * v_rate, 2);
    v_tax := round(v_amt * v_rt / 100, 2);
    if v_supply = 'intra' then
      v_c := round(v_tax / 2, 2);
      v_s := v_tax - v_c;
      v_i := 0;
    else
      v_c := 0;
      v_s := 0;
      v_i := v_tax;
    end if;
    insert into public.invoice_items (invoice_id, line_no, description, hsn, unit, qty, rate, gst_rate, amount, cgst, sgst, igst)
    values (v_id, i, it ->> 'description', nullif(it ->> 'hsn', ''), coalesce(nullif(it ->> 'unit', ''), 'pcs'),
            v_qty, v_rate, v_rt, v_amt, v_c, v_s, v_i);
    t_sub := t_sub + v_amt;
    t_c := t_c + v_c;
    t_s := t_s + v_s;
    t_i := t_i + v_i;
  end loop;

  v_total := t_sub + t_c + t_s + t_i;
  v_rounded := round(v_total, 0);
  update public.invoices
     set subtotal = t_sub, cgst = t_c, sgst = t_s, igst = t_i,
         round_off = v_rounded - v_total, total = v_rounded
   where id = v_id;
  return v_id;
end;
$$;

-- ---------- cancel (an invoice is never deleted: the number stays used) ----------
create or replace function public.admin_cancel_invoice(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  update public.invoices set status = 'cancelled', cancelled_at = now() where id = p_id and status = 'issued';
end;
$$;

revoke all on function public.admin_create_invoice(jsonb) from public, anon;
revoke all on function public.admin_cancel_invoice(uuid) from public, anon;
grant execute on function public.admin_create_invoice(jsonb) to authenticated;
grant execute on function public.admin_cancel_invoice(uuid) to authenticated;
