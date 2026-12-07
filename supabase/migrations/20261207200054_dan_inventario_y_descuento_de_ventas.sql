create table public.inventario (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 160),
  codigo text check (codigo is null or char_length(btrim(codigo)) between 1 and 60),
  precio_centavos integer not null check (precio_centavos between 1 and 999999999),
  existencias integer not null default 0 check (existencias between 0 and 1000000000),
  activo boolean not null default true
);
create index inventario_empresa_nombre_idx on public.inventario(empresa_id, nombre, id);
create unique index inventario_codigo_idx on public.inventario(empresa_id, lower(codigo)) where codigo is not null;

alter table public.inventario enable row level security;
revoke all on public.inventario from public, anon, authenticated;
grant select on public.inventario to authenticated;
grant insert (empresa_id, nombre, codigo, precio_centavos, existencias, activo) on public.inventario to authenticated;
grant update (nombre, codigo, precio_centavos, existencias, activo) on public.inventario to authenticated;
create policy inventario_lectura on public.inventario for select to authenticated using (
  (select public.es_superadministrador()) or public.usuario_pertenece_empresa(empresa_id)
);
create policy inventario_alta on public.inventario for insert to authenticated with check (
  ((select public.es_superadministrador()) or public.es_administrador_empresa(empresa_id))
  and public.licencia_vigente(empresa_id)
);
create policy inventario_edicion on public.inventario for update to authenticated
using (
  ((select public.es_superadministrador()) or public.es_administrador_empresa(empresa_id))
  and public.licencia_vigente(empresa_id)
)
with check (
  ((select public.es_superadministrador()) or public.es_administrador_empresa(empresa_id))
  and public.licencia_vigente(empresa_id)
);

create or replace function dan_privado.calcular_venta()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  linea jsonb;
  canonicas jsonb := '[]'::jsonb;
  unidades integer;
  producto public.inventario%rowtype;
begin
  if new.sucursal_id is not null and not exists (
    select 1 from public.sucursales s
    where s.id = new.sucursal_id and s.empresa_id = new.empresa_id and s.estado = 'activa'
  ) then
    raise exception 'Selecciona una sucursal activa de la empresa' using errcode = '23514';
  end if;
  if jsonb_typeof(new.items) is distinct from 'array' then
    raise exception 'Agrega productos del inventario' using errcode = '23514';
  end if;
  if jsonb_array_length(new.items) not between 1 and 50 then
    raise exception 'Agrega entre 1 y 50 productos del inventario' using errcode = '23514';
  end if;

  new.total_centavos := 0;
  for linea in select value from jsonb_array_elements(new.items) loop
    if jsonb_typeof(linea) is distinct from 'object'
      or coalesce(linea->>'producto_id', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or jsonb_typeof(linea->'cantidad') is distinct from 'number'
      or coalesce(linea->>'cantidad', '') !~ '^[0-9]{1,6}$'
      or jsonb_typeof(linea->'precio_centavos') is distinct from 'number'
      or coalesce(linea->>'precio_centavos', '') !~ '^[0-9]{1,9}$'
      or (linea - array['producto_id', 'cantidad', 'precio_centavos']) <> '{}'::jsonb then
      raise exception 'Selecciona productos del inventario y vuelve a guardar' using errcode = '23514';
    end if;
    unidades := (linea->>'cantidad')::integer;
    if unidades not between 1 and 100000 then
      raise exception 'Ingresa una cantidad entre 1 y 100000' using errcode = '23514';
    end if;
    select * into producto from public.inventario
    where id = (linea->>'producto_id')::uuid and empresa_id = new.empresa_id and activo;
    if not found then
      raise exception 'Hay un producto que ya no está disponible' using errcode = '23514';
    end if;
    if producto.precio_centavos <> (linea->>'precio_centavos')::integer then
      raise exception 'El precio cambió. Actualiza el inventario y revisa la venta' using errcode = '23514';
    end if;
    canonicas := canonicas || jsonb_build_array(jsonb_build_object('producto_id', producto.id,
      'descripcion', producto.nombre, 'cantidad', unidades, 'precio_centavos', producto.precio_centavos));
    new.total_centavos := new.total_centavos + unidades::bigint * producto.precio_centavos;
  end loop;
  new.items := canonicas;
  return new;
end;
$$;

create function dan_privado.descontar_existencias_venta()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  grupo record;
begin
  if (select auth.uid()) is null
    or new.creado_por is distinct from (select auth.uid())
    or not (public.es_superadministrador() or public.usuario_pertenece_empresa(new.empresa_id))
    or not public.licencia_vigente(new.empresa_id) then
    raise exception 'No puedes registrar ventas en esta empresa' using errcode = '42501';
  end if;

  -- El orden de los productos es estable entre ventas concurrentes.
  for grupo in
    select (item->>'producto_id')::uuid as id, sum((item->>'cantidad')::integer)::integer as unidades,
      min((item->>'precio_centavos')::integer) as precio_minimo,
      max((item->>'precio_centavos')::integer) as precio_maximo
    from jsonb_array_elements(new.items) item
    group by 1 order by 1
  loop
    update public.inventario
    set existencias = existencias - grupo.unidades
    where id = grupo.id and empresa_id = new.empresa_id and activo
      and precio_centavos = grupo.precio_minimo and precio_centavos = grupo.precio_maximo
      and existencias >= grupo.unidades;
    if not found then
      raise exception 'El precio, la disponibilidad o el stock cambió. Actualiza el inventario' using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function dan_privado.descontar_existencias_venta() from public, anon, authenticated;
create trigger dan_descontar_existencias after insert on public.ventas
for each row execute function dan_privado.descontar_existencias_venta();
