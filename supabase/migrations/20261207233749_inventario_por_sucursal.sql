alter table public.inventario add column sucursal_id uuid not null, add constraint inventario_sucursal_fk foreign key (empresa_id,sucursal_id) references public.sucursales(empresa_id,id);
drop index public.inventario_codigo_idx;
create unique index inventario_codigo_idx on public.inventario(sucursal_id,lower(codigo)) where codigo is not null;
create index inventario_local_nombre on public.inventario(sucursal_id,nombre,id);
alter policy inventario_lectura on public.inventario using (public.es_superadministrador() or public.es_administrador_empresa(empresa_id) or exists(select 1 from public.usuarios_empresas m where m.usuario_id=auth.uid() and m.estado='activo' and m.empresa_id=inventario.empresa_id and m.sucursal_id=inventario.sucursal_id));
CREATE OR REPLACE FUNCTION dan_privado.calcular_venta()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  linea jsonb;
  canonicas jsonb := '[]'::jsonb;
  unidades integer;
  producto public.inventario%rowtype;
begin
  if new.sucursal_id is null or not exists (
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
    where id = (linea->>'producto_id')::uuid and empresa_id = new.empresa_id and sucursal_id = new.sucursal_id and activo;
    if not found then
      raise exception 'Hay un producto que ya no está disponible' using errcode = '23514';
    end if;
    if producto.precio_centavos <> (linea->>'precio_centavos')::integer then
      raise exception 'El precio cambió. Revisa el precio antes de confirmar' using errcode = '23514';
    end if;
    canonicas := canonicas || jsonb_build_array(jsonb_build_object('producto_id', producto.id,
      'descripcion', producto.nombre, 'cantidad', unidades, 'precio_centavos', producto.precio_centavos));
    new.total_centavos := new.total_centavos + unidades::bigint * producto.precio_centavos;
  end loop;
  new.items := canonicas;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION dan_privado.descontar_existencias_venta()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    where id = grupo.id and empresa_id = new.empresa_id and sucursal_id = new.sucursal_id and activo
      and precio_centavos = grupo.precio_minimo and precio_centavos = grupo.precio_maximo
      and existencias >= grupo.unidades;
    if not found then
      raise exception 'El precio, la disponibilidad o el stock cambió. Revisa la venta' using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$function$
;
