-- Household: household isolation, immutable stock ledger, atomic purchases.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.households (
  id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name)) between 1 and 120),
  currency text not null default 'MYR' check (currency = 'MYR'),
  timezone text not null default 'Asia/Kuala_Lumpur' check (timezone = 'Asia/Kuala_Lumpur'),
  created_at timestamptz not null default now()
);
create table public.household_members (
  household_id uuid not null references public.households(id),
  user_id uuid not null references auth.users(id),
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(), primary key(household_id, user_id), unique(user_id)
);

create function private.is_member(p_household uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.household_members where household_id = p_household and user_id = auth.uid());
$$;
revoke all on function private.is_member(uuid) from public, anon;
grant execute on function private.is_member(uuid) to authenticated;

create table public.categories (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households,
  name text not null check (length(trim(name)) between 1 and 120), archived_at timestamptz,
  created_at timestamptz not null default now(), unique(household_id, id)
);
create unique index categories_name on public.categories(household_id, lower(trim(name))) where archived_at is null;
create table public.supermarkets (like public.categories including defaults including constraints including indexes);
alter table public.supermarkets add foreign key(household_id) references public.households;
create unique index supermarkets_name on public.supermarkets(household_id, lower(trim(name))) where archived_at is null;

create table public.products (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households,
  category_id uuid not null, name text not null check (length(trim(name)) between 1 and 120),
  unit text not null check (unit in ('piece', 'pack', 'kg', 'litre')),
  low_stock_threshold numeric(12,3) not null default 0 check (low_stock_threshold >= 0 and low_stock_threshold <= 999999),
  archived_at timestamptz, version integer not null default 1,
  created_at timestamptz not null default now(), unique(household_id,id),
  foreign key(household_id,category_id) references public.categories(household_id,id)
);
create index products_household on public.products(household_id);
create table public.shopping_items (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households,
  product_id uuid not null, quantity numeric(12,3) not null check(quantity between 0 and 999999),
  status text not null default 'active' check(status in ('active','purchased')),
  notes text not null default '' check(length(notes) <= 500), version integer not null default 1,
  created_by uuid not null default auth.uid() references auth.users,
  created_at timestamptz not null default now(),
  check(status <> 'active' or quantity > 0), unique(household_id,id,product_id),
  foreign key(household_id,product_id) references public.products(household_id,id)
);
create unique index one_active_shopping_product on public.shopping_items(household_id,product_id) where status = 'active';

create table public.purchases (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households,
  supermarket_id uuid not null, purchase_date date not null,
  status text not null default 'draft' check(status in ('draft','confirmed','voided')),
  notes text not null default '' check(length(notes) <= 500), request_id uuid not null,
  created_by uuid not null default auth.uid() references auth.users,
  confirmed_at timestamptz, voided_at timestamptz, version integer not null default 1,
  created_at timestamptz not null default now(), unique(household_id,id), unique(household_id,request_id),
  foreign key(household_id,supermarket_id) references public.supermarkets(household_id,id)
);
create index purchases_month on public.purchases(household_id,purchase_date desc);
create table public.purchase_items (
  id uuid primary key default gen_random_uuid(), household_id uuid not null,
  purchase_id uuid not null, product_id uuid not null,
  quantity numeric(12,3) not null check(quantity > 0 and quantity <= 999999),
  line_total_sen integer not null check(line_total_sen between 0 and 100000000),
  category_id_snapshot uuid not null, shopping_item_id uuid,
  foreign key(household_id,purchase_id) references public.purchases(household_id,id) on delete cascade,
  foreign key(household_id,product_id) references public.products(household_id,id),
  foreign key(household_id,category_id_snapshot) references public.categories(household_id,id),
  foreign key(household_id,shopping_item_id,product_id) references public.shopping_items(household_id,id,product_id)
);
create index purchase_items_purchase on public.purchase_items(purchase_id);
create index purchase_items_product on public.purchase_items(household_id,product_id);
create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households,
  product_id uuid not null, quantity_delta numeric(12,3) not null check(quantity_delta <> 0),
  type text not null check(type in ('purchase','void','consumption','adjustment')),
  purchase_item_id uuid references public.purchase_items(id), request_id uuid,
  reason text not null default '' check(length(reason) <= 500),
  created_by uuid not null default auth.uid() references auth.users,
  created_at timestamptz not null default now(),
  foreign key(household_id,product_id) references public.products(household_id,id),
  unique(household_id,request_id), unique(purchase_item_id,type)
);
create index movements_product on public.inventory_movements(household_id,product_id);
create table public.monthly_budgets (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households,
  month_start date not null check(extract(day from month_start) = 1),
  amount_sen integer not null check(amount_sen between 0 and 100000000),
  updated_by uuid not null default auth.uid() references auth.users,
  updated_at timestamptz not null default now(), unique(household_id,month_start)
);

