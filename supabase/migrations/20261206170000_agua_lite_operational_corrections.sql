-- Agua Lite correction: initial container counts and active route assignments v1.7
create or replace function public.al_set_opening_inventory(
 p_products jsonb default '[]'::jsonb,
 p_containers jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_plant uuid;
 v_item record;
 v_count integer:=0;
begin
 if auth.uid() is null or not private.al_has_role(array['admin']) then
  raise exception 'Solo administración puede establecer el inventario inicial';
 end if;
 if jsonb_typeof(coalesce(p_products,'[]'::jsonb))<>'array' or jsonb_typeof(coalesce(p_containers,'[]'::jsonb))<>'array' then
  raise exception 'Los inventarios deben enviarse como listas';
 end if;
 select id into v_plant from public.al_inventory_locations where code='PLANT';
 if v_plant is null then raise exception 'No existe ubicación de planta'; end if;

 for v_item in
  select product_id,sum(quantity)::integer as quantity
  from jsonb_to_recordset(coalesce(p_products,'[]'::jsonb)) as x(product_id uuid,quantity integer)
  group by product_id
 loop
  if v_item.quantity is null or v_item.quantity<0 then raise exception 'Cantidad inicial de producto inválida'; end if;
  if exists(select 1 from public.al_stock_movements where product_id=v_item.product_id and movement_type='opening') then
   raise exception 'El inventario inicial de un producto ya fue establecido';
  end if;
  if v_item.quantity>0 then
   insert into public.al_stock_movements(product_id,to_location_id,quantity,movement_type,reference_type,created_by)
   values(v_item.product_id,v_plant,v_item.quantity,'opening','initial_inventory',auth.uid());
   v_count:=v_count+1;
  end if;
 end loop;

 if exists(
  select 1 from public.al_container_movements cm
  where cm.movement_type='opening'
   and cm.container_type_id in (
    select distinct x.container_type_id
    from jsonb_to_recordset(coalesce(p_containers,'[]'::jsonb)) as x(container_type_id uuid,container_state text,quantity integer)
   )
 ) then raise exception 'El inventario inicial de un tipo de envase ya fue establecido'; end if;

 for v_item in
  select container_type_id,container_state,sum(quantity)::integer as quantity
  from jsonb_to_recordset(coalesce(p_containers,'[]'::jsonb)) as x(container_type_id uuid,container_state text,quantity integer)
  group by container_type_id,container_state
 loop
  if v_item.quantity is null or v_item.quantity<0 or v_item.container_state not in ('full','empty','damaged') then
   raise exception 'Cantidad o estado inicial de envases inválido';
  end if;
  if v_item.quantity>0 then
   insert into public.al_container_movements(container_type_id,to_location_id,quantity,to_state,movement_type,reference_type,created_by)
   values(v_item.container_type_id,v_plant,v_item.quantity,v_item.container_state,'opening','initial_inventory',auth.uid());
   v_count:=v_count+1;
  end if;
 end loop;
 insert into public.al_audit_events(actor_id,action,entity_table,after_data)
 values(auth.uid(),'set_opening_inventory','al_stock_movements',jsonb_build_object('movement_groups',v_count));
 return jsonb_build_object('success',true,'movement_groups',v_count);
end;
$$;
revoke all on function public.al_set_opening_inventory(jsonb,jsonb) from public, anon;
grant execute on function public.al_set_opening_inventory(jsonb,jsonb) to authenticated;

create or replace function public.al_create_route(
 p_truck_id uuid,
 p_route_date date,
 p_driver_id uuid,
 p_order_ids uuid[],
 p_helper_id uuid default null,
 p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_route_id uuid;
 v_order_id uuid;
 v_truck public.al_trucks;
 v_order public.al_orders;
begin
 if auth.uid() is null or not private.al_has_role(array['admin','dispatch']) then
  raise exception 'No tienes permiso para planificar rutas';
 end if;
 if coalesce(array_length(p_order_ids,1),0)=0 then raise exception 'Selecciona al menos un pedido'; end if;
 select * into v_truck from public.al_trucks where id=p_truck_id and operational for update;
 if not found or v_truck.status not in ('available','on_route') then raise exception 'El camión no está disponible'; end if;
 if not exists(select 1 from public.al_user_roles where user_id=p_driver_id and role_code='driver') then
  raise exception 'El conductor no tiene el rol de conductor';
 end if;
 if p_helper_id is not null and not exists(select 1 from public.al_user_roles where user_id=p_helper_id and role_code='helper') then
  raise exception 'El ayudante no tiene el rol de ayudante';
 end if;
 if exists(select 1 from unnest(p_order_ids) x group by x having count(*)>1) then
  raise exception 'Hay pedidos duplicados en la ruta';
 end if;

 update public.al_truck_assignments set ends_at=now()
 where user_id=p_driver_id and assignment_role='driver' and ends_at is null;
 insert into public.al_truck_assignments(truck_id,user_id,assignment_role,created_by)
 values(p_truck_id,p_driver_id,'driver',auth.uid());
 if p_helper_id is not null then
  update public.al_truck_assignments set ends_at=now()
  where user_id=p_helper_id and assignment_role='helper' and ends_at is null;
  insert into public.al_truck_assignments(truck_id,user_id,assignment_role,created_by)
  values(p_truck_id,p_helper_id,'helper',auth.uid());
 end if;

 insert into public.al_routes(truck_id,route_date,driver_id,helper_id,notes,created_by)
 values(p_truck_id,coalesce(p_route_date,current_date),p_driver_id,p_helper_id,nullif(trim(coalesce(p_notes,'')),''),auth.uid())
 returning id into v_route_id;

 foreach v_order_id in array p_order_ids loop
  select * into v_order from public.al_orders where id=v_order_id for update;
  if not found or v_order.status not in ('pending','assigned','partially_delivered') then
   raise exception 'Un pedido no está disponible para asignarse';
  end if;
  if exists(select 1 from public.al_route_orders where order_id=v_order_id) then
   raise exception 'Un pedido ya está asignado a otra ruta';
  end if;
  insert into public.al_route_orders(route_id,order_id,stop_order)
  values(v_route_id,v_order_id,array_position(p_order_ids,v_order_id));
  update public.al_orders set status='assigned',updated_at=now() where id=v_order_id;
  insert into public.al_order_events(order_id,from_status,to_status,reason,created_by)
  values(v_order_id,v_order.status,'assigned','Asignado a ruta '||v_route_id::text,auth.uid());
 end loop;
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
 values(auth.uid(),'create_route','al_routes',v_route_id,jsonb_build_object('truck_id',p_truck_id,'orders',to_jsonb(p_order_ids)));
 return v_route_id;
end;
$$;
revoke all on function public.al_create_route(uuid,date,uuid,uuid[],uuid,text) from public, anon;
grant execute on function public.al_create_route(uuid,date,uuid,uuid[],uuid,text) to authenticated;
