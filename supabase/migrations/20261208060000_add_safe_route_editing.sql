-- Edit routes from Rutas y equipo while preserving operational history.
-- Planned routes can change truck/date/team/stops. Started routes keep their truck/date
-- and protect every stop with delivery history; only untouched stops can be removed/reordered.
create or replace function public.al_admin_update_route(
 p_route_id uuid,
 p_truck_id uuid,
 p_route_date date,
 p_driver_id uuid,
 p_helper_id uuid default null,
 p_order_ids uuid[] default array[]::uuid[],
 p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
 v_route public.al_routes;
 v_truck public.al_trucks;
 v_order_id uuid;
 v_order public.al_orders;
 v_before jsonb;
 v_after jsonb;
 v_is_started boolean;
 v_stop integer := 0;
 v_max_protected_stop integer := 0;
 v_existing record;
begin
 if auth.uid() is null or not private.al_has_role(array['admin','dispatch']) then
  raise exception 'No tienes permiso para editar rutas';
 end if;
 if p_route_id is null or p_truck_id is null or p_route_date is null or p_driver_id is null then
  raise exception 'Completa camión, fecha y conductor';
 end if;
 if exists(select 1 from unnest(coalesce(p_order_ids,array[]::uuid[])) x group by x having count(*)>1) then
  raise exception 'Hay pedidos duplicados en la ruta';
 end if;

 select * into v_route from public.al_routes where id=p_route_id for update;
 if not found then raise exception 'No se encontró la ruta';
 end if;
 if v_route.status='closed' or v_route.closed_at is not null then
  raise exception 'Una ruta cerrada no se puede editar';
 end if;
 if v_route.status not in ('planned','loading','on_route') then
  raise exception 'El estado actual de la ruta no permite editarla';
 end if;
 v_is_started := v_route.status='on_route' or v_route.started_at is not null;

 if v_is_started and (p_truck_id<>v_route.truck_id or p_route_date<>v_route.route_date) then
  raise exception 'Una ruta iniciada no puede cambiar de camión ni de fecha. Puedes actualizar el equipo, las paradas pendientes y las instrucciones';
 end if;
 if v_route.status='loading' and p_truck_id<>v_route.truck_id then
  raise exception 'No puedes cambiar el camión después de registrar su carga';
 end if;

 select * into v_truck from public.al_trucks where id=p_truck_id for update;
 if not found or not v_truck.operational or v_truck.status not in ('available','on_route') then
  raise exception 'El camión seleccionado no está operativo o disponible';
 end if;
 if not exists(select 1 from public.al_user_roles where user_id=p_driver_id and role_code='driver') then
  raise exception 'El conductor seleccionado no tiene el rol de conductor';
 end if;
 if p_helper_id is not null and not exists(select 1 from public.al_user_roles where user_id=p_helper_id and role_code='helper') then
  raise exception 'El ayudante seleccionado no tiene el rol de ayudante';
 end if;
 if p_helper_id=p_driver_id then
  raise exception 'El conductor y el ayudante deben ser personas distintas';
 end if;

 if exists(select 1 from public.al_truck_closings where route_id=p_route_id) then
  raise exception 'La ruta ya tiene un cierre de caja y no se puede editar';
 end if;
 if exists(select 1 from public.al_truck_closings where truck_id=p_truck_id and closing_date=p_route_date and route_id is distinct from p_route_id) then
  raise exception 'Ya existe un cierre diario para ese camión y fecha';
 end if;

 v_before := jsonb_build_object(
  'truck_id',v_route.truck_id,'route_date',v_route.route_date,
  'driver_id',v_route.driver_id,'helper_id',v_route.helper_id,
  'notes',v_route.notes,'status',v_route.status
 );

 if v_is_started then
  if exists(
   select 1 from public.al_route_orders ro
   join public.al_orders o on o.id=ro.order_id
   where ro.route_id=p_route_id
    and (
      o.status in ('delivered','partially_delivered','not_delivered','cancelled')
      or exists(select 1 from public.al_deliveries d where d.order_id=o.id)
    )
    and not (ro.order_id=any(coalesce(p_order_ids,array[]::uuid[])))
  ) then
   raise exception 'No puedes quitar pedidos que ya tienen entregas o historial. Conserva esas paradas y edita solo las pendientes';
  end if;
  select coalesce(max(ro.stop_order),0) into v_max_protected_stop
  from public.al_route_orders ro
  join public.al_orders o on o.id=ro.order_id
  where ro.route_id=p_route_id
   and (
    o.status in ('delivered','partially_delivered','not_delivered','cancelled')
    or exists(select 1 from public.al_deliveries d where d.order_id=o.id)
   );
 end if;

 foreach v_order_id in array coalesce(p_order_ids,array[]::uuid[]) loop
  select * into v_order from public.al_orders where id=v_order_id for update;
  if not found then raise exception 'Uno de los pedidos seleccionados no existe'; end if;
  if exists(select 1 from public.al_route_orders where order_id=v_order_id and route_id<>p_route_id) then
   raise exception 'Un pedido seleccionado ya pertenece a otra ruta';
  end if;
  if not exists(select 1 from public.al_route_orders where route_id=p_route_id and order_id=v_order_id) then
   if v_order.status not in ('pending','assigned') then
    raise exception 'Solo puedes agregar pedidos pendientes o asignados sin historial de entrega';
   end if;
   if exists(select 1 from public.al_deliveries where order_id=v_order_id) then
    raise exception 'No puedes agregar un pedido que ya tiene historial de entrega';
   end if;
  end if;
 end loop;

 for v_existing in
  select ro.order_id,o.status
  from public.al_route_orders ro
  join public.al_orders o on o.id=ro.order_id
  where ro.route_id=p_route_id
   and not (ro.order_id=any(coalesce(p_order_ids,array[]::uuid[])))
 loop
  if exists(select 1 from public.al_deliveries where order_id=v_existing.order_id)
     or v_existing.status in ('delivered','partially_delivered','not_delivered','cancelled') then
   raise exception 'No puedes quitar una parada que ya tiene actividad registrada';
  end if;
  delete from public.al_route_orders where route_id=p_route_id and order_id=v_existing.order_id;
  if v_existing.status in ('assigned','on_route') then
   update public.al_orders set status='pending',updated_at=now() where id=v_existing.order_id;
   insert into public.al_order_events(order_id,from_status,to_status,reason,created_by)
   values(v_existing.order_id,v_existing.status,'pending','Retirado de la ruta '||p_route_id::text,auth.uid());
  end if;
 end loop;

 update public.al_routes
 set truck_id=p_truck_id,
     route_date=p_route_date,
     driver_id=p_driver_id,
     helper_id=p_helper_id,
     notes=nullif(trim(coalesce(p_notes,'')),'')
 where id=p_route_id;

 update public.al_truck_assignments
 set ends_at=now()
 where ends_at is null
  and assignment_role in ('driver','helper')
  and user_id in (v_route.driver_id,v_route.helper_id,p_driver_id,p_helper_id);

 insert into public.al_truck_assignments(truck_id,user_id,assignment_role,created_by)
 values(p_truck_id,p_driver_id,'driver',auth.uid());
 if p_helper_id is not null then
  insert into public.al_truck_assignments(truck_id,user_id,assignment_role,created_by)
  values(p_truck_id,p_helper_id,'helper',auth.uid());
 end if;

 foreach v_order_id in array coalesce(p_order_ids,array[]::uuid[]) loop
  if v_is_started and exists(
   select 1 from public.al_route_orders ro
   join public.al_orders o on o.id=ro.order_id
   where ro.route_id=p_route_id and ro.order_id=v_order_id
    and (o.status in ('delivered','partially_delivered','not_delivered','cancelled')
      or exists(select 1 from public.al_deliveries d where d.order_id=o.id))
  ) then
   continue;
  end if;
  v_stop:=v_stop+1;
  if v_is_started then v_stop:=v_max_protected_stop+v_stop; end if;
  insert into public.al_route_orders(route_id,order_id,stop_order)
  values(p_route_id,v_order_id,v_stop)
  on conflict(route_id,order_id) do update set stop_order=excluded.stop_order;
  select * into v_order from public.al_orders where id=v_order_id;
  if v_order.status in ('pending','assigned') then
   update public.al_orders
   set status=case when v_is_started then 'on_route' else 'assigned' end,updated_at=now()
   where id=v_order_id;
   insert into public.al_order_events(order_id,from_status,to_status,reason,created_by)
   values(v_order_id,v_order.status,case when v_is_started then 'on_route' else 'assigned' end,'Actualizado en ruta '||p_route_id::text,auth.uid());
  end if;
 end loop;

 v_after:=jsonb_build_object(
  'truck_id',p_truck_id,'route_date',p_route_date,
  'driver_id',p_driver_id,'helper_id',p_helper_id,
  'notes',nullif(trim(coalesce(p_notes,'')),''),
  'order_ids',to_jsonb(coalesce(p_order_ids,array[]::uuid[]))
 );
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,before_data,after_data)
 values(auth.uid(),'update_route','al_routes',p_route_id,v_before,v_after);

 return jsonb_build_object('success',true,'route_id',p_route_id,'status',v_route.status,'started',v_is_started);
end;
$function$;

revoke all on function public.al_admin_update_route(uuid,uuid,date,uuid,uuid,uuid[],text) from public, anon;
grant execute on function public.al_admin_update_route(uuid,uuid,date,uuid,uuid,uuid[],text) to authenticated;
