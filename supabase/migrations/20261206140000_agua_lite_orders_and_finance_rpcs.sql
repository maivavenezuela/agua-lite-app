-- Agua Lite order creation and finance RPCs v1.4
alter table public.al_orders add column if not exists idempotency_key text unique;

create or replace function public.al_create_order(
 p_customer_id uuid,
 p_items jsonb,
 p_address_id uuid default null,
 p_requested_for timestamptz default null,
 p_channel text default 'manual',
 p_notes text default null,
 p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_customer public.al_customers;
 v_order_id uuid;
 v_item record;
 v_price numeric(14,0);
 v_subtotal numeric(14,0):=0;
begin
 if auth.uid() is null or not private.al_has_role(array['admin','dispatch']) then
  raise exception 'No tienes permiso para crear pedidos';
 end if;
 if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items)=0 then
  raise exception 'El pedido debe incluir al menos un producto';
 end if;
 if p_channel not in ('manual','phone','whatsapp','recurring','other') then
  raise exception 'Canal de pedido inválido';
 end if;
 if p_idempotency_key is not null then
  select id into v_order_id from public.al_orders where idempotency_key=p_idempotency_key;
  if v_order_id is not null then return jsonb_build_object('order_id',v_order_id,'duplicate',true); end if;
 end if;
 select * into v_customer from public.al_customers where id=p_customer_id and active for share;
 if not found then raise exception 'Cliente no encontrado o inactivo'; end if;
 if p_address_id is not null and not exists(select 1 from public.al_customer_addresses where id=p_address_id and customer_id=p_customer_id and active) then
  raise exception 'La dirección no pertenece al cliente o está inactiva';
 end if;

 insert into public.al_orders(customer_id,address_id,requested_for,channel,notes,created_by,idempotency_key)
 values(p_customer_id,p_address_id,p_requested_for,p_channel,nullif(trim(coalesce(p_notes,'')),''),auth.uid(),p_idempotency_key)
 returning id into v_order_id;

 for v_item in
  select product_id,quantity
  from jsonb_to_recordset(p_items) as x(product_id uuid,quantity integer)
 loop
  if v_item.quantity is null or v_item.quantity <= 0 then raise exception 'Cantidad de pedido inválida'; end if;
  if not exists(select 1 from public.al_products where id=v_item.product_id and active) then
   raise exception 'Producto inexistente o inactivo';
  end if;
  v_price:=public.al_get_price(v_customer.customer_type,v_item.product_id,v_item.quantity,current_date);
  if v_price is null then
   raise exception 'No existe una tarifa configurada para uno de los productos y cantidades solicitadas';
  end if;
  insert into public.al_order_items(order_id,product_id,quantity,unit_price,line_total)
  values(v_order_id,v_item.product_id,v_item.quantity,v_price,v_item.quantity*v_price);
  v_subtotal:=v_subtotal+(v_item.quantity*v_price);
 end loop;

 update public.al_orders set subtotal=v_subtotal,total=v_subtotal,status='pending' where id=v_order_id;
 insert into public.al_order_events(order_id,from_status,to_status,reason,created_by)
 values(v_order_id,null,'pending','Pedido creado',auth.uid());
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
 values(auth.uid(),'create_order','al_orders',v_order_id,jsonb_build_object('customer_id',p_customer_id,'total',v_subtotal));
 return jsonb_build_object('order_id',v_order_id,'total',v_subtotal,'duplicate',false);
end;
$$;
revoke all on function public.al_create_order(uuid,jsonb,uuid,timestamptz,text,text,text) from public, anon;
grant execute on function public.al_create_order(uuid,jsonb,uuid,timestamptz,text,text,text) to authenticated;

