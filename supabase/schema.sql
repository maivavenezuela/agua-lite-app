-- Agua Lite: esquema inicial. Ejecutar en Supabase SQL Editor.
create extension if not exists pgcrypto;
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.perfiles (
 id uuid primary key references auth.users(id) on delete cascade,
 nombre text not null default '',
 rol text not null default 'repartidor' check (rol in ('admin','repartidor')),
 created_at timestamptz not null default now()
);
create table if not exists public.clientes (
 id uuid primary key default gen_random_uuid(), nombre text not null, telefono text not null unique,
 direccion text not null, zona text, lat double precision, lng double precision,
 saldo_pendiente numeric(12,2) not null default 0 check (saldo_pendiente>=0),
 envases_prestados integer not null default 0 check (envases_prestados>=0), notas text,
 created_at timestamptz not null default now()
);
create table if not exists public.productos (
 id uuid primary key default gen_random_uuid(), nombre text not null unique,
 precio numeric(12,2) not null default 0 check(precio>=0), requiere_envase boolean not null default true,
 activo boolean not null default true
);
create table if not exists public.inventario_bodega (
 id uuid primary key default gen_random_uuid(), botellones_llenos integer not null default 0 check(botellones_llenos>=0),
 botellones_vacios integer not null default 0 check(botellones_vacios>=0),
 botellones_danados integer not null default 0 check(botellones_danados>=0), updated_at timestamptz not null default now()
);
create table if not exists public.camiones (
 id uuid primary key default gen_random_uuid(), nombre text not null unique,
 repartidor_id uuid references public.perfiles(id) on delete set null, repartidor_nombre text not null default '',
 llenos_cargados integer not null default 0 check(llenos_cargados>=0),
 vacios_en_camion integer not null default 0 check(vacios_en_camion>=0),
 danados_en_camion integer not null default 0 check(danados_en_camion>=0),
 estado text not null default 'en_bodega' check(estado in ('en_bodega','en_ruta','cerrado'))
);
create table if not exists public.pedidos (
 id uuid primary key default gen_random_uuid(), cliente_id uuid not null references public.clientes(id),
 camion_id uuid references public.camiones(id) on delete set null, items jsonb not null default '[]'::jsonb,
 total numeric(12,2) not null default 0 check(total>=0), monto_pagado numeric(12,2) not null default 0 check(monto_pagado>=0),
 monto_fiado numeric(12,2) not null default 0 check(monto_fiado>=0),
 vacios_recogidos integer not null default 0 check(vacios_recogidos>=0),
 llenos_entregados integer not null default 0 check(llenos_entregados>=0),
 llenos_danados integer not null default 0 check(llenos_danados>=0),
 estado text not null default 'por_confirmar' check(estado in ('por_confirmar','pendiente','en_ruta','entregado','cancelado')),
 fecha_entrega timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.movimientos_caja (
 id uuid primary key default gen_random_uuid(), fecha timestamptz not null default now(),
 camion_id uuid references public.camiones(id) on delete set null, pedido_id uuid references public.pedidos(id) on delete set null,
 tipo text not null check(tipo in ('venta','cobro_fiado','gasto')),
 metodo_pago text check(metodo_pago in ('efectivo','transferencia','pago_movil')),
 monto numeric(12,2) not null check(monto>=0), nota text, created_by uuid references public.perfiles(id) on delete set null
);
create index if not exists idx_pedidos_estado_created on public.pedidos(estado,created_at desc);
create index if not exists idx_pedidos_cliente on public.pedidos(cliente_id,created_at desc);
create index if not exists idx_pedidos_camion on public.pedidos(camion_id,created_at desc);
create index if not exists idx_movimientos_fecha_camion on public.movimientos_caja(fecha,camion_id);

create or replace function private.es_admin() returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.perfiles p where p.id=(select auth.uid()) and p.rol='admin'); $$;
revoke all on function private.es_admin() from public,anon;
grant execute on function private.es_admin() to authenticated;

alter table public.perfiles enable row level security;
alter table public.clientes enable row level security;
alter table public.productos enable row level security;
alter table public.inventario_bodega enable row level security;
alter table public.camiones enable row level security;
alter table public.pedidos enable row level security;
alter table public.movimientos_caja enable row level security;

drop policy if exists "profile read self or admin" on public.perfiles;
create policy "profile read self or admin" on public.perfiles for select to authenticated using(id=(select auth.uid()) or private.es_admin());
drop policy if exists "admin manages profiles" on public.perfiles;
create policy "admin manages profiles" on public.perfiles for all to authenticated using(private.es_admin()) with check(private.es_admin());
drop policy if exists "admin manages clients" on public.clientes;
create policy "admin manages clients" on public.clientes for all to authenticated using(private.es_admin()) with check(private.es_admin());
drop policy if exists "driver reads assigned clients" on public.clientes;
create policy "driver reads assigned clients" on public.clientes for select to authenticated using(exists(select 1 from public.pedidos p join public.camiones c on c.id=p.camion_id where p.cliente_id=clientes.id and c.repartidor_id=(select auth.uid())));
drop policy if exists "read active products" on public.productos;
create policy "read active products" on public.productos for select to authenticated using(activo or private.es_admin());
drop policy if exists "admin manages products" on public.productos;
create policy "admin manages products" on public.productos for all to authenticated using(private.es_admin()) with check(private.es_admin());
drop policy if exists "admin manages warehouse" on public.inventario_bodega;
create policy "admin manages warehouse" on public.inventario_bodega for all to authenticated using(private.es_admin()) with check(private.es_admin());
drop policy if exists "read assigned trucks" on public.camiones;
create policy "read assigned trucks" on public.camiones for select to authenticated using(private.es_admin() or repartidor_id=(select auth.uid()));
drop policy if exists "admin manages trucks" on public.camiones;
create policy "admin manages trucks" on public.camiones for all to authenticated using(private.es_admin()) with check(private.es_admin());
drop policy if exists "admin manages orders" on public.pedidos;
create policy "admin manages orders" on public.pedidos for all to authenticated using(private.es_admin()) with check(private.es_admin());
drop policy if exists "driver reads assigned orders" on public.pedidos;
create policy "driver reads assigned orders" on public.pedidos for select to authenticated using(exists(select 1 from public.camiones c where c.id=pedidos.camion_id and c.repartidor_id=(select auth.uid())));
drop policy if exists "admin reads cash" on public.movimientos_caja;
create policy "admin reads cash" on public.movimientos_caja for select to authenticated using(private.es_admin());
drop policy if exists "admin inserts cash" on public.movimientos_caja;
create policy "admin inserts cash" on public.movimientos_caja for insert to authenticated with check(private.es_admin());

