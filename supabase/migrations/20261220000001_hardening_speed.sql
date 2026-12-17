-- Security + speed tidy-up (Supabase advisor findings). No data changes.

-- 1. Trigger helpers: fixed search_path so they can never pick up look-alike objects.
alter function public.touch_updated_at() set search_path = public;
alter function public.check_image_variant() set search_path = public;

-- 2. Trigger functions are not meant to be called through the API.
revoke execute on function public.guard_profile_update() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- 3. RLS: evaluate auth.uid() / is_admin() once per query instead of once per row (same rules).
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists enquiries_select on public.enquiries;
create policy enquiries_select on public.enquiries for select to authenticated
  using ((select public.is_admin()) or user_id = (select auth.uid()));

-- 4. Indexes for foreign keys used in lookups.
create index if not exists credit_bill_items_product_idx on public.credit_bill_items (product_id);
create index if not exists credit_bill_items_variant_idx on public.credit_bill_items (variant_id);
create index if not exists credit_return_items_variant_idx on public.credit_return_items (variant_id);
create index if not exists enquiries_product_idx on public.enquiries (product_id);
create index if not exists enquiries_user_idx on public.enquiries (user_id);
create index if not exists product_prices_variant_idx on public.product_prices (variant_id);
