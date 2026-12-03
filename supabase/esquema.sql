begin;

create table public.trama_productos (
  id text primary key,
  name text not null,
  category text not null check (category in ('servilletas', 'manteles', 'carpetas')),
  price integer not null check (price >= 0),
  image text not null,
  thumbnail text not null,
  themes jsonb not null default '[]'::jsonb check (jsonb_typeof(themes) = 'array'),
  active boolean not null default true
);

create table public.trama_favoritos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  product_id text not null references public.trama_productos(id),
  primary key (user_id, product_id)
);
create index trama_favoritos_producto_idx on public.trama_favoritos (product_id);

create table public.trama_pedidos (
  id text primary key,
  user_id uuid not null references auth.users(id),
  created timestamptz not null default now(),
  total integer not null check (total >= 0),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  delivery jsonb not null check (jsonb_typeof(delivery) = 'object'),
  request_id text not null,
  unique (user_id, request_id)
);
create index trama_pedidos_usuario_fecha_idx on public.trama_pedidos (user_id, created desc);

create table public.trama_personalizados (
  id text primary key,
  user_id uuid not null references auth.users(id),
  created timestamptz not null default now(),
  details jsonb not null check (jsonb_typeof(details) = 'object'),
  request_id text not null,
  unique (user_id, request_id)
);
create index trama_personalizados_usuario_fecha_idx on public.trama_personalizados (user_id, created desc);

alter table public.trama_productos enable row level security;
alter table public.trama_favoritos enable row level security;
alter table public.trama_pedidos enable row level security;
alter table public.trama_personalizados enable row level security;

revoke all on public.trama_productos, public.trama_favoritos, public.trama_pedidos, public.trama_personalizados
  from public, anon, authenticated, service_role;
grant select on public.trama_productos to anon, authenticated;
grant select, delete on public.trama_favoritos to authenticated;
grant insert (product_id) on public.trama_favoritos to authenticated;
grant select on public.trama_pedidos, public.trama_personalizados to authenticated;
grant select, insert, update on public.trama_productos to service_role;
grant select, insert on public.trama_pedidos, public.trama_personalizados to service_role;

create policy trama_catalogo_activo on public.trama_productos for select to anon, authenticated
  using (active);
create policy trama_favoritos_leer on public.trama_favoritos for select to authenticated
  using (user_id = (select auth.uid()) and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false');
create policy trama_favoritos_agregar on public.trama_favoritos for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false'
    and exists (select 1 from public.trama_productos p where p.id = product_id and p.active)
  );
create policy trama_favoritos_quitar on public.trama_favoritos for delete to authenticated
  using (user_id = (select auth.uid()) and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false');
create policy trama_pedidos_propios on public.trama_pedidos for select to authenticated
  using (user_id = (select auth.uid()) and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false');
create policy trama_personalizados_propios on public.trama_personalizados for select to authenticated
  using (user_id = (select auth.uid()) and coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') = 'false');

commit;
