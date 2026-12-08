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
  'payments',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'amount',p.amount,'method',p.method,'status',p.status,'reference',p.reference,'created_at',p.created_at,'confirmed_at',p.confirmed_at,'created_by',p.created_by,'confirmed_by',p.confirmed_by) order by p.created_at),'[]'::jsonb) from public.al_route_sale_payments p where p.sale_id=s.id),
  'loaned_containers',(select coalesce(sum(cm.quantity),0) from public.al_container_movements cm where cm.reference_type='route_sale' and cm.reference_id=s.id and cm.movement_type='loaned'),
  'returned_containers',(select coalesce(sum(cm.quantity),0) from public.al_container_movements cm where cm.reference_type='route_sale' and cm.reference_id=s.id and cm.movement_type='loan_return')
 ) order by s.created_at desc),'[]'::jsonb) into v_result
 from public.al_route_sales s join public.al_customers c on c.id=s.customer_id join public.al_routes r on r.id=s.route_id join public.al_trucks t on t.id=s.truck_id
 left join auth.users du on du.id=r.driver_id left join auth.users hu on hu.id=r.helper_id;
 return v_result;
end;
$function$
;
revoke all on function public.al_admin_route_sales() from public,anon;
grant execute on function public.al_admin_route_sales() to authenticated;
