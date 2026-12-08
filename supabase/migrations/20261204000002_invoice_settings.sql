-- =====================================================================
-- Bill details (4 Dec 2026): bank account, UPI, signature and terms printed on GST invoices.
-- Kept OUT of site_settings because that table is public; this one is admin-only.
-- Rollback: drop table public.invoice_settings;
-- =====================================================================
create table if not exists public.invoice_settings (
  id int primary key default 1 check (id = 1),
  bank_name text check (bank_name is null or char_length(bank_name) <= 120),
  bank_branch text check (bank_branch is null or char_length(bank_branch) <= 120),
  bank_account_no text check (bank_account_no is null or bank_account_no ~ '^[0-9]{6,20}$'),
  bank_ifsc text check (bank_ifsc is null or bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  bank_account_holder text check (bank_account_holder is null or char_length(bank_account_holder) <= 120),
  upi_id text check (upi_id is null or upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z]{2,32}$'),
  signature_url text check (signature_url is null or signature_url ~ '^https://'),
  upi_qr_url text check (upi_qr_url is null or upi_qr_url ~ '^https://'),
  terms text check (terms is null or char_length(terms) <= 600),
  updated_at timestamptz not null default now()
);
insert into public.invoice_settings (id, terms) values (1, 'Thank you for doing business with us.') on conflict (id) do nothing;

drop trigger if exists invoice_settings_touch on public.invoice_settings;
create trigger invoice_settings_touch before update on public.invoice_settings
  for each row execute function public.touch_updated_at();

alter table public.invoice_settings enable row level security;
drop policy if exists invoice_settings_admin_read on public.invoice_settings;
create policy invoice_settings_admin_read on public.invoice_settings for select to authenticated using (public.is_admin());
drop policy if exists invoice_settings_admin_write on public.invoice_settings;
create policy invoice_settings_admin_write on public.invoice_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
