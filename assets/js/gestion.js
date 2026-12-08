const estadosEmpresa = { activa: 'Activa', inactiva: 'Inactiva' };
const estadosUsuario = { activo: 'Activo', inactivo: 'Inactivo' };
const roles = { usuario: 'Vendedor', administrador: 'Administrador' };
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

async function listado(request) {
  const { data, count, error } = await request;
  if (error) throw new Error(error.message);
  return { rows: data, count };
}

function normalizarBusqueda(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function mostrarCupos(parent, license, counts) {
  const list = elemento('dl', parent, '', 'cupos mb-3');
  list.setAttribute('aria-label', 'Uso de la empresa');
  const items = [
    ['Sucursales', counts.branches, license?.limite_sucursales],
    ['Cuentas activas', counts.users, license?.limite_usuarios],
    ['Negocios del cliente', counts.companies, license?.limite_empresas]
  ];
  for (const [label, used, limit] of items) {
    if (used === null) continue;
    const card = elemento('div', list, '', 'cupo');
    elemento('dt', card, label);
    if (limit == null) {
      elemento('dd', card, used + ' en uso', 'mb-1');
      elemento('dd', card, 'Sin límite', 'muted small mb-0');
      continue;
    }
    elemento('dd', card, used + ' de ' + limit + ' en uso', 'mb-1');
    const remaining = limit - used;
    let available = 'Sin cupos disponibles';
    if (remaining > 0) available = remaining === 1 ? '1 cupo disponible' : remaining + ' cupos disponibles';
    if (remaining < 0) available = Math.abs(remaining) + ' por encima del límite';
    elemento('dd', card, available, 'muted small mb-0');
  }
}

function estadoLicenciaCliente(license, today) {
  if (!license) return { label: 'Sin licencia', attention: true };
  if (license.estado === 'suspendida') return { label: 'Deshabilitada', attention: true };
  if (license.fecha_inicio > today) return { label: 'Pendiente de inicio', attention: false };
  if (license.fecha_vencimiento < today) return { label: 'Vencida', attention: true };
  const days = (Date.parse(license.fecha_vencimiento) - Date.parse(today)) / 86400000;
  if (days <= 30) {
    const label = days === 0 ? 'Vence hoy' : days === 1 ? 'Vence mañana' : 'Vence en ' + days + ' días';
    return { label, attention: true };
  }
  return { label: 'Vigente', attention: false };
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
    input.name = field.key;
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
    feedback.className = 'mt-2 mb-0';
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
      feedback.className = 'alert alert-danger mt-2 mb-0';
      msg(error.message, 'danger');
    } finally {
      button.disabled = false;
    }
  };
}

function seccion(parent, title, rows, fields, options = {}) {
  const section = elemento('section', parent, '', 'border-top border-secondary pt-3 mb-4');
  section.dataset.vista = options.view;
  elemento('h2', section, title, 'h5');
  if (options.add) {
    const details = elemento('details', section, '', 'mb-3');
    if (options.addFormId) details.id = options.addFormId;
    elemento('summary', details, options.addLabel || 'Agregar');
    formulario(details, options.addLabel || 'Nuevo registro', options.addFields || fields, {}, options.add);
  }
  if (!rows.length) {
    elemento('p', section, 'Sin registros.', 'muted');
    return;
  }

  const filters = elemento('div', section, '', 'dan-filtros mb-3');
  const filter = elemento('label', filters, 'Buscar', 'form-label mb-0');
  const search = elemento('input', filter, '', 'form-control mt-1');
  search.type = 'search';
  search.placeholder = options.searchPlaceholder;
  search.value = options.filters.termino || '';
  const selectors = fields.filter(field => field.options).map(field => {
    const label = elemento('label', filters, field.label, 'form-label mb-0');
    const select = elemento('select', label, '', 'form-select mt-1');
    select.add(new Option('Todos', ''));
    for (const [value, name] of Object.entries(field.options)) select.add(new Option(name, value));
    select.value = options.filters[field.key] || '';
    return [field.key, select];
  });
  const feedback = elemento('p', section, '', 'muted small');
  feedback.setAttribute('role', 'status');
  const entries = rows.map(row => {
    const article = elemento('article', section, '', 'border-top border-secondary py-2');
    const summary = fields.map(f => f.options?.[row[f.key]] || row[f.key]).filter(Boolean).join(' · ');
    elemento('p', article, summary, 'mb-1 text-break');
    if (options.edit && (!options.canEdit || options.canEdit(row))) {
      const details = elemento('details', article);
      elemento('summary', details, 'Editar');
      formulario(details, 'Editar registro', options.editFields || fields, row, payload => options.edit(row, payload));
    }
    return { row, article, text: normalizarBusqueda(summary + ' ' + (options.searchValue?.(row) || '')) };
  });

  function filtrar() {
    const query = normalizarBusqueda(search.value);
    options.filters.termino = search.value;
    selectors.forEach(([key, select]) => { options.filters[key] = select.value; });
    let visible = 0;
    for (const { row, article, text } of entries) {
      article.hidden = !text.includes(query) || selectors.some(([key, select]) => select.value && row[key] !== select.value);
      if (!article.hidden) visible++;
    }
    feedback.textContent = visible ? visible + ' de ' + entries.length + ' registros'
      : 'No hay registros que coincidan con los filtros.';
  }
  search.oninput = filtrar;
  selectors.forEach(([, select]) => { select.onchange = filtrar; });
  filtrar();
}

