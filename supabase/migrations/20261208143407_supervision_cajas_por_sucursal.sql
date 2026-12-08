alter table public.cajas add column sucursal_apertura_id uuid references public.sucursales(id) on delete set null;
CREATE OR REPLACE FUNCTION public.dan_abrir_caja(p_empresa uuid, p_inicial bigint)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare nueva uuid;
begin
 if auth.uid() is null or public.dan_cambio_inicial_pendiente() or not(public.es_superadministrador() or public.usuario_pertenece_empresa(p_empresa)) or not public.licencia_vigente(p_empresa) then raise exception 'No tienes permiso para abrir caja en esta empresa.'; end if;
 if p_inicial is null or p_inicial<0 then raise exception 'Indica el efectivo inicial.'; end if;
 insert into public.cajas(empresa_id,responsable,inicial,sucursal_apertura_id)
 select p_empresa,auth.uid(),p_inicial,
 (select m.sucursal_id from public.usuarios_empresas m join public.sucursales s on s.id=m.sucursal_id and s.empresa_id=m.empresa_id where m.empresa_id=p_empresa and m.usuario_id=auth.uid() and m.estado='activo' and s.estado='activa' limit 1)
 returning id into nueva;
 return nueva;
exception when unique_violation then raise exception 'Ya tienes una caja abierta.';
end $function$;
create function public.dan_supervision_cajas(p_empresa uuid, p_sucursal uuid default null, p_estado text default 'todas', p_offset integer default 0)
returns table(id uuid,responsable uuid,apertura timestamptz,cierre timestamptz,inicial bigint,contado bigint,esperado bigint,denominaciones jsonb,sucursales uuid[],origen_sucursal text,cobros jsonb)
language sql stable security invoker set search_path = '' as $$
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
 where (select auth.uid()) is not null and (select public.es_superadministrador()) and not (select public.dan_cambio_inicial_pendiente())
 and c.empresa_id=p_empresa and (p_sucursal is null or p_sucursal=any(b.ids))
 and (p_estado='todas' or (p_estado='abiertas' and c.cierre is null) or (p_estado='cerradas' and c.cierre is not null))
 order by (c.cierre is null) desc,c.apertura desc,c.id
 limit 100 offset greatest(coalesce(p_offset,0),0);
$$;
revoke all on function public.dan_supervision_cajas(uuid,uuid,text,integer) from public,anon;
grant execute on function public.dan_supervision_cajas(uuid,uuid,text,integer) to authenticated;
