-- =====================================================================
-- Khata: kg items + goods returns (19 Dec 2026)
--  * Bill lines get a unit: 'pcs' (default) or 'kg'. Kg quantities can be decimals (2.5 kg).
--    Catalogue colours (stock) are always whole pieces.
--  * Sale-or-return customers bring back unsold goods: a RETURN (Return No. 1, 2, 3 … per
--    customer) lists bill lines and the quantity brought back. It lowers the balance and puts
--    catalogue stock back. You can never return more than is still with the customer.
--  * Balance = issued bills − received payments − returns (view party_balances)
--  * Returns are never edited or deleted, only cancelled (stock is taken out again).
--    A bill that has returns cannot be cancelled until its returns are cancelled.
-- Rollback: drop functions admin_create_credit_return, admin_cancel_credit_return; tables
--   credit_return_items, credit_returns; restore functions/view from 20261218000002;
--   alter credit_bill_items drop column unit, alter qty type int.
-- =====================================================================

-- ---------- units -----------------------------------------------------
alter table public.credit_bill_items drop constraint if exists credit_bill_items_qty_check;
alter table public.credit_bill_items alter column qty type numeric(12, 3);
alter table public.credit_bill_items add column if not exists unit text not null default 'pcs';
alter table public.credit_bill_items drop constraint if exists credit_bill_items_unit_check;
alter table public.credit_bill_items add constraint credit_bill_items_unit_check check (unit in ('pcs', 'kg'));
alter table public.credit_bill_items add constraint credit_bill_items_qty_check check (qty > 0 and qty <= 1000000);

-- ---------- returns ---------------------------------------------------
create table if not exists public.credit_returns (
  id uuid primary key default gen_random_uuid(),
  return_no text not null,
  party_id uuid not null references public.parties (id),
  return_date date not null default current_date,
  status text not null default 'received' check (status in ('received', 'cancelled')),
  total numeric(12, 2) not null check (total >= 0),
  notes text check (notes is null or char_length(notes) <= 500),
  cancelled_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (party_id, return_no)
);
create index if not exists credit_returns_party_idx on public.credit_returns (party_id, return_date);

create table if not exists public.credit_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.credit_returns (id) on delete cascade,
  line_no int not null,
  bill_item_id uuid not null references public.credit_bill_items (id),
  variant_id uuid references public.product_variants (id) on delete set null,
  description text not null,
  unit text not null default 'pcs' check (unit in ('pcs', 'kg')),
  qty numeric(12, 3) not null check (qty > 0),
  rate numeric(12, 2) not null check (rate >= 0),
  amount numeric(12, 2) not null,
  stock_returned boolean not null default false
);
create index if not exists credit_return_items_return_idx on public.credit_return_items (return_id, line_no);
create index if not exists credit_return_items_bill_item_idx on public.credit_return_items (bill_item_id);

alter table public.credit_returns enable row level security;
alter table public.credit_return_items enable row level security;
drop policy if exists credit_returns_admin_read on public.credit_returns;
create policy credit_returns_admin_read on public.credit_returns for select to authenticated using (public.is_admin());
drop policy if exists credit_return_items_admin_read on public.credit_return_items;
create policy credit_return_items_admin_read on public.credit_return_items for select to authenticated using (public.is_admin());
revoke all on public.credit_returns, public.credit_return_items from anon;
grant select on public.credit_returns, public.credit_return_items to authenticated;

-- Quantity of a bill line still with the customer (given − returned on non-cancelled returns).
create or replace function public.credit_item_outstanding(p_item uuid)
returns numeric
language sql
stable
security invoker
set search_path = public
as $$
  select bi.qty - coalesce((
    select sum(ri.qty) from public.credit_return_items ri
      join public.credit_returns r on r.id = ri.return_id
     where ri.bill_item_id = bi.id and r.status = 'received'), 0)
  from public.credit_bill_items bi where bi.id = p_item
$$;

-- ---------- balance now includes returns --------------------------------
create or replace view public.party_balances with (security_invoker = true) as
select p.id as party_id,
       coalesce(b.billed, 0)::numeric(14, 2) as billed,
       coalesce(y.paid, 0)::numeric(14, 2) as paid,
       (coalesce(b.billed, 0) - coalesce(y.paid, 0) - coalesce(r.returned, 0))::numeric(14, 2) as balance,
       greatest(b.last_bill, y.last_payment, r.last_return) as last_activity,
       coalesce(r.returned, 0)::numeric(14, 2) as returned
from public.parties p
left join (select party_id, sum(total) billed, max(bill_date) last_bill from public.credit_bills where status = 'issued' group by party_id) b on b.party_id = p.id
left join (select party_id, sum(amount) paid, max(pay_date) last_payment from public.party_payments where status = 'received' group by party_id) y on y.party_id = p.id
left join (select party_id, sum(total) returned, max(return_date) last_return from public.credit_returns where status = 'received' group by party_id) r on r.party_id = p.id;
revoke all on public.party_balances from anon;
grant select on public.party_balances to authenticated;

