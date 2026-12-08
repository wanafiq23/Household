-- Apply after 202612020001_shopping_item_notes.sql.
-- Compatible with the previous app version: existing RPC signatures are kept.
begin;
alter table public.grocery_list_items
 add column in_basket boolean not null default false,
 add column category text not null default 'other'
  check(category in ('produce','meat','dairy','bakery','pantry','frozen','drinks','household','other'));
-- The unit of shopping_quantity_applied. Null means the list item's own unit.
alter table public.grocery_purchases add column shopping_unit text;

-- Keep unit rules in step with src/lib/units.ts.
create function private.normal_unit(p_unit text) returns text
language sql immutable set search_path='' as $$
 select case
  when u in ('kg','kgs','kilo','kilos','kilogram','kilograms') then 'kg'
  when u in ('g','gm','gram','grams') then 'g'
  when u in ('l','litre','litres','liter','liters') then 'litre'
  when u in ('ml','millilitre','millilitres','milliliter','milliliters') then 'ml'
  when u in ('pc','pcs','piece','pieces') then 'piece'
  when length(u)>2 and right(u,1)='s' then left(u,-1)
  else u end
 from (select lower(trim(p_unit)) u) value;
$$;
-- Returns null when two units cannot be compared, such as pack and kg.
create function private.convert_quantity(p_quantity numeric,p_from text,p_to text) returns numeric
language sql immutable set search_path='' as $$
 select case
  when f=t then p_quantity
  when (f='g' and t='kg') or (f='ml' and t='litre') then round(p_quantity/1000,3)
  when (f='kg' and t='g') or (f='litre' and t='ml') then p_quantity*1000
  else null end
 from (select private.normal_unit(p_from) f,private.normal_unit(p_to) t) units;
$$;
revoke all on function private.normal_unit(text) from public,anon,authenticated;
revoke all on function private.convert_quantity(numeric,text,text) from public,anon,authenticated;

