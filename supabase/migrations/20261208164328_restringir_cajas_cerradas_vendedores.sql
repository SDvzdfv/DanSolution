alter policy consultar_cajas on public.cajas using (
 not (select public.dan_cambio_inicial_pendiente()) and (
 (select public.es_superadministrador()) or
 (responsable=(select auth.uid()) and public.usuario_pertenece_empresa(empresa_id) and (cierre is null or public.es_administrador_empresa(empresa_id))) or dan_privado.caja_en_sucursales(id)
 ));
create or replace function public.dan_cobros_turno(p_caja uuid)
returns table(medio text,cantidad bigint,total numeric)
language sql stable security definer set search_path='' as $$
 select v.pago::text,count(*),sum(v.total_centavos) from public.ventas v join public.cajas c on c.id=v.caja_id
 where c.id=p_caja and c.responsable=(select auth.uid()) and not public.dan_cambio_inicial_pendiente()
 and (public.es_superadministrador() or public.usuario_pertenece_empresa(c.empresa_id))
 and (c.cierre is null or public.es_superadministrador() or public.es_administrador_empresa(c.empresa_id)) group by v.pago
$$;
-- El comprobante se entrega en la misma transacción del cierre; no se habilita una consulta posterior.
create function dan_privado.cerrar_caja_comprobante(p_caja uuid,p_conteo jsonb,p_esperado bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare t public.cajas%rowtype; cobros jsonb; locales text;
begin
 if (select auth.uid()) is null or public.dan_cambio_inicial_pendiente() then raise exception 'No tienes acceso a esta caja.' using errcode='42501'; end if;
 perform public.dan_cerrar_con_conteo(p_caja,p_conteo,p_esperado);
 select * into strict t from public.cajas where id=p_caja and responsable=(select auth.uid());
 select coalesce(jsonb_object_agg(p.medio,jsonb_build_object('cantidad',p.cantidad,'total',p.total)),'{}'::jsonb) into cobros
 from (select pago::text medio,count(*) cantidad,sum(total_centavos) total from public.ventas where caja_id=t.id and empresa_id=t.empresa_id group by pago) p;
 select string_agg(s.nombre,' / ' order by s.nombre) into locales from public.sucursales s
 where s.empresa_id=t.empresa_id and (s.id=t.sucursal_apertura_id or exists(select 1 from public.ventas v where v.caja_id=t.id and v.empresa_id=t.empresa_id and v.sucursal_id=s.id));
 return jsonb_build_object('id',t.id,'responsable',t.responsable,'apertura',t.apertura,'cierre',t.cierre,'inicial',t.inicial,'contado',t.contado,'esperado',t.esperado,'denominaciones',t.denominaciones,'cobros',cobros,'nombreSucursal',coalesce(locales,'Sin sucursal registrada'));
end $$;
revoke all on function dan_privado.cerrar_caja_comprobante(uuid,jsonb,bigint) from public,anon;
grant execute on function dan_privado.cerrar_caja_comprobante(uuid,jsonb,bigint) to authenticated;
create function public.dan_cerrar_caja_comprobante(p_caja uuid,p_conteo jsonb,p_esperado bigint) returns jsonb
language sql security invoker set search_path='' as $$ select dan_privado.cerrar_caja_comprobante(p_caja,p_conteo,p_esperado); $$;
revoke all on function public.dan_cerrar_caja_comprobante(uuid,jsonb,bigint) from public,anon;
grant execute on function public.dan_cerrar_caja_comprobante(uuid,jsonb,bigint) to authenticated;
