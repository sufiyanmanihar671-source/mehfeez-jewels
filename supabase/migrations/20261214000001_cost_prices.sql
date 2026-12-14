-- Cost price (what the design costs Mehfeez to make/buy), one per colour.
-- ADMIN ONLY: kept apart from product_prices, which approved customers can read.
create table if not exists public.product_costs (
  variant_id uuid primary key references public.product_variants (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  cost_price numeric(12, 2) not null check (cost_price >= 0),
  updated_at timestamptz not null default now()
);
create index if not exists product_costs_product_idx on public.product_costs (product_id);

-- The colour must belong to the design.
create or replace function public.product_costs_check() returns trigger
language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from public.product_variants v where v.id = new.variant_id and v.product_id = new.product_id) then
    raise exception 'Colour does not belong to this design';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists product_costs_check on public.product_costs;
create trigger product_costs_check before insert or update on public.product_costs
  for each row execute function public.product_costs_check();

alter table public.product_costs enable row level security;
revoke all on public.product_costs from anon;
drop policy if exists product_costs_admin on public.product_costs;
create policy product_costs_admin on public.product_costs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