insert into public.inventario_bodega(botellones_llenos,botellones_vacios,botellones_danados)
select 0,0,0 where not exists(select 1 from public.inventario_bodega);
insert into public.productos(nombre,precio,requiere_envase) values
('Recarga 20L',0,true),('Botellón Nuevo 20L',0,false),('Botellón 12L',0,true)
on conflict(nombre) do nothing;

-- Entrega atómica; SECURITY DEFINER se limita a pedidos del repartidor asignado o admin.
create or replace function public.registrar_entrega(
 p_pedido_id uuid,p_llenos_entregados integer,p_vacios_recogidos integer,p_llenos_danados integer,
 p_monto_recibido numeric,p_metodo_pago text,p_cobro_deuda_anterior numeric default 0
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_pedido public.pedidos; v_cliente public.clientes; v_camion public.camiones; v_fiado numeric(12,2);
begin
 if not(private.es_admin() or exists(select 1 from public.pedidos p join public.camiones c on c.id=p.camion_id where p.id=p_pedido_id and c.repartidor_id=(select auth.uid()))) then raise exception 'No tienes permiso para registrar esta entrega'; end if;
 if least(coalesce(p_llenos_entregados,-1),coalesce(p_vacios_recogidos,-1),coalesce(p_llenos_danados,-1),coalesce(p_monto_recibido,-1),coalesce(p_cobro_deuda_anterior,-1))<0 then raise exception 'Los valores no pueden ser negativos'; end if;
 if p_metodo_pago not in('efectivo','transferencia','pago_movil') then raise exception 'Método de pago inválido'; end if;
 select * into v_pedido from public.pedidos where id=p_pedido_id for update;
 if not found or v_pedido.estado in('entregado','cancelado') then raise exception 'Pedido inexistente o cerrado'; end if;
 if p_monto_recibido>v_pedido.total then raise exception 'El cobro supera el total'; end if;
 select * into v_cliente from public.clientes where id=v_pedido.cliente_id for update;
 if p_cobro_deuda_anterior>v_cliente.saldo_pendiente then raise exception 'El cobro supera la deuda anterior'; end if;
 if v_pedido.camion_id is not null then
  select * into v_camion from public.camiones where id=v_pedido.camion_id for update;
  if v_camion.llenos_cargados<p_llenos_entregados+p_llenos_danados then raise exception 'Stock insuficiente en camión'; end if;
  update public.camiones set llenos_cargados=llenos_cargados-p_llenos_entregados-p_llenos_danados,vacios_en_camion=vacios_en_camion+p_vacios_recogidos,danados_en_camion=danados_en_camion+p_llenos_danados where id=v_camion.id;
 end if;
 v_fiado:=v_pedido.total-p_monto_recibido;
 update public.clientes set saldo_pendiente=saldo_pendiente-p_cobro_deuda_anterior+v_fiado,envases_prestados=greatest(0,envases_prestados+p_llenos_entregados-p_vacios_recogidos) where id=v_cliente.id;
 update public.pedidos set monto_pagado=p_monto_recibido,monto_fiado=v_fiado,vacios_recogidos=p_vacios_recogidos,llenos_entregados=p_llenos_entregados,llenos_danados=p_llenos_danados,estado='entregado',fecha_entrega=now() where id=p_pedido_id;
 if p_monto_recibido>0 then insert into public.movimientos_caja(tipo,metodo_pago,monto,camion_id,pedido_id,nota,created_by) values('venta',p_metodo_pago,p_monto_recibido,v_pedido.camion_id,p_pedido_id,'Cobro de pedido',(select auth.uid())); end if;
 if p_cobro_deuda_anterior>0 then insert into public.movimientos_caja(tipo,metodo_pago,monto,camion_id,pedido_id,nota,created_by) values('cobro_fiado',p_metodo_pago,p_cobro_deuda_anterior,v_pedido.camion_id,p_pedido_id,'Abono a deuda anterior',(select auth.uid())); end if;
 return pg_catalog.jsonb_build_object('pedido_id',p_pedido_id,'monto_fiado_nuevo',v_fiado,'saldo_cliente_actualizado',v_cliente.saldo_pendiente-p_cobro_deuda_anterior+v_fiado);
end; $$;
revoke all on function public.registrar_entrega(uuid,integer,integer,integer,numeric,text,numeric) from public,anon;
grant execute on function public.registrar_entrega(uuid,integer,integer,integer,numeric,text,numeric) to authenticated;
