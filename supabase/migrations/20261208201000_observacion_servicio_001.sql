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
      or (linea - array['producto_id', 'cantidad', 'precio_centavos', 'imeis', 'observacion']) <> '{}'::jsonb then
      raise exception 'Selecciona productos del inventario y vuelve a guardar' using errcode = '23514';
    end if;
    unidades := (linea->>'cantidad')::integer;
    if unidades not between 1 and 100000 then
      raise exception 'Ingresa una cantidad entre 1 y 100000' using errcode = '23514';
    end if;
    if (linea->>'producto_id')::uuid = '00000000-0000-4000-8000-000000000001' then
      if jsonb_typeof(linea->'observacion') is distinct from 'string' or length(btrim(linea->>'observacion')) not between 1 and 200 or (linea->>'observacion') !~ '[^[:space:]]' then
        raise exception 'Especifica qué producto vendiste con el código 001 (máximo 200 caracteres).';
      end if;
      producto.id := '00000000-0000-4000-8000-000000000001';
      producto.nombre := 'Servicios sin marca';
      producto.categoria := 'Servicios sin marca';
      producto.precio_centavos := null;
    else
      if linea ? 'observacion' then raise exception 'La observación corresponde al código 001'; end if;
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
      || case when producto.id='00000000-0000-4000-8000-000000000001' then jsonb_build_object('observacion',btrim(linea->>'observacion')) else '{}'::jsonb end
      || case when es_celular then jsonb_build_object('imeis',seleccion) else '{}'::jsonb end);
    new.total_centavos := new.total_centavos + unidades::bigint * precio_real;
  end loop;
  new.items := canonicas;
  return new;
end;
$function$
;