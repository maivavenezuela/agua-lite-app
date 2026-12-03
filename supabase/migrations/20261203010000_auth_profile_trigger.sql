create or replace function public.handle_new_agua_lite_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.perfiles (id, nombre, rol)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nombre', ''),
    'repartidor'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_agua_lite_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_agua_lite on auth.users;
create trigger on_auth_user_created_agua_lite
after insert on auth.users
for each row execute function public.handle_new_agua_lite_user();
