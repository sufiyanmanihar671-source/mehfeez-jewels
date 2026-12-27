-- Edit a credit bill in place (wrong amount typed by mistake): same bill number, new lines and
-- totals; the customer's balance follows automatically (it is worked out from the bills).
-- Allowed only for an issued bill with no goods returns and no catalogue-colour (stock) lines.
create or replace function public.admin_edit_credit_bill(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill uuid;
  v_no text;
  v_party public.parties%rowtype;
  v_status text;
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
  v_nocost boolean;
  v_profit boolean;
  v_take boolean;
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select id, bill_no, status into v_bill, v_no, v_status from public.credit_bills where id = (p->>'bill_id')::uuid for update;
  if v_bill is null then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;
  if v_status <> 'issued' then
    raise exception 'A cancelled bill cannot be edited' using errcode = '22023';
  end if;
  if exists (select 1 from public.credit_return_items ri join public.credit_returns r on r.id = ri.return_id
              join public.credit_bill_items bi on bi.id = ri.bill_item_id
             where bi.bill_id = v_bill and r.status = 'received') then
    raise exception 'This bill has returned items. Cancel those returns first' using errcode = '22023';
  end if;
  if exists (select 1 from public.credit_bill_items where bill_id = v_bill and stock_taken) then
    raise exception 'This bill lowered catalogue stock — cancel it and make a new one' using errcode = '22023';
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 or jsonb_array_length(p->'items') > 100 then
    raise exception 'Add at least one item' using errcode = '22023';
  end if;
  select pa.* into v_party from public.parties pa join public.credit_bills b on b.party_id = pa.id where b.id = v_bill;

  delete from public.credit_bill_items where bill_id = v_bill;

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
    -- "Cost not known" (piece items only): sale is recorded, no profit counted in reports.
    v_nocost := coalesce((it->>'no_cost')::boolean, false) and v_unit = 'pcs';
    -- Profit tick (piece items): true = count profit, false = sales only, null = not chosen (old bills).
    v_profit := case when v_unit = 'kg' then false else (it->>'profit')::boolean end;
    if nullif(it->>'variant_id', '') is not null then
      raise exception 'Line %: colour lines cannot be edited — cancel the bill and make a new one', v_line using errcode = '22023';
    end if;
    if nullif(it->>'product_id', '') is not null then
      select id into v_prod from public.products where id = (it->>'product_id')::uuid;
      if v_prod is null then raise exception 'Line %: design not found', v_line using errcode = 'P0002'; end if;
    end if;
    if v_desc = '' then
      raise exception 'Line %: write the item', v_line using errcode = '22023';
    end if;
    insert into public.credit_bill_items (bill_id, line_no, product_id, variant_id, description, unit, qty, rate, list_rate, amount, stock_taken, no_cost, profit)
    values (v_bill, v_line, v_prod, null, left(v_desc, 200), v_unit, v_qty, v_rate, v_list, round(v_qty * v_rate, 2), v_take, v_nocost, v_profit);
    v_sub := v_sub + round(v_qty * v_rate, 2);
  end loop;

  v_total := round(v_sub, 0);
  update public.credit_bills
     set subtotal = v_sub, round_off = v_total - v_sub, total = v_total,
         bill_date = coalesce(nullif(p->>'bill_date', '')::date, bill_date),
         notes = nullif(btrim(coalesce(p->>'notes', '')), '')
   where id = v_bill;
  return v_bill;
end;
$$;

revoke all on function public.admin_edit_credit_bill(jsonb) from public, anon;
grant execute on function public.admin_edit_credit_bill(jsonb) to authenticated;
