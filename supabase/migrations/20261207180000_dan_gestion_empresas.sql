create policy dan_usuarios_lectura on public.usuarios_empresas
for select to authenticated using (
  usuario_id = (select auth.uid()) or public.es_administrador_empresa(empresa_id)
);

create policy dan_usuarios_alta on public.usuarios_empresas
for insert to authenticated with check (
  rol = 'usuario' and public.es_administrador_empresa(empresa_id)
  and public.licencia_vigente(empresa_id)
);

create policy dan_usuarios_edicion on public.usuarios_empresas
for update to authenticated
using (rol = 'usuario' and public.es_administrador_empresa(empresa_id)
       and public.licencia_vigente(empresa_id))
with check (rol = 'usuario' and public.es_administrador_empresa(empresa_id)
            and public.licencia_vigente(empresa_id));

grant update (nombre, ruc, estado) on public.empresas to authenticated;

create policy dan_sucursales_lectura on public.sucursales
for select to authenticated using (public.usuario_pertenece_empresa(empresa_id));

-- Evita cambiar identificadores o trasladar una asignación existente.
create function public.dan_proteger_asignacion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if row(new.id, new.usuario_id, new.empresa_id)
      is distinct from row(old.id, old.usuario_id, old.empresa_id) then
    raise exception 'La identidad de una asignación no puede cambiarse';
  end if;
  return new;
end;
$$;
revoke execute on function public.dan_proteger_asignacion() from public, anon, authenticated;
create trigger dan_proteger_asignacion before update on public.usuarios_empresas
for each row execute function public.dan_proteger_asignacion();
