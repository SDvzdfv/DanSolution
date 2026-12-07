alter table public.sucursales add constraint sucursales_empresa_sucursal unique (empresa_id,id);
alter table public.usuarios_empresas add column sucursal_id uuid,
 add constraint trabajador_sucursal_empresa foreign key (empresa_id,sucursal_id) references public.sucursales(empresa_id,id);
create function public.dan_sucursal_de_venta() returns trigger language plpgsql security definer set search_path='' as $$
declare asignada uuid;
begin
 if public.es_superadministrador() or public.es_administrador_empresa(new.empresa_id) then return new; end if;
 select m.sucursal_id into asignada from public.usuarios_empresas m join public.sucursales s on s.id=m.sucursal_id and s.empresa_id=m.empresa_id
 where m.usuario_id=auth.uid() and m.empresa_id=new.empresa_id and m.rol='usuario' and m.estado='activo' and s.estado='activa' for share of m,s;
 if asignada is null then raise exception 'Tu administrador debe asignarte una sucursal activa antes de vender.'; end if;
 if new.sucursal_id is not null and new.sucursal_id<>asignada then raise exception 'La sucursal asignada cambió. Actualiza el panel.'; end if;
 new.sucursal_id:=asignada;
 return new;
end $$;
revoke all on function public.dan_sucursal_de_venta() from public;
create trigger a_asignar_sucursal before insert on public.ventas for each row execute function public.dan_sucursal_de_venta();