-- ---------- bills with units ------------------------------------------
-- p = { party_id, bill_date, notes, items: [{ variant_id?, description, unit: 'pcs'|'kg', qty, rate }] }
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
  v_party public.parties%rowtype;
  v_line int := 0;
  v_sub numeric(12, 2) := 0;
  v_total numeric(12, 2);
  it jsonb;
  v_var public.product_variants%rowtype;
  v_desc text;
  v_unit text;
  v_qty numeric(12, 3);
  v_rate numeric(12, 2);
  v_take boolean;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select * into v_party from public.parties where id = (p->>'party_id')::uuid for update;
  if not found then
    raise exception 'Choose a customer' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 or jsonb_array_length(p->'items') > 100 then
    raise exception 'Add at least one item' using errcode = '22023';
  end if;

  update public.credit_counters set last_no = last_no + 1 where id = 'k' returning last_no into v_n;
  select (coalesce(max(bill_no::int), 0) + 1)::text into v_no from public.credit_bills where party_id = v_party.id;

  insert into public.credit_bills (bill_no, n, party_id, bill_date, subtotal, total, notes)
  values (v_no, v_n, v_party.id, coalesce(nullif(p->>'bill_date', '')::date, current_date), 0, 0,
          nullif(btrim(coalesce(p->>'notes', '')), ''))
  returning id into v_bill;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_line := v_line + 1;
    v_unit := coalesce(nullif(it->>'unit', ''), 'pcs');
    if v_unit not in ('pcs', 'kg') then
      raise exception 'Line %: unit must be pcs or kg', v_line using errcode = '22023';
    end if;
    v_qty := round((it->>'qty')::numeric, 3);
    v_rate := round((it->>'rate')::numeric, 2);
    if v_qty is null or v_qty <= 0 or v_rate is null or v_rate < 0 then
      raise exception 'Line %: enter quantity and rate', v_line using errcode = '22023';
    end if;
    if v_unit = 'pcs' and v_qty <> trunc(v_qty) then
      raise exception 'Line %: pieces must be a whole number', v_line using errcode = '22023';
    end if;
    v_desc := btrim(coalesce(it->>'description', ''));
    v_take := false;
    v_var := null;
    if nullif(it->>'variant_id', '') is not null then
      if v_unit <> 'pcs' then
        raise exception 'Line %: catalogue designs are sold in pieces', v_line using errcode = '22023';
      end if;
      select * into v_var from public.product_variants where id = (it->>'variant_id')::uuid;
      if not found then raise exception 'Line %: colour not found', v_line using errcode = 'P0002'; end if;
      if v_desc = '' then
        select pr.name || ' (' || pr.sku || ') – ' || v_var.name into v_desc from public.products pr where pr.id = v_var.product_id;
      end if;
      if v_var.stock_quantity is not null then
        perform public.admin_adjust_stock(v_var.id, 'remove', v_qty::int,
          left('Khata bill ' || v_no || ' – ' || v_party.name, 300), left('khata ' || v_party.name || ' #' || v_no, 80));
        v_take := true;
      end if;
    end if;
    if v_desc = '' then
      raise exception 'Line %: write the item', v_line using errcode = '22023';
    end if;
    insert into public.credit_bill_items (bill_id, line_no, product_id, variant_id, description, unit, qty, rate, amount, stock_taken)
    values (v_bill, v_line, v_var.product_id, v_var.id, left(v_desc, 200), v_unit, v_qty, v_rate, round(v_qty * v_rate, 2), v_take);
    v_sub := v_sub + round(v_qty * v_rate, 2);
  end loop;

  v_total := round(v_sub, 0);
  update public.credit_bills set subtotal = v_sub, round_off = v_total - v_sub, total = v_total where id = v_bill;
  return v_bill;
end;
$$;

