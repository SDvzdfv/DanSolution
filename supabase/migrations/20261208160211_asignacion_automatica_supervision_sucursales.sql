create function dan_privado.asignar_caja_nueva_sucursal() returns trigger
language plpgsql security definer set search_path='' as $$
declare actor uuid := (select auth.uid()); admin_id uuid;
begin
 if actor is not null and not public.dan_cambio_inicial_pendiente() then
   if exists(select 1 from public.usuarios_empresas m where m.empresa_id=new.empresa_id and m.usuario_id=actor and m.rol='administrador' and m.estado='activo') then
     admin_id:=actor;
   elsif public.es_superadministrador() then
     select (array_agg(m.usuario_id))[1] into admin_id from public.usuarios_empresas m where m.empresa_id=new.empresa_id and m.rol='administrador' and m.estado='activo' having count(*)=1;
   end if;
   if admin_id is not null then
     insert into public.administradores_sucursales_caja(empresa_id,usuario_id,sucursal_id) values(new.empresa_id,admin_id,new.id) on conflict do nothing;
   end if;
 end if;
 return new;
end $$;
revoke all on function dan_privado.asignar_caja_nueva_sucursal() from public,anon,authenticated;
create trigger dan_asignar_caja_nueva_sucursal after insert on public.sucursales for each row execute function dan_privado.asignar_caja_nueva_sucursal();

create function dan_privado.asignar_cajas_primer_admin() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.rol<>'administrador' or new.estado<>'activo' then return new; end if;
 if tg_op='UPDATE' then
   if old.rol='administrador' and old.estado='activo' then return new; end if;
 end if;
 if (select count(*) from public.usuarios_empresas m where m.empresa_id=new.empresa_id and m.rol='administrador' and m.estado='activo')=1 then
   insert into public.administradores_sucursales_caja(empresa_id,usuario_id,sucursal_id)
   select new.empresa_id,new.usuario_id,s.id from public.sucursales s where s.empresa_id=new.empresa_id on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function dan_privado.asignar_cajas_primer_admin() from public,anon,authenticated;
create trigger dan_asignar_cajas_primer_admin after insert or update of rol,estado on public.usuarios_empresas for each row execute function dan_privado.asignar_cajas_primer_admin();

-- Inicializar solamente empresas con un administrador activo inequívoco.
insert into public.administradores_sucursales_caja(empresa_id,usuario_id,sucursal_id)
select m.empresa_id,m.usuario_id,s.id from public.usuarios_empresas m join public.sucursales s on s.empresa_id=m.empresa_id
where m.rol='administrador' and m.estado='activo'
and (select count(*) from public.usuarios_empresas a where a.empresa_id=m.empresa_id and a.rol='administrador' and a.estado='activo')=1
on conflict do nothing;
