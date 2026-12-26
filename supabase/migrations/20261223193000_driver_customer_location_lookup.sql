create function private.al_driver_locations(p_route_id uuid, p_query text)
returns table(customer_id uuid, name text, address text, commune text)
language sql stable security definer set search_path = '' as $$
  with q as (
    select regexp_replace(regexp_replace(translate(lower(trim(left(p_query,80))),
      'áéíóúü','aeiouu'), '^(los|las|el|la) +', ''), 'paisas\y','paisa','g') as term
  )
  select distinct c.id, c.name::text, a.address::text, a.commune::text
  from public.al_customers c join public.al_customer_addresses a on a.customer_id=c.id cross join q
  where auth.uid() is not null and exists (
    select 1 from public.al_routes r where r.id=p_route_id and r.status='on_route'
    and (auth.uid() in (r.driver_id,r.helper_id) or private.al_has_role(array['admin','dispatch']))
  ) and c.active and a.active and trim(a.address)<>'' and length(q.term)>=2
  and strpos(translate(lower(concat_ws(' ',c.name,a.address,a.commune)),'áéíóúü','aeiouu'),q.term)>0
  order by 2,3,4,1 limit 40
$$;
revoke all on function private.al_driver_locations(uuid,text) from public,anon;
grant execute on function private.al_driver_locations(uuid,text) to authenticated;
create function public.al_driver_locations(p_route_id uuid, p_query text)
returns table(customer_id uuid, name text, address text, commune text)
language sql stable security invoker set search_path = '' as $$
  select * from private.al_driver_locations(p_route_id,p_query)
$$;
revoke all on function public.al_driver_locations(uuid,text) from public,anon;
grant execute on function public.al_driver_locations(uuid,text) to authenticated;
