-- Ejecutar con las migraciones aplicadas. Los datos sintéticos se revierten.
begin;
insert into auth.users(id) values ('fa600000-0000-4000-8000-000000000003'), ('fa600000-0000-4000-8000-000000000004'), ('fa600000-0000-4000-8000-000000000005');
insert into public.empresas (id,nombre) values ('fa600000-0000-4000-8000-000000000001','Ventas prueba A'), ('fa600000-0000-4000-8000-000000000002','Ventas prueba B');
insert into public.licencias (empresa_id,fecha_inicio,fecha_vencimiento,limite_usuarios) values ('fa600000-0000-4000-8000-000000000001',current_date-2,current_date+1,3), ('fa600000-0000-4000-8000-000000000002',current_date-2,current_date+1,1);
insert into public.usuarios_empresas(usuario_id,empresa_id,rol) values ('fa600000-0000-4000-8000-000000000003','fa600000-0000-4000-8000-000000000001','usuario'), ('fa600000-0000-4000-8000-000000000004','fa600000-0000-4000-8000-000000000001','administrador'), ('fa600000-0000-4000-8000-000000000005','fa600000-0000-4000-8000-000000000002','usuario');
insert into public.sucursales(id,empresa_id,nombre) values ('fa600000-0000-4000-8000-000000000006','fa600000-0000-4000-8000-000000000001','Sucursal prueba');
set local role authenticated;
select set_config('request.jwt.claim.sub','fa600000-0000-4000-8000-000000000003',true);
insert into public.ventas(empresa_id,sucursal_id,pago,items) values ('fa600000-0000-4000-8000-000000000001','fa600000-0000-4000-8000-000000000006','efectivo','[{"descripcion":"Servicio","cantidad":3,"precio_centavos":125}]');
do $$
begin
  if (select total_centavos from public.ventas where empresa_id='fa600000-0000-4000-8000-000000000001') <> 375 then raise exception 'Total incorrecto'; end if;
  begin
    insert into public.ventas(empresa_id,pago,items) values ('fa600000-0000-4000-8000-000000000002','efectivo','[{"descripcion":"Servicio","cantidad":3,"precio_centavos":125}]');
    raise exception 'Registró una venta en otra empresa';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.ventas(empresa_id,pago,items) values ('fa600000-0000-4000-8000-000000000001','efectivo','[{"descripcion":"Inválido","cantidad":0,"precio_centavos":125}]');
    raise exception 'Registró cantidad inválida';
  exception when check_violation then null;
  end;
  begin
    update public.ventas set total_centavos=0 where empresa_id='fa600000-0000-4000-8000-000000000001';
    raise exception 'Se modificó un total guardado';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub','fa600000-0000-4000-8000-000000000004',true);
do $$
begin
 if (select count(*) from public.ventas where empresa_id='fa600000-0000-4000-8000-000000000001') <> 1 then raise exception 'Administrador sin acceso a su venta'; end if;
end $$;
select set_config('request.jwt.claim.sub','fa600000-0000-4000-8000-000000000005',true);
do $$
begin
 if exists (select 1 from public.ventas where empresa_id='fa600000-0000-4000-8000-000000000001') then raise exception 'Falla aislamiento'; end if;
end $$;
reset role;
update public.licencias set fecha_vencimiento=current_date-1 where empresa_id='fa600000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','fa600000-0000-4000-8000-000000000003',true);
do $$
begin
 if (select count(*) from public.ventas where empresa_id='fa600000-0000-4000-8000-000000000001') <> 1 then raise exception 'Historial no disponible con licencia vencida'; end if;
 begin
  insert into public.ventas(empresa_id,pago,items) values ('fa600000-0000-4000-8000-000000000001','efectivo','[{"descripcion":"Servicio","cantidad":3,"precio_centavos":125}]');
  raise exception 'Se registró con licencia vencida';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
