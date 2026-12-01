-- =====================================================================
-- GST (2 Dec 2026):
--  * gstin    : the business GST number, shown in the footer and Contact page.
--  * gst_rate : percent added on top of the admin's price when customers see it
--               (prices in product_prices are stored BEFORE GST).
-- Both are set by the admin in Admin > Settings.
-- Rollback: alter table public.site_settings drop column if exists gstin, drop column if exists gst_rate;
-- =====================================================================
alter table public.site_settings add column if not exists gstin text;
alter table public.site_settings add column if not exists gst_rate numeric(5, 2) not null default 3;

do $$ begin
  alter table public.site_settings add constraint site_settings_gstin_check
    check (gstin is null or gstin ~ '^[0-9A-Z]{15}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.site_settings add constraint site_settings_gst_rate_check
    check (gst_rate between 0 and 28);
exception when duplicate_object then null; end $$;
