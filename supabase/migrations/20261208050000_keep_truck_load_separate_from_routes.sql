-- Loading a truck only transfers stock from plant to the truck.
-- A route is created separately from the Rutas y equipo module and started by its driver.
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
as $function$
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

 -- Deliberately do not change al_trucks.status here.
 -- The truck remains available until a route is created and the driver starts it.
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
 values(auth.uid(),'truck_load','al_truck_loads',v_load_id,jsonb_build_object('truck_id',p_truck_id));
 return jsonb_build_object('load_id',v_load_id,'truck_id',p_truck_id,'duplicate',false);
end;
$function$;
