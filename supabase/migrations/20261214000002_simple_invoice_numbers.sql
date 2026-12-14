-- =====================================================================
-- Simple invoice numbers (14 Dec 2026): the owner wants plain numbers that never reset.
--  * New invoices are numbered 1, 2, 3 ... in one gap-free series (no "MJ/26-27/" prefix,
--    no restart on 1 April). The only earlier bill was a test and was deleted, so live numbering starts at 1.
--  * The series continues after the invoices that already exist (invoices are never deleted,
--    so their count is the last number used).
--  * Only admin_create_invoice changes; everything else (totals, GST split, RLS) is unchanged.
-- Rollback: re-run admin_create_invoice from 20261204000001_gst_invoices.sql.
-- =====================================================================

insert into public.invoice_counters (fy, last_no)
select 'all', (select count(*) from public.invoices)
on conflict (fy) do nothing;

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

  -- one running number that never resets: 1, 2, 3 ... (row lock = no duplicates, rolled back with the invoice)
  update public.invoice_counters set last_no = last_no + 1 where fy = 'all' returning last_no into v_n;
  if v_n is null then
    raise exception 'Invoice counter missing';
  end if;
  v_no := v_n::text;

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
