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
    if jsonb_array_length(new.imeis) - jsonb_array_length(new.imeis_vendidos) > new.existencias then
      raise exception 'La cantidad de IMEI disponibles supera el stock. Quita los IMEI de los equipos que ya no están en inventario.';
    end if;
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
