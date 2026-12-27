-- Sales report: profit is counted only for piece items whose name contains one of these words
-- (comma separated, case does not matter). Every other item counts in sales only. Admin-only.
alter table public.invoice_settings add column if not exists profit_words text not null default 'necklace';
alter table public.invoice_settings drop constraint if exists invoice_settings_profit_words_check;
alter table public.invoice_settings add constraint invoice_settings_profit_words_check check (length(profit_words) <= 300);
