create function public.dan_cambio_inicial_pendiente() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users where id=(select auth.uid()) and raw_app_meta_data->>'dan_clave_temporal'='true')
$$;
revoke all on function public.dan_cambio_inicial_pendiente() from public;
grant execute on function public.dan_cambio_inicial_pendiente() to authenticated;
create function public.dan_finalizar_cambio_inicial() returns trigger language plpgsql set search_path='' as $$
begin
 new.raw_app_meta_data := coalesce(new.raw_app_meta_data,'{}'::jsonb) - 'dan_clave_temporal';
 return new;
end $$;
revoke all on function public.dan_finalizar_cambio_inicial() from public;
create trigger dan_clave_actualizada before update of encrypted_password on auth.users for each row
 when (old.raw_app_meta_data->>'dan_clave_temporal'='true' and new.encrypted_password is distinct from old.encrypted_password and length(new.encrypted_password)>0)
 execute function public.dan_finalizar_cambio_inicial();
do $$ declare tabla text; begin
 foreach tabla in array array['empresas','licencias','roles_usuarios','usuarios_empresas','empresas_administradas','sucursales','dan_actividad','ventas','inventario'] loop
 execute format('create policy primer_acceso on public.%I as restrictive for all to authenticated using (not (select public.dan_cambio_inicial_pendiente())) with check (not (select public.dan_cambio_inicial_pendiente()))',tabla);
 end loop;
end $$;
create or replace function public.es_administrador_empresa(p_empresa_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select not public.dan_cambio_inicial_pendiente() and exists(select 1 from public.usuarios_empresas where empresa_id=p_empresa_id and usuario_id=(select auth.uid()) and rol='administrador' and estado='activo')
$$;
