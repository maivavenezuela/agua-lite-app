-- Agua Lite hardening and read models v1.1
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.al_has_role(roles text[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
 select exists (
   select 1 from public.al_user_roles ur
   where ur.user_id = (select auth.uid()) and ur.role_code = any(roles)
 );
$$;
revoke all on function private.al_has_role(text[]) from public, anon;
grant execute on function private.al_has_role(text[]) to authenticated;

-- Drop old policies before replacing the helper function they depend on.
do $$
declare t text;
begin
 foreach t in array array[
 'al_user_roles','al_zones','al_customers','al_customer_addresses','al_product_categories','al_products',
 'al_price_lists','al_price_rules','al_trucks','al_truck_assignments','al_inventory_locations',
 'al_stock_movements','al_container_types','al_container_movements','al_customer_container_loans',
 'al_orders','al_order_items','al_order_events','al_routes','al_route_orders','al_deliveries',
 'al_delivery_items','al_delivery_containers','al_customer_charges','al_customer_payments',
 'al_payment_allocations','al_cash_movements','al_expense_categories','al_expenses','al_suppliers',
 'al_purchases','al_purchase_items','al_supplier_payments','al_supplier_payment_allocations',
 'al_obligations','al_obligation_installments','al_obligation_payments','al_truck_closings',
 'al_closing_container_counts','al_audit_events','al_attachments'
 ] loop
  execute format('drop policy if exists staff_select on public.%I',t);
  execute format('drop policy if exists admin_manage on public.%I',t);
 end loop;
end $$;

-- Move internal role catalogue and helper out of the exposed API schema.
drop function if exists public.al_has_role(text[]);
alter table public.al_roles set schema private;

-- Recreate non-overlapping staff/admin policies using the private helper.
do $$
declare t text;
begin
 foreach t in array array[
 'al_user_roles','al_zones','al_customers','al_customer_addresses','al_product_categories','al_products',
 'al_price_lists','al_price_rules','al_trucks','al_truck_assignments','al_inventory_locations',
 'al_stock_movements','al_container_types','al_container_movements','al_customer_container_loans',
 'al_orders','al_order_items','al_order_events','al_routes','al_route_orders','al_deliveries',
 'al_delivery_items','al_customer_charges','al_customer_payments','al_payment_allocations',
 'al_cash_movements','al_expense_categories','al_expenses','al_suppliers','al_purchases',
 'al_purchase_items','al_supplier_payments','al_supplier_payment_allocations','al_obligations',
 'al_obligation_installments','al_obligation_payments','al_truck_closings',
 'al_closing_container_counts','al_audit_events','al_attachments'
 ] loop
  execute format(
   'create policy staff_select on public.%I for select to authenticated using (private.al_has_role(array[''dispatch'',''finance'',''plant_supervisor'']))',
   t
  );
  execute format(
   'create policy admin_manage on public.%I for all to authenticated using (private.al_has_role(array[''admin''])) with check (private.al_has_role(array[''admin'']))',
   t
  );
 end loop;
end $$;

create or replace view public.al_stock_balances
with (security_invoker = true)
as
select
 p.id as product_id,
 p.sku,
 p.name as product_name,
 l.id as location_id,
 l.code as location_code,
 l.name as location_name,
 coalesce(sum(case when sm.to_location_id = l.id then sm.quantity else 0 end),0)
 - coalesce(sum(case when sm.from_location_id = l.id then sm.quantity else 0 end),0) as quantity
from public.al_products p
cross join public.al_inventory_locations l
left join public.al_stock_movements sm
 on sm.product_id = p.id
 and (sm.from_location_id = l.id or sm.to_location_id = l.id)
group by p.id,p.sku,p.name,l.id,l.code,l.name;

create or replace view public.al_container_balances
with (security_invoker = true)
as
select
 ct.id as container_type_id,
 ct.code as container_code,
 ct.name as container_name,
 l.id as location_id,
 l.code as location_code,
 l.name as location_name,
 state.container_state,
 coalesce(sum(case when cm.to_location_id = l.id and cm.to_state = state.container_state then cm.quantity else 0 end),0)
 - coalesce(sum(case when cm.from_location_id = l.id and cm.from_state = state.container_state then cm.quantity else 0 end),0) as quantity
from public.al_container_types ct
cross join public.al_inventory_locations l
cross join (values ('full'::text),('empty'::text),('damaged'::text)) as state(container_state)
left join public.al_container_movements cm
 on cm.container_type_id = ct.id
 and (cm.from_location_id = l.id or cm.to_location_id = l.id)
group by ct.id,ct.code,ct.name,l.id,l.code,l.name,state.container_state;

create or replace view public.al_customer_balances
with (security_invoker = true)
as
select
 c.id as customer_id,
 c.name,
 coalesce(ch.charged,0) as total_charged,
 coalesce(pa.paid,0) as total_paid,
 coalesce(ch.charged,0)-coalesce(pa.paid,0) as balance
from public.al_customers c
left join (
 select customer_id,sum(amount) as charged
 from public.al_customer_charges group by customer_id
) ch on ch.customer_id=c.id
left join (
 select p.customer_id,sum(a.amount) as paid
 from public.al_payment_allocations a
 join public.al_customer_payments p on p.id=a.payment_id
 group by p.customer_id
) pa on pa.customer_id=c.id;

create or replace function public.al_get_price(
 p_customer_type text,
 p_product_id uuid,
 p_quantity integer,
 p_for_date date default current_date
)
returns numeric
language sql stable
set search_path = ''
as $$
 select r.unit_price
 from public.al_price_rules r
 join public.al_price_lists pl on pl.id=r.price_list_id
 where pl.active
   and (pl.customer_type=p_customer_type or pl.customer_type='todos')
   and p_for_date between pl.valid_from and coalesce(pl.valid_to,'infinity'::date)
   and p_for_date between r.valid_from and coalesce(r.valid_to,'infinity'::date)
   and r.product_id=p_product_id
   and p_quantity >= r.min_quantity
   and (r.max_quantity is null or p_quantity <= r.max_quantity)
 order by pl.priority asc, r.min_quantity desc
 limit 1;
$$;
grant execute on function public.al_get_price(text,uuid,integer,date) to authenticated;

grant select on public.al_stock_balances, public.al_container_balances, public.al_customer_balances to authenticated;
