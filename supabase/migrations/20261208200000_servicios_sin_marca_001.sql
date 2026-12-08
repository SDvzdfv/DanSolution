alter table public.inventario add constraint inventario_reserva_servicio_001 check (btrim(codigo) is distinct from '001' and id <> '00000000-0000-4000-8000-000000000001');
insert into public.categorias_producto (empresa_id,nombre)
select id,'Servicios sin marca' from public.empresas on conflict do nothing;

create function dan_privado.categoria_servicios_nueva_empresa() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.categorias_producto (empresa_id,nombre) values (new.id,'Servicios sin marca') on conflict do nothing;
  return new;
end;
$$;
revoke all on function dan_privado.categoria_servicios_nueva_empresa() from public,anon,authenticated;
create trigger categoria_servicios_nueva_empresa after insert on public.empresas for each row execute function dan_privado.categoria_servicios_nueva_empresa();

CREATE OR REPLACE FUNCTION dan_privado.calcular_venta()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  linea jsonb;
  canonicas jsonb := '[]'::jsonb;
  unidades integer;
  precio_real integer;
  producto public.inventario%rowtype;
  seleccion jsonb;
  par jsonb;
  es_celular boolean;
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
      or (linea - array['producto_id', 'cantidad', 'precio_centavos', 'imeis']) <> '{}'::jsonb then
      raise exception 'Selecciona productos del inventario y vuelve a guardar' using errcode = '23514';
    end if;
    unidades := (linea->>'cantidad')::integer;
    if unidades not between 1 and 100000 then
      raise exception 'Ingresa una cantidad entre 1 y 100000' using errcode = '23514';
    end if;
    if (linea->>'producto_id')::uuid = '00000000-0000-4000-8000-000000000001' then
      producto.id := '00000000-0000-4000-8000-000000000001';
      producto.nombre := 'Servicios sin marca';
      producto.categoria := 'Servicios sin marca';
      producto.precio_centavos := null;
    else
      select * into producto from public.inventario
      where id = (linea->>'producto_id')::uuid and empresa_id = new.empresa_id and sucursal_id = new.sucursal_id and activo;
      if not found then
        raise exception 'Hay un producto que ya no está disponible' using errcode = '23514';
      end if;
    end if;
    precio_real := (linea->>'precio_centavos')::integer;
    if precio_real not between 1 and 999999999 then
      raise exception 'Ingresa un precio unitario mayor que cero' using errcode = '23514';
    end if;
    es_celular := lower(btrim(coalesce(producto.categoria,''))) in ('celular','celulares','teléfono','teléfonos','telefono','telefonos');
    seleccion := coalesce(linea->'imeis','[]'::jsonb);
    if jsonb_typeof(seleccion) is distinct from 'array' then
      raise exception 'Selección de IMEI inválida';
    end if;
    if es_celular then
      if jsonb_array_length(seleccion) <> unidades then
        raise exception 'Selecciona los dos IMEI de cada celular vendido';
      end if;
      for par in select value from jsonb_array_elements(seleccion) loop
        if not exists (select 1 from jsonb_array_elements(producto.imeis) as x(value) where x.value=par) then
          raise exception 'El IMEI no pertenece al producto de esta sucursal';
        end if;
        if producto.imeis_vendidos @> jsonb_build_array(par) then
          raise exception 'El celular ya fue vendido';
        end if;
      end loop;
      if (select count(distinct value) from jsonb_array_elements(seleccion)) <> unidades then
        raise exception 'No selecciones dos veces el mismo celular';
      end if;
    elsif jsonb_array_length(seleccion) <> 0 then
      raise exception 'Este producto no requiere IMEI';
    end if;
    canonicas := canonicas || jsonb_build_array(jsonb_build_object('producto_id', producto.id,
      'descripcion', producto.nombre, 'cantidad', unidades, 'precio_centavos', precio_real, 'precio_catalogo_centavos', producto.precio_centavos)
      || case when es_celular then jsonb_build_object('imeis',seleccion) else '{}'::jsonb end);
    new.total_centavos := new.total_centavos + unidades::bigint * precio_real;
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
  seleccion jsonb;
begin
  if (select auth.uid()) is null
    or new.creado_por is distinct from (select auth.uid())
    or not (public.es_superadministrador() or public.usuario_pertenece_empresa(new.empresa_id))
    or not public.licencia_vigente(new.empresa_id) then
    raise exception 'No puedes registrar ventas en esta empresa' using errcode = '42501';
  end if;

  -- El orden de los productos es estable entre ventas concurrentes.
  for grupo in
    select (item->>'producto_id')::uuid as id, sum((item->>'cantidad')::integer)::integer as unidades
    from jsonb_array_elements(new.items) item
    where (item->>'producto_id')::uuid <> '00000000-0000-4000-8000-000000000001'
    group by 1 order by 1
  loop
    select coalesce(jsonb_agg(par.value),'[]'::jsonb) into seleccion
      from jsonb_array_elements(new.items) item
      cross join lateral jsonb_array_elements(coalesce(item->'imeis','[]'::jsonb)) par
      where (item->>'producto_id')::uuid = grupo.id;
    if (select count(distinct value) from jsonb_array_elements(seleccion)) <> jsonb_array_length(seleccion) then
      raise exception 'Un celular no puede venderse dos veces en la misma venta';
    end if;
    update public.inventario
    set existencias = existencias - grupo.unidades, imeis_vendidos = imeis_vendidos || seleccion
    where id = grupo.id and empresa_id = new.empresa_id and sucursal_id = new.sucursal_id and activo
      and existencias >= grupo.unidades
      and imeis @> seleccion
      and not exists (select 1 from jsonb_array_elements(seleccion) par where imeis_vendidos @> jsonb_build_array(par.value))
      and (case when lower(btrim(coalesce(categoria,''))) in ('celular','celulares','teléfono','teléfonos','telefono','telefonos') then jsonb_array_length(seleccion)=grupo.unidades else jsonb_array_length(seleccion)=0 end);
    if not found then
      raise exception 'La disponibilidad, los IMEI o el stock cambiaron. Revisa la venta' using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$function$
;
