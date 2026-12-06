-- Agua Lite load and return operations v1.3
create table if not exists public.al_truck_loads (
 id uuid primary key default gen_random_uuid(),
 truck_id uuid not null references public.al_trucks(id) on delete restrict,
 loaded_at timestamptz not null default now(),
 loaded_by uuid references auth.users(id) on delete set null,
 status text not null default 'active' check(status in ('active','closed','reversed')),
 notes text,
 idempotency_key text unique
);
create table if not exists public.al_truck_load_items (
 id uuid primary key default gen_random_uuid(),
 load_id uuid not null references public.al_truck_loads(id) on delete restrict,
 product_id uuid not null references public.al_products(id) on delete restrict,
 quantity integer not null check(quantity > 0),
 unique(load_id,product_id)
);
create table if not exists public.al_truck_load_containers (
 id uuid primary key default gen_random_uuid(),
 load_id uuid not null references public.al_truck_loads(id) on delete restrict,
 container_type_id uuid not null references public.al_container_types(id) on delete restrict,
 quantity integer not null check(quantity > 0),
 unique(load_id,container_type_id)
);
create table if not exists public.al_truck_returns (
 id uuid primary key default gen_random_uuid(),
 truck_id uuid not null references public.al_trucks(id) on delete restrict,
 returned_at timestamptz not null default now(),
 received_by uuid references auth.users(id) on delete set null,
 notes text,
 idempotency_key text unique
);
create table if not exists public.al_truck_return_items (
 id uuid primary key default gen_random_uuid(),
 return_id uuid not null references public.al_truck_returns(id) on delete restrict,
 product_id uuid not null references public.al_products(id) on delete restrict,
 quantity integer not null check(quantity > 0)
);
create table if not exists public.al_truck_return_containers (
 id uuid primary key default gen_random_uuid(),
 return_id uuid not null references public.al_truck_returns(id) on delete restrict,
 container_type_id uuid not null references public.al_container_types(id) on delete restrict,
 container_state text not null check(container_state in ('full','empty','damaged')),
 quantity integer not null check(quantity > 0)
);

alter table public.al_truck_loads enable row level security;
alter table public.al_truck_load_items enable row level security;
alter table public.al_truck_load_containers enable row level security;
alter table public.al_truck_returns enable row level security;
alter table public.al_truck_return_items enable row level security;
alter table public.al_truck_return_containers enable row level security;

do $$
declare t text;
begin
 foreach t in array array['al_truck_loads','al_truck_load_items','al_truck_load_containers','al_truck_returns','al_truck_return_items','al_truck_return_containers'] loop
  execute format('create policy staff_select on public.%I for select to authenticated using (private.al_has_role(array[''admin'',''dispatch'',''finance'',''plant_supervisor'']))',t);
  execute format('create policy admin_insert on public.%I for insert to authenticated with check (private.al_has_role(array[''admin'']))',t);
  execute format('create policy admin_update on public.%I for update to authenticated using (private.al_has_role(array[''admin''])) with check (private.al_has_role(array[''admin'']))',t);
  execute format('create policy admin_delete on public.%I for delete to authenticated using (private.al_has_role(array[''admin'']))',t);
 end loop;
end $$;

