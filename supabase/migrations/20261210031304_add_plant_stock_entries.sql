-- Repeated, auditable additions of product stock to the plant.
alter table public.al_stock_movements
  add column if not exists reason text,
  add column if not exists idempotency_key text;

alter table public.al_stock_movements
  drop constraint if exists al_stock_movements_reason_check;

alter table public.al_stock_movements
  add constraint al_stock_movements_reason_check
  check (reason is null or reason = any (array['purchase','replenishment','adjustment','other']::text[]));

create unique index if not exists al_stock_movements_idempotency_key_uidx
  on public.al_stock_movements(idempotency_key)
  where idempotency_key is not null;

create or replace function public.al_add_plant_stock(
  p_product_id uuid,
  p_quantity integer,
  p_reason text,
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
  v_product public.al_products;
  v_movement_id uuid;
  v_movement_type text;
begin
  if auth.uid() is null or not private.al_has_role(array['admin']) then
    raise exception 'Solo administración puede agregar existencias a planta';
  end if;

  if p_product_id is null then raise exception 'Selecciona un producto'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'La cantidad debe ser mayor que cero'; end if;
  if p_reason is null or p_reason not in ('purchase','replenishment','adjustment','other') then
    raise exception 'El motivo del ingreso no es válido';
  end if;

  if nullif(trim(coalesce(p_idempotency_key,'')),'') is not null then
    perform pg_advisory_xact_lock(hashtextextended('plant-stock-entry:'||p_idempotency_key,0));
    select id into v_movement_id
    from public.al_stock_movements
    where idempotency_key=p_idempotency_key;
    if v_movement_id is not null then
      return jsonb_build_object('success',true,'movement_id',v_movement_id,'duplicate',true);
    end if;
  end if;

  select id into v_plant
  from public.al_inventory_locations
  where code='PLANT' and active
  for share;
  if v_plant is null then raise exception 'No existe una ubicación activa de planta'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_product_id::text||v_plant::text,0));
  select * into v_product
  from public.al_products
  where id=p_product_id and active and tracks_stock
  for update;
  if not found then raise exception 'El producto no existe, está inactivo o no controla existencias'; end if;

  v_movement_type := case when p_reason in ('purchase','replenishment') then 'purchase' else 'adjustment' end;

  insert into public.al_stock_movements(
    product_id,to_location_id,quantity,movement_type,reference_type,notes,created_by,reason,idempotency_key
  )
  values(
    p_product_id,v_plant,p_quantity,v_movement_type,'plant_stock_entry',
    nullif(trim(coalesce(p_notes,'')),''),auth.uid(),p_reason,
    nullif(trim(coalesce(p_idempotency_key,'')),'')
  )
  returning id into v_movement_id;

  insert into public.al_audit_events(actor_id,action,entity_table,entity_id,reason,after_data)
  values(
    auth.uid(),'add_plant_stock','al_stock_movements',v_movement_id,p_reason,
    jsonb_build_object(
      'product_id',p_product_id,
      'product_name',v_product.name,
      'sku',v_product.sku,
      'quantity',p_quantity,
      'reason',p_reason,
      'notes',nullif(trim(coalesce(p_notes,'')),''),
      'location_code','PLANT'
    )
  );

  return jsonb_build_object('success',true,'movement_id',v_movement_id,'duplicate',false);
end;
$function$;

revoke all on function public.al_add_plant_stock(uuid,integer,text,text,text) from public, anon;
grant execute on function public.al_add_plant_stock(uuid,integer,text,text,text) to authenticated;
