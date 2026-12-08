alter table public.al_price_rules
  add column if not exists active boolean not null default true;

create index if not exists al_price_rules_lookup_idx
  on public.al_price_rules (price_list_id, product_id, active, min_quantity);

create table if not exists public.al_price_history (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('price_list','price_rule')),
  entity_id uuid not null,
  action text not null check (action in ('INSERT','UPDATE','DELETE')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);

create index if not exists al_price_history_changed_at_idx
  on public.al_price_history (changed_at desc);
create index if not exists al_price_history_entity_idx
  on public.al_price_history (entity_type, entity_id, changed_at desc);

alter table public.al_price_history enable row level security;
revoke all on public.al_price_history from anon, authenticated;
grant select on public.al_price_history to authenticated;

drop policy if exists admin_select_price_history on public.al_price_history;
create policy admin_select_price_history
  on public.al_price_history
  for select to authenticated
  using (private.al_has_role(array['admin']));

create or replace function private.al_log_price_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_id uuid;
  v_entity text := tg_argv[0];
begin
  if auth.uid() is null or not private.al_has_role(array['admin']) then
    raise exception 'Solo administración puede modificar tarifas';
  end if;

  if tg_op in ('UPDATE','DELETE') then
    v_old := to_jsonb(old);
    v_id := (v_old ->> 'id')::uuid;
  end if;
  if tg_op in ('INSERT','UPDATE') then
    v_new := to_jsonb(new);
    v_id := (v_new ->> 'id')::uuid;
  end if;

  insert into public.al_price_history
    (entity_type, entity_id, action, old_data, new_data, changed_by)
  values
    (v_entity, v_id, tg_op, v_old, v_new, auth.uid());

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function private.al_log_price_change() from public, anon;
grant execute on function private.al_log_price_change() to authenticated;

drop trigger if exists al_price_lists_audit on public.al_price_lists;
create trigger al_price_lists_audit
  after insert or update or delete on public.al_price_lists
  for each row execute function private.al_log_price_change('price_list');

drop trigger if exists al_price_rules_audit on public.al_price_rules;
create trigger al_price_rules_audit
  after insert or update or delete on public.al_price_rules
  for each row execute function private.al_log_price_change('price_rule');

create or replace function public.al_get_price(
  p_customer_type text,
  p_product_id uuid,
  p_quantity integer,
  p_for_date date default current_date
)
returns numeric
language sql
stable
set search_path to ''
as $function$
  select r.unit_price
  from public.al_price_rules r
  join public.al_price_lists pl on pl.id = r.price_list_id
  where r.active
    and pl.active
    and (pl.customer_type = p_customer_type or pl.customer_type = 'todos')
    and p_for_date between pl.valid_from and coalesce(pl.valid_to, 'infinity'::date)
    and p_for_date between r.valid_from and coalesce(r.valid_to, 'infinity'::date)
    and r.product_id = p_product_id
    and p_quantity >= r.min_quantity
    and (r.max_quantity is null or p_quantity <= r.max_quantity)
  order by pl.priority asc, r.min_quantity desc
  limit 1;
$function$;
