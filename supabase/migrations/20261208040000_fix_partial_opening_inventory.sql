-- Allow partial opening-inventory batches without duplicating previously initialized products/containers.
create or replace function public.al_set_opening_inventory(
 p_products jsonb default '[]'::jsonb,
 p_containers jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_plant uuid;
 v_item record;
 v_container record;
 v_product_name text;
 v_container_name text;
 v_count integer:=0;
 v_added_products integer:=0;
 v_added_container_groups integer:=0;
 v_skipped_products jsonb:='[]'::jsonb;
 v_skipped_container_types jsonb:='[]'::jsonb;
begin
 if auth.uid() is null or not private.al_has_role(array['admin']) then
  raise exception 'Solo administración puede establecer el inventario inicial';
 end if;
 if jsonb_typeof(coalesce(p_products,'[]'::jsonb))<>'array' or jsonb_typeof(coalesce(p_containers,'[]'::jsonb))<>'array' then
  raise exception 'Los inventarios deben enviarse como listas';
 end if;
 select id into v_plant from public.al_inventory_locations where code='PLANT';
 if v_plant is null then raise exception 'No existe ubicación de planta'; end if;

 -- Validate product quantities before writing anything.
 for v_item in
  select product_id,sum(quantity)::integer as quantity
  from jsonb_to_recordset(coalesce(p_products,'[]'::jsonb)) as x(product_id uuid,quantity integer)
  group by product_id
 loop
  if v_item.product_id is null or v_item.quantity is null or v_item.quantity<0 then
   raise exception 'Cantidad inicial de producto inválida';
  end if;
 end loop;

 -- Each product is initialized once. Existing products are skipped while new products in
 -- the same submission are still recorded; row locks prevent concurrent duplicate openings.
 for v_item in
  select product_id,sum(quantity)::integer as quantity
  from jsonb_to_recordset(coalesce(p_products,'[]'::jsonb)) as x(product_id uuid,quantity integer)
  group by product_id
 loop
  select name into v_product_name
  from public.al_products
  where id=v_item.product_id
  for update;
  if not found then raise exception 'Uno de los productos seleccionados no existe'; end if;

  if exists(
   select 1 from public.al_stock_movements
   where product_id=v_item.product_id and movement_type='opening'
  ) then
   v_skipped_products:=v_skipped_products||jsonb_build_array(v_product_name);
   continue;
  end if;

  if v_item.quantity>0 then
   insert into public.al_stock_movements(product_id,to_location_id,quantity,movement_type,reference_type,created_by)
   values(v_item.product_id,v_plant,v_item.quantity,'opening','initial_inventory',auth.uid());
   v_count:=v_count+1;
   v_added_products:=v_added_products+1;
  end if;
 end loop;

 -- Validate all container rows before inserting any of them.
 for v_item in
  select container_type_id,container_state,sum(quantity)::integer as quantity
  from jsonb_to_recordset(coalesce(p_containers,'[]'::jsonb)) as x(container_type_id uuid,container_state text,quantity integer)
  group by container_type_id,container_state
 loop
  if v_item.container_type_id is null or v_item.quantity is null or v_item.quantity<0
     or v_item.container_state not in ('full','empty','damaged') then
   raise exception 'Cantidad o estado inicial de envases inválido';
  end if;
 end loop;

 -- Container opening is once per container type, across all states.
 for v_container in
  select distinct container_type_id
  from jsonb_to_recordset(coalesce(p_containers,'[]'::jsonb)) as x(container_type_id uuid,container_state text,quantity integer)
 loop
  select name into v_container_name
  from public.al_container_types
  where id=v_container.container_type_id
  for update;
  if not found then raise exception 'Uno de los tipos de botellón seleccionados no existe'; end if;

  if exists(
   select 1 from public.al_container_movements
   where container_type_id=v_container.container_type_id and movement_type='opening'
  ) then
   v_skipped_container_types:=v_skipped_container_types||jsonb_build_array(v_container_name);
   continue;
  end if;

  for v_item in
   select container_state,sum(quantity)::integer as quantity
   from jsonb_to_recordset(coalesce(p_containers,'[]'::jsonb)) as x(container_type_id uuid,container_state text,quantity integer)
   where container_type_id=v_container.container_type_id
   group by container_state
  loop
   if v_item.quantity>0 then
    insert into public.al_container_movements(container_type_id,to_location_id,quantity,to_state,movement_type,reference_type,created_by)
    values(v_container.container_type_id,v_plant,v_item.quantity,v_item.container_state,'opening','initial_inventory',auth.uid());
    v_count:=v_count+1;
    v_added_container_groups:=v_added_container_groups+1;
   end if;
  end loop;
 end loop;

 insert into public.al_audit_events(actor_id,action,entity_table,after_data)
 values(
  auth.uid(),
  'set_opening_inventory',
  'al_stock_movements',
  jsonb_build_object(
   'movement_groups',v_count,
   'created_products',v_added_products,
   'created_container_groups',v_added_container_groups,
   'skipped_products',v_skipped_products,
   'skipped_container_types',v_skipped_container_types
  )
 );
 return jsonb_build_object(
  'success',true,
  'movement_groups',v_count,
  'created_products',v_added_products,
  'created_container_groups',v_added_container_groups,
  'skipped_products',v_skipped_products,
  'skipped_container_types',v_skipped_container_types
 );
end;
$$;

revoke all on function public.al_set_opening_inventory(jsonb,jsonb) from public, anon;
grant execute on function public.al_set_opening_inventory(jsonb,jsonb) to authenticated;
