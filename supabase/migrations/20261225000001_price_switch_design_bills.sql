-- 1. Price switch: Admin > Settings "Show prices on website". Off = no customer sees prices
--    (enforced here in RLS too, not only in the website). Admins always see them.
alter table public.site_settings add column if not exists show_prices boolean not null default true;

drop policy if exists product_prices_select on public.product_prices;
create policy product_prices_select on public.product_prices for select to authenticated
  using (
    (select public.is_admin())
    or (
      (select public.is_approved_customer())
      and coalesce((select s.show_prices from public.site_settings s where s.id = 1), true)
      and exists (select 1 from public.products p where p.id = product_prices.product_id and p.is_published)
    )
  );

-- 2. Credit bills by design: a line may name a whole design (product_id, no colour).
--    It is linked to the design for the sales report; stock is not counted for it.
-- p = { party_id, bill_date, notes, items: [{ variant_id? | product_id?, description, unit, qty, rate, list_rate? }] }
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
  v_list numeric(12, 2);
  v_prod uuid;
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
    -- Discount: list_rate = price before the discount; rate = price after it (what is charged).
    v_list := round(nullif(it->>'list_rate', '')::numeric, 2);
    if v_list is not null and v_list < v_rate then
      raise exception 'Line %: discount cannot be more than the rate', v_line using errcode = '22023';
    end if;
    if v_list = v_rate then v_list := null; end if;
    v_desc := btrim(coalesce(it->>'description', ''));
    v_take := false;
    v_var := null;
    v_prod := null;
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
    -- A whole design (no colour): linked to the product for reports; stock is not counted.
    if v_var.id is null and nullif(it->>'product_id', '') is not null then
      select id into v_prod from public.products where id = (it->>'product_id')::uuid;
      if v_prod is null then raise exception 'Line %: design not found', v_line using errcode = 'P0002'; end if;
    end if;
    if v_desc = '' then
      raise exception 'Line %: write the item', v_line using errcode = '22023';
    end if;
    insert into public.credit_bill_items (bill_id, line_no, product_id, variant_id, description, unit, qty, rate, list_rate, amount, stock_taken)
    values (v_bill, v_line, coalesce(v_var.product_id, v_prod), v_var.id, left(v_desc, 200), v_unit, v_qty, v_rate, v_list, round(v_qty * v_rate, 2), v_take);
    v_sub := v_sub + round(v_qty * v_rate, 2);
  end loop;

  v_total := round(v_sub, 0);
  update public.credit_bills set subtotal = v_sub, round_off = v_total - v_sub, total = v_total where id = v_bill;
  return v_bill;
end;
$$;
