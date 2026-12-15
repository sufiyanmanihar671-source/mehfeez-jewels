-- =====================================================================
-- Khata bill numbers per customer (18 Dec 2026): the owner wants plain numbers that start
-- at 1 for EVERY customer (Raju: 1, 2, 3 …; Sana: 1, 2, 3 …), no "K-".
--  * credit_bills.bill_no is now unique per customer (party_id, bill_no), not shop-wide
--  * Numbers are gap-free per customer: the customer row is locked while numbering
--  * credit_bills.n stays as an internal shop-wide counter (unique, never shown)
--  * Existing bills are renumbered per customer in the order they were made
-- Rollback: restore admin_create_credit_bill from 20261218000001 and the unique(bill_no) constraint.
-- =====================================================================

alter table public.credit_bills drop constraint if exists credit_bills_bill_no_key;

update public.credit_bills b
   set bill_no = r.k::text
  from (select id, row_number() over (partition by party_id order by n) k from public.credit_bills) r
 where r.id = b.id;

alter table public.credit_bills drop constraint if exists credit_bills_party_bill_no_key;
alter table public.credit_bills add constraint credit_bills_party_bill_no_key unique (party_id, bill_no);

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
  v_qty int;
  v_rate numeric(12, 2);
  v_take boolean;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  -- Lock the customer so two bills for the same customer cannot get the same number.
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
      if v_var.stock_quantity is not null then
        perform public.admin_adjust_stock(v_var.id, 'remove', v_qty,
          left('Khata bill ' || v_no || ' – ' || v_party.name, 300), left('khata ' || v_party.name || ' #' || v_no, 80));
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
  update public.credit_bills b set status = 'cancelled', cancelled_at = now()
   where b.id = p_id and b.status = 'issued'
  returning 'Khata bill ' || b.bill_no || ' – ' || (select name from public.parties where id = b.party_id) into v_ref;
  if v_ref is null then return; end if;
  for it in select variant_id, qty from public.credit_bill_items where bill_id = p_id and stock_taken and variant_id is not null loop
    perform public.admin_adjust_stock(it.variant_id, 'add', it.qty, left(v_ref || ' cancelled', 300), left(v_ref, 80));
  end loop;
end;
$$;

revoke all on function public.admin_create_credit_bill(jsonb) from public, anon;
revoke all on function public.admin_cancel_credit_bill(uuid) from public, anon;
grant execute on function public.admin_create_credit_bill(jsonb) to authenticated;
grant execute on function public.admin_cancel_credit_bill(uuid) to authenticated;