-- A bill with (non-cancelled) returns cannot be cancelled: cancel its returns first.
create or replace function public.admin_cancel_credit_bill(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref text;
  it record;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if exists (select 1 from public.credit_return_items ri join public.credit_returns r on r.id = ri.return_id
              join public.credit_bill_items bi on bi.id = ri.bill_item_id
             where bi.bill_id = p_id and r.status = 'received') then
    raise exception 'This bill has goods returns. Cancel those returns first.' using errcode = '23514';
  end if;
  update public.credit_bills b set status = 'cancelled', cancelled_at = now()
   where b.id = p_id and b.status = 'issued'
  returning 'Khata bill ' || b.bill_no || ' – ' || (select name from public.parties where id = b.party_id) into v_ref;
  if v_ref is null then return; end if;
  for it in select variant_id, qty from public.credit_bill_items where bill_id = p_id and stock_taken and variant_id is not null loop
    perform public.admin_adjust_stock(it.variant_id, 'add', it.qty::int, left(v_ref || ' cancelled', 300), left(v_ref, 80));
  end loop;
end;
$$;

-- ---------- goods return ---------------------------------------------
-- p = { party_id, return_date, notes, items: [{ bill_item_id, qty }] }  (rate = the bill's rate)
create or replace function public.admin_create_credit_return(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_party public.parties%rowtype;
  v_ret uuid;
  v_no text;
  v_line int := 0;
  v_sum numeric(12, 2) := 0;
  it jsonb;
  bi record;
  v_qty numeric(12, 3);
  v_left numeric(12, 3);
  v_back boolean;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select * into v_party from public.parties where id = (p->>'party_id')::uuid for update;
  if not found then
    raise exception 'Choose a customer' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 or jsonb_array_length(p->'items') > 200 then
    raise exception 'Enter the quantity that came back' using errcode = '22023';
  end if;
  select (coalesce(max(return_no::int), 0) + 1)::text into v_no from public.credit_returns where party_id = v_party.id;
  insert into public.credit_returns (return_no, party_id, return_date, total, notes)
  values (v_no, v_party.id, coalesce(nullif(p->>'return_date', '')::date, current_date), 0, nullif(btrim(coalesce(p->>'notes', '')), ''))
  returning id into v_ret;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_line := v_line + 1;
    select i.*, b.party_id, b.status as bill_status, b.bill_no
      into bi
      from public.credit_bill_items i join public.credit_bills b on b.id = i.bill_id
     where i.id = (it->>'bill_item_id')::uuid
       for update of i;
    if not found or bi.party_id <> v_party.id or bi.bill_status <> 'issued' then
      raise exception 'Line %: item not found on this customer''s bills', v_line using errcode = 'P0002';
    end if;
    v_qty := round((it->>'qty')::numeric, 3);
    if v_qty is null or v_qty <= 0 then
      raise exception 'Line %: enter the quantity that came back', v_line using errcode = '22023';
    end if;
    if bi.unit = 'pcs' and v_qty <> trunc(v_qty) then
      raise exception 'Line %: pieces must be a whole number', v_line using errcode = '22023';
    end if;
    v_left := public.credit_item_outstanding(bi.id);
    if v_qty > v_left then
      raise exception 'Line %: only % % of "%" is still with the customer', v_line, trim(to_char(v_left, 'FM999999990.###')), bi.unit, bi.description
        using errcode = '23514';
    end if;
    v_back := false;
    if bi.stock_taken and bi.variant_id is not null then
      perform public.admin_adjust_stock(bi.variant_id, 'add', v_qty::int,
        left('Khata return ' || v_no || ' – ' || v_party.name, 300), left('khata return ' || v_party.name || ' #' || v_no, 80));
      v_back := true;
    end if;
    insert into public.credit_return_items (return_id, line_no, bill_item_id, variant_id, description, unit, qty, rate, amount, stock_returned)
    values (v_ret, v_line, bi.id, bi.variant_id, bi.description, bi.unit, v_qty, bi.rate, round(v_qty * bi.rate, 2), v_back);
    v_sum := v_sum + round(v_qty * bi.rate, 2);
  end loop;

  update public.credit_returns set total = round(v_sum, 0) where id = v_ret;
  return v_ret;
end;
$$;

create or replace function public.admin_cancel_credit_return(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref text;
  it record;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  update public.credit_returns r set status = 'cancelled', cancelled_at = now()
   where r.id = p_id and r.status = 'received'
  returning 'Khata return ' || r.return_no || ' – ' || (select name from public.parties where id = r.party_id) into v_ref;
  if v_ref is null then return; end if;
  for it in select variant_id, qty from public.credit_return_items where return_id = p_id and stock_returned and variant_id is not null loop
    perform public.admin_adjust_stock(it.variant_id, 'remove', it.qty::int, left(v_ref || ' cancelled', 300), left(v_ref, 80));
  end loop;
end;
$$;

revoke all on function public.admin_create_credit_bill(jsonb) from public, anon;
revoke all on function public.admin_cancel_credit_bill(uuid) from public, anon;
revoke all on function public.admin_create_credit_return(jsonb) from public, anon;
revoke all on function public.admin_cancel_credit_return(uuid) from public, anon;
revoke all on function public.credit_item_outstanding(uuid) from public, anon;
grant execute on function public.admin_create_credit_bill(jsonb) to authenticated;
grant execute on function public.admin_cancel_credit_bill(uuid) to authenticated;
grant execute on function public.admin_create_credit_return(jsonb) to authenticated;
grant execute on function public.admin_cancel_credit_return(uuid) to authenticated;
grant execute on function public.credit_item_outstanding(uuid) to authenticated;
