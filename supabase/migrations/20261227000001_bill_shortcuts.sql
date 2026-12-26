-- Bill shortcuts: typing a code in a credit-bill item box turns it into words
-- ("mk ns" → "Moissanite Kundan Necklace Set"). Edited in Admin > Udhaar khata > Shortcuts. Admin-only.
create table if not exists public.bill_shortcuts (
  code text primary key check (code ~ '^[a-z0-9]{1,10}$'),
  name text not null check (length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
alter table public.bill_shortcuts enable row level security;
drop policy if exists bill_shortcuts_admin on public.bill_shortcuts;
create policy bill_shortcuts_admin on public.bill_shortcuts for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.bill_shortcuts from anon;
grant select, insert, update, delete on public.bill_shortcuts to authenticated;

insert into public.bill_shortcuts (code, name) values
  ('mk', 'Moissanite Kundan'),
  ('ns', 'Necklace Set'),
  ('c', 'Copper'),
  ('ad', 'American Diamond'),
  ('si', 'South Indian'),
  ('b', 'Bangles'),
  ('e', 'Earrings'),
  ('r', 'Ring')
on conflict (code) do nothing;
