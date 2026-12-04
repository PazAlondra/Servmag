begin;

create table if not exists public.trama_vendedores_pendientes (
  email text primary key check (email = lower(btrim(email)) and char_length(email) between 3 and 254)
);
alter table public.trama_vendedores_pendientes enable row level security;
revoke all on public.trama_vendedores_pendientes from public, anon, authenticated, service_role;
grant select, delete on public.trama_vendedores_pendientes to service_role;
grant insert on public.trama_vendedores to service_role;

create or replace function public.trama_acceso_vendedor(p_usuario uuid, p_email text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.trama_vendedores where user_id = p_usuario) then return true; end if;
  delete from public.trama_vendedores_pendientes where email = lower(btrim(p_email));
  if found then
    insert into public.trama_vendedores(user_id) values (p_usuario) on conflict do nothing;
  end if;
  return exists (select 1 from public.trama_vendedores where user_id = p_usuario);
end;
$$;

revoke all on function public.trama_acceso_vendedor(uuid, text) from public, anon, authenticated;
grant execute on function public.trama_acceso_vendedor(uuid, text) to service_role;
notify pgrst, 'reload schema';
commit;
