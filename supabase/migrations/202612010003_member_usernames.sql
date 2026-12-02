-- Apply after 202612010002_simple_household.sql.
-- Existing records keep an unknown author unless the legacy archive proves it.
begin;
create table public.member_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 username text not null check(username=lower(username) and username ~ '^[a-z0-9_]{3,24}$'),
 updated_at timestamptz not null default now()
);
create unique index member_profiles_username on public.member_profiles(username);
alter table public.member_profiles enable row level security;
revoke all on public.member_profiles from public,anon,authenticated;
grant select,insert,update on public.member_profiles to authenticated;
create policy household_profiles_read on public.member_profiles for select to authenticated using(
 user_id=auth.uid() or exists(
  select 1 from public.household_members target join public.household_members own on own.household_id=target.household_id
  where target.user_id=member_profiles.user_id and own.user_id=auth.uid()
 )
);
create policy own_profile_insert on public.member_profiles for insert to authenticated with check(user_id=auth.uid());
create policy own_profile_update on public.member_profiles for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());

-- Add nullable columns first so the migration never attributes old records to
-- the administrator executing it. Existing RPC INSERTs use the default below.
alter table public.grocery_list_items add column created_by uuid references auth.users(id) on delete set null;
alter table public.grocery_purchases add column created_by uuid references auth.users(id) on delete set null;
alter table public.grocery_list_items alter column created_by set default auth.uid();
alter table public.grocery_purchases alter column created_by set default auth.uid();
create index grocery_list_author on public.grocery_list_items(created_by);
create index grocery_purchase_author on public.grocery_purchases(created_by);
-- The RPCs do not accept an author parameter and never change created_by on edits.
-- Direct INSERT/UPDATE on grocery tables remains denied to authenticated clients.
do $$ begin
 if to_regclass('public.shopping_items') is not null then
  update public.grocery_list_items g set created_by=s.created_by from public.shopping_items s
  where g.id=s.id and g.household_id=s.household_id and g.created_by is null;
 end if;
 if to_regclass('public.purchase_items') is not null then
  update public.grocery_purchases g set created_by=r.created_by
  from public.purchase_items line join public.purchases r on r.id=line.purchase_id
  where g.id=line.id and g.household_id=r.household_id and g.created_by is null;
 end if;
end $$;
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(
  select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='member_profiles'
 ) then alter publication supabase_realtime add table public.member_profiles; end if;
end $$;
commit;
