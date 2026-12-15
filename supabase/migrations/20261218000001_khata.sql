-- =====================================================================
-- Udhaar khata (18 Dec 2026): shop billing on credit, kept SEPARATE from GST invoices.
--  * parties          = shop customers (name, phone, city…), not website accounts
--  * credit_bills     = K-1, K-2, K-3 … one gap-free series that never resets; no GST
--  * credit_bill_items: design/colour from the catalogue (stock goes down) or a typed item
--  * party_payments   = money received (cash / UPI / bank / cheque), against the whole account
--  * Balance = issued bills − received payments (see view party_balances)
--  * Nothing is edited or deleted: a wrong bill or payment is CANCELLED (stock comes back)
--  * Admin-only via RLS; bills and payments are written only through the RPCs below
-- Rollback: drop the functions below, view party_balances, tables party_payments, credit_bill_items,
--           credit_bills, credit_counters, parties.
-- =====================================================================

create table if not exists public.parties (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  phone text check (phone is null or char_length(phone) <= 20),
  city text check (city is null or char_length(city) <= 80),
  address text check (address is null or char_length(address) <= 300),
  gstin text check (gstin is null or gstin ~ '^[0-9A-Z]{15}$'),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists parties_name_idx on public.parties (lower(name));

create table if not exists public.credit_counters (
  id text primary key,
  last_no int not null default 0
);
insert into public.credit_counters (id, last_no) values ('k', 0) on conflict (id) do nothing;
alter table public.credit_counters enable row level security; -- no policy: only the RPC touches it

create table if not exists public.credit_bills (
  id uuid primary key default gen_random_uuid(),
  bill_no text not null unique,
  n int not null unique,
  party_id uuid not null references public.parties (id),
  bill_date date not null default current_date,
  status text not null default 'issued' check (status in ('issued', 'cancelled')),
  subtotal numeric(12, 2) not null,
  round_off numeric(12, 2) not null default 0,
  total numeric(12, 2) not null check (total >= 0),
  notes text check (notes is null or char_length(notes) <= 500),
  cancelled_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists credit_bills_party_idx on public.credit_bills (party_id, bill_date);

create table if not exists public.credit_bill_items (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.credit_bills (id) on delete cascade,
  line_no int not null,
  product_id uuid references public.products (id) on delete set null,
  variant_id uuid references public.product_variants (id) on delete set null,
  description text not null check (char_length(description) between 1 and 200),
  qty int not null check (qty between 1 and 100000),
  rate numeric(12, 2) not null check (rate >= 0),
  amount numeric(12, 2) not null,
  stock_taken boolean not null default false
);
create index if not exists credit_bill_items_bill_idx on public.credit_bill_items (bill_id, line_no);

create table if not exists public.party_payments (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references public.parties (id),
  pay_date date not null default current_date,
  amount numeric(12, 2) not null check (amount > 0 and amount <= 100000000),
  method text not null default 'cash' check (method in ('cash', 'upi', 'bank', 'cheque', 'other')),
  reference text check (reference is null or char_length(reference) <= 80),
  notes text check (notes is null or char_length(notes) <= 300),
  status text not null default 'received' check (status in ('received', 'cancelled')),
  cancelled_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists party_payments_party_idx on public.party_payments (party_id, pay_date);

alter table public.parties enable row level security;
alter table public.credit_bills enable row level security;
alter table public.credit_bill_items enable row level security;
alter table public.party_payments enable row level security;

-- Parties: admins read, add and edit (no delete: their history must stay).
drop policy if exists parties_admin_read on public.parties;
create policy parties_admin_read on public.parties for select to authenticated using (public.is_admin());
drop policy if exists parties_admin_insert on public.parties;
create policy parties_admin_insert on public.parties for insert to authenticated with check (public.is_admin());
drop policy if exists parties_admin_update on public.parties;
create policy parties_admin_update on public.parties for update to authenticated using (public.is_admin()) with check (public.is_admin());
-- Bills, items, payments: admins read only; writes only through the RPCs.
drop policy if exists credit_bills_admin_read on public.credit_bills;
create policy credit_bills_admin_read on public.credit_bills for select to authenticated using (public.is_admin());
drop policy if exists credit_bill_items_admin_read on public.credit_bill_items;
create policy credit_bill_items_admin_read on public.credit_bill_items for select to authenticated using (public.is_admin());
drop policy if exists party_payments_admin_read on public.party_payments;
create policy party_payments_admin_read on public.party_payments for select to authenticated using (public.is_admin());

revoke all on public.parties, public.credit_bills, public.credit_bill_items, public.party_payments, public.credit_counters from anon;
grant select, insert, update on public.parties to authenticated;
grant select on public.credit_bills, public.credit_bill_items, public.party_payments to authenticated;

-- Balance per party (RLS of the tables applies: only admins see rows).
create or replace view public.party_balances with (security_invoker = true) as
select p.id as party_id,
       coalesce(b.billed, 0)::numeric(14, 2) as billed,
       coalesce(y.paid, 0)::numeric(14, 2) as paid,
       (coalesce(b.billed, 0) - coalesce(y.paid, 0))::numeric(14, 2) as balance,
       greatest(b.last_bill, y.last_payment) as last_activity
from public.parties p
left join (select party_id, sum(total) billed, max(bill_date) last_bill from public.credit_bills where status = 'issued' group by party_id) b on b.party_id = p.id
left join (select party_id, sum(amount) paid, max(pay_date) last_payment from public.party_payments where status = 'received' group by party_id) y on y.party_id = p.id;
revoke all on public.party_balances from anon;
grant select on public.party_balances to authenticated;

-- ---------- create a K-bill (all or nothing) ------------------------
-- p = { party_id, bill_date, notes, items: [{ variant_id?, description, qty, rate }] }
create or replace function public.admin_create_credit_bill(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill uuid;
  v_n int;
  v_no text;
  v_line int := 0;
  v_sub numeric(12, 2) := 0;
  v_total numeric(12, 2);
  it jsonb;
  v_var public.product_variants%rowtype;
  v_desc text;
  v_qty int;
  v_rate numeric(12, 2);
  v_take boolean;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.parties where id = (p->>'party_id')::uuid) then
    raise exception 'Choose a customer' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 or jsonb_array_length(p->'items') > 100 then
    raise exception 'Add at least one item' using errcode = '22023';
  end if;

  update public.credit_counters set last_no = last_no + 1 where id = 'k' returning last_no into v_n;
  v_no := 'K-' || v_n;

  insert into public.credit_bills (bill_no, n, party_id, bill_date, subtotal, total, notes)
  values (v_no, v_n, (p->>'party_id')::uuid, coalesce(nullif(p->>'bill_date', '')::date, current_date), 0, 0,
          nullif(btrim(coalesce(p->>'notes', '')), ''))
  returning id into v_bill;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_line := v_line + 1;
    v_qty := (it->>'qty')::int;
    v_rate := round((it->>'rate')::numeric, 2);
    if v_qty is null or v_qty < 1 or v_rate is null or v_rate < 0 then
      raise exception 'Line %: enter quantity and rate', v_line using errcode = '22023';
    end if;
    v_desc := btrim(coalesce(it->>'description', ''));
    v_take := false;
    v_var := null;
    if nullif(it->>'variant_id', '') is not null then
      select * into v_var from public.product_variants where id = (it->>'variant_id')::uuid;
      if not found then raise exception 'Line %: colour not found', v_line using errcode = 'P0002'; end if;
      if v_desc = '' then
        select pr.name || ' (' || pr.sku || ') – ' || v_var.name into v_desc from public.products pr where pr.id = v_var.product_id;
      end if;
      -- Stock goes down only for colours whose stock is counted.
      if v_var.stock_quantity is not null then
        perform public.admin_adjust_stock(v_var.id, 'remove', v_qty, 'Sold on credit bill ' || v_no, v_no);
        v_take := true;
      end if;
    end if;
    if v_desc = '' then
      raise exception 'Line %: write the item', v_line using errcode = '22023';
    end if;
    insert into public.credit_bill_items (bill_id, line_no, product_id, variant_id, description, qty, rate, amount, stock_taken)
    values (v_bill, v_line, v_var.product_id, v_var.id, left(v_desc, 200), v_qty, v_rate, round(v_qty * v_rate, 2), v_take);
    v_sub := v_sub + round(v_qty * v_rate, 2);
  end loop;

  v_total := round(v_sub, 0);
  update public.credit_bills set subtotal = v_sub, round_off = v_total - v_sub, total = v_total where id = v_bill;
  return v_bill;
end;
$$;

-- ---------- cancel a K-bill: stock comes back, balance drops ---------
create or replace function public.admin_cancel_credit_bill(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_no text;
  it record;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  update public.credit_bills set status = 'cancelled', cancelled_at = now()
   where id = p_id and status = 'issued' returning bill_no into v_no;
  if v_no is null then return; end if;
  for it in select variant_id, qty from public.credit_bill_items where bill_id = p_id and stock_taken and variant_id is not null loop
    perform public.admin_adjust_stock(it.variant_id, 'add', it.qty, 'Credit bill ' || v_no || ' cancelled', v_no);
  end loop;
end;
$$;

-- ---------- money received / cancelled ------------------------------
create or replace function public.admin_add_payment(
  p_party uuid, p_amount numeric, p_date date default current_date, p_method text default 'cash',
  p_reference text default null, p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  insert into public.party_payments (party_id, pay_date, amount, method, reference, notes)
  values (p_party, coalesce(p_date, current_date), round(p_amount, 2), coalesce(p_method, 'cash'),
          nullif(btrim(coalesce(p_reference, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.admin_cancel_payment(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  update public.party_payments set status = 'cancelled', cancelled_at = now() where id = p_id and status = 'received';
end;
$$;

revoke all on function public.admin_create_credit_bill(jsonb) from public, anon;
revoke all on function public.admin_cancel_credit_bill(uuid) from public, anon;
revoke all on function public.admin_add_payment(uuid, numeric, date, text, text, text) from public, anon;
revoke all on function public.admin_cancel_payment(uuid) from public, anon;
grant execute on function public.admin_create_credit_bill(jsonb) to authenticated;
grant execute on function public.admin_cancel_credit_bill(uuid) to authenticated;
grant execute on function public.admin_add_payment(uuid, numeric, date, text, text, text) to authenticated;
grant execute on function public.admin_cancel_payment(uuid) to authenticated;
