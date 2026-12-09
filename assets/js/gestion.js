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
  let panel = 'inicio';
  function recordarVista() {
    history.replaceState({ ...history.state, danPanel: {
      usuario: user.id, panel, empresa: selector.value
    } }, '');
  }
  let cajaReportes;
  let vistaVentas;
  let cargarInventario;
  let cargarInicio;
  let cargarCategorias;
  let montarPendientes = () => {};
  const sidebar = $('#menuLateral');
  const menu = $('#menuPanel');
  const backdrop = $('#cerrarMenu');
  const narrowScreen = window.matchMedia('(max-width: 767.98px), (pointer: coarse) and (max-width: 1366px)');
  const navButtons = [...sidebar.querySelectorAll('[data-panel]')];
  const titles = { editor: 'Gestionar licencia' };
  const historial = $('#historial');
  let historialRequest = 0;
  for (const button of navButtons) titles[button.dataset.panel] = button.querySelector('.dan-nav-label').textContent;

  function abrirMenu(open, restoreFocus = false) {
    sidebar.classList.toggle('is-open', open);
    const movil = open && narrowScreen.matches;
    document.body.classList.toggle('dan-menu-abierto',movil);
    menu.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-label',open?'Cerrar menú':'Abrir menú');
    backdrop.hidden = !movil;
    if (open) {
      const selected = sidebar.querySelector('[aria-current="page"]:not([hidden])');
      (selected && selected.getClientRects().length ? selected : $('#cerrarMenuMovil'))?.focus({preventScroll:true});
    } else if (restoreFocus && narrowScreen.matches) {
      menu.focus();
    }
  }

  function actualizarVista() {
    const companyPanel = !['licencias', 'perfil', 'actividad', 'tutorial'].includes(panel);
    const tutorial = $('#tutorial');
    if (tutorial) {
      tutorial.hidden = panel !== 'tutorial';
      if (!tutorial.hidden) {
        const administrador = memberships.get(selector.value)?.rol === 'administrador';
        for (const tema of tutorial.querySelectorAll('[data-guia]')) {
          tema.hidden = !isSuper && !(administrador && tema.dataset.guia === 'gestion');
        }
      }
    }
    $('#gestion').hidden = !companyPanel;
    $('#resumenLicencias').hidden = panel !== 'licencias';
    profile.hidden = panel !== 'perfil';
    historial.hidden = panel !== 'actividad';
    document.body.dataset.panelActivo = panel;
    $('#altaEmpresa').hidden = !isSuper || panel !== 'altaEmpresaPanel';
    montarPendientes(panel);
    for (const section of detail.querySelectorAll('[data-vista]')) {
      section.hidden = !section.dataset.vista.split(' ').includes(panel);
    }
    if (panel === 'inicio') cargarInicio?.();
    if (panel === 'caja') cajaReportes?.cargarSupervision?.();
    if (panel === 'miCaja') cajaReportes?.cargarMiCaja();
    if (['gastosCaja','devolucionesCaja','movimientosCaja'].includes(panel)) cajaReportes?.cargarMovimientos(panel);
    if (panel === 'reportes') cajaReportes?.cargarReporte();
    if (panel === 'ventas') vistaVentas?.actualizarCatalogo?.();
    if (panel === 'historialVentas') vistaVentas?.cargarHistorial();
    if (panel === 'inventario' || panel === 'altaProducto') cargarInventario?.(panel === 'altaProducto');
    if (panel === 'categorias') cargarCategorias?.();
  }

  function seleccionarPanel(next, focus = true) {
    if (['usuarios', 'altaUsuario', 'sucursales', 'altaSucursal', 'altaProducto', 'categorias'].includes(next) && !isSuper && memberships.get(selector.value)?.rol !== 'administrador') return;
    if (['licencias', 'actividad', 'editor', 'asignarSucursales', 'empresas', 'altaEmpresaPanel'].includes(next) && !isSuper) return;
    if (next === 'caja' && !isSuper && memberships.get(selector.value)?.rol !== 'administrador') next = 'miCaja';
    if (next === 'licenciaEmpresa' && memberships.get(selector.value)?.rol !== 'administrador') return;
    panel = next;
    if (['altaProducto','inventario','categorias'].includes(next)) $('#menuInventarioAdmin').open = true;
    if (['empresas','altaEmpresaPanel'].includes(next)) $('#menuEmpresas').open = true;
    if (['usuarios','altaUsuario'].includes(next)) $('#menuUsuarios').open = true;
    if (['altaSucursal','sucursales','asignarSucursales'].includes(next)) $('#menuSucursales').open = true;
    if (['ventas','historialVentas'].includes(next)) $('#menuVentas').open = true;
    if (['caja','miCaja','gastosCaja','devolucionesCaja','movimientosCaja'].includes(next)) $('#menuCaja').open = true;
    recordarVista();
    for (const button of navButtons) {
      if (button.dataset.panel === (panel === 'editor' ? 'licencias' : panel)) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    const title = $('#tituloPanel');
    title.textContent = titles[panel];
    abrirMenu(false);
    actualizarVista();
    if (panel === 'ventas') title.textContent = detail.querySelector('[data-vista="ventas"]')?.dataset.titulo || titles[panel];
    if (focus) {
      const heading=panel==='ventas'?detail.querySelector('[data-vista="ventas"] .venta-encabezado h2'):title;
      window.scrollTo({top:0,behavior:'instant'});
      (heading||title).focus({preventScroll:true});
    }
    if (panel === 'actividad') void cargarHistorial();
  }

  for (const button of navButtons) button.onclick = () => seleccionarPanel(button.dataset.panel);
  menu.onclick = () => abrirMenu(menu.getAttribute('aria-expanded') === 'false');
  backdrop.onclick = () => abrirMenu(false, true);
  $('#cerrarMenuMovil').onclick = () => abrirMenu(false,true);
  sidebar.addEventListener('keydown',event=>{
    if(event.key!=='Tab'||!narrowScreen.matches||!sidebar.classList.contains('is-open'))return;
    const visibles=[...sidebar.querySelectorAll('button,summary')].filter(e=>!e.disabled&&e.getClientRects().length);
    if(!visibles.length)return;
    if(event.shiftKey&&document.activeElement===visibles[0]){event.preventDefault();visibles.at(-1).focus();}
    else if(!event.shiftKey&&document.activeElement===visibles.at(-1)){event.preventDefault();visibles[0].focus();}
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') abrirMenu(false, true);
  });
  narrowScreen.addEventListener('change', () => abrirMenu(false));
  $('#menuEmpresas').hidden = !isSuper;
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
        && (!anterior.empresa || disponible) ? anterior.panel : 'inicio';
      seleccionarPanel(destino, false);
      if (panel !== destino && panel !== 'miCaja') seleccionarPanel('inicio', false);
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

  function insigniaLicencia(parent, label, color) {
    return elemento('span', parent, label, 'badge text-bg-' + color);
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
      const line = elemento('div', details, '', 'small mt-1');
      const color = label === 'Vencida' ? 'danger'
        : label === 'Vigente' || label.startsWith('Vence ') ? 'success' : 'secondary';
      insigniaLicencia(line, label, color);
      elemento('span', line, suffix, 'muted');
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
    else if (rows.length === 1) selector.value = rows[0].id;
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
    cargarInicio = undefined;
    cargarCategorias = undefined;
    montarPendientes = () => {};
    detail.replaceChildren();
    status.textContent = '';
    const empresa = empresas.find(row => row.id === selector.value);
    const gestionaCuentas = isSuper || memberships.get(empresa?.id)?.rol === 'administrador';
    $('#menuInventarioAdmin').hidden = !empresa && !gestionaCuentas;
    sidebar.querySelector('[data-panel="altaProducto"]').hidden = !gestionaCuentas;
    $('#menuUsuarios').hidden = !gestionaCuentas;
    sidebar.querySelector('[data-panel="categorias"]').hidden = !gestionaCuentas;
    sidebar.querySelector('[data-panel="caja"]').hidden = !gestionaCuentas;
    sidebar.querySelector('[data-panel="inventario"]').hidden = false;
    $('#menuSucursales').hidden = !gestionaCuentas;
    sidebar.querySelector('[data-panel="asignarSucursales"]').hidden = !isSuper;
    if (!gestionaCuentas && ['usuarios', 'altaUsuario', 'sucursales', 'altaSucursal', 'asignarSucursales', 'altaProducto', 'categorias'].includes(panel)) seleccionarPanel('inicio', false);
    if (!gestionaCuentas && panel === 'caja') seleccionarPanel('miCaja', false);
    const receipt = $('#altaResultado');
    if (receipt.dataset.empresa !== empresa?.id) {
      receipt.replaceChildren();
      receipt.hidden = true;
    }
    const puedeBuscar = isSuper || (empresa ? memberships.get(empresa.id)?.rol === 'administrador'
      : [...memberships.values()].some(m => m.rol === 'administrador'));
    $('#busquedaEmpresa').hidden = !puedeBuscar || empresas.length <= 1;
    selector.hidden = empresas.length <= 1;
    $('label[for="empresaActual"]').hidden = selector.hidden;
    const mostrarLicencia = !isSuper && memberships.get(empresa?.id)?.rol === 'administrador';
    sidebar.querySelector('[data-panel="licenciaEmpresa"]').hidden = !mostrarLicencia;
    if (panel === 'licenciaEmpresa' && !mostrarLicencia) seleccionarPanel('inicio', false);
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
    const [vigente, license, sucursales, miembros, activos, directorio] = await Promise.all([
      resultado(db.rpc('licencia_vigente', { p_empresa_id: id })),
      manager ? resultado(db.from('licencias').select('*').eq('empresa_id', id).maybeSingle()) : null,
      listado(db.from('sucursales').select('id,nombre,estado', { count: 'exact' }).eq('empresa_id', id).order('nombre')),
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
      if (isSuper && (estado === 'Licencia vigente' || estado === 'Licencia vencida')) {
        status.replaceChildren();
        insigniaLicencia(status, estado, vigente ? 'success' : 'danger');
        if (!vigente) status.append(' · solo lectura para la empresa');
      }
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
          branches: sucursales.count, users: activos.count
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
      const remove = elemento('button', detail, 'Eliminar empresa', 'btn btn-outline-danger btn-sm mb-3');
      remove.type = 'button';
      remove.dataset.vista = 'empresas';
      remove.onclick = async () => {
        if (!window.confirm('¿Eliminar la empresa «' + empresa.nombre + '»? Se eliminarán su licencia y los datos asociados, incluidas las asignaciones de sus cuentas. Las cuentas de acceso se conservarán. Esta acción es permanente.')) return;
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
          campo('estado', 'Estado', { options: { activa: 'Activa', suspendida: 'Deshabilitada' }, initial: 'activa' })
        ], license || {}, payload => guardar(license
          ? db.from('licencias').update(payload).eq('empresa_id', id)
          : db.from('licencias').insert({ ...payload, empresa_id: id }), true));
      }
    }

    const autorizadas = !isSuper && role === 'administrador'
      ? await resultado(db.rpc('dan_sucursales_supervision', {p_empresa:id})) : [];
    if (request !== displayRequest) return;
    const permitidas = isSuper ? sucursales.rows : manager ? sucursales.rows.filter(s=>autorizadas.includes(s.id)) : sucursales.rows.filter(s=>s.id===membership?.sucursal_id);
    // Crear los módulos operativos solo cuando se abre su pantalla.
    const montados = new Set();
    montarPendientes = vista => {
      if (vista === 'inicio' && !montados.has('inicio')) {
        montados.add('inicio'); cargarInicio = montarInicio(detail,id,empresa.nombre,permitidas,user.id,manager);
      }
      if (vista === 'categorias' && manager && !montados.has('categorias')) {
        montados.add('categorias'); cargarCategorias = montarCategorias(detail,id,write);
      }
      if (['inventario','altaProducto'].includes(vista) && !montados.has('inventario')) {
        montados.add('inventario'); cargarInventario = montarInventario(detail,id,write,permitidas,manager);
      }
      if (['ventas','historialVentas'].includes(vista) && !montados.has('ventas')) {
        montados.add('ventas'); vistaVentas = montarVentas(detail,id,user.id,permitidas,vigente && (isSuper || Boolean(role)),manager ? undefined : membership?.sucursal_id || null,directorio.data || []);
      }
      if (['caja','miCaja','reportes','gastosCaja','devolucionesCaja','movimientosCaja'].includes(vista) && !montados.has('caja')) {
        montados.add('caja'); cajaReportes = montarCajaReportes(detail,id,user.id,vigente,isSuper,permitidas,directorio.data || [],empresa.nombre,user.email || '',manager,permitidas);
      }
    };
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
    if (!manager) {
      const note = elemento('p', detail, 'Se requiere el rol de administrador de esta empresa para gestionar cuentas.', 'muted');
      note.dataset.vista = 'usuarios';
      actualizarVista();
      return;
    }
    if (write) {
      const createUser = elemento('section', detail, '', 'mb-3');
      createUser.dataset.vista = 'altaUsuario';
      elemento('h2', createUser, isSuper ? 'Crear cuenta' : 'Crear cuenta de vendedor', 'h5');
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
    } else {
      const note = elemento('p',detail,'La licencia actual no permite crear cuentas.','muted');
      note.dataset.vista='altaUsuario';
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
    if (rol !== 'administrador') elemento('p', result, 'En Usuarios, edita al vendedor y asigna su sucursal para habilitar las ventas.');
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
    const details = elemento('section', create);
    elemento('h2', details, 'Registrar empresa', 'h5');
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
      details.querySelector('form').reset();
      msg('Empresa registrada con su administrador.', 'success');
      if (alta) mostrarAlta(empresaId, correo, 'administrador', alta, 'Empresa y administrador creados');
      await cargarEmpresas(empresaId);
      seleccionarPanel('empresas',false);
      if (alta) $('#altaResultado').scrollIntoView({ block: 'center' });
    });
  }
  await cargarEmpresas(anterior?.empresa, true);
}
