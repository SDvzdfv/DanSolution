create table public.categorias_producto(empresa_id uuid not null references public.empresas(id) on delete cascade,nombre text not null check(length(nombre) between 1 and 100 and nombre=btrim(nombre)),primary key(empresa_id,nombre));
create unique index categorias_producto_nombre on public.categorias_producto(empresa_id,lower(nombre));
insert into public.categorias_producto select distinct on (empresa_id,lower(trim(categoria))) empresa_id,trim(categoria) from public.inventario where nullif(trim(categoria),'') is not null order by empresa_id,lower(trim(categoria)),trim(categoria);
alter table public.categorias_producto enable row level security;
revoke all on public.categorias_producto from public,anon,authenticated;
grant select,insert on public.categorias_producto to authenticated;
create policy consultar on public.categorias_producto for select to authenticated using(not public.dan_cambio_inicial_pendiente() and (public.es_superadministrador() or public.es_administrador_empresa(empresa_id)));
create policy agregar on public.categorias_producto for insert to authenticated with check(not public.dan_cambio_inicial_pendiente() and public.licencia_vigente(empresa_id) and (public.es_superadministrador() or public.es_administrador_empresa(empresa_id)));
