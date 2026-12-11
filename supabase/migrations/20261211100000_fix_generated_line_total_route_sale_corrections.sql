-- Safe, auditable corrections for direct route sales.
-- Original payment and container records are intentionally never edited or deleted.

create table if not exists public.al_route_sale_corrections (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.al_route_sales(id) on delete restrict,
  corrected_by uuid not null references auth.users(id) on delete restrict,
  reason text not null check (length(btrim(reason)) between 5 and 500),
  before_data jsonb not null,
  after_data jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists al_route_sale_corrections_sale_created_idx
  on public.al_route_sale_corrections (sale_id, created_at desc);

alter table public.al_route_sale_corrections enable row level security;
revoke all on public.al_route_sale_corrections from anon, authenticated;

create or replace function public.al_admin_correct_route_sale(
  p_sale_id uuid,
  p_items jsonb,
  p_address text,
  p_notes text,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_sale public.al_route_sales;
  v_charge public.al_customer_charges;
  v_location_id uuid;
  v_correction_id uuid;
  v_old_items jsonb;
  v_new_items jsonb;
  v_old_total numeric(14,0);
  v_new_total numeric(14,0) := 0;
  v_paid_total numeric(14,0) := 0;
  v_item record;
  v_product public.al_products;
  v_old_quantity integer;
  v_new_quantity integer;
  v_available bigint;
begin
  if v_uid is null or not private.al_has_role(array['admin']) then
    raise exception 'Solo Administración puede corregir ventas de ruta';
  end if;
  if p_sale_id is null or p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Debes indicar una venta y una lista válida de productos';
  end if;
  if jsonb_array_length(p_items) = 0 then
    raise exception 'Debes conservar al menos un producto en la venta';
  end if;
  if length(btrim(coalesce(p_reason,''))) < 5 or length(btrim(p_reason)) > 500 then
    raise exception 'Explica el motivo de la corrección (entre 5 y 500 caracteres)';
  end if;

  select * into v_sale
  from public.al_route_sales
  where id = p_sale_id
  for update;
  if not found then raise exception 'La venta no existe'; end if;

  select id into v_location_id
  from public.al_inventory_locations
  where truck_id = v_sale.truck_id and active
  limit 1;
  if v_location_id is null then
    raise exception 'No se encontró la ubicación de inventario del camión';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id', i.product_id,
    'product_name', i.product_name,
    'sku', i.sku,
    'quantity', i.quantity,
    'unit_price', i.unit_price,
    'line_total', coalesce(i.line_total, i.quantity * i.unit_price)
  ) order by i.product_name), '[]'::jsonb)
  into v_old_items
  from public.al_route_sale_items i
  where i.sale_id = p_sale_id;

  select coalesce(sum(i.quantity * i.unit_price),0)
  into v_old_total
  from public.al_route_sale_items i
  where i.sale_id = p_sale_id;

  if v_sale.charge_id is not null then
    select * into v_charge from public.al_customer_charges where id = v_sale.charge_id for update;
    if not found then raise exception 'No se encontró el cargo contable vinculado a la venta'; end if;
  end if;

  select coalesce(sum(p.amount),0)
  into v_paid_total
  from public.al_route_sale_payments p
  where p.sale_id = p_sale_id and p.status in ('confirmed','pending');

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer, unit_price numeric)
    group by product_id
    having count(*) > 1
  ) then
    raise exception 'No repitas productos; combina sus cantidades';
  end if;

  for v_item in
    select product_id, quantity, unit_price
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer, unit_price numeric)
  loop
    if v_item.product_id is null or v_item.quantity is null or v_item.quantity <= 0
       or v_item.unit_price is null or v_item.unit_price < 0 then
      raise exception 'Hay productos, cantidades o precios inválidos';
    end if;
    select * into v_product from public.al_products where id = v_item.product_id and active;
    if not found then raise exception 'Uno de los productos ya no existe o está inactivo'; end if;
    v_new_total := v_new_total + (v_item.quantity * v_item.unit_price);
  end loop;

  if v_new_total <= 0 then raise exception 'El total corregido debe ser mayor que cero'; end if;
  if v_new_total < v_paid_total then
    raise exception 'El nuevo total (%) no puede ser menor que los pagos registrados o transferencias pendientes (%). Los pagos se conservarán sin cambios.',
      v_new_total, v_paid_total;
  end if;

  -- Lock affected product/location pairs in a stable order.
  for v_item in
    select product_id
    from (
      select i.product_id from public.al_route_sale_items i where i.sale_id = p_sale_id
      union
      select x.product_id
      from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer, unit_price numeric)
    ) affected
    order by product_id
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_item.product_id::text || v_location_id::text, 0));
    select coalesce(sum(i.quantity),0)::integer into v_old_quantity
    from public.al_route_sale_items i
    where i.sale_id = p_sale_id and i.product_id = v_item.product_id;
    select coalesce(b.quantity,0) into v_available
    from public.al_stock_balances b
    where b.product_id = v_item.product_id and b.location_id = v_location_id;
    if not found then v_available := 0; end if;
    select coalesce(sum(x.quantity),0)::integer into v_new_quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer, unit_price numeric)
    where x.product_id = v_item.product_id;
    if coalesce(v_available,0) + coalesce(v_old_quantity,0) < coalesce(v_new_quantity,0) then
      select * into v_product from public.al_products where id = v_item.product_id;
      raise exception 'Stock insuficiente en el camión para corregir %: disponible después de revertir la venta anterior %, solicitado %',
        v_product.name, coalesce(v_available,0) + coalesce(v_old_quantity,0), coalesce(v_new_quantity,0);
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id', x.product_id,
    'product_name', p.name,
    'sku', p.sku,
    'quantity', x.quantity,
    'unit_price', x.unit_price,
    'line_total', x.quantity * x.unit_price
  ) order by p.name), '[]'::jsonb)
  into v_new_items
  from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer, unit_price numeric)
  join public.al_products p on p.id = x.product_id;

  insert into public.al_route_sale_corrections(sale_id, corrected_by, reason, before_data, after_data)
  values (
    p_sale_id, v_uid, btrim(p_reason),
    jsonb_build_object('address',v_sale.address_snapshot,'notes',v_sale.notes,'total',v_sale.total,'items',v_old_items),
    jsonb_build_object('address',nullif(btrim(coalesce(p_address,'')),''),'notes',nullif(btrim(coalesce(p_notes,'')),''),'total',v_new_total,'items',v_new_items)
  )
  returning id into v_correction_id;

  -- Append compensating stock movements; never rewrite the original movements.
  for v_item in
    select product_id, sum(quantity)::integer quantity
    from public.al_route_sale_items
    where sale_id = p_sale_id
    group by product_id
  loop
    insert into public.al_stock_movements(
      product_id,to_location_id,quantity,movement_type,reference_type,reference_id,
      created_by,reason,notes
    ) values (
      v_item.product_id,v_location_id,v_item.quantity,'reversal',
      'route_sale_correction',v_correction_id,v_uid,'adjustment',
      'Reversión contable de inventario por corrección de venta'
    );
  end loop;

  delete from public.al_route_sale_items where sale_id = p_sale_id;

  for v_item in
    select product_id, quantity, unit_price
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer, unit_price numeric)
  loop
    select * into v_product from public.al_products where id = v_item.product_id;
    -- line_total is GENERATED ALWAYS in the database; let PostgreSQL calculate it.
    insert into public.al_route_sale_items(sale_id,product_id,product_name,sku,quantity,unit_price)
    values(p_sale_id,v_product.id,v_product.name,v_product.sku,v_item.quantity,v_item.unit_price);
    insert into public.al_stock_movements(
      product_id,from_location_id,quantity,movement_type,reference_type,reference_id,
      created_by,reason,notes
    ) values (
      v_product.id,v_location_id,v_item.quantity,'sale',
      'route_sale_correction',v_correction_id,v_uid,'adjustment',
      'Nueva salida de inventario por corrección de venta'
    );
  end loop;

  update public.al_route_sales
  set total = v_new_total,
      address_snapshot = nullif(btrim(coalesce(p_address,'')),''),
      notes = nullif(btrim(coalesce(p_notes,'')),'')
  where id = p_sale_id;

  if v_sale.charge_id is not null then
    update public.al_customer_charges set amount = v_new_total where id = v_sale.charge_id;
  end if;

  insert into public.al_audit_events(actor_id,action,entity_table,entity_id,reason,before_data,after_data)
  values (
    v_uid,'correct_route_sale','al_route_sales',p_sale_id,btrim(p_reason),
    jsonb_build_object('correction_id',v_correction_id,'total',v_old_total,'items',v_old_items),
    jsonb_build_object('correction_id',v_correction_id,'total',v_new_total,'items',v_new_items)
  );

  return jsonb_build_object(
    'sale_id',p_sale_id,'correction_id',v_correction_id,
    'old_total',v_old_total,'new_total',v_new_total,
    'payments_preserved',true,'containers_preserved',true
  );
