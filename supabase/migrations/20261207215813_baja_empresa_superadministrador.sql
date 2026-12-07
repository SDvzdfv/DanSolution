create function public.dan_eliminar_empresa(p_id uuid,p_nombre text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.es_superadministrador() or public.dan_cambio_inicial_pendiente() then raise exception 'Solo el superadministrador puede eliminar empresas.' using errcode='42501'; end if;
 delete from public.empresas where id=p_id and nombre=p_nombre;
 if not found then raise exception 'La empresa cambió o ya fue eliminada. Actualiza la lista.'; end if;
exception when foreign_key_violation then raise exception 'La empresa tiene registros vinculados (ventas, inventario o sucursales). Puedes desactivarla desde Editar empresa.';
end $$;
revoke all on function public.dan_eliminar_empresa(uuid,text) from public;
grant execute on function public.dan_eliminar_empresa(uuid,text) to authenticated;
