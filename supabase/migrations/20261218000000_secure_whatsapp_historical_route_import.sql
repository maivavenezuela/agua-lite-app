-- Secure, idempotent import of historical WhatsApp route sales.
-- This migration is code-only until merged and explicitly applied; it does not import production data.
create table if not exists public.al_whatsapp_import_routes (
  id uuid primary key default gen_random_uuid(),
  truck_id uuid not null references public.al_trucks(id) on delete restrict,
  route_date date not null,
  route_key text not null check (length(btrim(route_key)) between 1 and 120),
  route_id uuid not null references public.al_routes(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (truck_id, route_date, route_key),
  unique (route_id)
);

alter table public.al_whatsapp_import_routes enable row level security;
revoke all on public.al_whatsapp_import_routes from anon, authenticated;

create or replace function public.al_admin_import_whatsapp_route_sales(
  p_truck_id uuid,
  p_driver_id uuid,
  p_orders jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_order jsonb;
  v_item record;
  v_product public.al_products;
  v_route public.al_routes;
  v_route_id uuid;
  v_route_key text;
  v_route_date date;
  v_customer_id uuid;
  v_customer public.al_customers;
  v_address text;
  v_customer_name text;
  v_location_id uuid;
  v_sale_id uuid;
  v_charge_id uuid;
  v_payment_id uuid;
  v_container_type_id uuid;
  v_loan record;
  v_total numeric(14,0);
  v_payment_amount numeric(14,0);
  v_payment_method text;
  v_loaned integer;
  v_returned integer;
  v_to_return integer;
  v_take integer;
  v_available bigint;
  v_key text;
  v_occurred_at timestamptz;
  v_source text;
  v_raw_message text;
  v_notes text;
  v_results jsonb := '[]'::jsonb;
  v_created integer := 0;
  v_duplicates integer := 0;
  v_route_created boolean;
begin
  if v_uid is null or not private.al_has_role(array['admin']) then
    raise exception 'Solo Administración puede importar pedidos históricos de WhatsApp';
  end if;
  if p_truck_id is null or p_driver_id is null then
    raise exception 'Debes seleccionar el camión y el conductor de la importación';
  end if;
  if jsonb_typeof(p_orders) is distinct from 'array'
     or jsonb_array_length(p_orders) < 1
     or jsonb_array_length(p_orders) > 50 then
    raise exception 'Envía entre 1 y 50 pedidos por lote';
  end if;
  if not exists (select 1 from public.al_trucks where id=p_truck_id and operational) then
    raise exception 'El camión seleccionado no está operativo';
  end if;
  if not exists (select 1 from public.al_user_roles where user_id=p_driver_id and role_code='driver') then
    raise exception 'El conductor seleccionado no tiene el rol de conductor';
  end if;
  select id into v_location_id
  from public.al_inventory_locations
  where truck_id=p_truck_id and active
  limit 1;
  if v_location_id is null then
    raise exception 'El camión no tiene ubicación de inventario activa';
  end if;

  for v_order in select value from jsonb_array_elements(p_orders)
  loop
    v_key := nullif(btrim(v_order->>'idempotency_key'),'');
    v_route_key := nullif(btrim(v_order->>'route_key'),'');
    v_route_date := nullif(v_order->>'route_date','')::date;
    v_occurred_at := nullif(v_order->>'occurred_at','')::timestamptz;
    v_customer_name := nullif(btrim(v_order->>'customer_name'),'');
    v_address := nullif(btrim(v_order->>'address'),'');
    v_source := left(coalesce(v_order->>'source','WhatsApp'),120);
    v_raw_message := left(coalesce(v_order->>'original_message',''),8000);
    v_notes := nullif(btrim(coalesce(v_order->>'notes','')), '');
    v_payment_amount := coalesce(nullif(v_order->>'payment_amount','')::numeric,0);
    v_payment_method := nullif(v_order->>'payment_method','');
    v_loaned := coalesce(nullif(v_order->>'loaned_containers','')::integer,0);
    v_returned := coalesce(nullif(v_order->>'returned_containers','')::integer,0);

    if v_key is null or length(v_key)>180
       or v_route_key is null or v_route_date is null or v_occurred_at is null
       or v_customer_name is null or v_address is null
       or jsonb_typeof(v_order->'items') is distinct from 'array'
       or jsonb_array_length(v_order->'items')=0 then
      raise exception 'Pedido inválido: faltan clave, ruta, fecha/hora, cliente, dirección o productos';
    end if;
    if v_payment_amount<0 or v_loaned<0 or v_returned<0 then
      raise exception 'Los importes y cantidades de envases no pueden ser negativos';
    end if;
    if v_payment_amount>0 and (v_payment_method is null or v_payment_method not in ('cash','bank_transfer')) then
      raise exception 'Un pago importado debe indicar efectivo o transferencia';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_order->'items')
        as x(product_id uuid, quantity integer, unit_price numeric)
      group by product_id having count(*)>1
    ) then
      raise exception 'No repitas productos dentro de un pedido; combina las cantidades';
    end if;

    -- A retry of the same original WhatsApp row is a no-op, including all ledgers.
    select id into v_sale_id
    from public.al_route_sales
    where idempotency_key=v_key;
    if v_sale_id is not null then
      v_duplicates := v_duplicates+1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'idempotency_key',v_key,'sale_id',v_sale_id,'duplicate',true
      ));
      continue;
    end if;

    -- Serialize route creation/mapping for the same truck/date/turn.
    perform pg_advisory_xact_lock(hashtextextended(p_truck_id::text||':'||v_route_date::text||':'||v_route_key,0));
    select route_id into v_route_id
    from public.al_whatsapp_import_routes
    where truck_id=p_truck_id and route_date=v_route_date and route_key=v_route_key
    for update;
    v_route_created := false;

    if v_route_id is null then
      if nullif(v_order->>'route_id','') is not null then
        v_route_id := (v_order->>'route_id')::uuid;
        select * into v_route
        from public.al_routes
        where id=v_route_id and truck_id=p_truck_id and route_date=v_route_date
        for update;
        if not found then raise exception 'La ruta seleccionada no corresponde al camión y fecha del pedido'; end if;
        if v_route.status<>'closed' then
          raise exception 'La importación histórica solo admite rutas cerradas';
        end if;
        if v_route.driver_id is distinct from p_driver_id then
          raise exception 'La ruta existente no está asignada al conductor seleccionado';
        end if;
      else
        if coalesce((v_order->>'create_route')::boolean,false) is not true then
          raise exception 'Debes elegir una ruta existente o confirmar la creación de una vuelta histórica';
        end if;
        insert into public.al_routes(
          truck_id,route_date,status,driver_id,helper_id,notes,created_by
        ) values (
          p_truck_id,v_route_date,'closed',p_driver_id,null,
          'Ruta histórica creada por importación WhatsApp. Inicio/cierre exactos y cierre de caja no suministrados.',
          v_uid
        ) returning id into v_route_id;
        v_route_created := true;
      end if;

      insert into public.al_whatsapp_import_routes(
        truck_id,route_date,route_key,route_id,created_by
      ) values (p_truck_id,v_route_date,v_route_key,v_route_id,v_uid)
      on conflict (truck_id,route_date,route_key) do nothing;

      select route_id into v_route_id
      from public.al_whatsapp_import_routes
      where truck_id=p_truck_id and route_date=v_route_date and route_key=v_route_key;
    end if;

    if nullif(v_order->>'route_id','') is not null
       and (v_order->>'route_id')::uuid is distinct from v_route_id then
      raise exception 'La clave de vuelta ya está vinculada a otra ruta; revisa la asignación antes de importar';
    end if;

    select * into v_route
    from public.al_routes
    where id=v_route_id and truck_id=p_truck_id and route_date=v_route_date
    for update;
    if not found or v_route.status<>'closed' then
      raise exception 'La ruta histórica vinculada no existe o no está cerrada';
    end if;
    if v_route.driver_id is distinct from p_driver_id then
      raise exception 'La ruta histórica no corresponde al conductor seleccionado';
    end if;

    -- Match customer by BOTH name and exact address. Same shop name at another address
    -- intentionally remains a distinct customer record.
    select c.id into v_customer_id
    from public.al_customers c
    join public.al_customer_addresses a on a.customer_id=c.id
    where c.active and a.active
      and lower(btrim(c.name))=lower(btrim(v_customer_name))
      and lower(btrim(a.address))=lower(btrim(v_address))
    order by c.created_at
    limit 1;
    if v_customer_id is null then
      insert into public.al_customers(name,customer_type,created_by)
      values(v_customer_name,'minimarket',v_uid)
      returning id into v_customer_id;
      insert into public.al_customer_addresses(customer_id,address,is_primary,active)
      values(v_customer_id,v_address,true,true);
    end if;
    select * into v_customer from public.al_customers where id=v_customer_id;

    v_total := 0;
    for v_item in
      select product_id,quantity,unit_price
      from jsonb_to_recordset(v_order->'items')
        as x(product_id uuid,quantity integer,unit_price numeric)
    loop
      if v_item.product_id is null or v_item.quantity is null or v_item.quantity<=0
         or v_item.unit_price is null or v_item.unit_price<0 then
        raise exception 'Hay un producto, cantidad o precio inválido en el pedido de %',v_customer_name;
      end if;
      select * into v_product
      from public.al_products
      where id=v_item.product_id and active;
      if not found then raise exception 'Uno de los productos no existe o está inactivo'; end if;
      v_total := v_total+(v_item.quantity*v_item.unit_price);
    end loop;
    if v_total<=0 then raise exception 'El total del pedido de % debe ser mayor que cero',v_customer_name; end if;
    if v_payment_amount>v_total then raise exception 'El pago supera el total del pedido de %',v_customer_name; end if;

    -- Check and lock truck stock before creating any ledger rows.
    for v_item in
      select product_id,sum(quantity)::integer quantity
      from jsonb_to_recordset(v_order->'items')
        as x(product_id uuid,quantity integer,unit_price numeric)
      group by product_id order by product_id
    loop
      perform pg_advisory_xact_lock(hashtextextended(v_item.product_id::text||v_location_id::text,0));
      select quantity into v_available
      from public.al_stock_balances
      where product_id=v_item.product_id and location_id=v_location_id;
      if coalesce(v_available,0)<v_item.quantity then
        select * into v_product from public.al_products where id=v_item.product_id;
        raise exception 'Stock insuficiente en % para importar %: disponible %, solicitado %',
          v_product.name,v_customer_name,coalesce(v_available,0),v_item.quantity;
      end if;
    end loop;

    insert into public.al_customer_charges(customer_id,description,amount,charged_at,created_by)
    values(v_customer_id,'Venta histórica WhatsApp · '||v_customer.name,v_total,v_occurred_at,v_uid)
    returning id into v_charge_id;

    insert into public.al_route_sales(
      route_id,truck_id,customer_id,address_snapshot,total,charge_id,notes,created_by,created_at,idempotency_key
    ) values (
      v_route_id,p_truck_id,v_customer_id,v_address,v_total,v_charge_id,
      concat_ws(E'\n',v_notes,'Importado desde WhatsApp · Fuente: '||v_source,
        'Mensaje original: '||v_raw_message),
      v_uid,v_occurred_at,v_key
    ) returning id into v_sale_id;

    for v_item in
      select product_id,quantity,unit_price
      from jsonb_to_recordset(v_order->'items')
        as x(product_id uuid,quantity integer,unit_price numeric)
    loop
      select * into v_product from public.al_products where id=v_item.product_id;
      insert into public.al_route_sale_items(sale_id,product_id,product_name,sku,quantity,unit_price)
      values(v_sale_id,v_product.id,v_product.name,v_product.sku,v_item.quantity,v_item.unit_price);
      insert into public.al_stock_movements(
        product_id,from_location_id,quantity,movement_type,reference_type,reference_id,
        created_by,created_at,reason,notes,idempotency_key
      ) values (
        v_product.id,v_location_id,v_item.quantity,'sale','route_sale',v_sale_id,
        v_uid,v_occurred_at,'adjustment','Venta histórica importada desde WhatsApp',
        'wa-stock:'||v_key||':'||v_product.id::text
      );
    end loop;

    -- Preserve the existing container ledger semantics when explicit quantities were supplied.
    if v_loaned>0 or v_returned>0 then
      select id into v_container_type_id
      from public.al_container_types
      where active and capacity_liters=20
      limit 1;
      if v_container_type_id is null then raise exception 'No existe el tipo de envase de 20 litros'; end if;
      if v_loaned>0 then
        select quantity into v_available
        from public.al_container_balances
        where container_type_id=v_container_type_id
          and location_id=v_location_id and container_state='full';
        if coalesce(v_available,0)<v_loaned then raise exception 'No hay suficientes envases llenos para registrar el préstamo'; end if;
        insert into public.al_container_movements(
          container_type_id,from_location_id,quantity,from_state,movement_type,reference_type,
          reference_id,truck_id,customer_id,created_by,created_at,notes
        ) values (
          v_container_type_id,v_location_id,v_loaned,'full','loaned','route_sale',
          v_sale_id,p_truck_id,v_customer_id,v_uid,v_occurred_at,'Préstamo importado desde WhatsApp'
        );
        insert into public.al_customer_container_loans(
          customer_id,container_type_id,quantity,modality,issued_at,returned_quantity,status,created_by,notes
        ) values (
          v_customer_id,v_container_type_id,v_loaned,'loan',v_occurred_at,0,'open',v_uid,
          'Préstamo importado desde WhatsApp'
        );
      end if;
      if v_returned>0 then
        v_to_return:=v_returned;
        for v_loan in
          select id,quantity,returned_quantity
          from public.al_customer_container_loans
          where customer_id=v_customer_id and container_type_id=v_container_type_id
            and status in ('open','partial')
          order by issued_at asc
          for update
        loop
          exit when v_to_return=0;
          v_take:=least(v_to_return,v_loan.quantity-v_loan.returned_quantity);
          update public.al_customer_container_loans
          set returned_quantity=returned_quantity+v_take,
              status=case when returned_quantity+v_take=quantity then 'returned' else 'partial' end
          where id=v_loan.id;
          v_to_return:=v_to_return-v_take;
        end loop;
        if v_to_return>0 then raise exception 'El cliente no tiene suficientes envases prestados pendientes de devolución'; end if;
        insert into public.al_container_movements(
          container_type_id,to_location_id,quantity,to_state,movement_type,reference_type,
          reference_id,truck_id,customer_id,created_by,created_at,notes
        ) values (
          v_container_type_id,v_location_id,v_returned,'empty','loan_return','route_sale',
          v_sale_id,p_truck_id,v_customer_id,v_uid,v_occurred_at,'Devolución importada desde WhatsApp'
        );
      end if;
    end if;

    if v_payment_amount>0 then
      if v_payment_method='cash' then
        insert into public.al_customer_payments(
          customer_id,amount,method,received_at,truck_id,reference,notes,received_by,idempotency_key
        ) values (
          v_customer_id,v_payment_amount,'cash',v_occurred_at,p_truck_id,
          nullif(btrim(v_order->>'payment_reference'),''),'Pago de venta histórica importada',v_uid,
          'wa-payment:'||v_key
        ) returning id into v_payment_id;
        insert into public.al_payment_allocations(payment_id,charge_id,amount)
        values(v_payment_id,v_charge_id,v_payment_amount);
        insert into public.al_cash_movements(
          truck_id,movement_type,direction,amount,method,reference_type,reference_id,
          notes,created_by,created_at,idempotency_key
        ) values (
          p_truck_id,'customer_payment','in',v_payment_amount,'cash','customer_payment',
          v_payment_id,'Pago de venta histórica importada',v_uid,v_occurred_at,'wa-cash:'||v_key
        );
        insert into public.al_route_sale_payments(
          sale_id,amount,method,status,reference,customer_payment_id,created_by,confirmed_by,
          created_at,confirmed_at
        ) values (
          v_sale_id,v_payment_amount,'cash','confirmed',
          nullif(btrim(v_order->>'payment_reference'),''),v_payment_id,v_uid,v_uid,
          v_occurred_at,v_occurred_at
        );
      else
        insert into public.al_route_sale_payments(
          sale_id,amount,method,status,reference,created_by,created_at
        ) values (
          v_sale_id,v_payment_amount,'bank_transfer','pending',
          nullif(btrim(v_order->>'payment_reference'),''),v_uid,v_occurred_at
        );
      end if;
    end if;

    insert into public.al_audit_events(
      actor_id,action,entity_table,entity_id,reason,before_data,after_data,created_at
    ) values (
      v_uid,'import_whatsapp_route_sale','al_route_sales',v_sale_id,
      'Importación histórica autorizada desde WhatsApp',
      null,
      jsonb_build_object(
        'route_id',v_route_id,'route_key',v_route_key,'route_date',v_route_date,
        'customer_id',v_customer_id,'customer_name',v_customer_name,'address',v_address,
        'total',v_total,'payment_amount',v_payment_amount,'payment_method',v_payment_method,
        'source',v_source,'original_message',v_raw_message,'idempotency_key',v_key,
        'route_created_by_import',v_route_created
      ),
      v_occurred_at
    );

    v_created:=v_created+1;
    v_results:=v_results||jsonb_build_array(jsonb_build_object(
      'idempotency_key',v_key,'sale_id',v_sale_id,'route_id',v_route_id,
      'total',v_total,'duplicate',false,'route_created',v_route_created
    ));
  end loop;

  return jsonb_build_object(
    'created',v_created,'duplicates',v_duplicates,'results',v_results,
    'atomic',true,'inventory_and_payments_recorded',true
  );
end;
$function$;

revoke all on function public.al_admin_import_whatsapp_route_sales(uuid,uuid,jsonb) from public, anon;
grant execute on function public.al_admin_import_whatsapp_route_sales(uuid,uuid,jsonb) to authenticated;
