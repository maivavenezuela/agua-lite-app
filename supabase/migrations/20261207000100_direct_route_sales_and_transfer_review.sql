
-- Direct route sales, product history and administrative transfer confirmation.
create table if not exists public.al_route_sales (
 id uuid primary key default gen_random_uuid(), route_id uuid not null references public.al_routes(id) on delete restrict,
 truck_id uuid not null references public.al_trucks(id) on delete restrict, customer_id uuid not null references public.al_customers(id) on delete restrict,
 address_snapshot text, total numeric(14,0) not null check(total>0), charge_id uuid references public.al_customer_charges(id) on delete restrict,
 notes text, created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(), idempotency_key text unique
);
create table if not exists public.al_route_sale_items (
 id uuid primary key default gen_random_uuid(), sale_id uuid not null references public.al_route_sales(id) on delete restrict,
 product_id uuid not null references public.al_products(id) on delete restrict, product_name text not null, sku text,
 quantity integer not null check(quantity>0), unit_price numeric(14,0) not null check(unit_price>=0),
 line_total numeric(14,0) generated always as (quantity*unit_price) stored
);
create table if not exists public.al_route_sale_payments (
 id uuid primary key default gen_random_uuid(), sale_id uuid not null references public.al_route_sales(id) on delete restrict,
 amount numeric(14,0) not null check(amount>0), method text not null check(method in ('cash','bank_transfer')),
 status text not null check(status in ('confirmed','pending','rejected')), reference text,
 customer_payment_id uuid references public.al_customer_payments(id) on delete restrict,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 confirmed_by uuid references auth.users(id) on delete set null, confirmed_at timestamptz, rejection_note text
);
create index if not exists al_route_sales_route_created_idx on public.al_route_sales(route_id,created_at desc);
create index if not exists al_route_sales_customer_created_idx on public.al_route_sales(customer_id,created_at desc);
create index if not exists al_route_sale_payments_status_idx on public.al_route_sale_payments(status,created_at desc);
create index if not exists al_route_sale_items_sale_idx on public.al_route_sale_items(sale_id);
alter table public.al_route_sales enable row level security;
alter table public.al_route_sale_items enable row level security;
alter table public.al_route_sale_payments enable row level security;
revoke all on public.al_route_sales,public.al_route_sale_items,public.al_route_sale_payments from anon,authenticated;
grant select on public.al_route_sales,public.al_route_sale_items,public.al_route_sale_payments to authenticated;
drop policy if exists al_route_sales_read on public.al_route_sales;
create policy al_route_sales_read on public.al_route_sales for select to authenticated using (
 private.al_has_role(array['admin','dispatch','finance']) or exists(select 1 from public.al_routes r where r.id=al_route_sales.route_id and (r.driver_id=auth.uid() or r.helper_id=auth.uid()))
);
drop policy if exists al_route_sale_items_read on public.al_route_sale_items;
create policy al_route_sale_items_read on public.al_route_sale_items for select to authenticated using (
 private.al_has_role(array['admin','dispatch','finance']) or exists(select 1 from public.al_route_sales s join public.al_routes r on r.id=s.route_id where s.id=al_route_sale_items.sale_id and (r.driver_id=auth.uid() or r.helper_id=auth.uid()))
);
drop policy if exists al_route_sale_payments_read on public.al_route_sale_payments;
create policy al_route_sale_payments_read on public.al_route_sale_payments for select to authenticated using (
 private.al_has_role(array['admin','dispatch','finance']) or exists(select 1 from public.al_route_sales s join public.al_routes r on r.id=s.route_id where s.id=al_route_sale_payments.sale_id and (r.driver_id=auth.uid() or r.helper_id=auth.uid()))
);

