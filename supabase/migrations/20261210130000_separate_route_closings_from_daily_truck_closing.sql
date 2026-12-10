-- Separate per-route cash close from the truck's single daily close.
-- Existing route-close records are copied, not deleted, so history remains intact.

create table if not exists public.al_route_closings (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.al_routes(id) on delete restrict,
  truck_id uuid not null references public.al_trucks(id) on delete restrict,
  closing_date date not null,
  prepared_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  expected_cash numeric(14,0) not null default 0 check (expected_cash >= 0),
  declared_cash numeric(14,0) not null default 0 check (declared_cash >= 0),
  cash_difference numeric(14,0) generated always as (declared_cash - expected_cash) stored,
  status text not null default 'submitted'
    check (status = any (array['draft','submitted','approved','reopened']::text[])),
  notes text,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  constraint al_route_closings_route_id_key unique (route_id)
);

create index if not exists al_route_closings_truck_date_idx
  on public.al_route_closings (truck_id, closing_date desc);

-- Preserve historical route closings in their original table and copy them
-- into the new route-level ledger for consistent future reads.
insert into public.al_route_closings (
  id, route_id, truck_id, closing_date, prepared_by, reviewed_by,
  expected_cash, declared_cash, status, notes, created_at, approved_at
)
select
  id, route_id, truck_id, closing_date, prepared_by, reviewed_by,
  expected_cash, declared_cash, status, notes, created_at, approved_at
from public.al_truck_closings
where route_id is not null
on conflict (route_id) do nothing;

-- al_truck_closings is reserved for one daily close per truck/day.
-- Legacy route-level rows remain untouched and no longer occupy that slot.
alter table public.al_truck_closings
  drop constraint if exists al_truck_closings_truck_id_closing_date_key;

create unique index if not exists al_truck_closings_daily_unique
  on public.al_truck_closings (truck_id, closing_date)
  where route_id is null;

alter table public.al_route_closings enable row level security;
grant select on public.al_route_closings to authenticated;

drop policy if exists staff_select on public.al_route_closings;
create policy staff_select
  on public.al_route_closings
  for select
  to authenticated
  using (private.al_has_role(array['admin','dispatch','finance','plant_supervisor']));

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
  v_route_closing_id uuid;
  v_closed_at timestamptz := clock_timestamp();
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

  if exists (select 1 from public.al_route_closings where route_id = p_route_id) then
    raise exception 'Esta ruta ya tiene un cierre registrado';
  end if;

  -- Count only cash movements made during this route, not earlier trips
  -- performed by the same truck on the same date.
  select coalesce(sum(case when cm.direction = 'in' then cm.amount else -cm.amount end), 0)
    into v_expected
  from public.al_cash_movements cm
  where cm.truck_id = v_route.truck_id
    and cm.method = 'cash'
    and cm.created_at >= coalesce(v_route.started_at, v_route.created_at)
    and cm.created_at <= v_closed_at;

  insert into public.al_route_closings (
    route_id, truck_id, closing_date, prepared_by,
    expected_cash, declared_cash, status, notes, created_at
  ) values (
    v_route.id, v_route.truck_id, v_route.route_date, auth.uid(),
    greatest(v_expected, 0), p_declared_cash, 'submitted',
    nullif(trim(coalesce(p_notes, '')), ''), v_closed_at
  )
  returning id into v_route_closing_id;

  update public.al_routes
  set status = 'closed',
      closed_at = v_closed_at
  where id = p_route_id;

  insert into public.al_audit_events (
    actor_id, action, entity_table, entity_id, after_data
  ) values (
    auth.uid(),
    'driver_submit_route_closing',
    'al_route_closings',
    v_route_closing_id,
    jsonb_build_object(
      'route_id', p_route_id,
      'truck_id', v_route.truck_id,
      'expected_cash', greatest(v_expected, 0),
      'declared_cash', p_declared_cash,
      'cash_difference', p_declared_cash - greatest(v_expected, 0)
    )
  );

  return jsonb_build_object(
    'route_closing_id', v_route_closing_id,
    'route_id', p_route_id,
    'expected_cash', greatest(v_expected, 0),
    'declared_cash', p_declared_cash,
    'cash_difference', p_declared_cash - greatest(v_expected, 0)
  );
end;
$function$;

revoke all on function public.al_driver_close_route(uuid,numeric,text) from public;
grant execute on function public.al_driver_close_route(uuid,numeric,text) to authenticated;
