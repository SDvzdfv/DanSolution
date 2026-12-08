alter table public.inventario add column imeis_vendidos jsonb not null default '[]'::jsonb check (jsonb_typeof(imeis_vendidos)='array');
revoke insert (imeis_vendidos), update (imeis_vendidos) on public.inventario from authenticated, anon;
CREATE OR REPLACE FUNCTION public.dan_validar_imeis()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare par jsonb; numeros text[] := array[]::text[]; numero text; es_celular boolean; anterior integer := 0; aumento integer := 0;
begin
  es_celular := lower(btrim(coalesce(new.categoria,''))) in ('celular','celulares','teléfono','teléfonos','telefono','telefonos');
  if jsonb_typeof(new.imeis) <> 'array' then raise exception 'Los IMEI deben ser una lista de pares.'; end if;
  if not es_celular and jsonb_array_length(new.imeis)>0 then raise exception 'Los IMEI corresponden a la categoría de celulares.'; end if;
  if tg_op = 'INSERT' then
    if es_celular and jsonb_array_length(new.imeis) <> new.existencias then raise exception 'Registra los dos IMEI de cada celular nuevo.'; end if;
  elsif es_celular then
    anterior := jsonb_array_length(old.imeis);
    aumento := greatest(new.existencias-old.existencias,0);
    if jsonb_array_length(new.imeis)<anterior+aumento then raise exception 'Conserva los IMEI registrados y agrega dos por cada unidad nueva.'; end if;
  end if;
  if not (new.imeis @> new.imeis_vendidos) then raise exception 'No se pueden modificar los IMEI de celulares vendidos.'; end if;
  if tg_op = 'UPDATE' and new.imeis = old.imeis then return new; end if;
  for par in select value from jsonb_array_elements(new.imeis) loop
    if jsonb_typeof(par) <> 'object' or jsonb_typeof(par->'imei1') is distinct from 'string' or jsonb_typeof(par->'imei2') is distinct from 'string' then raise exception 'Cada celular requiere IMEI 1 e IMEI 2.'; end if;
    foreach numero in array array[par->>'imei1',par->>'imei2'] loop
      if numero !~ '^[0-9]{15}$' then raise exception 'Cada IMEI debe contener 15 dígitos.'; end if;
      if numero = any(numeros) then raise exception 'Hay un IMEI repetido.'; end if;
      numeros := array_append(numeros,numero);
    end loop;
  end loop;
  if cardinality(numeros)>0 then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.empresa_id::text,0));
    if exists (select 1 from public.inventario i cross join lateral jsonb_array_elements(i.imeis) p where i.empresa_id=new.empresa_id and i.id<>new.id and ((p->>'imei1')=any(numeros) or (p->>'imei2')=any(numeros))) then
      raise exception 'Uno de los IMEI ya está registrado en otro producto de esta empresa.';
    end if;
  end if;
  return new;
end $function$;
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
    select * into producto from public.inventario
    where id = (linea->>'producto_id')::uuid and empresa_id = new.empresa_id and sucursal_id = new.sucursal_id and activo;
    if not found then
      raise exception 'Hay un producto que ya no está disponible' using errcode = '23514';
    end if;
    if producto.precio_centavos <> (linea->>'precio_centavos')::integer then
      raise exception 'El precio cambió. Revisa el precio antes de confirmar' using errcode = '23514';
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
      'descripcion', producto.nombre, 'cantidad', unidades, 'precio_centavos', producto.precio_centavos)
      || case when es_celular then jsonb_build_object('imeis',seleccion) else '{}'::jsonb end);
    new.total_centavos := new.total_centavos + unidades::bigint * producto.precio_centavos;
  end loop;
  new.items := canonicas;
  return new;
end;
$function$;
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
    select (item->>'producto_id')::uuid as id, sum((item->>'cantidad')::integer)::integer as unidades,
      min((item->>'precio_centavos')::integer) as precio_minimo,
      max((item->>'precio_centavos')::integer) as precio_maximo
    from jsonb_array_elements(new.items) item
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
      and precio_centavos = grupo.precio_minimo and precio_centavos = grupo.precio_maximo
      and existencias >= grupo.unidades
      and imeis @> seleccion
      and not exists (select 1 from jsonb_array_elements(seleccion) par where imeis_vendidos @> jsonb_build_array(par.value))
      and (case when lower(btrim(coalesce(categoria,''))) in ('celular','celulares','teléfono','teléfonos','telefono','telefonos') then jsonb_array_length(seleccion)=grupo.unidades else jsonb_array_length(seleccion)=0 end);
    if not found then
      raise exception 'El precio, la disponibilidad o el stock cambió. Revisa la venta' using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$function$;
