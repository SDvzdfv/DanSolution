-- Datos sintéticos. Ejecutar en una base de pruebas con las migraciones aplicadas.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('fa500000-0000-4000-8000-000000000003','dan-piloto-super@example.invalid','{}'),
 ('fa500000-0000-4000-8000-000000000004','dan-piloto-admin@example.invalid','{}'),
 ('fa500000-0000-4000-8000-000000000005','dan-piloto-user@example.invalid','{"nombre":"Cuenta piloto"}'),
 ('fa500000-0000-4000-8000-000000000006','dan-piloto-otro@example.invalid','{}');
insert into public.roles_usuarios(usuario_id,rol) values ('fa500000-0000-4000-8000-000000000003','superadministrador');
insert into public.empresas(id,nombre) values ('fa500000-0000-4000-8000-000000000001','Piloto A'), ('fa500000-0000-4000-8000-000000000002','Piloto B');
insert into public.licencias(empresa_id,fecha_vencimiento,limite_usuarios) values ('fa500000-0000-4000-8000-000000000001',current_date+1,2), ('fa500000-0000-4000-8000-000000000002',current_date+1,1);
insert into public.usuarios_empresas(usuario_id,empresa_id,rol) values ('fa500000-0000-4000-8000-000000000004','fa500000-0000-4000-8000-000000000001','administrador'), ('fa500000-0000-4000-8000-000000000005','fa500000-0000-4000-8000-000000000001','usuario'), ('fa500000-0000-4000-8000-000000000006','fa500000-0000-4000-8000-000000000002','usuario');
set local role authenticated;
select set_config('request.jwt.claim.sub','fa500000-0000-4000-8000-000000000004',true);
do $$
begin
 if (select count(*) from public.dan_directorio_empresa('fa500000-0000-4000-8000-000000000001')) <> 2 then raise exception 'Directorio administrador'; end if;
 if exists(select 1 from public.dan_directorio_empresa('fa500000-0000-4000-8000-000000000002')) then raise exception 'Directorio entre empresas'; end if;
 if exists(select 1 from public.dan_actividad) then raise exception 'Historial accesible al administrador'; end if;
 update public.usuarios_empresas set estado='inactivo' where usuario_id='fa500000-0000-4000-8000-000000000005' and empresa_id='fa500000-0000-4000-8000-000000000001';
 if not found then raise exception 'No se editó la membresía'; end if;
 update public.usuarios_empresas set estado='activo' where usuario_id='fa500000-0000-4000-8000-000000000005' and empresa_id='fa500000-0000-4000-8000-000000000001';
 if not found then raise exception 'No se reactivó la membresía'; end if;
end $$;
select set_config('request.jwt.claim.sub','fa500000-0000-4000-8000-000000000005',true);
do $$
begin
 if exists(select 1 from public.dan_directorio_empresa('fa500000-0000-4000-8000-000000000001')) then raise exception 'Directorio accesible al usuario'; end if;
 if (select count(*) from public.empresas where id in ('fa500000-0000-4000-8000-000000000001','fa500000-0000-4000-8000-000000000002')) <> 1 then raise exception 'Aislamiento del usuario'; end if;
end $$;
select set_config('request.jwt.claim.sub','fa500000-0000-4000-8000-000000000003',true);
update public.licencias set fecha_inicio=current_date-2, fecha_vencimiento=current_date-1 where empresa_id='fa500000-0000-4000-8000-000000000001';
do $$
begin
 if not public.es_superadministrador() or public.licencia_vigente('fa500000-0000-4000-8000-000000000001') then raise exception 'Falla al verificar vencimiento'; end if;
 if (select count(*) from public.dan_actividad where empresa_id='fa500000-0000-4000-8000-000000000001' and actor_id in ('fa500000-0000-4000-8000-000000000003','fa500000-0000-4000-8000-000000000004')) <> 3 then raise exception 'Historial incompleto'; end if;
 if (select count(*) from public.dan_directorio_empresa('fa500000-0000-4000-8000-000000000002')) <> 1 then raise exception 'Directorio superadministrador'; end if;
 update public.licencias set fecha_vencimiento=current_date+30 where empresa_id='fa500000-0000-4000-8000-000000000001';
 if not found then raise exception 'No pudo renovar la licencia'; end if;
end $$;
rollback;