create or replace function public.save_grocery_purchase(p_household uuid,p_id uuid,p_version integer,p_name text,p_quantity numeric,p_unit text,p_price numeric,p_date date,p_shopping uuid,p_request uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid; previous public.grocery_purchases; source public.grocery_list_items; applied numeric:=0; remaining numeric; bought numeric;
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
  if p_id is null and source.deleted_at is not null then raise exception 'Shopping item unavailable'; end if;
  if p_id is null and source.status<>'active' then raise exception 'This shopping item is already purchased'; end if;
  remaining:=source.quantity;
  if p_id is not null then
   remaining:=remaining+coalesce(private.convert_quantity(previous.shopping_quantity_applied,coalesce(previous.shopping_unit,source.unit),source.unit),0);
  end if;
  -- Units that cannot be compared complete the item; the form explains this.
  bought:=private.convert_quantity(p_quantity,p_unit,source.unit);
  applied:=least(remaining,coalesce(bought,remaining));
  if p_id is null or remaining-applied<>source.quantity then
   update public.grocery_list_items set quantity=remaining-applied,status=case when remaining-applied>0 then 'active' else 'purchased' end,in_basket=false,version=version+1 where id=source.id;
  end if;
 end if;
 if p_id is null then
  insert into public.grocery_purchases(household_id,name,quantity,unit,unit_price_sen,purchase_date,shopping_item_id,shopping_quantity_applied,shopping_unit,request_id)
  values(p_household,trim(p_name),p_quantity,trim(p_unit),p_price,p_date,p_shopping,applied,source.unit,p_request) returning id into result;
 else
  update public.grocery_purchases set name=trim(p_name),quantity=p_quantity,unit=trim(p_unit),unit_price_sen=p_price,purchase_date=p_date,shopping_quantity_applied=applied,shopping_unit=source.unit,version=version+1 where id=p_id returning id into result;
 end if;
 return result;
end $$;

-- Linked quantities also follow removed items, so undoing either deletion is exact.
create or replace function public.delete_grocery_purchase(p_household uuid,p_id uuid,p_version integer) returns void
language plpgsql security definer set search_path='' as $$
declare receipt public.grocery_purchases; source public.grocery_list_items; restored numeric;
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 select * into receipt from public.grocery_purchases where id=p_id and household_id=p_household for update;
 if not found or receipt.deleted_at is not null or receipt.version is distinct from p_version then raise exception 'This purchase changed. Refresh and try again.' using errcode='40001'; end if;
 if receipt.shopping_item_id is not null then
  select * into source from public.grocery_list_items where id=receipt.shopping_item_id and household_id=p_household for update;
  restored:=coalesce(private.convert_quantity(receipt.shopping_quantity_applied,coalesce(receipt.shopping_unit,source.unit),source.unit),0);
  if restored>0 then
   update public.grocery_list_items set quantity=quantity+restored,status='active',in_basket=false,version=version+1 where id=source.id;
  end if;
 end if;
 update public.grocery_purchases set deleted_at=now(),version=version+1 where id=p_id;
end $$;
create function public.restore_grocery_purchase(p_household uuid,p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare receipt public.grocery_purchases; source public.grocery_list_items; applied numeric:=0;
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 select * into receipt from public.grocery_purchases where id=p_id and household_id=p_household for update;
 if not found then raise exception 'This purchase is no longer available.'; end if;
 if receipt.deleted_at is null then return; end if;
 if receipt.shopping_item_id is not null then
  select * into source from public.grocery_list_items where id=receipt.shopping_item_id and household_id=p_household for update;
  applied:=least(source.quantity,coalesce(private.convert_quantity(receipt.shopping_quantity_applied,coalesce(receipt.shopping_unit,source.unit),source.unit),0));
  if applied>0 then
   update public.grocery_list_items set quantity=quantity-applied,status=case when quantity-applied>0 then 'active' else 'purchased' end,in_basket=false,version=version+1 where id=source.id;
  end if;
 end if;
 update public.grocery_purchases set deleted_at=null,shopping_quantity_applied=applied,shopping_unit=source.unit,version=version+1 where id=p_id;
end $$;
create function public.restore_grocery_item(p_household uuid,p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 if not exists(select 1 from public.grocery_list_items where id=p_id and household_id=p_household) then raise exception 'This item is no longer available.'; end if;
 update public.grocery_list_items set deleted_at=null,version=version+1 where id=p_id and household_id=p_household and deleted_at is not null;
end $$;

-- A null category keeps the saved one, so older open tabs cannot reset it.
create function public.save_grocery_item_with_category(
 p_household uuid,p_id uuid,p_version integer,p_name text,p_quantity numeric,
 p_unit text,p_status text,p_request uuid,p_note text,p_category text
) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 if p_quantity <> round(p_quantity,3) then raise exception 'Use at most three decimal places'; end if;
 if p_id is null then
  insert into public.grocery_list_items(household_id,name,quantity,unit,status,request_id,note,category)
  values(p_household,trim(p_name),p_quantity,trim(p_unit),p_status,p_request,trim(coalesce(p_note,'')),coalesce(p_category,'other'))
  on conflict(household_id,request_id) do nothing returning id into result;
  if result is null then select id into result from public.grocery_list_items where household_id=p_household and request_id=p_request; end if;
 else
  update public.grocery_list_items set name=trim(p_name),quantity=p_quantity,unit=trim(p_unit),status=p_status,
   note=trim(coalesce(p_note,'')),category=coalesce(p_category,category),version=version+1
  where id=p_id and household_id=p_household and version=p_version and deleted_at is null returning id into result;
  if result is null then raise exception 'This item changed. Refresh and try again.' using errcode='40001'; end if;
 end if;
 return result;
end $$;
-- Ticking sets an explicit state and does not conflict with someone's open edit.
create function public.set_grocery_basket(p_household uuid,p_id uuid,p_in_basket boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 update public.grocery_list_items set in_basket=p_in_basket
 where id=p_id and household_id=p_household and status='active' and deleted_at is null;
 if not found then raise exception 'This item is no longer on the list.'; end if;
end $$;

create function public.remove_grocery_member(p_household uuid,p_user uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.household_members where household_id=p_household and user_id=auth.uid() and role='owner') then raise exception 'Only the household owner can remove members' using errcode='42501'; end if;
 delete from public.household_members where household_id=p_household and user_id=p_user and role='member';
 if not found then raise exception 'This member is no longer in your household.'; end if;
 -- A removed member must not be able to rejoin with a code they already have.
 update public.household_invitations set code=replace(gen_random_uuid()::text,'-',''),expires_at=now()+interval '7 days' where household_id=p_household;
end $$;
create function public.leave_grocery_household(p_household uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 delete from public.household_members where household_id=p_household and user_id=auth.uid() and role='member';
 if not found then raise exception 'The household owner cannot leave.'; end if;
end $$;
do $$ declare fn record; begin
 for fn in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('restore_grocery_purchase','restore_grocery_item','save_grocery_item_with_category','set_grocery_basket','remove_grocery_member','leave_grocery_household') loop
  execute format('revoke all on function %s from public, anon',fn.signature);
  execute format('grant execute on function %s to authenticated',fn.signature);
 end loop;
end $$;
-- Make the API see the new functions immediately.
notify pgrst, 'reload schema';
commit;
