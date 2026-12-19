-- Move any remaining City, ST values out of location, then drop that column.
-- Profiles keep city, state, zipcode, and full address.
-- Safe to re-run.

alter table public.teammembers
  add column if not exists city text not null default '',
  add column if not exists state text not null default '',
  add column if not exists zipcode text not null default '',
  add column if not exists address text not null default '';

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'teammembers'
      and column_name = 'location'
  ) then
    update public.teammembers
    set
      city = case
        when coalesce(city, '') = '' then btrim(split_part(location, ',', 1))
        else city
      end,
      state = case
        when coalesce(state, '') = '' and position(',' in location) > 0
          then btrim(split_part(location, ',', 2))
        else state
      end
    where coalesce(location, '') <> '';
  end if;
end $$;

alter table public.teammembers
  drop column if exists location;
