create table public.ventas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id),
  sucursal_id uuid references public.sucursales(id),
  creado_por uuid default auth.uid() references auth.users(id) on delete set null,
  cliente text check (cliente is null or char_length(btrim(cliente)) between 1 and 160),
  pago text not null check (pago in ('efectivo', 'transferencia', 'tarjeta', 'otro')),
  items jsonb not null,
  total_centavos bigint not null,
  fecha timestamptz not null default statement_timestamp()
);
create index ventas_empresa_fecha_idx on public.ventas (empresa_id, fecha desc, id desc);
create index ventas_sucursal_idx on public.ventas (sucursal_id);
create index ventas_creado_por_idx on public.ventas (creado_por);

create function dan_privado.calcular_venta()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  linea jsonb;
  cantidad bigint;
  precio bigint;
begin
  if new.sucursal_id is not null and not exists (
    select 1 from public.sucursales s
    where s.id = new.sucursal_id and s.empresa_id = new.empresa_id and s.estado = 'activa'
  ) then
    raise exception 'Selecciona una sucursal activa de la empresa' using errcode = '23514';
  end if;
  if pg_catalog.jsonb_typeof(new.items) is distinct from 'array' then
    raise exception 'El detalle debe ser una lista' using errcode = '23514';
  end if;
  if pg_catalog.jsonb_array_length(new.items) not between 1 and 50 then
    raise exception 'Agrega entre 1 y 50 productos o servicios' using errcode = '23514';
  end if;

  new.total_centavos := 0;
  for linea in select value from pg_catalog.jsonb_array_elements(new.items) loop
    if pg_catalog.jsonb_typeof(linea) is distinct from 'object'
      or pg_catalog.jsonb_typeof(linea->'descripcion') is distinct from 'string'
      or char_length(btrim(linea->>'descripcion')) not between 1 and 160
      or pg_catalog.jsonb_typeof(linea->'cantidad') is distinct from 'number'
      or pg_catalog.jsonb_typeof(linea->'precio_centavos') is distinct from 'number'
      or coalesce(linea->>'cantidad', '') !~ '^[0-9]{1,6}$'
      or coalesce(linea->>'precio_centavos', '') !~ '^[0-9]{1,9}$' then
      raise exception 'Revisa el detalle, la cantidad y el precio' using errcode = '23514';
    end if;
    if (linea - array['descripcion', 'cantidad', 'precio_centavos']) <> '{}'::jsonb then
      raise exception 'Hay campos no admitidos en el detalle' using errcode = '23514';
    end if;
    cantidad := (linea->>'cantidad')::bigint;
    precio := (linea->>'precio_centavos')::bigint;
    if cantidad not between 1 and 100000 or precio < 1 then
      raise exception 'La cantidad y el precio deben ser mayores que cero' using errcode = '23514';
    end if;
    new.total_centavos := new.total_centavos + cantidad * precio;
  end loop;
  return new;
end;
$$;
revoke all on function dan_privado.calcular_venta() from public, anon, authenticated;
create trigger dan_calcular_venta before insert on public.ventas
for each row execute function dan_privado.calcular_venta();

alter table public.ventas enable row level security;
revoke all on public.ventas from public, anon, authenticated;
grant select on public.ventas to authenticated;
grant insert (id, empresa_id, sucursal_id, cliente, pago, items) on public.ventas to authenticated;
create policy ventas_lectura on public.ventas for select to authenticated using (
  (select public.es_superadministrador())
  or public.es_administrador_empresa(empresa_id)
  or (creado_por = (select auth.uid()) and public.usuario_pertenece_empresa(empresa_id))
);
create policy ventas_registro on public.ventas for insert to authenticated with check (
  creado_por = (select auth.uid())
  and (public.usuario_pertenece_empresa(empresa_id) or (select public.es_superadministrador()))
  and public.licencia_vigente(empresa_id)
);
