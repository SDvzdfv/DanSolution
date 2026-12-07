create schema if not exists dan_privado;
revoke all on schema dan_privado from public, anon, authenticated;
grant usage on schema dan_privado to authenticated;

create function dan_privado.directorio_empresa(p_empresa_id uuid)
returns table (usuario_id uuid, nombre text, correo text)
language sql stable security definer set search_path = ''
as $$
  select m.usuario_id,
         left(nullif(trim(u.raw_user_meta_data->>'nombre'), ''), 120),
         u.email::text
  from public.usuarios_empresas m
  join auth.users u on u.id = m.usuario_id
  where m.empresa_id = p_empresa_id
    and (select auth.uid()) is not null
    and (public.es_superadministrador() or public.es_administrador_empresa(p_empresa_id));
$$;
revoke all on function dan_privado.directorio_empresa(uuid) from public, anon, authenticated;
grant execute on function dan_privado.directorio_empresa(uuid) to authenticated;

create function public.dan_directorio_empresa(p_empresa_id uuid)
returns table (usuario_id uuid, nombre text, correo text)
language sql stable security invoker set search_path = ''
as $$ select * from dan_privado.directorio_empresa(p_empresa_id); $$;
revoke all on function public.dan_directorio_empresa(uuid) from public, anon, authenticated;
grant execute on function public.dan_directorio_empresa(uuid) to authenticated;

create table public.dan_actividad (
  id bigint generated always as identity primary key,
  empresa_id uuid not null,
  registro_id uuid not null,
  actor_id uuid,
  actor_correo text,
  entidad text not null check (entidad in ('licencias', 'usuarios_empresas')),
  accion text not null check (accion in ('alta', 'actualizacion')),
  datos jsonb not null,
  fecha timestamptz not null default statement_timestamp()
);
alter table public.dan_actividad enable row level security;
revoke all on table public.dan_actividad from public, anon, authenticated;
grant select on table public.dan_actividad to authenticated;
create policy dan_actividad_lectura on public.dan_actividad
for select to authenticated using ((select public.es_superadministrador()));

create function dan_privado.registrar_actividad()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_datos jsonb;
begin
  if tg_op = 'UPDATE' and row(new.*) is not distinct from row(old.*) then
    return new;
  end if;
  if tg_table_name = 'licencias' then
    v_datos := jsonb_build_object('estado', new.estado, 'inicio', new.fecha_inicio,
      'vence', new.fecha_vencimiento, 'usuarios', new.limite_usuarios,
      'sucursales', new.limite_sucursales, 'negocios', new.limite_empresas);
    if tg_op = 'UPDATE' then
      v_datos := v_datos || jsonb_build_object('vencimiento_anterior', old.fecha_vencimiento);
    end if;
  else
    v_datos := jsonb_build_object('usuario_id', new.usuario_id, 'rol', new.rol, 'estado', new.estado);
    if tg_op = 'UPDATE' then
      v_datos := v_datos || jsonb_build_object('rol_anterior', old.rol, 'estado_anterior', old.estado);
    end if;
  end if;
  insert into public.dan_actividad (empresa_id, registro_id, actor_id, actor_correo, entidad, accion, datos)
  values (new.empresa_id, new.id, v_actor, (select u.email from auth.users u where u.id = v_actor),
    tg_table_name, case when tg_op = 'INSERT' then 'alta' else 'actualizacion' end, v_datos);
  return new;
end;
$$;
revoke all on function dan_privado.registrar_actividad() from public, anon, authenticated;
create trigger dan_registrar_licencia after insert or update on public.licencias
for each row execute function dan_privado.registrar_actividad();
create trigger dan_registrar_membresia after insert or update on public.usuarios_empresas
for each row execute function dan_privado.registrar_actividad();
