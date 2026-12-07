-- Ejecutar con las migraciones aplicadas. Los datos sintéticos se revierten.
begin;
insert into auth.users(id) values ('fa700000-0000-4000-8000-000000000003'), ('fa700000-0000-4000-8000-000000000004');
insert into public.empresas(id,nombre,tipo) values ('fa700000-0000-4000-8000-000000000001','Inventario A','demo'), ('fa700000-0000-4000-8000-000000000002','Inventario B','demo');
insert into public.usuarios_empresas(usuario_id,empresa_id,rol) values ('fa700000-0000-4000-8000-000000000003','fa700000-0000-4000-8000-000000000001','usuario'), ('fa700000-0000-4000-8000-000000000004','fa700000-0000-4000-8000-000000000001','administrador');
insert into public.inventario(empresa_id,nombre,codigo,precio_centavos,existencias)
values ('fa700000-0000-4000-8000-000000000001','Producto A','A',125,5), ('fa700000-0000-4000-8000-000000000001','Producto C','C',50,1), ('fa700000-0000-4000-8000-000000000002','Producto B','B',300,4);
select set_config('dan.producto', (select id::text from public.inventario where empresa_id='fa700000-0000-4000-8000-000000000001' and codigo='A'), true);
select set_config('dan.otro', (select id::text from public.inventario where empresa_id='fa700000-0000-4000-8000-000000000001' and codigo='C'), true);
select set_config('dan.ajeno', (select id::text from public.inventario where empresa_id='fa700000-0000-4000-8000-000000000002' and codigo='B'), true);
set local role authenticated;
select set_config('request.jwt.claim.sub','fa700000-0000-4000-8000-000000000003',true);
do $$
declare
  p uuid := current_setting('dan.producto')::uuid;
  other_id uuid := current_setting('dan.otro')::uuid;
  foreign_id uuid := current_setting('dan.ajeno')::uuid;
  sale uuid := gen_random_uuid();
  one jsonb := jsonb_build_object('producto_id', p, 'cantidad', 2, 'precio_centavos', 125);
  extra jsonb := jsonb_build_object('producto_id', other_id, 'cantidad', 2, 'precio_centavos', 50);
begin
  if exists(select 1 from public.inventario where id=foreign_id) then raise exception 'Inventario visible entre empresas'; end if;
  insert into public.ventas(id,empresa_id,pago,items) values (sale,'fa700000-0000-4000-8000-000000000001','efectivo',jsonb_build_array(one,one));
  if (select total_centavos from public.ventas where id=sale) is distinct from 500::bigint then raise exception 'Total incorrecto'; end if;
  if (select items #>> '{0,descripcion}' from public.ventas where id=sale) is distinct from 'Producto A' then raise exception 'Nombre histórico incorrecto'; end if;
  if (select existencias from public.inventario where id=p) is distinct from 1 then raise exception 'Descuento incorrecto'; end if;
  insert into public.ventas(id,empresa_id,pago,items) values (sale,'fa700000-0000-4000-8000-000000000001','efectivo',jsonb_build_array(one)) on conflict (id) do nothing;
  if (select existencias from public.inventario where id=p) is distinct from 1 then raise exception 'Descuento duplicado'; end if;
  begin
    insert into public.ventas(empresa_id,pago,items) values ('fa700000-0000-4000-8000-000000000001','efectivo',jsonb_build_array(one || '{"cantidad":1}'::jsonb,extra));
    raise exception 'Venta sin stock aceptada';
  exception when check_violation then null;
  end;
  if (select existencias from public.inventario where id=p) is distinct from 1 then raise exception 'Descuento parcial'; end if;
  begin
    insert into public.ventas(empresa_id,pago,items) values ('fa700000-0000-4000-8000-000000000001','efectivo',jsonb_build_array(one || '{"cantidad":1,"precio_centavos":1}'::jsonb));
    raise exception 'Precio alterado aceptado';
  exception when check_violation then null;
  end;
  begin
    insert into public.ventas(empresa_id,pago,items) values ('fa700000-0000-4000-8000-000000000001','efectivo',jsonb_build_array(one || jsonb_build_object('producto_id',foreign_id)));
    raise exception 'Producto de otra empresa aceptado';
  exception when check_violation then null;
  end;
  update public.inventario set existencias=20 where id=p;
  if found then raise exception 'Usuario sin permisos editó stock'; end if;
end $$;
select set_config('request.jwt.claim.sub','fa700000-0000-4000-8000-000000000004',true);
do $$
begin
 update public.inventario set existencias=10 where id=current_setting('dan.producto')::uuid;
 if not found then raise exception 'Administrador sin acceso al stock'; end if;
end $$;
reset role;
update public.empresas set tipo='cliente' where id='fa700000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
begin
 if not exists(select 1 from public.ventas where empresa_id='fa700000-0000-4000-8000-000000000001') then
   raise exception 'El historial debe seguir disponible sin licencia vigente';
 end if;
 begin
   insert into public.ventas(empresa_id,pago,items) values ('fa700000-0000-4000-8000-000000000001','efectivo',
     jsonb_build_array(jsonb_build_object('producto_id',current_setting('dan.producto'),'cantidad',1,'precio_centavos',125)));
   raise exception 'Se aceptó venta sin licencia vigente';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
