-- Minimal grocery application. Works standalone or after the legacy migration.
-- Additive: legacy records are retained; obsolete APIs are disabled.
begin;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
create table if not exists public.households (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 120),
 currency text not null default 'MYR' check(currency='MYR'),
 timezone text not null default 'Asia/Kuala_Lumpur' check(timezone='Asia/Kuala_Lumpur'),
 created_at timestamptz not null default now()
);
create table if not exists public.household_members (
 household_id uuid not null references public.households(id),
 user_id uuid not null references auth.users(id),
 role text not null default 'member' check(role in ('owner','member')),
 created_at timestamptz not null default now(),
 primary key(household_id,user_id),unique(user_id)
);
create or replace function private.is_member(p_household uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.household_members where household_id=p_household and user_id=auth.uid());
$$;
revoke all on function private.is_member(uuid) from public,anon;
grant execute on function private.is_member(uuid) to authenticated;
create table if not exists public.monthly_budgets (
 id uuid primary key default gen_random_uuid(),household_id uuid not null references public.households(id),
 month_start date not null check(extract(day from month_start)=1),
 amount_sen integer not null check(amount_sen between 0 and 100000000),
 updated_by uuid not null default auth.uid() references auth.users(id),
 updated_at timestamptz not null default now(),unique(household_id,month_start)
);
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.monthly_budgets enable row level security;
revoke all on public.households,public.household_members,public.monthly_budgets from anon,authenticated;
grant select on public.households,public.household_members,public.monthly_budgets to authenticated;
grant insert,update on public.monthly_budgets to authenticated;
do $$ declare t text; begin
 foreach t in array array['households','household_members','monthly_budgets'] loop
  if not exists(select 1 from pg_policies where schemaname='public' and tablename=t and policyname='member_read') then
   execute format('create policy member_read on public.%I for select to authenticated using(private.is_member(%s))',t,case when t='households' then 'id' else 'household_id' end);
  end if;
 end loop;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='monthly_budgets' and policyname='member_insert') then
  create policy member_insert on public.monthly_budgets for insert to authenticated with check(private.is_member(household_id));
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='monthly_budgets' and policyname='member_update') then
  create policy member_update on public.monthly_budgets for update to authenticated using(private.is_member(household_id)) with check(private.is_member(household_id));
 end if;
end $$;
create table public.grocery_list_items (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.households(id),
 name text not null check(length(trim(name)) between 1 and 120),
 quantity numeric(12,3) not null check(quantity between 0 and 999999),
 unit text not null check(length(trim(unit)) between 1 and 20),
 status text not null default 'active' check(status in ('active','purchased')),
 version integer not null default 1,
 request_id uuid not null,
 deleted_at timestamptz,
 created_at timestamptz not null default now(),
 check(status <> 'active' or quantity > 0),
 unique(household_id,request_id), unique(household_id,id)
);
create index grocery_list_household on public.grocery_list_items(household_id);
create table public.grocery_purchases (
 id uuid primary key default gen_random_uuid(),
 household_id uuid not null references public.households(id),
 name text not null check(length(trim(name)) between 1 and 120),
 quantity numeric(12,3) not null check(quantity > 0 and quantity <= 999999),
 unit text not null check(length(trim(unit)) between 1 and 20),
 unit_price_sen numeric(20,6) not null check(unit_price_sen between 0 and 100000000000),
 total_sen bigint generated always as (round(quantity * unit_price_sen)::bigint) stored check(total_sen between 0 and 100000000),
 purchase_date date not null,
 shopping_item_id uuid,
 shopping_quantity_applied numeric(12,3) not null default 0,
 version integer not null default 1,
 request_id uuid not null,
 deleted_at timestamptz,
 created_at timestamptz not null default now(),
 unique(household_id,request_id),
 foreign key(household_id,shopping_item_id) references public.grocery_list_items(household_id,id)
);
create index grocery_purchases_household_date on public.grocery_purchases(household_id,purchase_date);
create table public.household_invitations (
 household_id uuid primary key references public.households(id),
 code text not null unique default replace(gen_random_uuid()::text,'-',''),
 expires_at timestamptz not null default now() + interval '7 days'
);
alter table public.grocery_list_items enable row level security;
alter table public.grocery_purchases enable row level security;
alter table public.household_invitations enable row level security;
revoke all on public.grocery_list_items,public.grocery_purchases,public.household_invitations from public,anon,authenticated;
grant select on public.grocery_list_items,public.grocery_purchases,public.household_invitations to authenticated;
create policy member_read on public.grocery_list_items for select to authenticated using(private.is_member(household_id));
create policy member_read on public.grocery_purchases for select to authenticated using(private.is_member(household_id));
create policy owner_read on public.household_invitations for select to authenticated using(exists(select 1 from public.household_members m where m.household_id=household_invitations.household_id and m.user_id=auth.uid() and m.role='owner'));

