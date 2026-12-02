-- Apply after the simple household and member username migrations.
begin;
alter table public.grocery_list_items
 add column note text not null default '' check(length(note) <= 500);

-- Keep the original RPC for older app versions. Both paths retain RLS,
-- optimistic versions, retry safety and trusted author attribution.
create function public.save_grocery_item_with_note(
 p_household uuid,p_id uuid,p_version integer,p_name text,p_quantity numeric,
 p_unit text,p_status text,p_request uuid,p_note text
) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
 if p_quantity <> round(p_quantity,3) then raise exception 'Use at most three decimal places'; end if;
 if p_id is null then
  insert into public.grocery_list_items(household_id,name,quantity,unit,status,request_id,note)
  values(p_household,trim(p_name),p_quantity,trim(p_unit),p_status,p_request,trim(coalesce(p_note,'')))
  on conflict(household_id,request_id) do nothing returning id into result;
  if result is null then select id into result from public.grocery_list_items where household_id=p_household and request_id=p_request; end if;
 else
  update public.grocery_list_items set name=trim(p_name),quantity=p_quantity,
   unit=trim(p_unit),status=p_status,note=trim(coalesce(p_note,'')),version=version+1
  where id=p_id and household_id=p_household and version=p_version and deleted_at is null returning id into result;
  if result is null then raise exception 'This item changed. Refresh and try again.' using errcode='40001'; end if;
 end if;
 return result;
end $$;
revoke all on function public.save_grocery_item_with_note(uuid,uuid,integer,text,numeric,text,text,uuid,text) from public,anon;
grant execute on function public.save_grocery_item_with_note(uuid,uuid,integer,text,numeric,text,text,uuid,text) to authenticated;
commit;
