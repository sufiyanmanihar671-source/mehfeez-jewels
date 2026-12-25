-- Default profit margin (%) for the sales report: a piece item with no cost price in Products
-- (hand-written on a bill) is counted as cost = price before discount × (100 − margin)%.
-- Admin-only (invoice_settings is admin-only via RLS). Kg items never count profit.
alter table public.invoice_settings add column if not exists profit_margin numeric(5, 2) not null default 40;
alter table public.invoice_settings drop constraint if exists invoice_settings_profit_margin_check;
alter table public.invoice_settings add constraint invoice_settings_profit_margin_check check (profit_margin >= 0 and profit_margin <= 95);
