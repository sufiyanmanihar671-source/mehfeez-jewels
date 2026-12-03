-- The website no longer adds GST to prices (GST is discussed with the customer),
-- so the gst_rate setting added on 2 Dec 2026 is removed. gstin stays.
alter table public.site_settings drop constraint if exists site_settings_gst_rate_check;
alter table public.site_settings drop column if exists gst_rate;
