create table public.cajas (
 id uuid primary key default gen_random_uuid(), empresa_id uuid not null references public.empresas(id),
 responsable uuid not null, apertura timestamptz not null default clock_timestamp(), cierre timestamptz,
 inicial bigint not null check(inicial>=0), contado bigint check(contado>=0), esperado bigint
);
create unique index caja_abierta_por_persona on public.cajas(empresa_id,responsable) where cierre is null;
alter table public.ventas add column caja_id uuid references public.cajas(id);
create index ventas_por_caja on public.ventas(caja_id) where caja_id is not null;
alter table public.cajas enable row level security;
revoke all on public.cajas from public,anon,authenticated;
grant select on public.cajas to authenticated;
create policy consultar_cajas on public.cajas for select to authenticated using (
 not public.dan_cambio_inicial_pendiente() and (public.es_superadministrador() or public.es_administrador_empresa(empresa_id)
 or (responsable=auth.uid() and public.usuario_pertenece_empresa(empresa_id))));
create function public.dan_abrir_caja(p_empresa uuid,p_inicial bigint) returns uuid language plpgsql security definer set search_path='' as $$
declare nueva uuid;
begin
 if auth.uid() is null or public.dan_cambio_inicial_pendiente() or not(public.es_superadministrador() or public.usuario_pertenece_empresa(p_empresa)) or not public.licencia_vigente(p_empresa) then raise exception 'No tienes permiso para abrir caja en esta empresa.'; end if;
 if p_inicial is null or p_inicial<0 then raise exception 'Indica el efectivo inicial.'; end if;
 insert into public.cajas(empresa_id,responsable,inicial) values(p_empresa,auth.uid(),p_inicial) returning id into nueva;
 return nueva;
exception when unique_violation then raise exception 'Ya tienes una caja abierta.';
end $$;
create function dan_privado.vincular_venta_caja() returns trigger language plpgsql security definer set search_path='' as $$
declare turno public.cajas;
begin
 select * into turno from public.cajas where empresa_id=new.empresa_id and responsable=auth.uid() and cierre is null for update;
 if turno.id is null then raise exception 'Abre tu caja antes de registrar la venta.'; end if;
 if (turno.apertura at time zone 'America/Guayaquil')::date<>(clock_timestamp() at time zone 'America/Guayaquil')::date then raise exception 'Cierra la caja anterior y abre la de hoy.'; end if;
 new.caja_id:=turno.id;
 return new;
end $$;
create trigger b_vincular_caja before insert on public.ventas for each row execute function dan_privado.vincular_venta_caja();
create function public.dan_cerrar_caja(p_caja uuid,p_contado bigint) returns void language plpgsql security definer set search_path='' as $$
declare turno public.cajas; efectivo bigint;
begin
 select * into turno from public.cajas where id=p_caja and responsable=auth.uid() for update;
 if turno.id is null or public.dan_cambio_inicial_pendiente() or not(public.usuario_pertenece_empresa(turno.empresa_id) or public.es_superadministrador()) then raise exception 'No tienes acceso a esta caja.'; end if;
 if turno.cierre is not null then raise exception 'La caja ya está cerrada.'; end if;
 if p_contado is null or p_contado<0 then raise exception 'Ingresa el efectivo contado.'; end if;
 select coalesce(sum(total_centavos),0) into efectivo from public.ventas where caja_id=p_caja and pago='efectivo';
 update public.cajas set cierre=clock_timestamp(), contado=p_contado,esperado=turno.inicial+efectivo where id=p_caja;
end $$;
create function public.dan_reporte_ventas(p_empresa uuid,p_desde date,p_hasta date) returns table(medio text,operaciones bigint,total numeric) language sql stable security invoker set search_path='' as $$
 select pago::text,count(*),sum(total_centavos) from public.ventas where empresa_id=p_empresa and fecha>=(p_desde::timestamp at time zone 'America/Guayaquil') and fecha<((p_hasta+1)::timestamp at time zone 'America/Guayaquil') group by pago order by pago
$$;
revoke all on function public.dan_abrir_caja(uuid,bigint),public.dan_cerrar_caja(uuid,bigint),public.dan_reporte_ventas(uuid,date,date) from public;
grant execute on function public.dan_abrir_caja(uuid,bigint),public.dan_cerrar_caja(uuid,bigint),public.dan_reporte_ventas(uuid,date,date) to authenticated;
