const estadosEmpresa = { activa: 'Activa', inactiva: 'Inactiva' };
const estadosUsuario = { activo: 'Activo', inactivo: 'Inactivo' };
const roles = { usuario: 'Usuario', administrador: 'Administrador' };
const campo = (key, label, properties = {}) => ({ key, label, ...properties });
const datosEmpresa = [
  campo('nombre', 'Nombre', { maxLength: 200 }),
  campo('ruc', 'RUC', { maxLength: 13, pattern: '[0-9]{13}', inputMode: 'numeric' }),
  campo('estado', 'Estado', { options: estadosEmpresa, initial: 'activa' })
];

async function resultado(request) {
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data;
}

function elemento(tag, parent, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function formulario(parent, title, fields, values, save) {
  const form = elemento('form', parent, '', 'border border-secondary rounded p-3 mb-3');
  elemento('h3', form, title, 'h6');
  const controls = fields.map(field => {
    const label = elemento('label', form, field.label, 'form-label d-block mb-3');
    const input = elemento(field.options ? 'select' : 'input', label, '',
      field.options ? 'form-select mt-1' : 'form-control mt-1');
    if (field.options) {
      for (const [value, name] of Object.entries(field.options)) input.add(new Option(name, value));
    } else {
      input.type = field.type || 'text';
      if (field.maxLength) input.maxLength = field.maxLength;
      if (field.pattern) input.pattern = field.pattern;
      if (field.inputMode) input.inputMode = field.inputMode;
      if (field.type === 'number') { input.min = 1; input.max = 2147483647; }
    }
    input.required = !field.optional;
    input.value = values[field.key] ?? field.initial ?? '';
    return [field, input];
  });
  const button = elemento('button', form, 'Guardar', 'btn btn-primary btn-sm');
  const feedback = elemento('p', form, '', 'mt-2 mb-0');
  feedback.setAttribute('role', 'status');
  form.onsubmit = async event => {
    event.preventDefault();
    button.disabled = true;
    feedback.textContent = '';
    try {
      const payload = Object.fromEntries(controls.map(([field, input]) => [
        field.key, field.type === 'number' ? input.valueAsNumber : input.value.trim() || null
      ]));
      if (controls.some(([field]) => !field.optional && payload[field.key] === null)) {
        throw new Error('Completa los campos obligatorios.');
      }
      await save(payload);
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
}

function seccion(parent, title, rows, fields, options = {}) {
  const section = elemento('section', parent, '', 'border-top border-secondary pt-3 mb-4');
  elemento('h2', section, title, 'h5');
  if (options.add) {
    const details = elemento('details', section, '', 'mb-3');
    elemento('summary', details, options.addLabel || 'Agregar');
    formulario(details, options.addLabel || 'Nuevo registro', options.addFields || fields, {}, options.add);
  }
  if (!rows.length) elemento('p', section, 'Sin registros.', 'muted');
  for (const row of rows) {
    const article = elemento('article', section, '', 'mb-3');
    const summary = fields.map(f => f.options?.[row[f.key]] || row[f.key]).filter(Boolean).join(' · ');
    elemento('p', article, summary, 'mb-1 text-break');
    if (options.edit && (!options.canEdit || options.canEdit(row))) {
      const details = elemento('details', article);
      elemento('summary', details, 'Editar');
      formulario(details, 'Editar registro', options.editFields || fields, row, payload => options.edit(row, payload));
    }
  }
}

async function abrirGestion(user) {
  const isSuper = await resultado(db.rpc('es_superadministrador')) === true;
  $('#roleLabel').textContent = isSuper ? 'Superadministrador' : 'Usuario de empresa';
  const selector = $('#empresaActual');
  const detail = $('#detalleEmpresa');
  const status = $('#estadoLicencia');
  const profile = $('#perfil');
  profile.hidden = false;
  const passwordDetails = elemento('details', profile);
  elemento('summary', passwordDetails, 'Cambiar mi contraseña');
  formulario(passwordDetails, 'Nueva contraseña', [
    campo('password', 'Contraseña nueva (al menos 12 caracteres)', { type: 'password' })
  ], {}, async ({ password }) => {
    await resultado(db.auth.updateUser({ password }));
    passwordDetails.querySelector('form').reset();
    passwordDetails.open = false;
    msg('Contraseña actualizada.', 'success');
  });
  let empresas = [];
  let memberships = new Map();
  let displayRequest = 0;
  $('#gestion').hidden = false;

  async function cargarEmpresas(selected) {
    if (!isSuper) {
      const rows = await resultado(db.from('usuarios_empresas').select('empresa_id,rol')
        .eq('usuario_id', user.id).eq('estado', 'activo'));
      memberships = new Map(rows.map(row => [row.empresa_id, row.rol]));
    }
    empresas = await resultado(db.from('empresas').select('id,nombre,ruc,tipo,estado').order('nombre'));
    selector.replaceChildren(new Option('Selecciona una empresa', ''));
    for (const empresa of empresas) selector.add(new Option(empresa.nombre, empresa.id));
    if (empresas.length) selector.value = selected || empresas[0].id;
    await mostrarEmpresa();
  }

  async function mostrarEmpresa() {
    const request = ++displayRequest;
    detail.replaceChildren();
    status.textContent = '';
    const empresa = empresas.find(row => row.id === selector.value);
    if (!empresa) {
      status.textContent = empresas.length ? 'Selecciona una empresa.' : 'No tienes empresas asignadas.';
      return;
    }
    const id = empresa.id;
    const manager = isSuper || memberships.get(id) === 'administrador';
    status.textContent = 'Cargando empresa…';
    const [vigente, license, branches, companies, users] = await Promise.all([
      resultado(db.rpc('licencia_vigente', { p_empresa_id: id })),
      resultado(db.from('licencias').select('*').eq('empresa_id', id).maybeSingle()),
      resultado(db.from('sucursales').select('id,nombre,estado').eq('empresa_id', id).order('nombre')),
      resultado(db.from('empresas_administradas').select('id,nombre,ruc,estado').eq('empresa_titular_id', id).order('nombre')),
      manager ? resultado(db.from('usuarios_empresas').select('id,usuario_id,rol,estado').eq('empresa_id', id).order('fecha_creacion')) : []
    ]);
    if (request !== displayRequest) return;
    const write = manager && vigente;
    const estado = empresa.estado !== 'activa' ? 'Empresa inactiva'
      : empresa.tipo === 'demo' ? 'Demo sin cupos'
      : !license ? 'Sin licencia'
      : license.estado === 'suspendida' ? 'Licencia deshabilitada'
      : vigente ? 'Licencia vigente'
      : license.fecha_inicio > new Date().toISOString().slice(0, 10) ? 'Licencia pendiente de inicio' : 'Licencia vencida';
    status.textContent = estado + (vigente ? '' : ' · solo lectura para la empresa');
    if (license && empresa.tipo !== 'demo') {
      elemento('p', detail, 'Vence ' + license.fecha_vencimiento + ' · '
        + license.limite_sucursales + ' sucursales · ' + license.limite_usuarios
        + ' usuarios activos · ' + license.limite_empresas + ' empresas administradas', 'muted');
    }

    async function guardar(query, reloadList = false) {
      await resultado(query.select().single());
      msg('Cambios guardados.', 'success');
      if (selector.value !== id) return;
      if (reloadList) await cargarEmpresas(id);
      else await mostrarEmpresa();
    }

    if (isSuper) {
      const details = elemento('details', detail, '', 'mb-3');
      elemento('summary', details, 'Editar empresa');
      formulario(details, 'Datos de la empresa', datosEmpresa, empresa,
        payload => guardar(db.from('empresas').update(payload).eq('id', id), true));
      if (empresa.tipo !== 'demo') {
        const settings = elemento('details', detail, '', 'mb-3');
        elemento('summary', settings, license ? 'Editar o renovar licencia' : 'Crear licencia');
        formulario(settings, 'Licencia', [
          campo('fecha_inicio', 'Fecha de inicio', { type: 'date', initial: new Date().toISOString().slice(0, 10) }),
          campo('fecha_vencimiento', 'Fecha de vencimiento', { type: 'date' }),
          campo('limite_usuarios', 'Usuarios activos', { type: 'number', initial: 5 }),
          campo('limite_sucursales', 'Sucursales', { type: 'number', initial: 1 }),
          campo('limite_empresas', 'Empresas administradas', { type: 'number', initial: 1 }),
          campo('estado', 'Estado', { options: { activa: 'Activa', suspendida: 'Deshabilitada' }, initial: 'activa' })
        ], license || {}, payload => guardar(license
          ? db.from('licencias').update(payload).eq('empresa_id', id)
          : db.from('licencias').insert({ ...payload, empresa_id: id })));
      }
    }

    const branchFields = [datosEmpresa[0], datosEmpresa[2]];
    seccion(detail, 'Sucursales', branches, branchFields, {
      addLabel: 'Agregar sucursal',
      add: write && (payload => guardar(db.from('sucursales').insert({ ...payload, empresa_id: id }))),
      edit: write && ((row, payload) => guardar(db.from('sucursales').update(payload).eq('id', row.id).eq('empresa_id', id)))
    });
    seccion(detail, 'Empresas administradas', companies, datosEmpresa, {
      addLabel: 'Agregar empresa administrada',
      add: write && (payload => guardar(db.from('empresas_administradas').insert({ ...payload, empresa_titular_id: id }))),
      edit: write && ((row, payload) => guardar(db.from('empresas_administradas').update(payload).eq('id', row.id).eq('empresa_titular_id', id)))
    });
    if (!manager) return;
    if (write) {
      const createUser = elemento('details', detail, '', 'border-top border-secondary pt-3 mb-3');
      elemento('summary', createUser, 'Crear cuenta de usuario');
      elemento('p', createUser, 'Confirma el correo con la persona antes de crear la cuenta.', 'muted small');
      const fields = [campo('email', 'Correo electrónico', { type: 'email', maxLength: 254 })];
      if (isSuper) fields.push(campo('rol', 'Rol', { options: roles, initial: 'usuario' }));
      formulario(createUser, 'Cuenta nueva', fields, {}, async payload => {
        const { data, error } = await db.functions.invoke('dan-crear-usuario', {
          body: { ...payload, empresa_id: id }
        });
        if (error) {
          const body = await error.context?.json?.().catch(() => null);
          throw new Error(body?.message || 'No se pudo confirmar el alta. Revisa los usuarios antes de reintentar.');
        }
        const result = $('#altaResultado');
        result.replaceChildren();
        result.hidden = false;
        elemento('h2', result, 'Cuenta creada', 'h6');
        elemento('p', result, 'Correo: ' + payload.email);
        elemento('p', result, 'Comparte esta contraseña inicial en privado. El usuario puede cambiarla desde su perfil.');
        elemento('code', result, data.password, 'd-block text-break mb-2');
        const close = elemento('button', result, 'Ocultar contraseña', 'btn btn-outline-light btn-sm');
        close.onclick = () => { result.replaceChildren(); result.hidden = true; };
        if (selector.value === id) {
          try { await mostrarEmpresa(); }
          catch { msg('La cuenta se creó. Selecciona la empresa de nuevo para actualizar la lista.', 'warning'); }
        }
      });
    }
    const userId = campo('usuario_id', 'ID del usuario en Supabase Auth', {
      pattern: '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
    });
    const userRole = campo('rol', 'Rol', { options: roles, initial: 'usuario' });
    const userState = campo('estado', 'Estado', { options: estadosUsuario, initial: 'activo' });
    const editable = isSuper ? [userRole, userState] : [userState];
    seccion(detail, 'Usuarios de la empresa', users, [userId, userRole, userState], {
      addLabel: 'Asignar usuario existente',
      addFields: [userId, ...editable],
      editFields: editable,
      canEdit: row => isSuper || row.rol === 'usuario',
      add: write && (payload => guardar(db.from('usuarios_empresas').insert({ ...payload, empresa_id: id }))),
      edit: write && ((row, payload) => guardar(db.from('usuarios_empresas').update(payload).eq('id', row.id).eq('empresa_id', id)))
    });
  }

  selector.onchange = () => mostrarEmpresa().catch(error => { status.textContent = error.message; });
  if (isSuper) {
    const create = $('#altaEmpresa');
    create.hidden = false;
    const details = elemento('details', create);
    elemento('summary', details, 'Registrar empresa');
    formulario(details, 'Nueva empresa', [...datosEmpresa, campo('tipo', 'Tipo', {
      options: { cliente: 'Cliente', demo: 'Demo' }, initial: 'cliente'
    })], {}, async payload => {
      const empresa = await resultado(db.from('empresas').insert(payload).select('id').single());
      details.open = false;
      details.querySelector('form').reset();
      msg('Empresa registrada.', 'success');
      await cargarEmpresas(empresa.id);
    });
  }
  await cargarEmpresas();
}