create or replace function public.al_register_truck_load(
 p_truck_id uuid,
 p_products jsonb,
 p_full_containers jsonb default '[]'::jsonb,
 p_notes text default null,
 p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_plant uuid;
 v_truck_location uuid;
 v_load_id uuid;
 v_product record;
 v_container record;
 v_available integer;
 v_truck public.al_trucks;
begin
 if auth.uid() is null or not private.al_has_role(array['admin','dispatch','plant_supervisor']) then
  raise exception 'No tienes permiso para registrar cargas';
 end if;
 if jsonb_typeof(p_products) <> 'array' or jsonb_typeof(coalesce(p_full_containers,'[]'::jsonb)) <> 'array' then
  raise exception 'Los productos y envases deben enviarse como listas';
 end if;
 if p_idempotency_key is not null then
  select id into v_load_id from public.al_truck_loads where idempotency_key=p_idempotency_key;
  if v_load_id is not null then return jsonb_build_object('load_id',v_load_id,'duplicate',true); end if;
 end if;
 select * into v_truck from public.al_trucks where id=p_truck_id for update;
 if not found or not v_truck.operational or v_truck.status <> 'available' then
  raise exception 'El camión no está disponible para cargar';
 end if;
 select id into v_plant from public.al_inventory_locations where code='PLANT';
 select id into v_truck_location from public.al_inventory_locations where truck_id=p_truck_id;
 if v_plant is null or v_truck_location is null then raise exception 'Falta configurar la ubicación de inventario'; end if;

 insert into public.al_truck_loads(truck_id,loaded_by,notes,idempotency_key)
 values(p_truck_id,auth.uid(),nullif(trim(coalesce(p_notes,'')),''),p_idempotency_key)
 returning id into v_load_id;

 for v_product in
  select product_id, sum(quantity)::integer as quantity
  from jsonb_to_recordset(p_products) as x(product_id uuid, quantity integer)
  group by product_id
 loop
  if v_product.quantity is null or v_product.quantity <= 0 then raise exception 'Cantidad de producto inválida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_product.product_id::text||v_plant::text,0));
  select quantity into v_available from public.al_stock_balances
  where product_id=v_product.product_id and location_id=v_plant;
  if coalesce(v_available,0) < v_product.quantity then
   raise exception 'Stock insuficiente en planta para el producto %',v_product.product_id;
  end if;
  insert into public.al_truck_load_items(load_id,product_id,quantity)
  values(v_load_id,v_product.product_id,v_product.quantity);
  insert into public.al_stock_movements(product_id,from_location_id,to_location_id,quantity,movement_type,reference_type,reference_id,created_by)
  values(v_product.product_id,v_plant,v_truck_location,v_product.quantity,'load','truck_load',v_load_id,auth.uid());
 end loop;

 for v_container in
  select container_type_id, sum(quantity)::integer as quantity
  from jsonb_to_recordset(coalesce(p_full_containers,'[]'::jsonb)) as x(container_type_id uuid, quantity integer)
  group by container_type_id
 loop
  if v_container.quantity is null or v_container.quantity <= 0 then raise exception 'Cantidad de envases inválida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_container.container_type_id::text||v_plant::text||'full',0));
  select quantity into v_available from public.al_container_balances
  where container_type_id=v_container.container_type_id and location_id=v_plant and container_state='full';
  if coalesce(v_available,0) < v_container.quantity then
   raise exception 'No hay suficientes botellones llenos en planta';
  end if;
  insert into public.al_truck_load_containers(load_id,container_type_id,quantity)
  values(v_load_id,v_container.container_type_id,v_container.quantity);
  insert into public.al_container_movements(container_type_id,from_location_id,to_location_id,quantity,from_state,to_state,movement_type,reference_type,reference_id,truck_id,created_by)
  values(v_container.container_type_id,v_plant,v_truck_location,v_container.quantity,'full','full','load','truck_load',v_load_id,p_truck_id,auth.uid());
 end loop;

 update public.al_trucks set status='on_route',updated_at=now() where id=p_truck_id;
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
 values(auth.uid(),'truck_load','al_truck_loads',v_load_id,jsonb_build_object('truck_id',p_truck_id));
 return jsonb_build_object('load_id',v_load_id,'truck_id',p_truck_id,'duplicate',false);
end;
$$;
revoke all on function public.al_register_truck_load(uuid,jsonb,jsonb,text,text) from public, anon;
grant execute on function public.al_register_truck_load(uuid,jsonb,jsonb,text,text) to authenticated;

create or replace function public.al_receive_truck_return(
 p_truck_id uuid,
 p_products jsonb default '[]'::jsonb,
 p_containers jsonb default '[]'::jsonb,
 p_notes text default null,
 p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_plant uuid;
 v_truck_location uuid;
 v_return_id uuid;
 v_product record;
 v_container record;
 v_available integer;
 v_truck public.al_trucks;
begin
 if auth.uid() is null or not private.al_has_role(array['admin','dispatch','plant_supervisor']) then
  raise exception 'No tienes permiso para recibir devoluciones';
 end if;
 if jsonb_typeof(coalesce(p_products,'[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(p_containers,'[]'::jsonb)) <> 'array' then
  raise exception 'Los productos y envases deben enviarse como listas';
 end if;
 if p_idempotency_key is not null then
  select id into v_return_id from public.al_truck_returns where idempotency_key=p_idempotency_key;
  if v_return_id is not null then return jsonb_build_object('return_id',v_return_id,'duplicate',true); end if;
 end if;
 select * into v_truck from public.al_trucks where id=p_truck_id for update;
 if not found then raise exception 'Camión no encontrado'; end if;
 select id into v_plant from public.al_inventory_locations where code='PLANT';
 select id into v_truck_location from public.al_inventory_locations where truck_id=p_truck_id;
 if v_plant is null or v_truck_location is null then raise exception 'Falta configurar la ubicación de inventario'; end if;

 insert into public.al_truck_returns(truck_id,received_by,notes,idempotency_key)
 values(p_truck_id,auth.uid(),nullif(trim(coalesce(p_notes,'')),''),p_idempotency_key)
 returning id into v_return_id;

 for v_product in
  select product_id, sum(quantity)::integer as quantity
  from jsonb_to_recordset(coalesce(p_products,'[]'::jsonb)) as x(product_id uuid, quantity integer)
  group by product_id
 loop
  if v_product.quantity is null or v_product.quantity <= 0 then raise exception 'Cantidad de producto inválida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_product.product_id::text||v_truck_location::text,0));
  select quantity into v_available from public.al_stock_balances
  where product_id=v_product.product_id and location_id=v_truck_location;
  if coalesce(v_available,0) < v_product.quantity then raise exception 'La devolución supera el stock del camión'; end if;
  insert into public.al_truck_return_items(return_id,product_id,quantity) values(v_return_id,v_product.product_id,v_product.quantity);
  insert into public.al_stock_movements(product_id,from_location_id,to_location_id,quantity,movement_type,reference_type,reference_id,created_by)
  values(v_product.product_id,v_truck_location,v_plant,v_product.quantity,'return','truck_return',v_return_id,auth.uid());
 end loop;

 for v_container in
  select container_type_id, container_state, sum(quantity)::integer as quantity
  from jsonb_to_recordset(coalesce(p_containers,'[]'::jsonb)) as x(container_type_id uuid, container_state text, quantity integer)
  group by container_type_id,container_state
 loop
  if v_container.quantity is null or v_container.quantity <= 0 or v_container.container_state not in ('full','empty','damaged') then
   raise exception 'Cantidad o estado de envase inválido';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_container.container_type_id::text||v_truck_location::text||v_container.container_state,0));
  select quantity into v_available from public.al_container_balances
  where container_type_id=v_container.container_type_id and location_id=v_truck_location and container_state=v_container.container_state;
  if coalesce(v_available,0) < v_container.quantity then raise exception 'La devolución de envases supera el saldo del camión'; end if;
  insert into public.al_truck_return_containers(return_id,container_type_id,container_state,quantity)
  values(v_return_id,v_container.container_type_id,v_container.container_state,v_container.quantity);
  insert into public.al_container_movements(container_type_id,from_location_id,to_location_id,quantity,from_state,to_state,movement_type,reference_type,reference_id,truck_id,created_by)
  values(v_container.container_type_id,v_truck_location,v_plant,v_container.quantity,v_container.container_state,v_container.container_state,'returned_to_plant','truck_return',v_return_id,p_truck_id,auth.uid());
 end loop;

 update public.al_trucks set status='available',updated_at=now() where id=p_truck_id;
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
 values(auth.uid(),'truck_return','al_truck_returns',v_return_id,jsonb_build_object('truck_id',p_truck_id));
 return jsonb_build_object('return_id',v_return_id,'truck_id',p_truck_id,'duplicate',false);
end;
$$;
revoke all on function public.al_receive_truck_return(uuid,jsonb,jsonb,text,text) from public, anon;
grant execute on function public.al_receive_truck_return(uuid,jsonb,jsonb,text,text) to authenticated;