create function public.create_grocery_household(p_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
 if exists(select 1 from public.household_members where user_id=auth.uid()) then raise exception 'You already belong to a household'; end if;
 insert into public.households(name) values(trim(p_name)) returning id into result;
 insert into public.household_members(household_id,user_id,role) values(result,auth.uid(),'owner');
 insert into public.household_invitations(household_id) values(result);
 return result;
end $$;
create function public.join_grocery_household(p_code text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
 if exists(select 1 from public.household_members where user_id=auth.uid()) then raise exception 'You already belong to a household'; end if;
 select household_id into result from public.household_invitations where code=lower(trim(p_code)) and expires_at>now();
 if result is null then raise exception 'Invitation code is invalid or expired'; end if;
 insert into public.household_members(household_id,user_id,role) values(result,auth.uid(),'member');
 return result;
end $$;
create function public.update_grocery_household(p_household uuid,p_name text default null,p_rotate boolean default false) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.household_members where household_id=p_household and user_id=auth.uid() and role='owner') then raise exception 'Only the household owner can change these settings' using errcode='42501'; end if;
 if p_name is not null then update public.households set name=trim(p_name) where id=p_household; end if;
 if p_rotate then
  insert into public.household_invitations(household_id) values(p_household)
  on conflict(household_id) do update set code=replace(gen_random_uuid()::text,'-',''),expires_at=now()+interval '7 days';
 end if;
end $$;
create function public.save_grocery_item(p_household uuid,p_id uuid,p_version integer,p_name text,p_quantity numeric,p_unit text,p_status text,p_request uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 if p_quantity <> round(p_quantity,3) then raise exception 'Use at most three decimal places'; end if;
 if p_id is null then
  insert into public.grocery_list_items(household_id,name,quantity,unit,status,request_id)
  values(p_household,trim(p_name),p_quantity,trim(p_unit),p_status,p_request)
  on conflict(household_id,request_id) do nothing returning id into result;
  if result is null then select id into result from public.grocery_list_items where household_id=p_household and request_id=p_request; end if;
 else
  update public.grocery_list_items set name=trim(p_name),quantity=p_quantity,unit=trim(p_unit),status=p_status,version=version+1
  where id=p_id and household_id=p_household and version=p_version and deleted_at is null returning id into result;
  if result is null then raise exception 'This item changed. Refresh and try again.' using errcode='40001'; end if;
 end if;
 return result;
end $$;
create function public.delete_grocery_item(p_household uuid,p_id uuid,p_version integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 update public.grocery_list_items set deleted_at=now(),version=version+1 where id=p_id and household_id=p_household and version=p_version and deleted_at is null;
 if not found then raise exception 'This item changed. Refresh and try again.' using errcode='40001'; end if;
end $$;
create function public.save_grocery_purchase(p_household uuid,p_id uuid,p_version integer,p_name text,p_quantity numeric,p_unit text,p_price numeric,p_date date,p_shopping uuid,p_request uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid; previous public.grocery_purchases; source public.grocery_list_items; applied numeric:=0; remaining numeric;
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 if p_date is null or p_date>(now() at time zone 'Asia/Kuala_Lumpur')::date then raise exception 'Purchase date cannot be in the future'; end if;
 if p_quantity is null or p_quantity<=0 or p_quantity>999999 or p_quantity<>round(p_quantity,3) then raise exception 'Invalid quantity'; end if;
 if p_price is null or p_price<0 or p_price>100000000000 or p_price<>round(p_price,6) then raise exception 'Invalid unit price'; end if;
 if p_id is null then
  -- Serialize retries of a request before changing shopping quantities.
  perform pg_advisory_xact_lock(hashtextextended(p_household::text||p_request::text,0));
  select id into result from public.grocery_purchases where household_id=p_household and request_id=p_request;
  if result is not null then return result; end if;
 else
  select * into previous from public.grocery_purchases where id=p_id and household_id=p_household for update;
  if not found or previous.deleted_at is not null or previous.version is distinct from p_version then raise exception 'This purchase changed. Refresh and try again.' using errcode='40001'; end if;
  p_shopping:=previous.shopping_item_id;
 end if;
 if p_shopping is not null then
  select * into source from public.grocery_list_items where id=p_shopping and household_id=p_household for update;
  if not found then raise exception 'Shopping item unavailable' using errcode='23503'; end if;
  if source.deleted_at is null then
   if p_id is null and source.status<>'active' then raise exception 'This shopping item is already purchased'; end if;
   remaining:=source.quantity+coalesce(previous.shopping_quantity_applied,0);
   applied:=least(remaining,p_quantity);
   update public.grocery_list_items set quantity=remaining-applied,status=case when remaining-applied>0 then 'active' else 'purchased' end,version=version+1 where id=source.id;
  elsif p_id is null then raise exception 'Shopping item unavailable'; end if;
 end if;
 if p_id is null then
  insert into public.grocery_purchases(household_id,name,quantity,unit,unit_price_sen,purchase_date,shopping_item_id,shopping_quantity_applied,request_id)
  values(p_household,trim(p_name),p_quantity,trim(p_unit),p_price,p_date,p_shopping,applied,p_request) returning id into result;
 else
  update public.grocery_purchases set name=trim(p_name),quantity=p_quantity,unit=trim(p_unit),unit_price_sen=p_price,purchase_date=p_date,shopping_quantity_applied=applied,version=version+1 where id=p_id returning id into result;
 end if;
 return result;
end $$;
create function public.delete_grocery_purchase(p_household uuid,p_id uuid,p_version integer) returns void
language plpgsql security definer set search_path='' as $$
declare receipt public.grocery_purchases;
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 select * into receipt from public.grocery_purchases where id=p_id and household_id=p_household for update;
 if not found or receipt.deleted_at is not null or receipt.version is distinct from p_version then raise exception 'This purchase changed. Refresh and try again.' using errcode='40001'; end if;
 if receipt.shopping_quantity_applied>0 then
  update public.grocery_list_items set quantity=quantity+receipt.shopping_quantity_applied,status='active',version=version+1
  where id=receipt.shopping_item_id and household_id=p_household and deleted_at is null;
 end if;
 update public.grocery_purchases set deleted_at=now(),version=version+1 where id=p_id;
end $$;
-- Preserve historical lists and confirmed costs without retaining stock behavior.
do $$ begin
 if to_regclass('public.shopping_items') is not null then
  insert into public.grocery_list_items(id,household_id,name,quantity,unit,status,version,request_id,created_at)
  select s.id,s.household_id,p.name,s.quantity,p.unit,s.status,s.version,s.id,s.created_at from public.shopping_items s join public.products p on p.id=s.product_id;
 end if;
 if to_regclass('public.purchase_items') is not null then
  insert into public.grocery_purchases(id,household_id,name,quantity,unit,unit_price_sen,purchase_date,request_id)
  select l.id,l.household_id,p.name,l.quantity,p.unit,round(l.line_total_sen/l.quantity,6),r.purchase_date,l.id
  from public.purchase_items l join public.purchases r on r.id=l.purchase_id join public.products p on p.id=l.product_id where r.status='confirmed';
 end if;
end $$;
-- Legacy records remain available to the project administrator as an archive.
do $$ declare t text; fn record; begin
 foreach t in array array['categories','supermarkets','products','shopping_items','purchases','purchase_items','inventory_movements','inventory'] loop
  if to_regclass('public.'||t) is not null then execute format('revoke all on public.%I from anon,authenticated',t); end if;
 end loop;
 for fn in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('add_shopping','save_purchase','confirm_purchase','void_purchase','delete_draft','change_stock') loop
  execute format('revoke all on function %s from public,anon,authenticated',fn.signature);
 end loop;
end $$;
-- Only authenticated callers may invoke the new RPCs.
do $$ declare fn record; begin
 for fn in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('create_grocery_household','join_grocery_household','update_grocery_household','save_grocery_item','delete_grocery_item','save_grocery_purchase','delete_grocery_purchase') loop
  execute format('revoke all on function %s from public, anon',fn.signature);
  execute format('grant execute on function %s to authenticated',fn.signature);
 end loop;
end $$;
-- Soft deletions emit UPDATE events, which can be filtered by household under RLS.
do $$ declare t text; begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['grocery_list_items','grocery_purchases','monthly_budgets','households'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
    execute format('alter publication supabase_realtime add table public.%I',t);
   end if;
  end loop;
 end if;
end $$;
commit;
