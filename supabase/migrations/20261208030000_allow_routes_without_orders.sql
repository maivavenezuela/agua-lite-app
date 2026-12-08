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
set search_path to ''
as $function$
declare
  v_route_id uuid;
  v_order_id uuid;
  v_truck public.al_trucks;
  v_order public.al_orders;
begin
  if auth.uid() is null or not private.al_has_role(array['admin','dispatch']) then
    raise exception 'No tienes permiso para planificar rutas';
  end if;

  select * into v_truck
  from public.al_trucks
  where id = p_truck_id and operational
  for update;

  if not found or v_truck.status not in ('available','on_route') then
    raise exception 'El camión no está disponible';
  end if;

  if not exists (
    select 1 from public.al_user_roles
    where user_id = p_driver_id and role_code = 'driver'
  ) then
    raise exception 'El conductor no tiene el rol de conductor';
  end if;

  if p_helper_id is not null and not exists (
    select 1 from public.al_user_roles
    where user_id = p_helper_id and role_code = 'helper'
  ) then
    raise exception 'El ayudante no tiene el rol de ayudante';
  end if;

  if exists (
    select 1 from unnest(coalesce(p_order_ids, array[]::uuid[])) x
    group by x having count(*) > 1
  ) then
    raise exception 'Hay pedidos duplicados en la ruta';
  end if;

  update public.al_truck_assignments
  set ends_at = now()
  where user_id = p_driver_id
    and assignment_role = 'driver'
    and ends_at is null;

  insert into public.al_truck_assignments(truck_id,user_id,assignment_role,created_by)
  values(p_truck_id,p_driver_id,'driver',auth.uid());

  if p_helper_id is not null then
    update public.al_truck_assignments
    set ends_at = now()
    where user_id = p_helper_id
      and assignment_role = 'helper'
      and ends_at is null;

    insert into public.al_truck_assignments(truck_id,user_id,assignment_role,created_by)
    values(p_truck_id,p_helper_id,'helper',auth.uid());
  end if;

  insert into public.al_routes(truck_id,route_date,driver_id,helper_id,notes,created_by)
  values(
    p_truck_id,
    coalesce(p_route_date,current_date),
    p_driver_id,
    p_helper_id,
    nullif(trim(coalesce(p_notes,'')),''),
    auth.uid()
  )
  returning id into v_route_id;

  foreach v_order_id in array coalesce(p_order_ids, array[]::uuid[]) loop
    select * into v_order
    from public.al_orders
    where id = v_order_id
    for update;

    if not found or v_order.status not in ('pending','assigned','partially_delivered') then
      raise exception 'Un pedido no está disponible para asignarse';
    end if;

    if exists (
      select 1 from public.al_route_orders
      where order_id = v_order_id
    ) then
      raise exception 'Un pedido ya está asignado a otra ruta';
    end if;

    insert into public.al_route_orders(route_id,order_id,stop_order)
    values(v_route_id,v_order_id,array_position(coalesce(p_order_ids,array[]::uuid[]),v_order_id));

    update public.al_orders
    set status = 'assigned', updated_at = now()
    where id = v_order_id;

    insert into public.al_order_events(order_id,from_status,to_status,reason,created_by)
    values(v_order_id,v_order.status,'assigned','Asignado a ruta '||v_route_id::text,auth.uid());
  end loop;

  insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
  values(
    auth.uid(),
    'create_route',
    'al_routes',
    v_route_id,
    jsonb_build_object(
      'truck_id',p_truck_id,
      'orders',to_jsonb(coalesce(p_order_ids,array[]::uuid[])),
      'orders_count',coalesce(cardinality(p_order_ids),0)
    )
  );

  return v_route_id;
end;
$function$;