CREATE OR REPLACE FUNCTION public.al_create_route_sale(p_route_id uuid, p_customer_id uuid, p_customer_name text, p_address text, p_items jsonb, p_loaned_containers integer DEFAULT 0, p_returned_containers integer DEFAULT 0, p_payment_amount numeric DEFAULT 0, p_payment_method text DEFAULT 'cash'::text, p_payment_reference text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_idempotency_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid:=auth.uid(); v_route public.al_routes; v_customer_id uuid; v_customer public.al_customers;
 v_truck_location uuid; v_container_type_id uuid; v_sale_id uuid; v_charge_id uuid; v_total numeric(14,0):=0;
 v_item record; v_product public.al_products; v_available bigint; v_payment_id uuid; v_loan record; v_to_return integer; v_take integer;
begin
 if v_uid is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Debes indicar una ruta y al menos un producto'; end if;
 select * into v_route from public.al_routes where id=p_route_id for update;
 if not found or v_route.status<>'on_route' then raise exception 'La ruta no está activa'; end if;
 if not (private.al_has_role(array['admin','dispatch']) or v_route.driver_id=v_uid or v_route.helper_id=v_uid) then raise exception 'No tienes permiso para registrar ventas en esta ruta'; end if;
 if p_idempotency_key is not null then select id into v_sale_id from public.al_route_sales where idempotency_key=p_idempotency_key; if v_sale_id is not null then return jsonb_build_object('sale_id',v_sale_id,'duplicate',true); end if; end if;
 if p_customer_id is not null then
  select id into v_customer_id from public.al_customers where id=p_customer_id and active;
  if v_customer_id is null then raise exception 'Cliente no encontrado o inactivo'; end if;
 else
  if nullif(trim(coalesce(p_customer_name,'')),'') is null or nullif(trim(coalesce(p_address,'')),'') is null then raise exception 'Indica nombre y dirección del cliente'; end if;
  select id into v_customer_id from public.al_customers where active and lower(trim(name))=lower(trim(p_customer_name)) and customer_type='minimarket' order by created_at asc limit 1;
  if v_customer_id is null then insert into public.al_customers(name,customer_type,created_by) values(trim(p_customer_name),'minimarket',v_uid) returning id into v_customer_id; end if;
  if not exists(select 1 from public.al_customer_addresses where customer_id=v_customer_id and lower(trim(address))=lower(trim(p_address)) and active) then
   insert into public.al_customer_addresses(customer_id,address,is_primary,active)
   values(v_customer_id,trim(p_address),not exists(select 1 from public.al_customer_addresses where customer_id=v_customer_id and active),true);
  end if;
 end if;
 select * into v_customer from public.al_customers where id=v_customer_id;
 select id into v_truck_location from public.al_inventory_locations where truck_id=v_route.truck_id and active limit 1;
 if v_truck_location is null then raise exception 'El camión no tiene ubicación de inventario configurada'; end if;
 for v_item in select product_id,quantity,unit_price from jsonb_to_recordset(p_items) as x(product_id uuid,quantity integer,unit_price numeric) loop
  if v_item.quantity is null or v_item.quantity<=0 or v_item.unit_price is null or v_item.unit_price<0 then raise exception 'Cantidad o precio inválido'; end if;
  select * into v_product from public.al_products where id=v_item.product_id and active;
  if not found then raise exception 'Producto inexistente o inactivo'; end if;
  v_total:=v_total+(v_item.quantity*v_item.unit_price);
 end loop;
 for v_item in select product_id,sum(quantity)::integer as quantity from jsonb_to_recordset(p_items) as x(product_id uuid,quantity integer,unit_price numeric) group by product_id loop
  perform pg_advisory_xact_lock(hashtextextended(v_item.product_id::text||v_truck_location::text,0));
  select quantity into v_available from public.al_stock_balances where product_id=v_item.product_id and location_id=v_truck_location;
  if coalesce(v_available,0)<v_item.quantity then select * into v_product from public.al_products where id=v_item.product_id; raise exception 'Stock insuficiente en el camión: %',v_product.name; end if;
 end loop;
 if v_total<=0 then raise exception 'El total de la venta debe ser mayor que cero'; end if;
 if coalesce(p_loaned_containers,0)<0 or coalesce(p_returned_containers,0)<0 then raise exception 'Cantidad de bidones inválida'; end if;
 if coalesce(p_payment_amount,0)<0 or p_payment_amount>v_total then raise exception 'El pago no puede superar el total de la venta'; end if;
 if coalesce(p_payment_amount,0)>0 and (p_payment_method is null or p_payment_method not in ('cash','bank_transfer')) then raise exception 'Solo se permite efectivo o transferencia'; end if;
 insert into public.al_customer_charges(customer_id,description,amount,created_by) values(v_customer_id,'Venta directa en ruta · '||coalesce(v_customer.name,'Cliente'),v_total,v_uid) returning id into v_charge_id;
 insert into public.al_route_sales(route_id,truck_id,customer_id,address_snapshot,total,charge_id,notes,created_by,idempotency_key)
 values(p_route_id,v_route.truck_id,v_customer_id,nullif(trim(coalesce(p_address,'')),''),v_total,v_charge_id,nullif(trim(coalesce(p_notes,'')),''),v_uid,p_idempotency_key) returning id into v_sale_id;
 for v_item in select product_id,quantity,unit_price from jsonb_to_recordset(p_items) as x(product_id uuid,quantity integer,unit_price numeric) loop
  select * into v_product from public.al_products where id=v_item.product_id;
  insert into public.al_route_sale_items(sale_id,product_id,product_name,sku,quantity,unit_price) values(v_sale_id,v_product.id,v_product.name,v_product.sku,v_item.quantity,v_item.unit_price);
  insert into public.al_stock_movements(product_id,from_location_id,quantity,movement_type,reference_type,reference_id,created_by,notes)
  values(v_product.id,v_truck_location,v_item.quantity,'sale','route_sale',v_sale_id,v_uid,'Venta directa en ruta');
 end loop;
 if coalesce(p_loaned_containers,0)>0 or coalesce(p_returned_containers,0)>0 then
  select id into v_container_type_id from public.al_container_types where active and capacity_liters=20 limit 1;
  if v_container_type_id is null then raise exception 'No existe el tipo de botellón de 20 litros'; end if;
  if coalesce(p_loaned_containers,0)>0 then
   select quantity into v_available from public.al_container_balances where container_type_id=v_container_type_id and location_id=v_truck_location and container_state='full';
   if coalesce(v_available,0)<p_loaned_containers then raise exception 'No hay suficientes botellones llenos para prestar'; end if;
   insert into public.al_container_movements(container_type_id,from_location_id,quantity,from_state,movement_type,reference_type,reference_id,truck_id,customer_id,created_by,notes)
   values(v_container_type_id,v_truck_location,p_loaned_containers,'full','loaned','route_sale',v_sale_id,v_route.truck_id,v_customer_id,v_uid,'Préstamo registrado en venta directa');
   insert into public.al_customer_container_loans(customer_id,container_type_id,quantity,modality,returned_quantity,status,created_by,notes)
   values(v_customer_id,v_container_type_id,p_loaned_containers,'loan',0,'open',v_uid,'Préstamo registrado en ruta');
  end if;
  if coalesce(p_returned_containers,0)>0 then
   v_to_return:=p_returned_containers;
   for v_loan in select id,quantity,returned_quantity from public.al_customer_container_loans where customer_id=v_customer_id and container_type_id=v_container_type_id and status in ('open','partial') order by issued_at asc for update loop
    exit when v_to_return=0;
    v_take:=least(v_to_return,v_loan.quantity-v_loan.returned_quantity);
    update public.al_customer_container_loans set returned_quantity=returned_quantity+v_take,status=case when returned_quantity+v_take=quantity then 'returned' else 'partial' end where id=v_loan.id;
    v_to_return:=v_to_return-v_take;
   end loop;
   if v_to_return>0 then raise exception 'El cliente no tiene tantos bidones prestados pendientes de devolución'; end if;
   insert into public.al_container_movements(container_type_id,to_location_id,quantity,to_state,movement_type,reference_type,reference_id,truck_id,customer_id,created_by,notes)
   values(v_container_type_id,v_truck_location,p_returned_containers,'empty','loan_return','route_sale',v_sale_id,v_route.truck_id,v_customer_id,v_uid,'Devolución de bidones prestados');
  end if;
 end if;
 if coalesce(p_payment_amount,0)>0 then
  if p_payment_method='cash' then
   insert into public.al_customer_payments(customer_id,amount,method,truck_id,reference,notes,received_by,idempotency_key)
   values(v_customer_id,p_payment_amount,'cash',v_route.truck_id,nullif(trim(coalesce(p_payment_reference,'')),''),'Venta directa en ruta',v_uid,'route-sale:'||v_sale_id::text||':cash')
   returning id into v_payment_id;
   insert into public.al_payment_allocations(payment_id,charge_id,amount) values(v_payment_id,v_charge_id,p_payment_amount);
   insert into public.al_cash_movements(truck_id,movement_type,direction,amount,method,reference_type,reference_id,created_by,idempotency_key,notes)
   values(v_route.truck_id,'customer_payment','in',p_payment_amount,'cash','customer_payment',v_payment_id,v_uid,'route-sale-cash:'||v_sale_id::text,'Venta directa en ruta');
   insert into public.al_route_sale_payments(sale_id,amount,method,status,reference,customer_payment_id,created_by,confirmed_by,confirmed_at)
   values(v_sale_id,p_payment_amount,'cash','confirmed',nullif(trim(coalesce(p_payment_reference,'')),''),v_payment_id,v_uid,v_uid,now());
  else
   insert into public.al_route_sale_payments(sale_id,amount,method,status,reference,created_by)
   values(v_sale_id,p_payment_amount,'bank_transfer','pending',nullif(trim(coalesce(p_payment_reference,'')),''),v_uid);
  end if;
 end if;
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
 values(v_uid,'create_route_sale','al_route_sales',v_sale_id,jsonb_build_object('route_id',p_route_id,'customer_id',v_customer_id,'total',v_total,'payment_amount',coalesce(p_payment_amount,0),'payment_method',p_payment_method));
 return jsonb_build_object('sale_id',v_sale_id,'total',v_total,'payment_status',case when coalesce(p_payment_amount,0)=0 then 'credit' when p_payment_method='bank_transfer' then 'pending_confirmation' else 'confirmed' end,'duplicate',false);
end;
$function$

revoke all on function public.al_create_route_sale(uuid,uuid,text,text,jsonb,integer,integer,numeric,text,text,text,text) from public,anon;
grant execute on function public.al_create_route_sale(uuid,uuid,text,text,jsonb,integer,integer,numeric,text,text,text,text) to authenticated;
CREATE OR REPLACE FUNCTION public.al_admin_confirm_route_sale_payment(p_payment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_payment public.al_route_sale_payments; v_sale public.al_route_sales; v_customer_payment_id uuid;
begin
 if auth.uid() is null or not private.al_has_role(array['admin','finance']) then raise exception 'Solo administración o finanzas puede confirmar transferencias'; end if;
 select * into v_payment from public.al_route_sale_payments where id=p_payment_id for update;
 if not found then raise exception 'Pago no encontrado'; end if;
 if v_payment.status='confirmed' then return jsonb_build_object('confirmed',true,'duplicate',true); end if;
 if v_payment.status<>'pending' or v_payment.method<>'bank_transfer' then raise exception 'Este pago no está pendiente de confirmación'; end if;
 select * into v_sale from public.al_route_sales where id=v_payment.sale_id for update;
 insert into public.al_customer_payments(customer_id,amount,method,truck_id,reference,notes,received_by,idempotency_key)
 values(v_sale.customer_id,v_payment.amount,'bank_transfer',v_sale.truck_id,v_payment.reference,'Transferencia confirmada desde venta directa en ruta',v_payment.created_by,'route-sale-transfer:'||v_payment.id::text)
 returning id into v_customer_payment_id;
 insert into public.al_payment_allocations(payment_id,charge_id,amount) values(v_customer_payment_id,v_sale.charge_id,v_payment.amount);
 insert into public.al_cash_movements(truck_id,movement_type,direction,amount,method,reference_type,reference_id,created_by,idempotency_key,notes)
 values(v_sale.truck_id,'customer_payment','in',v_payment.amount,'bank_transfer','customer_payment',v_customer_payment_id,auth.uid(),'route-sale-transfer-cash:'||v_payment.id::text,'Transferencia validada por administración');
 update public.al_route_sale_payments set status='confirmed',customer_payment_id=v_customer_payment_id,confirmed_by=auth.uid(),confirmed_at=now() where id=p_payment_id;
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data) values(auth.uid(),'confirm_route_sale_transfer','al_route_sale_payments',p_payment_id,jsonb_build_object('sale_id',v_sale.id,'amount',v_payment.amount));
 return jsonb_build_object('confirmed',true,'customer_payment_id',v_customer_payment_id,'duplicate',false);
end;
$function$

revoke all on function public.al_admin_confirm_route_sale_payment(uuid) from public,anon;
grant execute on function public.al_admin_confirm_route_sale_payment(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.al_admin_route_sales()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 if auth.uid() is null or not private.al_has_role(array['admin','finance','dispatch']) then raise exception 'No tienes permiso para consultar las ventas de ruta'; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',s.id,'route_id',s.route_id,'truck_id',s.truck_id,'customer_id',s.customer_id,'customer_name',c.name,'address',s.address_snapshot,
  'total',s.total,'notes',s.notes,'created_at',s.created_at,'created_by',s.created_by,'route_date',r.route_date,'route_status',r.status,
  'truck_label',t.label,'driver_name',coalesce(du.raw_user_meta_data->>'full_name',du.email),'helper_name',coalesce(hu.raw_user_meta_data->>'full_name',hu.email),
  'items',(select coalesce(jsonb_agg(jsonb_build_object('product_name',i.product_name,'sku',i.sku,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total) order by i.product_name),'[]'::jsonb) from public.al_route_sale_items i where i.sale_id=s.id),
  'payments',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'amount',p.amount,'method',p.method,'status',p.status,'reference',p.reference,'created_at',p.created_at,'confirmed_at',p.confirmed_at,'created_by',p.created_by,'confirmed_by',p.confirmed_by) order by p.created_at),'[]'::jsonb) from public.al_route_sale_payments p where p.sale_id=s.id)
 ) order by s.created_at desc),'[]'::jsonb) into v_result
 from public.al_route_sales s join public.al_customers c on c.id=s.customer_id join public.al_routes r on r.id=s.route_id join public.al_trucks t on t.id=s.truck_id
 left join auth.users du on du.id=r.driver_id left join auth.users hu on hu.id=r.helper_id;
 return v_result;
end;
$function$

revoke all on function public.al_admin_route_sales() from public,anon;
grant execute on function public.al_admin_route_sales() to authenticated;
