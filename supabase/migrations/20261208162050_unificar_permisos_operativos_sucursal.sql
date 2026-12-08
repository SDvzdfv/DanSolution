-- Autorización de sucursales para las operaciones; los administradores conservan el alta de nuevas sucursales.
create function public.dan_admin_sucursal(p_empresa uuid,p_sucursal uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select p_sucursal is not null and public.es_administrador_empresa(p_empresa) and p_sucursal=any(public.dan_sucursales_supervision(p_empresa));
$$;
revoke all on function public.dan_admin_sucursal(uuid,uuid) from public,anon;
grant execute on function public.dan_admin_sucursal(uuid,uuid) to authenticated;

-- Consultar todas las ventas del turno internamente para no ocultar una sucursal fuera del permiso por efecto de RLS.
create function dan_privado.caja_en_sucursales(p_caja uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.cajas c where c.id=p_caja and (select auth.uid()) is not null
  and not public.dan_cambio_inicial_pendiente() and public.es_administrador_empresa(c.empresa_id)
  and (c.sucursal_apertura_id is not null or exists(select 1 from public.ventas v where v.caja_id=c.id and v.empresa_id=c.empresa_id and v.sucursal_id is not null))
  and (c.sucursal_apertura_id is null or public.dan_admin_sucursal(c.empresa_id,c.sucursal_apertura_id))
  and not exists(select 1 from public.ventas v where v.caja_id=c.id and v.empresa_id=c.empresa_id and not coalesce(public.dan_admin_sucursal(c.empresa_id,v.sucursal_id),false))
 );
$$;
revoke all on function dan_privado.caja_en_sucursales(uuid) from public,anon;
grant execute on function dan_privado.caja_en_sucursales(uuid) to authenticated;
alter policy consultar_cajas on public.cajas using (
 not (select public.dan_cambio_inicial_pendiente()) and (
 (select public.es_superadministrador()) or
 (responsable=(select auth.uid()) and public.usuario_pertenece_empresa(empresa_id)) or dan_privado.caja_en_sucursales(id)
 ));
alter policy inventario_lectura on public.inventario using (
 (select public.es_superadministrador()) or public.dan_admin_sucursal(empresa_id,sucursal_id) or exists(
 select 1 from public.usuarios_empresas m where m.usuario_id=(select auth.uid()) and m.rol='usuario' and m.estado='activo' and m.empresa_id=inventario.empresa_id and m.sucursal_id=inventario.sucursal_id)
);
alter policy inventario_alta on public.inventario with check ((public.es_superadministrador() or public.dan_admin_sucursal(empresa_id,sucursal_id)) and public.licencia_vigente(empresa_id));
alter policy inventario_edicion on public.inventario using ((public.es_superadministrador() or public.dan_admin_sucursal(empresa_id,sucursal_id)) and public.licencia_vigente(empresa_id)) with check ((public.es_superadministrador() or public.dan_admin_sucursal(empresa_id,sucursal_id)) and public.licencia_vigente(empresa_id));
alter policy ventas_lectura on public.ventas using (
 (select public.es_superadministrador()) or public.dan_admin_sucursal(empresa_id,sucursal_id) or
 (creado_por=(select auth.uid()) and public.usuario_pertenece_empresa(empresa_id) and not public.es_administrador_empresa(empresa_id))
);
alter policy ventas_registro on public.ventas with check (
 creado_por=(select auth.uid()) and public.licencia_vigente(empresa_id) and
 ((select public.es_superadministrador()) or public.dan_admin_sucursal(empresa_id,sucursal_id) or exists(
 select 1 from public.usuarios_empresas m where m.usuario_id=(select auth.uid()) and m.rol='usuario' and m.estado='activo' and m.empresa_id=ventas.empresa_id and m.sucursal_id=ventas.sucursal_id))
);
alter policy "Administrador actualiza sus sucursales" on public.sucursales using (public.dan_admin_sucursal(empresa_id,id) and public.licencia_vigente(empresa_id)) with check (public.dan_admin_sucursal(empresa_id,id) and public.licencia_vigente(empresa_id));
alter policy "Administrador elimina sus sucursales" on public.sucursales using (public.dan_admin_sucursal(empresa_id,id) and public.licencia_vigente(empresa_id));

create function public.dan_reporte_ventas_sucursal(p_empresa uuid,p_desde date,p_hasta date,p_sucursal uuid default null)
returns table(medio text,operaciones bigint,total numeric)
language sql stable security invoker set search_path='' as $$
 select pago::text,count(*),sum(total_centavos) from public.ventas where empresa_id=p_empresa and (p_sucursal is null or sucursal_id=p_sucursal) and fecha>=(p_desde::timestamp at time zone 'America/Guayaquil') and fecha<((p_hasta+1)::timestamp at time zone 'America/Guayaquil') group by pago order by pago
$$;
revoke all on function public.dan_reporte_ventas_sucursal(uuid,date,date,uuid) from public,anon;
grant execute on function public.dan_reporte_ventas_sucursal(uuid,date,date,uuid) to authenticated;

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
  dan_privado.caja_en_sucursales(c.id)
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
