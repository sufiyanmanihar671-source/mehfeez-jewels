-- =====================================================================
-- Subcategories (17 Dec 2026): the owner wants just "category" and "subcategory"
-- (instead of Categories / Styles).
--  * categories.parent_id: empty = main category, set = subcategory of that main category
--  * Only one level: a subcategory's parent must be a main category, and a category that
--    has subcategories cannot itself become a subcategory
--  * Deleting a main category keeps its subcategories (they become main categories)
--  * Existing categories stay main categories; category_group (Categories / Styles) is no
--    longer used by the website or admin, but the column is kept
-- Rollback: alter table public.categories drop column parent_id; drop function public.categories_parent_check.
-- =====================================================================

alter table public.categories
  add column if not exists parent_id uuid references public.categories (id) on delete set null;
create index if not exists categories_parent_idx on public.categories (parent_id);

create or replace function public.categories_parent_check()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.parent_id is null then
    return new;
  end if;
  if new.parent_id = new.id then
    raise exception 'A category cannot be inside itself';
  end if;
  if exists (select 1 from public.categories p where p.id = new.parent_id and p.parent_id is not null) then
    raise exception 'Choose a main category: a subcategory cannot have its own subcategories';
  end if;
  if tg_op = 'UPDATE' and exists (select 1 from public.categories c where c.parent_id = new.id) then
    raise exception 'This category has subcategories, so it must stay a main category';
  end if;
  return new;
end;
$$;

drop trigger if exists categories_parent_check on public.categories;
create trigger categories_parent_check
  before insert or update of parent_id on public.categories
  for each row execute function public.categories_parent_check();