end;
$function$;

revoke all on function public.al_admin_correct_route_sale(uuid,jsonb,text,text,text) from public, anon;
grant execute on function public.al_admin_correct_route_sale(uuid,jsonb,text,text,text) to authenticated;

create or replace function public.al_admin_route_sales()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not private.al_has_role(array['admin','finance','dispatch']) then
    raise exception 'No tienes permiso para consultar las ventas de ruta';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'route_id',s.route_id,'truck_id',s.truck_id,'customer_id',s.customer_id,
    'customer_name',c.name,'address',s.address_snapshot,'total',s.total,'notes',s.notes,
    'created_at',s.created_at,'created_by',s.created_by,'route_date',r.route_date,
    'route_status',r.status,'truck_label',t.label,
    'driver_name',coalesce(du.raw_user_meta_data->>'full_name',du.email),
    'helper_name',coalesce(hu.raw_user_meta_data->>'full_name',hu.email),
    'items',(select coalesce(jsonb_agg(jsonb_build_object(
      'product_id',i.product_id,'product_name',i.product_name,'sku',i.sku,
      'quantity',i.quantity,'unit_price',i.unit_price,
      'line_total',coalesce(i.line_total,i.quantity*i.unit_price)
    ) order by i.product_name),'[]'::jsonb) from public.al_route_sale_items i where i.sale_id=s.id),
    'payments',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',p.id,'amount',p.amount,'method',p.method,'status',p.status,
      'reference',p.reference,'created_at',p.created_at,'confirmed_at',p.confirmed_at,
      'created_by',p.created_by,'confirmed_by',p.confirmed_by
    ) order by p.created_at),'[]'::jsonb) from public.al_route_sale_payments p where p.sale_id=s.id),
    'loaned_containers',(select coalesce(sum(cm.quantity),0) from public.al_container_movements cm where cm.reference_type='route_sale' and cm.reference_id=s.id and cm.movement_type='loaned'),
    'returned_containers',(select coalesce(sum(cm.quantity),0) from public.al_container_movements cm where cm.reference_type='route_sale' and cm.reference_id=s.id and cm.movement_type='loan_return'),
    'corrections',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',sc.id,'reason',sc.reason,'created_at',sc.created_at,
      'corrected_by',coalesce(u.raw_user_meta_data->>'full_name',u.email),
      'before_data',sc.before_data,'after_data',sc.after_data
    ) order by sc.created_at desc),'[]'::jsonb)
    from public.al_route_sale_corrections sc left join auth.users u on u.id=sc.corrected_by where sc.sale_id=s.id)
  ) order by s.created_at desc),'[]'::jsonb)
  into v_result
  from public.al_route_sales s
  join public.al_customers c on c.id=s.customer_id
  join public.al_routes r on r.id=s.route_id
  join public.al_trucks t on t.id=s.truck_id
  left join auth.users du on du.id=r.driver_id
  left join auth.users hu on hu.id=r.helper_id;
  return v_result;
end;
$function$;
