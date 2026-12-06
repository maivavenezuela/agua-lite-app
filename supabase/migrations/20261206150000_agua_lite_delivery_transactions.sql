-- Agua Lite delivery, container exchange and payment transaction v1.5
create or replace function public.al_register_delivery(
 p_order_id uuid,
 p_truck_id uuid,
 p_items jsonb,
 p_containers jsonb default '[]'::jsonb,
 p_payments jsonb default '[]'::jsonb,
 p_notes text default null,
 p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_order public.al_orders;
 v_truck_location uuid;
 v_delivery_id uuid;
 v_charge_id uuid;
 v_item record;
 v_order_item public.al_order_items;
 v_already_delivered integer;
 v_available integer;
 v_amount numeric(14,0):=0;
 v_paid numeric(14,0):=0;
 v_payment record;
 v_payment_id uuid;
 v_container record;
 v_customer public.al_customers;
 v_new_status text;
 v_remaining integer;
 v_loan record;
 v_due_to_loan integer;
 v_loan_id uuid;
begin
 if auth.uid() is null or not (
  private.al_has_role(array['admin','dispatch'])
  or exists(
   select 1 from public.al_truck_assignments ta
   where ta.truck_id=p_truck_id and ta.user_id=auth.uid()
    and ta.ends_at is null and ta.assignment_role in ('driver','helper')
  )
 ) then raise exception 'No tienes permiso para registrar esta entrega'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_typeof(coalesce(p_containers,'[]'::jsonb))<>'array'
  or jsonb_typeof(coalesce(p_payments,'[]'::jsonb))<>'array' then
  raise exception 'Productos, envases y pagos deben enviarse como listas';
 end if;
 if p_idempotency_key is not null then
  select id into v_delivery_id from public.al_deliveries where idempotency_key=p_idempotency_key;
  if v_delivery_id is not null then return jsonb_build_object('delivery_id',v_delivery_id,'duplicate',true); end if;
 end if;
 select * into v_order from public.al_orders where id=p_order_id for update;
 if not found or v_order.status in ('delivered','cancelled') then raise exception 'Pedido inexistente o cerrado'; end if;
 select * into v_customer from public.al_customers where id=v_order.customer_id;
 if not found then raise exception 'Cliente del pedido no encontrado'; end if;
 select id into v_truck_location from public.al_inventory_locations where truck_id=p_truck_id;
 if v_truck_location is null then raise exception 'Ubicación del camión no configurada'; end if;

 insert into public.al_deliveries(order_id,truck_id,customer_id,status,notes,created_by,idempotency_key)
 values(p_order_id,p_truck_id,v_order.customer_id,'partial',nullif(trim(coalesce(p_notes,'')),''),auth.uid(),p_idempotency_key)
 returning id into v_delivery_id;

 for v_item in
  select order_item_id,quantity_delivered,quantity_failed
  from jsonb_to_recordset(p_items) as x(order_item_id uuid,quantity_delivered integer,quantity_failed integer)
 loop
  if coalesce(v_item.quantity_delivered,-1)<0 or coalesce(v_item.quantity_failed,-1)<0
   or v_item.quantity_delivered+v_item.quantity_failed=0 then
   raise exception 'Cantidad entregada/no entregada inválida';
  end if;
  select * into v_order_item from public.al_order_items where id=v_item.order_item_id and order_id=p_order_id;
  if not found then raise exception 'Una línea no pertenece a este pedido'; end if;
  select coalesce(sum(quantity_delivered),0)::integer into v_already_delivered
  from public.al_delivery_items di join public.al_deliveries d on d.id=di.delivery_id
  where di.order_item_id=v_order_item.id;
  if v_already_delivered+v_item.quantity_delivered+v_item.quantity_failed+0 > v_order_item.quantity then
   raise exception 'La cantidad registrada supera lo solicitado';
  end if;
  if v_item.quantity_delivered>0 then
   perform pg_advisory_xact_lock(hashtextextended(v_order_item.product_id::text||v_truck_location::text,0));
   select quantity into v_available from public.al_stock_balances
   where product_id=v_order_item.product_id and location_id=v_truck_location;
   if coalesce(v_available,0)<v_item.quantity_delivered then raise exception 'Stock insuficiente en el camión para un producto'; end if;
   insert into public.al_stock_movements(product_id,from_location_id,to_location_id,quantity,movement_type,reference_type,reference_id,created_by)
   values(v_order_item.product_id,v_truck_location,null,v_item.quantity_delivered,'sale','delivery',v_delivery_id,auth.uid());
   v_amount:=v_amount+(v_item.quantity_delivered*v_order_item.unit_price);
  end if;
  insert into public.al_delivery_items(delivery_id,order_item_id,product_id,quantity_delivered,quantity_failed)
  values(v_delivery_id,v_order_item.id,v_order_item.product_id,v_item.quantity_delivered,v_item.quantity_failed);
 end loop;

 for v_container in
  select container_type_id,
   sum(full_delivered)::integer as full_delivered,
   sum(empty_collected)::integer as empty_collected,
   sum(damaged_collected)::integer as damaged_collected
  from jsonb_to_recordset(coalesce(p_containers,'[]'::jsonb)) as x(
   container_type_id uuid,full_delivered integer,empty_collected integer,damaged_collected integer
  )
  group by container_type_id
 loop
  if least(coalesce(v_container.full_delivered,-1),coalesce(v_container.empty_collected,-1),coalesce(v_container.damaged_collected,-1))<0 then
   raise exception 'Cantidad de envases inválida';
  end if;
  if v_container.full_delivered>0 then
   perform pg_advisory_xact_lock(hashtextextended(v_container.container_type_id::text||v_truck_location::text||'full',0));
   select quantity into v_available from public.al_container_balances
   where container_type_id=v_container.container_type_id and location_id=v_truck_location and container_state='full';
   if coalesce(v_available,0)<v_container.full_delivered then raise exception 'No hay suficientes botellones llenos en el camión'; end if;
   insert into public.al_container_movements(container_type_id,from_location_id,quantity,from_state,movement_type,reference_type,reference_id,truck_id,customer_id,created_by)
   values(v_container.container_type_id,v_truck_location,v_container.full_delivered,'full','delivered','delivery',v_delivery_id,p_truck_id,v_order.customer_id,auth.uid());
  end if;
  if v_container.empty_collected>0 then
   insert into public.al_container_movements(container_type_id,to_location_id,quantity,to_state,movement_type,reference_type,reference_id,truck_id,customer_id,created_by)
   values(v_container.container_type_id,v_truck_location,v_container.empty_collected,'empty','empty_collected','delivery',v_delivery_id,p_truck_id,v_order.customer_id,auth.uid());
  end if;
  if v_container.damaged_collected>0 then
   insert into public.al_container_movements(container_type_id,to_location_id,quantity,to_state,movement_type,reference_type,reference_id,truck_id,customer_id,created_by)
   values(v_container.container_type_id,v_truck_location,v_container.damaged_collected,'damaged','damaged','delivery',v_delivery_id,p_truck_id,v_order.customer_id,auth.uid());
  end if;

  v_remaining:=greatest(0,v_container.full_delivered-v_container.empty_collected);
  if v_remaining>0 then
   insert into public.al_customer_container_loans(customer_id,container_type_id,quantity,modality,returned_quantity,status,created_by)
   values(v_order.customer_id,v_container.container_type_id,v_remaining,'loan',0,'open',auth.uid());
  end if;
  if v_container.empty_collected>0 then
   v_due_to_loan:=v_container.empty_collected;
   for v_loan in
    select id,quantity,returned_quantity from public.al_customer_container_loans
    where customer_id=v_order.customer_id and container_type_id=v_container.container_type_id and status in ('open','partial')
    order by issued_at asc for update
   loop
    exit when v_due_to_loan=0;
    v_remaining:=least(v_due_to_loan,v_loan.quantity-v_loan.returned_quantity);
    update public.al_customer_container_loans
     set returned_quantity=returned_quantity+v_remaining,
      status=case when returned_quantity+v_remaining=quantity then 'returned' else 'partial' end
     where id=v_loan.id;
    v_due_to_loan:=v_due_to_loan-v_remaining;
   end loop;
  end if;
  insert into public.al_delivery_containers(delivery_id,container_type_id,full_delivered,empty_collected,damaged_collected)
  values(v_delivery_id,v_container.container_type_id,v_container.full_delivered,v_container.empty_collected,v_container.damaged_collected);
 end loop;

 if v_amount>0 then
  insert into public.al_customer_charges(customer_id,order_id,delivery_id,description,amount,created_by)
  values(v_order.customer_id,p_order_id,v_delivery_id,'Entrega pedido #'||v_order.order_number,v_amount,auth.uid())
  returning id into v_charge_id;
 end if;
 for v_payment in
  select amount,method,reference
  from jsonb_to_recordset(coalesce(p_payments,'[]'::jsonb)) as x(amount numeric,method text,reference text)
 loop
  if v_payment.amount is null or v_payment.amount<=0 or v_payment.method not in ('cash','bank_transfer','other') then
   raise exception 'Pago inválido';
  end if;
  v_paid:=v_paid+v_payment.amount;
 end loop;
 if v_paid>v_amount then raise exception 'El pago supera el valor de los productos entregados'; end if;
 if v_paid>0 and v_charge_id is null then raise exception 'No existe cargo al cual aplicar el pago'; end if;

 for v_payment in
  select amount,method,reference
  from jsonb_to_recordset(coalesce(p_payments,'[]'::jsonb)) as x(amount numeric,method text,reference text)
 loop
  insert into public.al_customer_payments(customer_id,amount,method,truck_id,reference,received_by,idempotency_key)
  values(v_order.customer_id,v_payment.amount,v_payment.method,p_truck_id,v_payment.reference,auth.uid(),
   case when p_idempotency_key is null then null else p_idempotency_key||':'||v_delivery_id::text||':'||v_payment.method||':'||v_payment.amount::text end)
  returning id into v_payment_id;
  insert into public.al_payment_allocations(payment_id,charge_id,amount)
  values(v_payment_id,v_charge_id,v_payment.amount);
  insert into public.al_cash_movements(truck_id,movement_type,direction,amount,method,reference_type,reference_id,created_by,idempotency_key)
  values(p_truck_id,'customer_payment','in',v_payment.amount,v_payment.method,'customer_payment',v_payment_id,auth.uid(),
   case when p_idempotency_key is null then null else p_idempotency_key||':cash:'||v_payment_id::text end);
 end loop;

 if v_amount=0 then
  v_new_status:='not_delivered';
 elsif exists(
  select 1 from public.al_order_items oi
  where oi.order_id=p_order_id and oi.quantity>
   coalesce((select sum(di.quantity_delivered) from public.al_delivery_items di join public.al_deliveries d on d.id=di.delivery_id where di.order_item_id=oi.id),0)
 ) then v_new_status:='partially_delivered';
 else v_new_status:='delivered';
 end if;
 update public.al_deliveries set status=case when v_amount=0 then 'failed' when v_new_status='delivered' then 'complete' else 'partial' end where id=v_delivery_id;
 update public.al_orders set status=v_new_status,updated_at=now() where id=p_order_id;
 insert into public.al_order_events(order_id,from_status,to_status,reason,created_by)
 values(p_order_id,v_order.status,v_new_status,'Entrega registrada',auth.uid());
 insert into public.al_audit_events(actor_id,action,entity_table,entity_id,after_data)
 values(auth.uid(),'register_delivery','al_deliveries',v_delivery_id,jsonb_build_object('order_id',p_order_id,'amount_charged',v_amount,'amount_paid',v_paid));
 return jsonb_build_object('delivery_id',v_delivery_id,'amount_charged',v_amount,'amount_paid',v_paid,'order_status',v_new_status,'duplicate',false);
end;
$$;
revoke all on function public.al_register_delivery(uuid,uuid,jsonb,jsonb,jsonb,text,text) from public, anon;
grant execute on function public.al_register_delivery(uuid,uuid,jsonb,jsonb,jsonb,text,text) to authenticated;
