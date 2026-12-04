begin;

create table if not exists public.trama_bolsas (
  user_id uuid primary key references auth.users(id) on delete cascade,
  items jsonb not null default '{}'::jsonb check (jsonb_typeof(items) = 'object')
);

create table if not exists public.trama_bolsa_operaciones (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_id text not null,
  primary key (user_id, operation_id)
);

alter table public.trama_bolsas enable row level security;
alter table public.trama_bolsa_operaciones enable row level security;
revoke all on public.trama_bolsas, public.trama_bolsa_operaciones from public, anon, authenticated, service_role;
grant select on public.trama_bolsas to authenticated;
grant select, insert, update on public.trama_bolsas to service_role;
grant insert on public.trama_bolsa_operaciones to service_role;

do $$ begin
  if not exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'trama_bolsas' and policyname = 'trama_bolsa_propia') then
    create policy trama_bolsa_propia on public.trama_bolsas for select to authenticated
      using (user_id = (select auth.uid()) and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false');
  end if;
end $$;

create or replace function public.trama_cambiar_bolsa(
  p_usuario uuid, p_operacion text, p_tipo text, p_cambios jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  bolsa jsonb;
  pieza record;
  anterior int;
  cantidad int;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_usuario::text, 0));
  select items into bolsa from public.trama_bolsas where user_id = p_usuario;
  bolsa := coalesce(bolsa, '{}'::jsonb);
  insert into public.trama_bolsa_operaciones (user_id, operation_id)
    values (p_usuario, p_operacion) on conflict do nothing;
  if not found then return bolsa; end if;

  for pieza in select * from pg_catalog.jsonb_each_text(p_cambios) loop
    anterior := coalesce((bolsa ->> pieza.key)::int, 0);
    cantidad := case p_tipo
      when 'importar' then greatest(anterior, pieza.value::int)
      when 'quitar' then 0
      else least(20, anterior + pieza.value::int)
    end;
    if cantidad <= 0 then
      bolsa := bolsa - pieza.key;
    else
      bolsa := pg_catalog.jsonb_set(bolsa, array[pieza.key], pg_catalog.to_jsonb(cantidad));
    end if;
  end loop;
  if (select count(*) from pg_catalog.jsonb_object_keys(bolsa)) > 100 then
    raise sqlstate 'PT409' using message = 'Tu bolsa admite hasta 100 modelos.';
  end if;
  insert into public.trama_bolsas (user_id, items) values (p_usuario, bolsa)
    on conflict (user_id) do update set items = excluded.items;
  return bolsa;
end;
$$;

revoke all on function public.trama_cambiar_bolsa(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.trama_cambiar_bolsa(uuid, text, text, jsonb) to service_role;

alter table public.trama_pedidos add column if not exists desde_bolsa boolean not null default false;

create or replace function public.trama_descontar_bolsa() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  bolsa jsonb;
  pieza jsonb;
  restante int;
  codigo text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text, 0));
  select items into bolsa from public.trama_bolsas where user_id = new.user_id;
  bolsa := coalesce(bolsa, '{}'::jsonb);
  for pieza in select value from pg_catalog.jsonb_array_elements(new.items) loop
    codigo := pieza ->> 'id';
    restante := coalesce((bolsa ->> codigo)::int, 0) - (pieza ->> 'quantity')::int;
    if restante < 0 then
      raise sqlstate 'PT409' using message = 'La bolsa cambió. Revísala antes de enviar el pedido.';
    end if;
    if restante = 0 then
      bolsa := bolsa - codigo;
    else
      bolsa := pg_catalog.jsonb_set(bolsa, array[codigo], pg_catalog.to_jsonb(restante));
    end if;
  end loop;
  update public.trama_bolsas set items = bolsa where user_id = new.user_id;
  return new;
end;
$$;

revoke all on function public.trama_descontar_bolsa() from public, anon, authenticated;
grant execute on function public.trama_descontar_bolsa() to service_role;
do $$ begin
  if not exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'public.trama_pedidos'::regclass and tgname = 'trama_pedido_descontar_bolsa') then
    create trigger trama_pedido_descontar_bolsa after insert on public.trama_pedidos
      for each row when (new.desde_bolsa) execute function public.trama_descontar_bolsa();
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