create or replace function public.al_record_expense(
 p_category_id uuid,
 p_amount numeric,
 p_description text,
 p_truck_id uuid default null,
 p_payment_method text default null,
 p_paid boolean default true,
 p_expense_date timestamptz default now(),
 p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_expense_id uuid;
begin
 if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
 if not (
  private.al_has_role(array['admin','finance'])
  or (p_truck_id is not null and exists(
   select 1 from public.al_truck_assignments ta
   where ta.truck_id=p_truck_id and ta.user_id=auth.uid()
    and ta.assignment_role='driver' and ta.ends_at is null
  ))
 ) then raise exception 'No tienes permiso para registrar este gasto'; end if;
 if p_amount is null or p_amount<=0 then raise exception 'El monto debe ser mayor que cero'; end if;
 if nullif(trim(coalesce(p_description,'')),'') is null then raise exception 'Describe el gasto'; end if;
 if not exists(select 1 from public.al_expense_categories where id=p_category_id and active) then
  raise exception 'Categoría de gasto inválida';
 end if;
 if p_paid and p_payment_method not in ('cash','bank_transfer','other') then
  raise exception 'Indica el método de pago';
 end if;
 if p_idempotency_key is not null then
  select id into v_expense_id from public.al_expenses where idempotency_key=p_idempotency_key;
  if v_expense_id is not null then return v_expense_id; end if;
 end if;
 insert into public.al_expenses(category_id,truck_id,amount,expense_date,description,payment_method,paid,created_by,idempotency_key)
 values(p_category_id,p_truck_id,p_amount,p_expense_date,trim(p_description),p_payment_method,p_paid,auth.uid(),p_idempotency_key)
 returning id into v_expense_id;
 if p_paid then
  insert into public.al_cash_movements(truck_id,movement_type,direction,amount,method,reference_type,reference_id,created_by,idempotency_key)
  values(p_truck_id,'expense','out',p_amount,p_payment_method,'expense',v_expense_id,auth.uid(),
   case when p_idempotency_key is null then null else p_idempotency_key||':cash' end);
 end if;
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
 values(auth.uid(),'record_expense','al_expenses',v_expense_id,jsonb_build_object('amount',p_amount,'truck_id',p_truck_id));
 return v_expense_id;
end;
$$;
revoke all on function public.al_record_expense(uuid,numeric,text,uuid,text,boolean,timestamptz,text) from public, anon;
grant execute on function public.al_record_expense(uuid,numeric,text,uuid,text,boolean,timestamptz,text) to authenticated;

create or replace function public.al_record_customer_payment(
 p_customer_id uuid,
 p_amount numeric,
 p_method text,
 p_truck_id uuid default null,
 p_reference text default null,
 p_notes text default null,
 p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_payment_id uuid;
 v_remaining numeric(14,0);
 v_due numeric(14,0);
 v_charge record;
begin
 if auth.uid() is null or not (
  private.al_has_role(array['admin','finance','dispatch'])
  or (p_truck_id is not null and exists(
   select 1 from public.al_truck_assignments ta
   where ta.truck_id=p_truck_id and ta.user_id=auth.uid()
    and ta.assignment_role='driver' and ta.ends_at is null
  ))
 ) then raise exception 'No tienes permiso para registrar este cobro'; end if;
 if p_amount is null or p_amount<=0 then raise exception 'El pago debe ser mayor que cero'; end if;
 if p_method not in ('cash','bank_transfer','other') then raise exception 'Método de pago inválido'; end if;
 if not exists(select 1 from public.al_customers where id=p_customer_id and active) then raise exception 'Cliente no encontrado'; end if;
 if p_idempotency_key is not null then
  select id into v_payment_id from public.al_customer_payments where idempotency_key=p_idempotency_key;
  if v_payment_id is not null then return jsonb_build_object('payment_id',v_payment_id,'duplicate',true); end if;
 end if;

 select coalesce(sum(ch.amount - coalesce(ap.applied,0)),0)
 into v_due
 from public.al_customer_charges ch
 left join (
  select charge_id,sum(amount) as applied from public.al_payment_allocations group by charge_id
 ) ap on ap.charge_id=ch.id
 where ch.customer_id=p_customer_id;
 if p_amount>v_due then raise exception 'El pago supera la deuda pendiente. Usa el cobro de una entrega para pagos de pedidos nuevos'; end if;

 insert into public.al_customer_payments(customer_id,amount,method,truck_id,reference,notes,received_by,idempotency_key)
 values(p_customer_id,p_amount,p_method,p_truck_id,nullif(trim(coalesce(p_reference,'')),''),nullif(trim(coalesce(p_notes,'')),''),auth.uid(),p_idempotency_key)
 returning id into v_payment_id;

 v_remaining:=p_amount;
 for v_charge in
  select ch.id, ch.amount-coalesce(ap.applied,0) as outstanding
  from public.al_customer_charges ch
  left join (
   select charge_id,sum(amount) as applied from public.al_payment_allocations group by charge_id
  ) ap on ap.charge_id=ch.id
  where ch.customer_id=p_customer_id and ch.amount>coalesce(ap.applied,0)
  order by ch.charged_at asc, ch.id
 loop
  exit when v_remaining=0;
  v_due:=least(v_remaining,v_charge.outstanding);
  insert into public.al_payment_allocations(payment_id,charge_id,amount)
  values(v_payment_id,v_charge.id,v_due);
  v_remaining:=v_remaining-v_due;
 end loop;

 insert into public.al_cash_movements(truck_id,movement_type,direction,amount,method,reference_type,reference_id,created_by,idempotency_key)
 values(p_truck_id,'customer_payment','in',p_amount,p_method,'customer_payment',v_payment_id,auth.uid(),
  case when p_idempotency_key is null then null else p_idempotency_key||':cash' end);
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
 values(auth.uid(),'record_customer_payment','al_customer_payments',v_payment_id,jsonb_build_object('customer_id',p_customer_id,'amount',p_amount));
 return jsonb_build_object('payment_id',v_payment_id,'applied_amount',p_amount,'duplicate',false);
end;
$$;
revoke all on function public.al_record_customer_payment(uuid,numeric,text,uuid,text,text,text) from public, anon;
grant execute on function public.al_record_customer_payment(uuid,numeric,text,uuid,text,text,text) to authenticated;
