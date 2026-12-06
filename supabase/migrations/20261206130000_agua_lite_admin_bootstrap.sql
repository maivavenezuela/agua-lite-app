-- Agua Lite first administrator bootstrap and own-role read
drop policy if exists staff_select on public.al_user_roles;
create policy staff_select on public.al_user_roles
for select to authenticated
using (
 user_id = (select auth.uid())
 or private.al_has_role(array['admin','dispatch','finance','plant_supervisor'])
);

create or replace function public.al_claim_initial_admin()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 v_first_user uuid;
begin
 if auth.uid() is null then raise exception 'Debes iniciar sesión'; end if;
 select id into v_first_user from auth.users order by created_at asc limit 1;
 if v_first_user is distinct from auth.uid() then
  raise exception 'Solo la primera cuenta registrada puede reclamar la administración inicial';
 end if;
 if exists(select 1 from public.al_user_roles) then
  raise exception 'La administración inicial ya fue configurada';
 end if;
 insert into public.al_user_roles(user_id,role_code,assigned_by)
 values(auth.uid(),'admin',auth.uid())
 on conflict(user_id,role_code) do nothing;
 return jsonb_build_object('success',true,'role','admin');
end;
$$;
revoke all on function public.al_claim_initial_admin() from public, anon;
grant execute on function public.al_claim_initial_admin() to authenticated;