-- Every exposed table denies anonymous access. Financial writes are RPC-only.
do $$ declare t text; begin
  foreach t in array array['households','household_members','categories','supermarkets','products','shopping_items','purchases','purchase_items','inventory_movements','monthly_budgets'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    if t = 'households' then
      execute 'create policy member_read on public.households for select to authenticated using(private.is_member(id))';
    else
      execute format('create policy member_read on public.%I for select to authenticated using(private.is_member(household_id))',t);
    end if;
  end loop;
  foreach t in array array['categories','supermarkets','products','monthly_budgets'] loop
    execute format('grant insert, update on public.%I to authenticated',t);
    execute format('create policy member_insert on public.%I for insert to authenticated with check(private.is_member(household_id))',t);
    execute format('create policy member_update on public.%I for update to authenticated using(private.is_member(household_id)) with check(private.is_member(household_id))',t);
  end loop;
end $$;
grant update(quantity,notes,version), delete on public.shopping_items to authenticated;
create policy member_update on public.shopping_items for update to authenticated using(private.is_member(household_id) and status='active') with check(private.is_member(household_id) and status='active');
create policy member_delete on public.shopping_items for delete to authenticated using(private.is_member(household_id) and status='active' and not exists(select 1 from public.purchase_items i where i.shopping_item_id=shopping_items.id));

create view public.inventory with (security_invoker = true) as
select p.household_id,p.id product_id,coalesce(sum(m.quantity_delta),0)::numeric quantity
from public.products p left join public.inventory_movements m on m.product_id=p.id and m.household_id=p.household_id
group by p.household_id,p.id;
revoke all on public.inventory from anon;
grant select on public.inventory to authenticated;

create function private.guard_product() returns trigger language plpgsql set search_path='' as $$
begin
  if new.household_id <> old.household_id then raise exception 'Household cannot be changed'; end if;
  if new.unit <> old.unit and (exists(select 1 from public.inventory_movements where product_id=old.id) or exists(select 1 from public.purchase_items where product_id=old.id) or exists(select 1 from public.shopping_items where product_id=old.id)) then
    raise exception 'Unit cannot be changed after this product has been used';
  end if;
  new.version := old.version+1; return new;
end $$;
create trigger guard_product before update on public.products for each row execute function private.guard_product();

create function public.add_shopping(p_household uuid,p_product uuid,p_quantity numeric,p_notes text default '') returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > 999999 or p_quantity <> round(p_quantity,3) then raise exception 'Invalid quantity'; end if;
  if not exists(select 1 from public.products where id=p_product and household_id=p_household and archived_at is null) then raise exception 'Product unavailable'; end if;
  insert into public.shopping_items(household_id,product_id,quantity,notes)
  values(p_household,p_product,p_quantity,coalesce(p_notes,''))
  on conflict(household_id,product_id) where status='active'
  do update set quantity=public.shopping_items.quantity+excluded.quantity,version=public.shopping_items.version+1
  returning id into result;
  return result;
end $$;

create function public.save_purchase(p_household uuid,p_id uuid,p_request uuid,p_version integer,p_supermarket uuid,p_date date,p_notes text,p_items jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid; existing public.purchases; item jsonb;
begin
  if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
  if p_request is null or p_date is null or p_date > (now() at time zone 'Asia/Kuala_Lumpur')::date then raise exception 'Invalid purchase date'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Enter 1 to 100 purchase lines'; end if;
  if p_id is null then
    insert into public.purchases(household_id,supermarket_id,purchase_date,notes,request_id)
    values(p_household,p_supermarket,p_date,coalesce(p_notes,''),p_request)
    on conflict(household_id,request_id) do nothing returning id into result;
    if result is null then select id into result from public.purchases where household_id=p_household and request_id=p_request; return result; end if;
  else
    select * into existing from public.purchases where id=p_id and household_id=p_household for update;
    if not found then raise exception 'Purchase not found' using errcode='P0002'; end if;
    if existing.status <> 'draft' or p_version is distinct from existing.version then raise exception 'Purchase changed. Refresh and try again.' using errcode='40001'; end if;
    update public.purchases set supermarket_id=p_supermarket,purchase_date=p_date,notes=coalesce(p_notes,''),version=version+1 where id=p_id;
    delete from public.purchase_items where purchase_id=p_id; result:=p_id;
  end if;
  if not exists(select 1 from public.supermarkets where id=p_supermarket and household_id=p_household and archived_at is null) then raise exception 'Supermarket unavailable'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if not exists(select 1 from public.products where id=(item->>'product_id')::uuid and household_id=p_household and archived_at is null) then raise exception 'Product unavailable'; end if;
    if (item->>'quantity')::numeric <> round((item->>'quantity')::numeric,3) then raise exception 'Use at most three decimal places'; end if;
    insert into public.purchase_items(household_id,purchase_id,product_id,quantity,line_total_sen,category_id_snapshot,shopping_item_id)
    select p_household,result,p.id,(item->>'quantity')::numeric,(item->>'line_total_sen')::integer,p.category_id,nullif(item->>'shopping_item_id','')::uuid
    from public.products p where p.id=(item->>'product_id')::uuid;
  end loop;
  return result;
end $$;

create function public.confirm_purchase(p_household uuid,p_id uuid,p_version integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare receipt public.purchases;
begin
  if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
  select * into receipt from public.purchases where id=p_id and household_id=p_household for update;
  if not found then raise exception 'Purchase not found' using errcode='P0002'; end if;
  if receipt.status='confirmed' then return p_id; end if;
  if receipt.status<>'draft' or receipt.version is distinct from p_version then raise exception 'Purchase changed. Refresh and try again.' using errcode='40001'; end if;
  if not exists(select 1 from public.purchase_items where purchase_id=p_id) then raise exception 'Purchase is empty'; end if;
  perform p.id from public.products p where p.id in(select product_id from public.purchase_items where purchase_id=p_id) order by p.id for update;
  perform s.id from public.shopping_items s where s.id in(select shopping_item_id from public.purchase_items where purchase_id=p_id) order by s.id for update;
  insert into public.inventory_movements(household_id,product_id,quantity_delta,type,purchase_item_id)
  select household_id,product_id,quantity,'purchase',id from public.purchase_items where purchase_id=p_id;
  update public.shopping_items s set quantity=greatest(0,s.quantity-x.bought),status=case when s.quantity<=x.bought then 'purchased' else 'active' end,version=s.version+1
  from(select shopping_item_id,sum(quantity) bought from public.purchase_items where purchase_id=p_id group by shopping_item_id) x
  where s.id=x.shopping_item_id and s.household_id=p_household and s.status='active';
  update public.purchases set status='confirmed',confirmed_at=now(),version=version+1 where id=p_id;
  return p_id;
end $$;

create function public.void_purchase(p_household uuid,p_id uuid,p_version integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare receipt public.purchases; line record; available numeric;
begin
  if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
  select * into receipt from public.purchases where id=p_id and household_id=p_household for update;
  if not found then raise exception 'Purchase not found' using errcode='P0002'; end if;
  if receipt.status='voided' then return p_id; end if;
  if receipt.status<>'confirmed' or receipt.version is distinct from p_version then raise exception 'Purchase changed. Refresh and try again.' using errcode='40001'; end if;
  perform p.id from public.products p where p.id in(select product_id from public.purchase_items where purchase_id=p_id) order by p.id for update;
  for line in select product_id,sum(quantity) quantity from public.purchase_items where purchase_id=p_id group by product_id loop
    select coalesce(sum(quantity_delta),0) into available from public.inventory_movements where product_id=line.product_id and household_id=p_household;
    if available < line.quantity then raise exception 'Cannot void: some purchased stock has already been used. Review stock before correcting this purchase.' using errcode='23514'; end if;
  end loop;
  insert into public.inventory_movements(household_id,product_id,quantity_delta,type,purchase_item_id,reason)
  select household_id,product_id,-quantity,'void',id,'Purchase voided' from public.purchase_items where purchase_id=p_id;
  update public.purchases set status='voided',voided_at=now(),version=version+1 where id=p_id;
  return p_id;
end $$;

create function public.delete_draft(p_household uuid,p_id uuid,p_version integer) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
  delete from public.purchases where id=p_id and household_id=p_household and status='draft' and version=p_version;
  if not found then raise exception 'Draft changed or not found' using errcode='40001'; end if;
end $$;

create function public.change_stock(p_household uuid,p_product uuid,p_delta numeric,p_kind text,p_reason text,p_request uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare available numeric; result uuid; prior public.inventory_movements;
begin
  if not private.is_member(p_household) then raise exception 'Access denied' using errcode='42501'; end if;
  if p_delta is null or p_delta=0 or abs(p_delta)>999999 or p_delta<>round(p_delta,3) or p_request is null or p_kind is null or p_kind not in ('consumption','adjustment') then raise exception 'Invalid stock change'; end if;
  if p_kind='consumption' and p_delta>=0 then raise exception 'Consumption must decrease stock'; end if;
  if p_kind='adjustment' and length(trim(coalesce(p_reason,'')))<3 then raise exception 'Explain the stock correction'; end if;
  perform id from public.products where id=p_product and household_id=p_household for update;
  if not found then raise exception 'Product not found' using errcode='P0002'; end if;
  select * into prior from public.inventory_movements where household_id=p_household and request_id=p_request;
  if found then
    if prior.product_id<>p_product or prior.quantity_delta<>p_delta or prior.type<>p_kind then raise exception 'Request identifier already used for another operation'; end if;
    return prior.id;
  end if;
  select coalesce(sum(quantity_delta),0) into available from public.inventory_movements where household_id=p_household and product_id=p_product;
  if available+p_delta<0 then raise exception 'Not enough stock available' using errcode='23514'; end if;
  insert into public.inventory_movements(household_id,product_id,quantity_delta,type,reason,request_id)
  values(p_household,p_product,p_delta,p_kind,coalesce(p_reason,''),p_request) returning id into result;
  return result;
end $$;

-- New functions are executable by PUBLIC by default: explicitly close that door.
revoke all on function public.add_shopping(uuid,uuid,numeric,text) from public,anon;
revoke all on function public.save_purchase(uuid,uuid,uuid,integer,uuid,date,text,jsonb) from public,anon;
revoke all on function public.confirm_purchase(uuid,uuid,integer) from public,anon;
revoke all on function public.void_purchase(uuid,uuid,integer) from public,anon;
revoke all on function public.delete_draft(uuid,uuid,integer) from public,anon;
revoke all on function public.change_stock(uuid,uuid,numeric,text,text,uuid) from public,anon;
grant execute on function public.add_shopping(uuid,uuid,numeric,text) to authenticated;
grant execute on function public.save_purchase(uuid,uuid,uuid,integer,uuid,date,text,jsonb) to authenticated;
grant execute on function public.confirm_purchase(uuid,uuid,integer) to authenticated;
grant execute on function public.void_purchase(uuid,uuid,integer) to authenticated;
grant execute on function public.delete_draft(uuid,uuid,integer) to authenticated;
grant execute on function public.change_stock(uuid,uuid,numeric,text,text,uuid) to authenticated;
