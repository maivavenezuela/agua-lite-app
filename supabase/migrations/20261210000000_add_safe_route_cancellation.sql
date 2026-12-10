create or replace function public.al_admin_cancel_route(p_route_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_route public.al_routes;
  v_order record;
  v_order_ids uuid[] := array[]::uuid[];
begin
  if auth.uid() is null or not private.al_has_role(array['admin','dispatch']) then
    raise exception 'No tienes permiso para anular rutas';
  end if;
  select * into v_route from public.al_routes where id = p_route_id for update;
  if not found then raise exception 'No se encontró la ruta'; end if;
  if v_route.status = 'cancelled' then
    return jsonb_build_object('success', true, 'route_id', p_route_id, 'already_cancelled', true);
  end if;
  if v_route.status <> 'planned' or v_route.started_at is not null or v_route.closed_at is not null then
    raise exception 'Solo se pueden anular rutas planificadas que todavía no han comenzado. Las rutas en carga, en ruta o cerradas quedan protegidas';
  end if;
  if exists(select 1 from public.al_truck_closings where route_id = p_route_id) then
    raise exception 'La ruta tiene un cierre de caja y no se puede anular';
  end if;
  if exists(select 1 from public.al_deliveries where route_id = p_route_id)
     or exists(select 1 from public.al_route_sales where route_id = p_route_id) then
    raise exception 'La ruta tiene entregas o ventas registradas y no se puede anular';
  end if;
  if exists(
    select 1 from public.al_route_orders ro
    join public.al_orders o on o.id = ro.order_id
    where ro.route_id = p_route_id
      and (o.status in ('delivered','partially_delivered','not_delivered','cancelled')
           or exists(select 1 from public.al_deliveries d where d.order_id = o.id))
  ) then raise exception 'La ruta contiene pedidos con historial protegido y no se puede anular'; end if;
  select coalesce(array_agg(ro.order_id), array[]::uuid[]) into v_order_ids
  from public.al_route_orders ro where ro.route_id = p_route_id;
  for v_order in
    select ro.order_id, o.status from public.al_route_orders ro
    join public.al_orders o on o.id = ro.order_id where ro.route_id = p_route_id for update of o
  loop
    if v_order.status in ('assigned','on_route') then
      update public.al_orders set status = 'pending', updated_at = now() where id = v_order.order_id;
      insert into public.al_order_events(order_id,from_status,to_status,reason,created_by)
      values(v_order.order_id,v_order.status,'pending','Ruta anulada '||p_route_id::text,auth.uid());
    end if;
  end loop;
  delete from public.al_route_orders where route_id = p_route_id;
  update public.al_routes set status = 'cancelled' where id = p_route_id;
  update public.al_truck_assignments ta set ends_at = now()
  where ta.truck_id = v_route.truck_id
    and ta.user_id in (v_route.driver_id, v_route.helper_id)
    and ta.ends_at is null
    and not exists (
      select 1 from public.al_routes other
      where other.id <> p_route_id and other.truck_id = v_route.truck_id
        and other.status in ('planned','loading','on_route')
        and (other.driver_id = ta.user_id or other.helper_id = ta.user_id)
    );
  insert into public.al_audit_events(actor_id,action,entity_table,entity_id,before_data,after_data)
  values(auth.uid(),'cancel_route','al_routes',p_route_id,
    jsonb_build_object('status',v_route.status,'route_date',v_route.route_date,'truck_id',v_route.truck_id,'driver_id',v_route.driver_id,'helper_id',v_route.helper_id,'order_ids',to_jsonb(v_order_ids)),
    jsonb_build_object('status','cancelled','released_order_ids',to_jsonb(v_order_ids)));
  return jsonb_build_object('success',true,'route_id',p_route_id,'status','cancelled','released_orders',cardinality(v_order_ids));
end;
$function$;
revoke all on function public.al_admin_cancel_route(uuid) from public;
revoke all on function public.al_admin_cancel_route(uuid) from anon;
grant execute on function public.al_admin_cancel_route(uuid) to authenticated;
