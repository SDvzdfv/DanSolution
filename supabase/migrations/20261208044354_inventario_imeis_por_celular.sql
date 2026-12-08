alter table public.inventario add column imeis jsonb not null default '[]'::jsonb;
create function public.dan_validar_imeis() returns trigger language plpgsql security invoker set search_path = '' as $$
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
end $$;
revoke execute on function public.dan_validar_imeis() from public, anon, authenticated;
create trigger dan_validar_imeis before insert or update of imeis on public.inventario for each row execute function public.dan_validar_imeis();
