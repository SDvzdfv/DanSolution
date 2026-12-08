alter table public.cajas add column denominaciones jsonb;
create function public.dan_cobros_turno(p_caja uuid) returns table(medio text,cantidad bigint,total numeric) language sql stable security definer set search_path='' as $$
 select v.pago::text,count(*),sum(v.total_centavos) from public.ventas v join public.cajas c on c.id=v.caja_id
 where c.id=p_caja and c.responsable=auth.uid() and not public.dan_cambio_inicial_pendiente()
 and (public.es_superadministrador() or public.usuario_pertenece_empresa(c.empresa_id)) group by v.pago
$$;
create function public.dan_cerrar_con_conteo(p_caja uuid,p_conteo jsonb,p_esperado bigint) returns void language plpgsql security definer set search_path='' as $$
declare pieza record; valor integer; monto bigint:=0;
begin
 if jsonb_typeof(p_conteo) is distinct from 'object' or p_esperado is null then raise exception 'Revisa el conteo.'; end if;
 for pieza in select * from jsonb_each_text(p_conteo) loop
 if pieza.key not in ('m100','m50','m25','m10','m5','m1','b10000','b5000','b2000','b1000','b500','b200','b100') or pieza.value is null or pieza.value !~ '^[0-9]{1,7}$' then raise exception 'Denominación o cantidad no válida.'; end if;
 valor:=substring(pieza.key from 2)::integer;
 monto:=monto+valor::bigint*pieza.value::integer;
 end loop;
 perform public.dan_cerrar_caja(p_caja,monto);
 update public.cajas set denominaciones=p_conteo where id=p_caja and esperado=p_esperado;
 if not found then raise exception 'El efectivo esperado cambió. Revisa el resumen y confirma de nuevo.'; end if;
end $$;
revoke all on function public.dan_cobros_turno(uuid),public.dan_cerrar_con_conteo(uuid,jsonb,bigint) from public;
grant execute on function public.dan_cobros_turno(uuid),public.dan_cerrar_con_conteo(uuid,jsonb,bigint) to authenticated;
