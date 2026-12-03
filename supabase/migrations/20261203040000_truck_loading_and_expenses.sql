create table if not exists public.cargas_camion (
  id uuid primary key default gen_random_uuid(),
  fecha timestamptz not null default now(),
  camion_id uuid not null references public.camiones(id) on delete cascade,
  llenos_cargados integer not null check (llenos_cargados > 0),
  created_by uuid references public.perfiles(id) on delete set null
);

alter table public.cargas_camion enable row level security;
drop policy if exists "admin manages truck loads" on public.cargas_camion;
create policy "admin manages truck loads" on public.cargas_camion
for all to authenticated using (private.es_admin()) with check (private.es_admin());
drop policy if exists "driver reads assigned truck loads" on public.cargas_camion;
create policy "driver reads assigned truck loads" on public.cargas_camion
for select to authenticated using (
  exists (select 1 from public.camiones c
    where c.id = cargas_camion.camion_id and c.repartidor_id = (select auth.uid()))
);

create or replace function public.cargar_camion(p_camion_id uuid, p_cantidad integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inventario public.inventario_bodega;
  v_camion public.camiones;
begin
  if not private.es_admin() then raise exception 'Solo un administrador puede cargar camiones'; end if;
  if p_cantidad is null or p_cantidad <= 0 then raise exception 'La cantidad debe ser mayor que cero'; end if;
  select * into v_camion from public.camiones where id = p_camion_id for update;
  if not found then raise exception 'Camión no encontrado'; end if;
  if v_camion.estado <> 'en_bodega' then raise exception 'El camión debe estar en bodega para cargarlo'; end if;
  select * into v_inventario from public.inventario_bodega order by updated_at desc limit 1 for update;
  if not found then raise exception 'No existe inventario de bodega'; end if;
  if v_inventario.botellones_llenos < p_cantidad then raise exception 'No hay suficientes botellones llenos en bodega'; end if;
  update public.inventario_bodega
    set botellones_llenos = botellones_llenos - p_cantidad, updated_at = now()
    where id = v_inventario.id;
  update public.camiones
    set llenos_cargados = llenos_cargados + p_cantidad, estado = 'en_ruta'
    where id = p_camion_id;
  insert into public.cargas_camion(camion_id, llenos_cargados, created_by)
    values (p_camion_id, p_cantidad, (select auth.uid()));
  return pg_catalog.jsonb_build_object('camion_id', p_camion_id, 'cantidad_cargada', p_cantidad,
    'llenos_restantes_bodega', v_inventario.botellones_llenos - p_cantidad);
end;
$$;
revoke all on function public.cargar_camion(uuid, integer) from public, anon;
grant execute on function public.cargar_camion(uuid, integer) to authenticated;

create or replace function public.registrar_gasto(
  p_camion_id uuid, p_monto numeric, p_metodo_pago text, p_nota text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if not (
    private.es_admin()
    or exists (select 1 from public.camiones c where c.id = p_camion_id and c.repartidor_id = (select auth.uid()))
  ) then raise exception 'No tienes permiso para registrar gastos de este camión'; end if;
  if p_monto is null or p_monto <= 0 then raise exception 'El gasto debe ser mayor que cero'; end if;
  if p_metodo_pago not in ('efectivo','transferencia','pago_movil') then raise exception 'Método de pago inválido'; end if;
  insert into public.movimientos_caja(tipo, metodo_pago, monto, camion_id, nota, created_by)
    values ('gasto', p_metodo_pago, p_monto, p_camion_id, nullif(trim(coalesce(p_nota,'')),''), (select auth.uid()))
    returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.registrar_gasto(uuid, numeric, text, text) from public, anon;
grant execute on function public.registrar_gasto(uuid, numeric, text, text) to authenticated;
