-- Agua Lite policy cleanup v1.2
-- Admin write policies are split by command so they do not overlap staff SELECT policies.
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
  execute format('drop policy if exists admin_insert on public.%I',t);
  execute format('drop policy if exists admin_update on public.%I',t);
  execute format('drop policy if exists admin_delete on public.%I',t);
  execute format(
   'create policy staff_select on public.%I for select to authenticated using (private.al_has_role(array[''admin'',''dispatch'',''finance'',''plant_supervisor'']))',
   t
  );
  execute format(
   'create policy admin_insert on public.%I for insert to authenticated with check (private.al_has_role(array[''admin'']))',
   t
  );
  execute format(
   'create policy admin_update on public.%I for update to authenticated using (private.al_has_role(array[''admin''])) with check (private.al_has_role(array[''admin'']))',
   t
  );
  execute format(
   'create policy admin_delete on public.%I for delete to authenticated using (private.al_has_role(array[''admin'']))',
   t
  );
 end loop;
end $$;