async function abrirGestion(user) {
  const isSuper = await resultado(db.rpc('es_superadministrador')) === true;
  document.body.classList.toggle('dan-superadmin', isSuper);
  $('#roleLabel').textContent = isSuper ? 'Superadministrador' : 'Cuenta de empresa';
  const selector = $('#empresaActual');
  const search = $('#buscarEmpresa');
  const detail = $('#detalleEmpresa');
  const status = $('#estadoLicencia');
  const profile = $('#perfil');
  const passwordDetails = elemento('details', profile);
  elemento('summary', passwordDetails, 'Cambiar mi contraseña');
  formulario(passwordDetails, 'Nueva contraseña', [
    campo('password', 'Contraseña nueva (al menos 8 caracteres)', { type: 'password' })
  ], {}, async ({ password }) => {
    if (password.length < 8) throw new Error("La contraseña debe tener al menos 8 caracteres.");
    await resultado(db.auth.updateUser({ password }));
    passwordDetails.querySelector('form').reset();
    passwordDetails.open = false;
    msg('Contraseña actualizada.', 'success');
  });
  let empresas = [];
  let memberships = new Map();
  let displayRequest = 0;
  const filtrosPorEmpresa = new Map();

  function filtrosDe(id, view) {
    if (!filtrosPorEmpresa.has(id)) filtrosPorEmpresa.set(id, {});
    const empresa = filtrosPorEmpresa.get(id);
    return empresa[view] ??= {};
  }
  const guardada = history.state?.danPanel;
  const anterior = guardada?.usuario === user.id ? guardada : null;
  let panel = 'empresas';
  function recordarVista() {
    history.replaceState({ ...history.state, danPanel: {
      usuario: user.id, panel, empresa: selector.value
    } }, '');
  }
  let cajaReportes;
  let vistaVentas;
  let cargarInventario;
  const sidebar = $('#menuLateral');
  const menu = $('#menuPanel');
  const backdrop = $('#cerrarMenu');
  const narrowScreen = window.matchMedia('(max-width: 767.98px)');
  const navButtons = [...sidebar.querySelectorAll('[data-panel]')];
  const titles = { editor: 'Gestionar licencia' };
  const historial = $('#historial');
  let historialRequest = 0;
  for (const button of navButtons) titles[button.dataset.panel] = button.querySelector('.dan-nav-label').textContent;

  function abrirMenu(open, restoreFocus = false) {
    sidebar.classList.toggle('is-open', open);
    menu.setAttribute('aria-expanded', String(open));
    backdrop.hidden = !open;
    if (open) {
      const selected = sidebar.querySelector('[aria-current="page"]:not([hidden])');
      selected?.focus();
    } else if (restoreFocus && narrowScreen.matches) {
      menu.focus();
    }
  }

  function actualizarVista() {
    const companyPanel = !['licencias', 'perfil', 'actividad'].includes(panel);
    $('#gestion').hidden = !companyPanel;
    $('#resumenLicencias').hidden = panel !== 'licencias';
    profile.hidden = panel !== 'perfil';
    historial.hidden = panel !== 'actividad';
    $('#altaEmpresa').hidden = !isSuper || panel !== 'empresas';
    for (const section of detail.querySelectorAll('[data-vista]')) {
      section.hidden = !section.dataset.vista.split(' ').includes(panel);
    }
    if (panel === 'caja') cajaReportes?.cargarCaja();
    if (panel === 'reportes') cajaReportes?.cargarReporte();
    if (panel === 'ventas') vistaVentas?.actualizarCatalogo?.();
    if (panel === 'empresas') vistaVentas?.cargarHistorial();
    if (panel === 'inventario' || panel === 'altaProducto') cargarInventario?.(panel === 'altaProducto');
  }

  function seleccionarPanel(next, focus = true) {
    if (['usuarios', 'sucursales', 'altaSucursal', 'altaProducto', 'administradas'].includes(next) && !isSuper && memberships.get(selector.value)?.rol !== 'administrador') return;
    if (['licencias', 'actividad', 'editor', 'asignarSucursales'].includes(next) && !isSuper) return;
    if (next === 'licenciaEmpresa' && memberships.get(selector.value)?.rol !== 'administrador') return;
    panel = next;
    if (next === 'altaProducto' || next === 'inventario') $('#menuInventarioAdmin').open = true;
    if (['altaSucursal','sucursales','asignarSucursales'].includes(next)) $('#menuSucursales').open = true;
    recordarVista();
    for (const button of navButtons) {
      if (button.dataset.panel === (panel === 'editor' ? 'licencias' : panel)) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    const title = $('#tituloPanel');
    title.textContent = titles[panel];
    abrirMenu(false);
    actualizarVista();
    if (focus) title.focus();
    if (panel === 'actividad') void cargarHistorial();
  }

  for (const button of navButtons) button.onclick = () => seleccionarPanel(button.dataset.panel);
  menu.onclick = () => abrirMenu(menu.getAttribute('aria-expanded') === 'false');
  backdrop.onclick = () => abrirMenu(false, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') abrirMenu(false, true);
  });
  narrowScreen.addEventListener('change', () => abrirMenu(false));
  sidebar.querySelector('[data-panel="licencias"]').hidden = !isSuper;
  sidebar.querySelector('[data-panel="actividad"]').hidden = !isSuper;

  sidebar.hidden = false;
  menu.hidden = false;

  async function cargarEmpresas(selected, restaurar = false) {
    if (!isSuper) {
      const rows = await resultado(db.from('usuarios_empresas').select('empresa_id,rol,sucursal_id')
        .eq('usuario_id', user.id).eq('estado', 'activo'));
      memberships = new Map(rows.map(row => [row.empresa_id, row]));
    }
    const columns = 'id,nombre,ruc,tipo,estado';
    empresas = await resultado(db.from('empresas')
      .select(isSuper ? columns + ',licencias(estado,fecha_inicio,fecha_vencimiento)' : columns)
      .order('nombre'));
    if (isSuper) pintarResumenLicencias();
    search.value = '';
    const disponible = empresas.some(row => row.id === selected);
    pintarSelector(disponible ? selected : empresas[0]?.id);
    if (restaurar) {
      const destino = anterior && Object.hasOwn(titles, anterior.panel)
        && (!anterior.empresa || disponible) ? anterior.panel : 'empresas';
      seleccionarPanel(destino, false);
      if (panel !== destino) seleccionarPanel('empresas', false);
    }
    await mostrarEmpresa();
  }

  async function cargarHistorial() {
    const request = ++historialRequest;
    const feedback = $('#estadoHistorial');
    const list = $('#listaHistorial');
    list.replaceChildren();
    feedback.textContent = 'Cargando historial…';
    try {
      const rows = await resultado(db.from('dan_actividad')
        .select('id,empresa_id,actor_id,actor_correo,entidad,accion,datos,fecha')
        .order('fecha', { ascending: false }).order('id', { ascending: false }).limit(50));
      if (request !== historialRequest) return;
      feedback.textContent = rows.length ? 'Últimos ' + rows.length + ' cambios registrados.' : 'Todavía no hay cambios registrados.';
      const names = new Map(empresas.map(empresa => [empresa.id, empresa.nombre]));
      const format = new Intl.DateTimeFormat('es-EC', {
        dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil'
      });
      for (const row of rows) {
        const li = elemento('li', list, '', 'border-top border-secondary py-2');
        const license = row.entidad === 'licencias';
        const title = license ? (row.accion === 'alta' ? 'Licencia creada' : 'Licencia actualizada')
          : (row.accion === 'alta' ? 'Cuenta asignada' : 'Asignación de cuenta actualizada');
        elemento('strong', li, title + ' · ' + (names.get(row.empresa_id) || row.empresa_id));
        elemento('div', li, format.format(new Date(row.fecha)) + ' · ' + (row.actor_correo || row.actor_id || 'Sistema'), 'muted small');
        const data = row.datos;
        const details = license ? 'Vencimiento: ' + data.vence + ' · ' + (data.estado === 'activa' ? 'Activa' : 'Deshabilitada')
          : 'Cuenta: ' + data.usuario_id + ' · ' + (roles[data.rol] || data.rol) + ' · ' + (estadosUsuario[data.estado] || data.estado);
        elemento('div', li, details, 'small');
      }
    } catch (error) {
      if (request === historialRequest) feedback.textContent = 'No se pudo cargar el historial: ' + error.message;
    }
  }

  function pintarResumenLicencias() {
    const today = new Date().toISOString().slice(0, 10);
    const rows = empresas.filter(empresa => empresa.tipo === 'cliente').map(empresa => {
      const license = Array.isArray(empresa.licencias) ? empresa.licencias[0] : empresa.licencias;
      return { empresa, license, ...estadoLicenciaCliente(license, today) };
    });
    const focused = $('#filtroLicencias').value === 'atencion';
    const visible = focused ? rows.filter(row => row.attention) : rows;
    const list = $('#listaLicencias');
    list.replaceChildren();
    $('#totalLicencias').textContent = visible.length
      ? visible.length + ' de ' + rows.length + ' empresas cliente'
      : focused && rows.length ? 'No hay licencias que requieran atención.' : 'No hay empresas cliente.';
    for (const { empresa, license, label } of visible) {
      const row = elemento('li', list, '', 'd-flex flex-wrap gap-2 align-items-center justify-content-between border-top border-secondary py-2');
      const details = elemento('div', row);
      elemento('strong', details, empresa.nombre);
      const suffix = license ? ' · Vencimiento: ' + license.fecha_vencimiento : '';
      elemento('div', details, label + suffix, 'muted small');
      const button = elemento('button', row, license ? 'Gestionar licencia' : 'Crear licencia', 'btn btn-outline-light btn-sm');
      button.id = 'abrirLicencia-' + empresa.id;
      button.type = 'button';
      button.setAttribute('aria-label', button.textContent + ' de ' + empresa.nombre);
      button.onclick = async () => {
        search.value = '';
        pintarSelector(empresa.id);
        seleccionarPanel('editor');
        await cargarDetalle();
        if (selector.value !== empresa.id) return;
        const editor = $('#editorLicencia');
        if (!editor) return;
        editor.open = true;
        editor.querySelector('summary').focus();
      };
    }
  }

  function pintarSelector(selected) {
    const filter = normalizarBusqueda(search.value);
    const rows = empresas.filter(empresa => normalizarBusqueda(empresa.nombre).includes(filter)
      || String(empresa.ruc ?? '').includes(filter));
    selector.replaceChildren(new Option('Selecciona una empresa', ''));
    for (const empresa of rows) {
      selector.add(new Option(empresa.ruc ? empresa.nombre + ' · ' + empresa.ruc : empresa.nombre, empresa.id));
    }
    if (rows.some(row => row.id === selected)) selector.value = selected;
    selector.disabled = rows.length === 0;
    $('#empresasEncontradas').textContent = rows.length === 1 ? '1 empresa' : rows.length + ' empresas';
  }

  async function cargarDetalle() {
    const expected = displayRequest + 1;
    try { await mostrarEmpresa(); }
    catch (error) {
      if (displayRequest === expected) status.textContent = 'No se pudo cargar la empresa: ' + error.message;
    }
  }

  async function mostrarEmpresa() {
    recordarVista();
    const request = ++displayRequest;
    cajaReportes = undefined;
    vistaVentas = undefined;
    cargarInventario = undefined;
    detail.replaceChildren();
    status.textContent = '';
    const empresa = empresas.find(row => row.id === selector.value);
    const gestionaCuentas = isSuper || memberships.get(empresa?.id)?.rol === 'administrador';
    $('#menuInventarioAdmin').hidden = !empresa && !gestionaCuentas;
    sidebar.querySelector('[data-panel="altaProducto"]').hidden = !gestionaCuentas;
    sidebar.querySelector('[data-panel="usuarios"]').hidden = !gestionaCuentas;
    sidebar.querySelector('[data-panel="inventario"]').hidden = false;
    $('#menuSucursales').hidden = !gestionaCuentas;
    sidebar.querySelector('[data-panel="asignarSucursales"]').hidden = !isSuper;
    sidebar.querySelector('[data-panel="administradas"]').hidden = !gestionaCuentas;
    if (!gestionaCuentas && ['usuarios', 'sucursales', 'altaSucursal', 'asignarSucursales', 'altaProducto', 'administradas'].includes(panel)) seleccionarPanel('empresas', false);
    const receipt = $('#altaResultado');
    if (receipt.dataset.empresa !== empresa?.id) {
      receipt.replaceChildren();
      receipt.hidden = true;
    }
    const puedeBuscar = isSuper || (empresa ? memberships.get(empresa.id)?.rol === 'administrador'
      : [...memberships.values()].some(m => m.rol === 'administrador'));
    $('#busquedaEmpresa').hidden = !puedeBuscar || empresas.length === 0;
    selector.hidden = !puedeBuscar && empresas.length <= 1;
    $('label[for="empresaActual"]').hidden = selector.hidden;
    const mostrarLicencia = !isSuper && memberships.get(empresa?.id)?.rol === 'administrador';
    sidebar.querySelector('[data-panel="licenciaEmpresa"]').hidden = !mostrarLicencia;
    if (panel === 'licenciaEmpresa' && !mostrarLicencia) seleccionarPanel('empresas', false);
    if (!empresa) {
      if (!isSuper) $('#roleLabel').textContent = 'Cuenta de empresa';
      status.textContent = !empresas.length ? 'No hay empresas disponibles.'
        : selector.disabled ? 'No se encontraron empresas con esa búsqueda.' : 'Selecciona una empresa.';
      return;
    }
    const id = empresa.id;
    const membership = memberships.get(id);
    const role = membership?.rol;
    const manager = isSuper || role === 'administrador';
    if (!isSuper) $('#roleLabel').textContent = role === 'administrador' ? 'Administrador de empresa' : 'Vendedor';
    status.textContent = 'Cargando empresa…';
    const [vigente, license, sucursales, administradas, miembros, activos, directorio] = await Promise.all([
      resultado(db.rpc('licencia_vigente', { p_empresa_id: id })),
      manager ? resultado(db.from('licencias').select('*').eq('empresa_id', id).maybeSingle()) : null,
      listado(db.from('sucursales').select('id,nombre,estado', { count: 'exact' }).eq('empresa_id', id).order('nombre')),
      manager ? listado(db.from('empresas_administradas').select('id,nombre,ruc,estado', { count: 'exact' }).eq('empresa_titular_id', id).order('nombre')) : { rows: [], count: 0 },
      manager ? resultado(db.from('usuarios_empresas').select('id,usuario_id,rol,estado,sucursal_id').eq('empresa_id', id).order('fecha_creacion')) : [],
      manager ? listado(db.from('usuarios_empresas').select('id', { count: 'exact', head: true })
        .eq('empresa_id', id).eq('estado', 'activo')) : { count: null },
      manager ? db.rpc('dan_directorio_empresa', { p_empresa_id: id }) : { data: [] }
    ]);
    if (request !== displayRequest) return;
    const write = manager && vigente;
    if (manager) {
      const estado = empresa.estado !== 'activa' ? 'Empresa inactiva'
        : empresa.tipo === 'demo' ? 'Empresa demo · sin límites'
        : !license ? 'Sin licencia'
        : license.estado === 'suspendida' ? 'Licencia deshabilitada'
        : vigente ? 'Licencia vigente'
        : license.fecha_inicio > new Date().toISOString().slice(0, 10) ? 'Licencia pendiente de inicio' : 'Licencia vencida';
      status.textContent = estado + (vigente ? '' : ' · solo lectura para la empresa');
      const usage = elemento('section', detail);
      usage.dataset.vista = empresa.tipo === 'demo' ? 'empresas licenciaEmpresa editor' : 'empresas licenciaEmpresa';
      if (license && empresa.tipo !== 'demo') {
        elemento('p', usage, 'Vence el ' + license.fecha_vencimiento, 'muted');
      }
      if (isSuper && empresa.tipo === 'cliente') {
        const link = elemento('button', usage, 'Ver licencia en Licencias de clientes', 'btn btn-outline-light btn-sm mb-3');
        link.type = 'button';
        link.onclick = () => {
          $('#filtroLicencias').value = 'todas';
          pintarResumenLicencias();
          seleccionarPanel('licencias');
          $('#abrirLicencia-' + id)?.focus();
        };
      }
      if (empresa.tipo === 'demo' || license) {
        mostrarCupos(usage, empresa.tipo === 'demo' ? null : license, {
          branches: sucursales.count, users: activos.count, companies: administradas.count
        });
      }
    } else {
      status.textContent = vigente ? '' : 'Operaciones disponibles en modo de consulta.';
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
      details.dataset.vista = 'empresas';
      elemento('summary', details, 'Editar empresa');
      formulario(details, 'Datos de la empresa', datosEmpresa, empresa,
        payload => guardar(db.from('empresas').update(payload).eq('id', id), true));
      const negocios = elemento('button', detail, vigente ? 'Agregar negocio del cliente' : 'Ver negocios del cliente', 'btn btn-primary btn-sm mb-3 me-2');
      negocios.type = 'button';
      negocios.dataset.vista = 'empresas';
      negocios.onclick = () => {
        seleccionarPanel('administradas');
        const alta = $('#altaNegocioCliente');
        if (alta) {
          alta.open = true;
          alta.querySelector('input')?.focus();
        }
      };
      const remove = elemento('button', detail, 'Eliminar empresa', 'btn btn-outline-danger btn-sm mb-3');
      remove.type = 'button';
      remove.dataset.vista = 'empresas';
      remove.onclick = async () => {
        if (!window.confirm('¿Eliminar la empresa «' + empresa.nombre + '»? Se eliminarán su licencia, sus negocios y las asignaciones de sus cuentas. Las cuentas de acceso se conservarán. Esta acción es permanente.')) return;
        remove.disabled = true;
        try {
          await resultado(db.rpc('dan_eliminar_empresa', { p_id: id, p_nombre: empresa.nombre }));
        } catch (error) {
          remove.disabled = false;
          msg(error.message, 'danger');
          return;
        }
        msg('Empresa eliminada: ' + empresa.nombre, 'success');
        try { await cargarEmpresas(); }
        catch { msg('Empresa eliminada. Recarga la página para actualizar la lista.', 'warning'); }
      };
      if (empresa.tipo !== 'demo') {
        const settings = elemento('details', detail, '', 'mb-3');
        settings.id = 'editorLicencia';
        settings.dataset.vista = 'editor';
        settings.open = panel === 'editor';
        elemento('summary', settings, license ? 'Editar o renovar licencia' : 'Crear licencia');
        formulario(settings, 'Licencia', [
          campo('fecha_inicio', 'Fecha de inicio', { type: 'date', initial: new Date().toISOString().slice(0, 10) }),
          campo('fecha_vencimiento', 'Fecha de vencimiento', { type: 'date' }),
          campo('limite_usuarios', 'Cuentas activas', { type: 'number', initial: 5 }),
          campo('limite_sucursales', 'Sucursales', { type: 'number', initial: 1 }),
          campo('limite_empresas', 'Negocios del cliente', { type: 'number', initial: 1 }),
          campo('estado', 'Estado', { options: { activa: 'Activa', suspendida: 'Deshabilitada' }, initial: 'activa' })
        ], license || {}, payload => guardar(license
          ? db.from('licencias').update(payload).eq('empresa_id', id)
          : db.from('licencias').insert({ ...payload, empresa_id: id }), true));
      }
    }

    cargarInventario = montarInventario(detail, id, write, manager ? sucursales.rows : sucursales.rows.filter(s => s.id === membership?.sucursal_id), manager);
    const autorizadas = !isSuper && role === 'administrador'
      ? await db.rpc('dan_sucursales_supervision', {p_empresa:id}) : {data:[]};
    if (request !== displayRequest) return;
    const permitidas = isSuper ? sucursales.rows : sucursales.rows.filter(s=>(autorizadas.data || []).includes(s.id));
    cajaReportes = montarCajaReportes(detail, id, user.id, vigente, isSuper, sucursales.rows, directorio.data || [], empresa.nombre, user.email || '', manager, permitidas);
    vistaVentas = montarVentas(detail, id, user.id, sucursales.rows, vigente && (isSuper || Boolean(role)), manager ? undefined : membership?.sucursal_id || null);
    const branchFields = [datosEmpresa[0], datosEmpresa[2]];
    if (manager) {
      const alta = elemento('section', detail, '', 'mb-3');
      alta.dataset.vista = 'altaSucursal';
      elemento('h2', alta, 'Nueva sucursal', 'h5');
      elemento('p', alta, 'Registra una sucursal de esta empresa. Si la crea un administrador, la supervisión de caja se le asigna automáticamente.', 'muted small');
      if (empresa.tipo !== 'demo' && license) {
        elemento('p', alta, 'Sucursales registradas: ' + sucursales.count + ' de ' + license.limite_sucursales, 'small');
      }
      if (write) formulario(alta, 'Datos de la sucursal', branchFields, {}, payload => guardar(db.from('sucursales').insert({ ...payload, empresa_id: id })));
      else elemento('p', alta, 'No puedes registrar sucursales con la licencia actual.', 'muted');
      const propias = isSuper ? sucursales.rows : permitidas;
      seccion(detail, isSuper ? 'Sucursales de la empresa' : 'Mis sucursales', propias, branchFields, {
        view: 'sucursales',
        searchPlaceholder: 'Nombre de sucursal',
        filters: filtrosDe(id, 'sucursales'),
        edit: write && ((row, payload) => guardar(db.from('sucursales').update(payload).eq('id', row.id).eq('empresa_id', id)))
      });
    }
    if (manager) seccion(detail, 'Negocios del cliente', administradas.rows, datosEmpresa, {
      view: 'administradas',
      searchPlaceholder: 'Nombre o RUC',
      filters: filtrosDe(id, 'administradas'),
      addLabel: 'Agregar negocio',
      addFormId: 'altaNegocioCliente',
      add: write && (payload => guardar(db.from('empresas_administradas').insert({ ...payload, empresa_titular_id: id }))),
      edit: write && ((row, payload) => guardar(db.from('empresas_administradas').update(payload).eq('id', row.id).eq('empresa_titular_id', id)))
    });
    if (!manager) {
      const note = elemento('p', detail, 'Se requiere el rol de administrador de esta empresa para gestionar cuentas.', 'muted');
      note.dataset.vista = 'usuarios';
      actualizarVista();
      return;
    }
    if (write) {
      const createUser = elemento('details', detail, '', 'border-top border-secondary pt-3 mb-3');
      createUser.dataset.vista = 'usuarios';
      elemento('summary', createUser, isSuper ? 'Crear cuenta' : 'Crear cuenta de vendedor');
      elemento('p', createUser, 'Confirma el correo con la persona antes de crear la cuenta.', 'muted small');
      const fields = [
        campo('nombre', 'Nombre', { maxLength: 120 }),
        campo('email', 'Correo electrónico', { type: 'email', maxLength: 254 }),
        campo('modo', 'Método de alta', {
          options: { inicial: 'Contraseña inicial', invitacion: 'Invitación por correo' }, initial: 'inicial'
        })
      ];
      if (isSuper) fields.push(campo('rol', 'Rol', { options: roles, initial: 'usuario' }));
      formulario(createUser, 'Cuenta nueva', fields, {}, async payload => {
        const { data, error } = await db.functions.invoke('dan-crear-usuario', {
          body: { ...payload, empresa_id: id }
        });
        if (error) {
          const body = await error.context?.json?.().catch(() => null);
          throw new Error(body?.message || 'No se pudo confirmar el alta. Revisa el directorio antes de reintentar.');
        }
        if (selector.value !== id) return;
        mostrarAlta(id, payload.email, payload.rol, data);
        if (selector.value === id) {
          try { await mostrarEmpresa(); }
          catch { msg('La cuenta se creó. Selecciona la empresa de nuevo para actualizar la lista.', 'warning'); }
        }
      });
    }
    const correo = campo('correo', 'Correo del trabajador', { type: 'email', maxLength: 254 });
    const userRole = campo('rol', 'Rol', { options: roles, initial: 'usuario' });
    const userState = campo('estado', 'Estado', { options: estadosUsuario, initial: 'activo' });
    const branchField = campo('sucursal_id', 'Sucursal principal', {
      options: { '': 'Sin asignar', ...Object.fromEntries(sucursales.rows.filter(s => s.estado === 'activa').map(s => [s.id, s.nombre])) },
      optional: true
    });
    const editable = isSuper ? [userRole, userState, branchField] : [userState, branchField];
    const profiles = new Map((directorio.data || []).map(person => [person.usuario_id, person]));
    const userRows = miembros.map(member => {
      const person = profiles.get(member.usuario_id);
      return { ...member, sucursalNombre: sucursales.rows.find(s => s.id === member.sucursal_id)?.nombre || 'Sin asignar', nombre: person?.nombre, correo: person?.correo, referencia: person?.correo ? '' : member.usuario_id };
    });
    if (directorio.error) {
      const note = elemento('p', detail, 'El directorio está temporalmente indisponible.', 'muted');
      note.dataset.vista = 'usuarios';
    }
    seccion(detail, 'Vendedores y administradores de la empresa', userRows, [
      campo('nombre', 'Nombre'), campo('correo', 'Correo'), campo('referencia', 'ID'), campo('sucursalNombre', 'Sucursal'), userRole, userState
    ], {
      view: 'usuarios',
      searchPlaceholder: 'Nombre, correo o ID',
      searchValue: row => row.usuario_id,
      filters: filtrosDe(id, 'usuarios'),
      addLabel: 'Asignar por correo',
      addFields: [correo, ...editable],
      editFields: editable,
      canEdit: row => isSuper || row.rol === 'usuario',
      add: write && (async payload => {
        await resultado(db.rpc('dan_asignar_por_correo', {
          p_empresa: id, p_correo: payload.correo, p_sucursal: payload.sucursal_id,
          p_rol: payload.rol || 'usuario', p_estado: payload.estado
        }));
        msg('Asignación guardada.', 'success');
        if (selector.value === id) await mostrarEmpresa();
      }),
      edit: write && ((row, payload) => guardar(db.from('usuarios_empresas').update(payload).eq('id', row.id).eq('empresa_id', id)))
    });
    if (isSuper) {
      const supervisor = elemento('section', detail, '', 'panel mt-3');
      supervisor.dataset.vista = 'asignarSucursales';
      elemento('h2', supervisor, 'Asignar sucursales para supervisar cajas', 'h5');
      elemento('p', supervisor, 'Las sucursales creadas por un administrador se le asignan automáticamente. Usa este formulario solo para agregar o quitar permisos adicionales. La sucursal principal de su cuenta también está incluida.', 'muted small');
      const administradores = miembros.filter(m=>m.rol==='administrador' && m.estado==='activo');
      const form = elemento('form', supervisor);
      const cuenta = elemento('select', elemento('label',form,'Administrador','form-label d-block'),'', 'form-select');
      cuenta.add(new Option('Selecciona un administrador',''));
      for(const a of administradores) {
        const perfil=profiles.get(a.usuario_id);
        cuenta.add(new Option(perfil?.nombre || perfil?.correo || a.usuario_id,a.usuario_id));
      }
      const checks = elemento('div',form,'','d-grid gap-2 my-2');
      const save = elemento('button',form,'Guardar sucursales asignadas','btn btn-primary');
      save.disabled=true;
      const aviso=elemento('p',form,'','small mt-2');
      aviso.setAttribute('role','status');
      let revision=0, opciones=[];
      async function cargarAsignaciones(){
        const actual=++revision;
        checks.replaceChildren(); opciones=[]; save.disabled=true; aviso.textContent='';
        const admin=administradores.find(a=>a.usuario_id===cuenta.value);
        if(!admin)return;
        aviso.textContent='Consultando asignaciones…';
        try{
          const filas=await resultado(db.from('administradores_sucursales_caja').select('sucursal_id').eq('empresa_id',id).eq('usuario_id',admin.usuario_id));
          if(actual!==revision)return;
          const asignadas=new Set(filas.map(f=>f.sucursal_id));
          for(const s of sucursales.rows){
            const label=elemento('label',checks,'','d-flex align-items-center gap-2');
            const check=elemento('input',label,'','form-check-input');
            check.type='checkbox'; check.checked=asignadas.has(s.id)||admin.sucursal_id===s.id; check.disabled=admin.sucursal_id===s.id;
            elemento('span',label,s.nombre+(check.disabled?' (principal)':'')+(s.estado!=='activa'?' (inactiva)':''));
            opciones.push({id:s.id,check});
          }
          aviso.textContent=sucursales.rows.length?'':'No hay sucursales registradas.';
          save.disabled=!sucursales.rows.length;
        }catch(e){if(actual===revision)aviso.textContent=e.message;}
      }
      cuenta.onchange=cargarAsignaciones;
      form.onsubmit=async event=>{
        event.preventDefault();
        if(save.disabled||!cuenta.value)return;
        const usuario=cuenta.value;
        save.disabled=true; cuenta.disabled=true;
        try{
          await resultado(db.rpc('dan_asignar_supervision_cajas',{p_empresa:id,p_usuario:usuario,p_sucursales:opciones.filter(o=>o.check.checked&&!o.check.disabled).map(o=>o.id)}));
          aviso.textContent='Sucursales asignadas correctamente.';
          msg(aviso.textContent,'success');
        }catch(e){aviso.textContent=e.message;}
        finally{save.disabled=false;cuenta.disabled=false;}
      };
    }
    actualizarVista();
  }

  function mostrarAlta(id, email, rol, data, titulo) {
    const result = $('#altaResultado');
    result.dataset.empresa = id;
    result.replaceChildren();
    result.hidden = false;
    elemento('h2', result, titulo || (data.invitation ? 'Invitación enviada' : 'Cuenta creada'), 'h6');
    elemento('p', result, email);
    if (rol !== 'administrador') elemento('p', result, 'En Vendedores, edita al vendedor y asigna su sucursal para habilitar las ventas.');
    if (!data.invitation) {
      elemento('p', result, 'Comparte la contraseña inicial en privado antes de cerrar este aviso.');
      const reveal = elemento('button', result, 'Mostrar contraseña inicial', 'btn btn-outline-light btn-sm mb-2');
      reveal.type = 'button';
      const secret = elemento('code', result, '', 'text-break mb-2');
      secret.hidden = true;
      reveal.onclick = () => {
        secret.hidden = !secret.hidden;
        secret.textContent = secret.hidden ? '' : data.password;
        reveal.textContent = secret.hidden ? 'Mostrar contraseña inicial' : 'Ocultar contraseña inicial';
      };
    }
    const close = elemento('button', result, 'Cerrar', 'btn btn-outline-light btn-sm');
    close.onclick = () => { result.replaceChildren(); result.hidden = true; };
  }

  selector.onchange = cargarDetalle;
  search.oninput = () => {
    const selected = selector.value;
    pintarSelector(selected);
    if (!selected || selector.value !== selected) void cargarDetalle();
  };
  if (isSuper) {
    $('#filtroLicencias').onchange = pintarResumenLicencias;
    const create = $('#altaEmpresa');
    const details = elemento('details', create);
    elemento('summary', details, 'Registrar empresa');
    elemento('p', details, 'La cuenta nueva recibe una contraseña inicial para administrar esta empresa.', 'muted');
    formulario(details, 'Nueva empresa', [...datosEmpresa, campo('modoAdmin', 'Administrador responsable', { options: { nueva: 'Crear cuenta con contraseña inicial', existente: 'Usar cuenta existente' }, initial: 'nueva' }), campo('correo', 'Correo del administrador responsable', { type: 'email', maxLength: 254 }), campo('tipo', 'Tipo', {
      options: { cliente: 'Cliente', demo: 'Demo' }, initial: 'cliente'
    })], {}, async payload => {
      const { modoAdmin, correo, ...empresa } = payload;
      let empresaId;
      let alta;
      if (modoAdmin === 'nueva') {
        const { data, error } = await db.functions.invoke('dan-crear-usuario', {
          body: { accion: 'crear_empresa', email: correo, empresa }
        });
        if (error) {
          const body = await error.context?.json?.().catch(() => null);
          throw new Error(body?.message || 'No se pudo confirmar el alta. Revisa la lista antes de reintentar.');
        }
        alta = data;
        empresaId = data.empresa_id;
      } else {
        empresaId = await resultado(db.rpc('dan_crear_empresa_administrada', { ...empresa, correo }));
      }
      details.open = false;
      details.querySelector('form').reset();
      msg('Empresa registrada con su administrador.', 'success');
      if (alta) mostrarAlta(empresaId, correo, 'administrador', alta, 'Empresa y administrador creados');
      await cargarEmpresas(empresaId);
      if (alta) $('#altaResultado').scrollIntoView({ block: 'center' });
    });
  }
  await cargarEmpresas(anterior?.empresa, true);
}
