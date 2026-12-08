CREATE OR REPLACE FUNCTION dan_privado.cerrar_caja_comprobante(p_caja uuid, p_conteo jsonb, p_esperado bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ventas jsonb; t public.cajas%rowtype; cobros jsonb; locales text;
begin
 if (select auth.uid()) is null or public.dan_cambio_inicial_pendiente() then raise exception 'No tienes acceso a esta caja.' using errcode='42501'; end if;
 perform public.dan_cerrar_con_conteo(p_caja,p_conteo,p_esperado);
 select * into strict t from public.cajas where id=p_caja and responsable=(select auth.uid());
 select coalesce(jsonb_object_agg(p.medio,jsonb_build_object('cantidad',p.cantidad,'total',p.total)),'{}'::jsonb) into cobros
 from (select pago::text medio,count(*) cantidad,sum(total_centavos) total from public.ventas where caja_id=t.id and empresa_id=t.empresa_id group by pago) p;
 select string_agg(s.nombre,' / ' order by s.nombre) into locales from public.sucursales s
 where s.empresa_id=t.empresa_id and (s.id=t.sucursal_apertura_id or exists(select 1 from public.ventas v where v.caja_id=t.id and v.empresa_id=t.empresa_id and v.sucursal_id=s.id));
 select coalesce(jsonb_agg(jsonb_build_object('fecha',v.fecha,'pago',v.pago,'items',v.items,'total_centavos',v.total_centavos) order by v.fecha desc,v.id desc),'[]'::jsonb)
 into ventas from public.ventas v where v.caja_id=t.id and v.empresa_id=t.empresa_id;
 return jsonb_build_object('ventas',ventas,'id',t.id,'responsable',t.responsable,'apertura',t.apertura,'cierre',t.cierre,'inicial',t.inicial,'contado',t.contado,'esperado',t.esperado,'denominaciones',t.denominaciones,'cobros',cobros,'nombreSucursal',coalesce(locales,'Sin sucursal registrada'));
end $function$
;