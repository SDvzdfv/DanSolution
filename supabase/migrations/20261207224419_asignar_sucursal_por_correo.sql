create function public.dan_asignar_por_correo(p_empresa uuid,p_correo text,p_sucursal uuid,p_rol text,p_estado text) returns void language plpgsql security definer set search_path='' as $$
declare es_super boolean:=public.es_superadministrador(); persona uuid; miembro public.usuarios_empresas;
begin
 if auth.uid() is null or public.dan_cambio_inicial_pendiente() or not(es_super or public.es_administrador_empresa(p_empresa)) then raise exception 'Se requiere permiso de administración.'; end if;
 perform 1 from public.empresas where id=p_empresa for update;
 if not public.licencia_vigente(p_empresa) then raise exception 'La empresa requiere una licencia vigente.'; end if;
 if p_sucursal is not null then
 perform 1 from public.sucursales where empresa_id=p_empresa and id=p_sucursal and estado='activa' for share;
 if not found then raise exception 'Selecciona una sucursal activa de la empresa.'; end if;
 end if;
 if p_rol not in ('usuario','administrador') or p_estado not in ('activo','inactivo') or p_rol is null or p_estado is null or (not es_super and p_rol<>'usuario') then raise exception 'Rol o estado no permitido.'; end if;
 select id into persona from auth.users where lower(email)=lower(trim(p_correo)) and deleted_at is null;
 if persona is null then raise exception 'No se encontró una cuenta con ese correo.'; end if;
 select * into miembro from public.usuarios_empresas where empresa_id=p_empresa and usuario_id=persona for update;
 if found then
 if miembro.rol<>'usuario' then raise exception 'Esta cuenta ya es administradora de la empresa.'; end if;
 update public.usuarios_empresas set sucursal_id=p_sucursal where id=miembro.id;
 else
 insert into public.usuarios_empresas(empresa_id,usuario_id,sucursal_id,rol,estado) values(p_empresa,persona,p_sucursal,p_rol,p_estado);
 end if;
end $$;
revoke all on function public.dan_asignar_por_correo(uuid,text,uuid,text,text) from public;
grant execute on function public.dan_asignar_por_correo(uuid,text,uuid,text,text) to authenticated;
