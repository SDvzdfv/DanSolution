create table dan_privado.altas_pendientes(token uuid primary key default gen_random_uuid(),actor uuid not null,correo text not null,empresa uuid,datos jsonb,rol text not null,vence timestamptz not null default now()+interval '5 minutes');
create function public.dan_preparar_alta(p_correo text,p_empresa uuid,p_datos jsonb,p_rol text) returns uuid language plpgsql security definer set search_path='' as $$
declare t uuid;
begin
 if public.dan_cambio_inicial_pendiente() or auth.uid() is null or p_rol not in ('usuario','administrador') or p_rol is null then raise exception 'Alta no permitida'; end if;
 if p_datos is not null then
  if p_empresa is not null or p_rol<>'administrador' or not public.es_superadministrador() then raise exception 'Alta no permitida'; end if;
 elsif p_empresa is null or not public.licencia_vigente(p_empresa) or not (public.es_superadministrador() or (p_rol='usuario' and public.es_administrador_empresa(p_empresa))) then raise exception 'Alta no permitida'; end if;
 delete from dan_privado.altas_pendientes where vence<now();
 insert into dan_privado.altas_pendientes(actor,correo,empresa,datos,rol) values(auth.uid(),lower(trim(p_correo)),p_empresa,p_datos,p_rol) returning token into t;
 return t;
end $$;
revoke all on function public.dan_preparar_alta(text,uuid,jsonb,text) from public;
grant execute on function public.dan_preparar_alta(text,uuid,jsonb,text) to authenticated;
create function dan_privado.completar_alta() returns trigger language plpgsql security definer set search_path='' as $$
declare a dan_privado.altas_pendientes; anterior text:=current_setting('request.jwt.claim.sub',true); e uuid;
begin
 delete from dan_privado.altas_pendientes where token::text=new.raw_user_meta_data->>'dan_alta' and correo=lower(new.email) and vence>now() returning * into a;
 if not found then raise exception 'Para crear una cuenta se requiere una empresa asignada.'; end if;
 perform set_config('request.jwt.claim.sub',a.actor::text,true);
 if public.dan_cambio_inicial_pendiente() then raise exception 'Alta no permitida'; end if;
 if a.datos is not null then
 e:=public.dan_crear_empresa_administrada(a.datos->>'nombre',a.datos->>'ruc',a.datos->>'estado',a.datos->>'tipo',new.email);
 else
 if not (public.es_superadministrador() or (a.rol='usuario' and public.es_administrador_empresa(a.empresa))) or not public.licencia_vigente(a.empresa) then raise exception 'Alta no permitida'; end if;
 insert into public.usuarios_empresas(empresa_id,usuario_id,rol,estado) values(a.empresa,new.id,a.rol,'activo');
 end if;
 perform set_config('request.jwt.claim.sub',coalesce(anterior,''),true);
 return new;
end $$;
create trigger dan_alta_con_empresa after insert on auth.users for each row when(new.raw_user_meta_data ? 'dan_alta') execute function dan_privado.completar_alta();
create function dan_privado.verificar_cuenta_asignada() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from auth.users where id=old.usuario_id) and not exists(select from public.roles_usuarios where usuario_id=old.usuario_id and rol='superadministrador') and not exists(select from public.usuarios_empresas where usuario_id=old.usuario_id) then raise exception 'Esta operación dejaría una cuenta sin empresa. Asígnala primero a otra empresa.'; end if;
 return null;
end $$;
create function dan_privado.serializar_retiro_cuenta() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update auth.users set updated_at=updated_at where id=old.usuario_id;
 return old;
end $$;
create trigger dan_bloquear_retiro before delete on public.usuarios_empresas for each row execute function dan_privado.serializar_retiro_cuenta();
create constraint trigger dan_conservar_empresa after delete on public.usuarios_empresas deferrable initially deferred for each row execute function dan_privado.verificar_cuenta_asignada();
create constraint trigger dan_conservar_empresa_global after delete or update on public.roles_usuarios deferrable initially deferred for each row when(old.rol='superadministrador') execute function dan_privado.verificar_cuenta_asignada();