create table public.administradores_sucursales_caja (
 empresa_id uuid not null,
 usuario_id uuid not null,
 sucursal_id uuid not null,
 primary key(empresa_id,usuario_id,sucursal_id),
 foreign key(usuario_id,empresa_id) references public.usuarios_empresas(usuario_id,empresa_id) on delete cascade,
 foreign key(empresa_id,sucursal_id) references public.sucursales(empresa_id,id) on delete cascade
);
alter table public.administradores_sucursales_caja enable row level security;
revoke all on public.administradores_sucursales_caja from anon,authenticated;
grant select on public.administradores_sucursales_caja to authenticated;
create policy leer_asignaciones_caja on public.administradores_sucursales_caja for select to authenticated using (
 not (select public.dan_cambio_inicial_pendiente()) and ((select public.es_superadministrador()) or usuario_id=(select auth.uid()))
);
create function public.dan_sucursales_supervision(p_empresa uuid) returns uuid[]
language sql stable security invoker set search_path='' as $$
 select coalesce(array_agg(distinct x.id),array[]::uuid[]) from (
 select s.id from public.sucursales s where s.empresa_id=p_empresa and (select public.es_superadministrador())
 union
 select m.sucursal_id from public.usuarios_empresas m where m.empresa_id=p_empresa and m.usuario_id=(select auth.uid()) and m.rol='administrador' and m.estado='activo' and m.sucursal_id is not null
 union
 select a.sucursal_id from public.administradores_sucursales_caja a join public.usuarios_empresas m on m.usuario_id=a.usuario_id and m.empresa_id=a.empresa_id where a.empresa_id=p_empresa and a.usuario_id=(select auth.uid()) and m.rol='administrador' and m.estado='activo'
 ) x where (select auth.uid()) is not null and not (select public.dan_cambio_inicial_pendiente());
$$;
revoke all on function public.dan_sucursales_supervision(uuid) from public,anon;
grant execute on function public.dan_sucursales_supervision(uuid) to authenticated;
create function dan_privado.asignar_supervision_cajas(p_empresa uuid,p_usuario uuid,p_sucursales uuid[]) returns void
language plpgsql security definer set search_path='' as $$
begin
 if (select auth.uid()) is null or not public.es_superadministrador() or public.dan_cambio_inicial_pendiente() then raise exception 'Solo el superadministrador puede asignar supervisión de cajas.' using errcode='42501'; end if;
 perform 1 from public.usuarios_empresas where empresa_id=p_empresa and usuario_id=p_usuario and rol='administrador' and estado='activo' for update;
 if not found then raise exception 'Selecciona un administrador activo de la empresa.'; end if;
 if p_sucursales is null or exists(select 1 from unnest(p_sucursales) a(id) where a.id is null or not exists(select 1 from public.sucursales s where s.id=a.id and s.empresa_id=p_empresa)) then raise exception 'Selecciona sucursales de esta empresa.'; end if;
 delete from public.administradores_sucursales_caja where empresa_id=p_empresa and usuario_id=p_usuario;
 insert into public.administradores_sucursales_caja(empresa_id,usuario_id,sucursal_id) select distinct p_empresa,p_usuario,a.id from unnest(p_sucursales) a(id);
