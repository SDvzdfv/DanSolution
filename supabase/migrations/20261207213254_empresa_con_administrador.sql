CREATE OR REPLACE FUNCTION public.verificar_limite_usuarios()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_tipo text;
    v_estado_empresa text;
    v_limite integer;
    v_total integer;
BEGIN
    -- Bloquear la empresa durante la asignación.
    SELECT tipo, estado
    INTO v_tipo, v_estado_empresa
    FROM public.empresas
    WHERE id = NEW.empresa_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La empresa no existe';
    END IF;

    IF TG_OP = 'INSERT' AND NEW.rol='administrador' AND NEW.estado='activo'
       AND public.es_superadministrador() AND NOT EXISTS (
         SELECT FROM public.usuarios_empresas WHERE empresa_id=NEW.empresa_id
       ) THEN RETURN NEW; END IF;

    IF v_estado_empresa IS DISTINCT FROM 'activa' THEN
        RAISE EXCEPTION 'La empresa está inactiva';
    END IF;

    -- Impedir usuarios duplicados.
    IF EXISTS (
        SELECT 1
        FROM public.usuarios_empresas ue
        WHERE ue.empresa_id = NEW.empresa_id
          AND ue.usuario_id = NEW.usuario_id
          AND (
              TG_OP = 'INSERT'
              OR ue.id <> NEW.id
          )
    ) THEN
        RAISE EXCEPTION 'El usuario ya pertenece a esta empresa';
    END IF;

    -- Las empresas demo no requieren licencia.
    IF v_tipo = 'demo' THEN
        RETURN NEW;
    END IF;

    IF v_tipo IS DISTINCT FROM 'cliente' THEN
        RAISE EXCEPTION 'Tipo de empresa no válido';
    END IF;

    -- Los clientes requieren licencia vigente.
    IF NOT public.licencia_vigente(NEW.empresa_id) THEN
        RAISE EXCEPTION 'La licencia no está vigente';
    END IF;

    SELECT limite_usuarios
    INTO v_limite
    FROM public.licencias
    WHERE empresa_id = NEW.empresa_id;

    IF v_limite IS NULL OR v_limite < 1 THEN
        RAISE EXCEPTION 'Límite de usuarios no válido';
    END IF;

    -- Contar usuarios activos, excluyendo
    -- el registro actual cuando sea UPDATE.
    IF NEW.estado = 'activo' THEN
        SELECT COUNT(DISTINCT ue.usuario_id)
        INTO v_total
        FROM public.usuarios_empresas ue
        WHERE ue.empresa_id = NEW.empresa_id
          AND ue.estado = 'activo'
          AND (
              TG_OP = 'INSERT'
              OR ue.id <> NEW.id
          );

        IF v_total >= v_limite THEN
            RAISE EXCEPTION
                'Límite de usuarios alcanzado. Máximo: %',
                v_limite;
        END IF;
    END IF;

    RETURN NEW;
END;
$function$
;
create function public.dan_crear_empresa_administrada(nombre text,ruc text,estado text,tipo text,correo text) returns uuid language plpgsql security definer set search_path='' as $$
declare responsable uuid; empresa uuid;
begin
 if not public.es_superadministrador() then raise exception 'Solo el superadministrador puede registrar empresas.'; end if;
 select id into responsable from auth.users u where lower(u.email)=lower(trim(correo)) and u.deleted_at is null and coalesce(u.banned_until,now())<=now();
 if responsable is null then raise exception 'Indica el correo de una cuenta existente y habilitada para administrar la empresa.'; end if;
 insert into public.empresas(nombre,ruc,estado,tipo) values(trim($1),$2,$3,$4) returning id into empresa;
 insert into public.usuarios_empresas(empresa_id,usuario_id,rol,estado) values(empresa,responsable,'administrador','activo');
 return empresa;
end $$;
revoke all on function public.dan_crear_empresa_administrada(text,text,text,text,text) from public;
grant execute on function public.dan_crear_empresa_administrada(text,text,text,text,text) to authenticated;
create function dan_privado.exigir_administrador() returns trigger language plpgsql security definer set search_path='' as $$
declare empresa uuid;
begin
 if tg_table_name='empresas' then empresa:=new.id; else empresa:=old.empresa_id; end if;
 if exists(select from public.empresas where id=empresa) and not exists(select from public.usuarios_empresas where empresa_id=empresa and rol='administrador' and estado='activo') then
 raise exception 'La empresa necesita un administrador activo. Asigna otro antes de quitar o desactivar al último.';
 end if;
 return null;
end $$;
create constraint trigger exigir_admin_empresa after insert on public.empresas deferrable initially deferred for each row execute function dan_privado.exigir_administrador();
create constraint trigger exigir_admin_asignado after update or delete on public.usuarios_empresas deferrable initially deferred for each row when(old.rol='administrador' and old.estado='activo') execute function dan_privado.exigir_administrador();
create function dan_privado.serializar_baja_admin() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then if new.rol='administrador' and new.estado='activo' then return new; end if; end if;
 update public.empresas set estado=estado where id=old.empresa_id;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger serializar_baja_admin before update or delete on public.usuarios_empresas for each row when(old.rol='administrador' and old.estado='activo') execute function dan_privado.serializar_baja_admin();
