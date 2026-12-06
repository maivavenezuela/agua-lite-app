create or replace function public.al_driver_close_route(
  p_route_id uuid,
  p_declared_cash numeric,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_route public.al_routes;
  v_expected numeric(14,0);
  v_closing_id uuid;
begin
  if auth.uid() is null or not private.al_has_role(array['driver','helper']) then
    raise exception 'No tienes permiso para cerrar esta ruta';
  end if;

  if p_declared_cash is null or p_declared_cash < 0 then
    raise exception 'El efectivo declarado no puede ser negativo';
  end if;

  select * into v_route
  from public.al_routes
  where id = p_route_id
    and (driver_id = auth.uid() or helper_id = auth.uid())
  for update;

  if not found or v_route.status <> 'on_route' then
    raise exception 'La ruta no está activa';
  end if;

  if exists (
    select 1
    from public.al_route_orders ro
    join public.al_orders o on o.id = ro.order_id
    where ro.route_id = p_route_id
      and o.status in ('pending','assigned','on_route')
  ) then
    raise exception 'Todavía hay pedidos pendientes. Registra cada visita antes de cerrar la ruta';
  end if;

  if exists (
    select 1
    from public.al_truck_closings
    where route_id = p_route_id
  ) then
    raise exception 'Ya existe un cierre para esta ruta';
  end if;

  select coalesce(sum(case when cm.direction = 'in' then cm.amount else -cm.amount end), 0)
  into v_expected
  from public.al_cash_movements cm
  where cm.truck_id = v_route.truck_id
    and cm.method = 'cash'
    and cm.created_at >= coalesce(v_route.started_at, v_route.created_at);

  insert into public.al_truck_closings (
    truck_id,
    route_id,
    closing_date,
    prepared_by,
    expected_cash,
    declared_cash,
    status,
    notes
  ) values (
    v_route.truck_id,
    v_route.id,
    v_route.route_date,
    auth.uid(),
    v_expected,
    p_declared_cash,
    'submitted',
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning id into v_closing_id;

  update public.al_routes
  set status = 'closed',
      closed_at = now()
  where id = p_route_id;

  insert into public.al_audit_events (
    actor_id,
    action,
    entity_table,
    entity_id,
    after_data
  ) values (
    auth.uid(),
    'driver_submit_truck_closing',
    'al_truck_closings',
    v_closing_id,
    jsonb_build_object(
      'route_id', p_route_id,
      'expected_cash', v_expected,
      'declared_cash', p_declared_cash,
      'cash_difference', p_declared_cash - v_expected
    )
  );

  return jsonb_build_object(
    'closing_id', v_closing_id,
    'expected_cash', v_expected,
    'declared_cash', p_declared_cash,
    'cash_difference', p_declared_cash - v_expected
  );
end;
$function$;