end $$;
revoke all on function dan_privado.asignar_supervision_cajas(uuid,uuid,uuid[]) from public,anon;
grant execute on function dan_privado.asignar_supervision_cajas(uuid,uuid,uuid[]) to authenticated;
create function public.dan_asignar_supervision_cajas(p_empresa uuid,p_usuario uuid,p_sucursales uuid[]) returns void
language sql security invoker set search_path='' as $$ select dan_privado.asignar_supervision_cajas(p_empresa,p_usuario,p_sucursales); $$;
revoke all on function public.dan_asignar_supervision_cajas(uuid,uuid,uuid[]) from public,anon;
grant execute on function public.dan_asignar_supervision_cajas(uuid,uuid,uuid[]) to authenticated;
alter policy consultar_cajas on public.cajas using (
 not (select public.dan_cambio_inicial_pendiente()) and (
 (select public.es_superadministrador()) or
 (responsable=(select auth.uid()) and public.usuario_pertenece_empresa(empresa_id)) or
 (public.es_administrador_empresa(empresa_id)
 and (sucursal_apertura_id is not null or exists(select 1 from public.ventas v where v.caja_id=cajas.id and v.empresa_id=cajas.empresa_id and v.sucursal_id is not null))
 and (sucursal_apertura_id is null or sucursal_apertura_id=any(public.dan_sucursales_supervision(empresa_id)))
 and not exists(select 1 from public.ventas v where v.caja_id=cajas.id and v.empresa_id=cajas.empresa_id and (v.sucursal_id is null or not (v.sucursal_id=any(public.dan_sucursales_supervision(cajas.empresa_id)))))
 )));
CREATE OR REPLACE FUNCTION public.dan_supervision_cajas(p_empresa uuid, p_sucursal uuid DEFAULT NULL::uuid, p_estado text DEFAULT 'todas'::text, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, responsable uuid, apertura timestamp with time zone, cierre timestamp with time zone, inicial bigint, contado bigint, esperado bigint, denominaciones jsonb, sucursales uuid[], origen_sucursal text, cobros jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select c.id,c.responsable,c.apertura,c.cierre,c.inicial,c.contado,c.esperado,c.denominaciones,
 b.ids,
 case when v.ids is not null then case when c.sucursal_apertura_id is not null then 'apertura y ventas' else 'ventas' end
 when c.sucursal_apertura_id is not null then 'apertura' when m.sucursal_id is not null then 'asignación actual (referencia)' else 'sin sucursal registrada' end,
 coalesce(v.cobros,'{}'::jsonb)
 from public.cajas c
 left join lateral (
  select array_agg(distinct v.sucursal_id) filter (where v.sucursal_id is not null) as ids,
   (select jsonb_object_agg(p.medio,jsonb_build_object('cantidad',p.cantidad,'total',p.total)) from (
    select vv.pago medio,count(*) cantidad,sum(vv.total_centavos) total from public.ventas vv where vv.caja_id=c.id and vv.empresa_id=c.empresa_id group by vv.pago
   ) p) cobros
  from public.ventas v where v.caja_id=c.id and v.empresa_id=c.empresa_id
 ) v on true
 left join lateral (select u.sucursal_id from public.usuarios_empresas u where u.empresa_id=c.empresa_id and u.usuario_id=c.responsable and u.estado='activo' limit 1) m on true
 cross join lateral (select array(select distinct x from unnest(coalesce(v.ids,array[]::uuid[]) || case when c.sucursal_apertura_id is not null then array[c.sucursal_apertura_id] when v.ids is null and m.sucursal_id is not null then array[m.sucursal_id] else array[]::uuid[] end) x where x is not null) ids) b
 where (select auth.uid()) is not null and not (select public.dan_cambio_inicial_pendiente())
 and ((select public.es_superadministrador()) or (
  public.es_administrador_empresa(p_empresa)
  and (c.sucursal_apertura_id is not null or v.ids is not null)
  and cardinality(b.ids)>0
  and b.ids <@ public.dan_sucursales_supervision(p_empresa)
  and not exists(select 1 from public.ventas z where z.caja_id=c.id and z.empresa_id=c.empresa_id and z.sucursal_id is null)
 ))
 and c.empresa_id=p_empresa and (p_sucursal is null or p_sucursal=any(b.ids))
 and (p_estado='todas' or (p_estado='abiertas' and c.cierre is null) or (p_estado='cerradas' and c.cierre is not null))
 order by (c.cierre is null) desc,c.apertura desc,c.id
 limit 100 offset greatest(coalesce(p_offset,0),0);
$function$;
