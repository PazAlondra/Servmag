begin;

alter table public.trama_productos
  add column if not exists existencias integer not null default 1 check (existencias >= 0),
  add column if not exists reservadas integer not null default 0 check (reservadas between 0 and existencias);

alter table public.trama_pedidos
  add column if not exists estado text not null default 'pendiente'
    check (estado in ('pendiente', 'enviado', 'recibido', 'cancelado')),
  add column if not exists estado_fecha timestamptz,
  add column if not exists inventario_reservado boolean not null default false;

alter table public.trama_personalizados
  add column if not exists estado text not null default 'pendiente'
    check (estado in ('pendiente', 'enviado', 'recibido', 'cancelado')),
  add column if not exists estado_fecha timestamptz;

create table if not exists public.trama_vendedores (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table if not exists public.trama_mensajes_pedido (
  folio text not null references public.trama_personalizados(id) on delete cascade,
  autor uuid not null references auth.users(id),
  clave text not null,
  origen text not null check (origen in ('cliente', 'vendedor')),
  cuerpo text not null check (char_length(btrim(cuerpo)) between 1 and 1000),
  fecha timestamptz not null default clock_timestamp(),
  primary key (folio, autor, clave)
);
create index if not exists trama_mensajes_folio_fecha_idx on public.trama_mensajes_pedido(folio, fecha);
alter table public.trama_vendedores enable row level security;
alter table public.trama_mensajes_pedido enable row level security;
revoke all on public.trama_vendedores, public.trama_mensajes_pedido from public, anon, authenticated, service_role;
grant select on public.trama_vendedores to service_role;
grant select, insert on public.trama_mensajes_pedido to service_role;
grant update (estado, estado_fecha, inventario_reservado) on public.trama_pedidos to service_role;
grant update (estado, estado_fecha) on public.trama_personalizados to service_role;

create or replace function public.trama_mover_existencias(p_items jsonb, p_accion text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  linea record;
begin
  for linea in
    select value ->> 'id' as id, (value ->> 'quantity')::int as cantidad
    from pg_catalog.jsonb_array_elements(p_items) order by 1
  loop
    if p_accion = 'reservar' then
      update public.trama_productos set reservadas = reservadas + linea.cantidad
      where id = linea.id and active and existencias - reservadas >= linea.cantidad;
    elsif p_accion = 'entregar' then
      update public.trama_productos
      set existencias = existencias - linea.cantidad, reservadas = reservadas - linea.cantidad
      where id = linea.id and reservadas >= linea.cantidad;
    else
      update public.trama_productos set reservadas = reservadas - linea.cantidad
      where id = linea.id and reservadas >= linea.cantidad;
    end if;
    if not found then
      raise sqlstate 'PT409' using message = 'No hay suficientes piezas disponibles para completar el pedido.';
    end if;
  end loop;
end;
$$;

create or replace function public.trama_reservar_pedido() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.trama_mover_existencias(new.items, 'reservar');
  update public.trama_pedidos set inventario_reservado = true where id = new.id;
  return new;
end;
$$;

do $$ begin
  if not exists (select 1 from pg_catalog.pg_trigger
    where tgrelid = 'public.trama_pedidos'::regclass and tgname = 'trama_pedido_reservar') then
    create trigger trama_pedido_reservar after insert on public.trama_pedidos
      for each row execute function public.trama_reservar_pedido();
  end if;
end $$;

create or replace function public.trama_cambiar_estado(p_usuario uuid, p_folio text, p_personalizado boolean, p_destino text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  propietario uuid;
  actual text;
  piezas jsonb;
  reservada boolean := false;
  vendedor boolean;
begin
  select exists(select 1 from public.trama_vendedores where user_id = p_usuario) into vendedor;
  if p_personalizado then
    select user_id, estado into propietario, actual from public.trama_personalizados where id = p_folio for update;
  else
    select user_id, estado, items, inventario_reservado into propietario, actual, piezas, reservada
    from public.trama_pedidos where id = p_folio for update;
  end if;
  if not found or not coalesce(
    (p_destino in ('enviado', 'cancelado') and vendedor) or (p_destino = 'recibido' and propietario = p_usuario), false
  ) then
    raise sqlstate 'PT404' using message = 'Pedido no disponible.';
  end if;
  if actual = p_destino then return actual; end if;
  if not ((actual = 'pendiente' and p_destino in ('enviado', 'cancelado')) or
          (actual = 'enviado' and p_destino = 'recibido')) then
    raise sqlstate 'PT409' using message = 'El pedido ya cambió de estado. Actualiza la lista.';
  end if;
  if p_personalizado then
    update public.trama_personalizados set estado = p_destino, estado_fecha = now() where id = p_folio;
  else
    if p_destino = 'enviado' and not reservada then
      perform public.trama_mover_existencias(piezas, 'reservar');
      reservada := true;
    elsif p_destino = 'recibido' and reservada then
      perform public.trama_mover_existencias(piezas, 'entregar');
      reservada := false;
    elsif p_destino = 'cancelado' and reservada then
      perform public.trama_mover_existencias(piezas, 'liberar');
      reservada := false;
    end if;
    update public.trama_pedidos set estado = p_destino, estado_fecha = now(), inventario_reservado = reservada
      where id = p_folio;
  end if;
  return p_destino;
end;
$$;

create or replace function public.trama_conversacion(
  p_usuario uuid, p_folio text, p_cuerpo text, p_clave text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  propietario uuid;
  vendedor boolean;
begin
  select user_id into propietario from public.trama_personalizados where id = p_folio;
  select exists(select 1 from public.trama_vendedores where user_id = p_usuario) into vendedor;
  if propietario is null or not (propietario = p_usuario or vendedor) then
    raise sqlstate 'PT404' using message = 'Conversación no disponible.';
  end if;
  if p_cuerpo is not null then
    insert into public.trama_mensajes_pedido(folio, autor, clave, origen, cuerpo)
    values (p_folio, p_usuario, p_clave, case when propietario = p_usuario then 'cliente' else 'vendedor' end, p_cuerpo)
    on conflict do nothing;
  end if;
  return (
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(m) order by m.fecha, m.clave), '[]'::jsonb)
    from (select clave, origen, cuerpo, fecha from public.trama_mensajes_pedido
      where folio = p_folio order by fecha desc, clave desc limit 100) m
  );
end;
$$;

revoke all on function public.trama_mover_existencias(jsonb, text),
  public.trama_reservar_pedido(), public.trama_cambiar_estado(uuid, text, boolean, text),
  public.trama_conversacion(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.trama_mover_existencias(jsonb, text),
  public.trama_reservar_pedido(), public.trama_cambiar_estado(uuid, text, boolean, text),
  public.trama_conversacion(uuid, text, text, text) to service_role;

notify pgrst, 'reload schema';
commit;
