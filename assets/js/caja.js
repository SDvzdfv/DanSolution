function montarCajaReportes(parent, empresa, usuario, vigente, isSuper = false, sucursales = [], directorio = []) {
  const caja = elemento('section', parent);
  caja.dataset.vista = 'caja';
  const reportes = elemento('section', parent);
  reportes.dataset.vista = 'reportes';
  const usd = cents => monedaVenta.format(Number(cents) / 100);
  let version = 0;
  let miCaja = caja;
  let personal;
  let cargarSupervision;
  if (isSuper) {
    cargarSupervision = montarSupervisionCajas(caja, empresa, usuario, sucursales, directorio, usd);
    personal = elemento('details', caja, '', 'panel mt-3');
    elemento('summary', personal, 'Mi caja (solo si voy a registrar ventas)', 'fw-semibold');
    miCaja = elemento('div', personal);
    personal.ontoggle = () => { if (personal.open) void cargarMiCaja(); };
  }

  async function cargarCaja() {
    if (isSuper) {
      await Promise.all([cargarSupervision(), personal.open ? cargarMiCaja() : Promise.resolve()]);
    } else await cargarMiCaja();
  }

  async function cargarMiCaja() {
    const caja = miCaja;
    const actual = ++version;
    caja.textContent = 'Consultando caja…';
    try {
      const turnos = await resultado(db.from('cajas').select('id,apertura,cierre,inicial,contado,esperado')
        .eq('empresa_id', empresa).eq('responsable', usuario).order('apertura', { ascending: false }).limit(10));
      if (actual !== version) return;
      caja.replaceChildren();
      const abierta = turnos.find(t => !t.cierre);
      elemento('h2', caja, abierta ? 'Cerrar mi caja' : 'Abrir mi caja', 'h5');
      if (abierta) elemento('p', caja, 'Apertura ' + fechaVenta.format(new Date(abierta.apertura)) + ' · Fondo inicial ' + usd(abierta.inicial));
      if (abierta) {
        const iniciar = elemento('button', caja, 'Contar monedas y billetes', 'btn btn-primary mb-3');
        iniciar.onclick = () => abrirConteoCaja(caja, abierta, usd, cargarCaja);
      } else if (vigente) {
        const form = elemento('form', caja, '', 'panel mb-3');
        const label = elemento('label', form, 'Efectivo inicial (USD)', 'form-label');
        const input = elemento('input', label, '', 'form-control mt-1');
        Object.assign(input, { type: 'number', min: '0', max: '999999999.99', step: '0.01', required: true });
        const btn = elemento('button', form, 'Abrir caja', 'btn btn-primary d-block');
        const feedback = elemento('p', form, '', 'mt-2');
        feedback.setAttribute('role', 'status');
        form.onsubmit = async event => {
          event.preventDefault();
          const monto = Math.round(input.valueAsNumber * 100);
          btn.disabled = true;
          try {
            await resultado(db.rpc('dan_abrir_caja', {p_empresa: empresa, p_inicial: monto}));
            await cargarCaja();
          } catch (error) { feedback.textContent = error.message; btn.disabled = false; }
        };
      } else elemento('p', caja, 'Apertura de caja no disponible para esta empresa.');
      elemento('h3', caja, 'Mis cierres recientes', 'h6');
      const cerradas = turnos.filter(t => t.cierre);
      if (!cerradas.length) elemento('p', caja, 'Todavía no hay cierres.');
      for (const t of cerradas) {
        const diferencia = Number(t.contado) - Number(t.esperado);
        const item = elemento('article', caja, '', 'border-top py-2');
        elemento('strong', item, fechaVenta.format(new Date(t.cierre)));
        elemento('p', item, 'Esperado ' + usd(t.esperado) + ' · Contado ' + usd(t.contado) + ' · ' +
          (diferencia === 0 ? 'Caja cuadrada' : (diferencia > 0 ? 'Sobrante ' : 'Faltante ') + usd(Math.abs(diferencia))));
      }
    } catch (error) { if (actual === version) caja.textContent = error.message; }
  }

  const form = elemento('form', reportes, '', 'dan-filtros mb-3');
  const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Guayaquil' }).format(new Date());
  function fecha(label) {
    const input = elemento('input', elemento('label', form, label, 'form-label'), '', 'form-control');
    Object.assign(input, { type: 'date', required: true, value: hoy });
    return input;
  }
  const desde = fecha('Desde');
  const hasta = fecha('Hasta');
  elemento('button', form, 'Consultar ventas', 'btn btn-primary');
  const resumen = elemento('div', reportes);
  resumen.setAttribute('aria-live', 'polite');
  let consulta = 0;
  async function cargarReporte() {
    const actual = ++consulta;
    if (!desde.value || !hasta.value || hasta.value < desde.value) {
      resumen.textContent = 'Revisa las fechas del período.';
      return;
    }
    resumen.textContent = 'Consultando ventas…';
    try {
      const filas = await resultado(db.rpc('dan_reporte_ventas', { p_empresa: empresa, p_desde: desde.value, p_hasta: hasta.value }));
      if (actual !== consulta) return;
      const total = filas.reduce((sum, f) => sum + Number(f.total), 0);
      const cantidad = filas.reduce((sum, f) => sum + Number(f.operaciones), 0);
      resumen.replaceChildren();
      elemento('h2', resumen, cantidad + ' ventas · ' + usd(total), 'h5');
      for (const f of filas) elemento('p', resumen, pagosVenta[f.medio] + ' · ' + f.operaciones + ' ventas · ' + usd(f.total));
    } catch (error) { if (actual === consulta) resumen.textContent = error.message; }
  }
  form.onsubmit = event => { event.preventDefault(); void cargarReporte(); };
  return { cargarCaja, cargarReporte };
}

function montarSupervisionCajas(parent, empresa, usuario, sucursales, directorio, usd) {
  const panel = elemento('section', parent, '', 'mb-3');
  elemento('h2', panel, 'Supervisión de cajas', 'h5 mb-1');
  elemento('p', panel, 'Consulta los turnos de la empresa sin abrir tu propia caja. Esta vista es de solo lectura.', 'muted small');
  const nombres = new Map(sucursales.map(s => [s.id,s.nombre]));
  const personas = new Map(directorio.map(p => [p.usuario_id,p]));
  const filtros = elemento('div', panel, '', 'dan-filtros mb-3');
  const sucursal = elemento('select', elemento('label', filtros, 'Sucursal', 'form-label'), '', 'form-select');
  sucursal.add(new Option('Todas las sucursales',''));
  for (const s of sucursales) sucursal.add(new Option(s.nombre,s.id));
  const estado = elemento('select', elemento('label', filtros, 'Estado de caja', 'form-label'), '', 'form-select');
  for (const [valor, etiqueta] of [['todas','Todas'],['abiertas','Abiertas'],['cerradas','Cerradas']]) estado.add(new Option(etiqueta,valor));
  const actualizar = elemento('button', filtros, 'Actualizar cajas', 'btn btn-primary');
  actualizar.type = 'button';
  const aviso = elemento('p', panel, '', 'small muted');
  aviso.setAttribute('role','status');
  const lista = elemento('div', panel, '', 'd-grid gap-2');
  const paginas = elemento('div', panel, '', 'd-flex justify-content-between align-items-center gap-2 mt-2');
  const anterior = elemento('button', paginas, 'Anterior', 'btn btn-sm btn-outline-primary');
  const pagina = elemento('span', paginas, '', 'small muted');
  const siguiente = elemento('button', paginas, 'Siguiente', 'btn btn-sm btn-outline-primary');
  anterior.type = siguiente.type = 'button';
  paginas.hidden = true;
  let offset = 0, version = 0;
  async function cargar() {
    const actual = ++version;
    actualizar.disabled = anterior.disabled = siguiente.disabled = true;
    aviso.textContent = 'Consultando cajas…';
    try {
      const filas = await resultado(db.rpc('dan_supervision_cajas', {
        p_empresa: empresa, p_sucursal: sucursal.value || null, p_estado: estado.value, p_offset: offset
      }));
      if (actual !== version) return;
      lista.replaceChildren();
      for (const t of filas) {
        const item = elemento('details', lista, '', 'panel py-2');
        const encabezado = elemento('summary', item, '', 'fw-semibold');
        const locales = (t.sucursales || []).map(id=>nombres.get(id) || 'Sucursal no disponible');
        const nombre = locales.length ? locales.join(' / ') : 'Sin sucursal registrada';
        elemento('span', encabezado, nombre + ' · ');
        elemento('span', encabezado, t.cierre ? 'Cerrada' : 'Abierta', t.cierre ? 'badge text-bg-secondary' : 'badge text-bg-success');
        const persona = personas.get(t.responsable);
        elemento('p', item, 'Responsable: ' + (t.responsable === usuario ? 'Mi cuenta' : persona?.nombre || persona?.correo || 'ID ' + t.responsable), 'mb-1 small');
        if (persona?.nombre && persona?.correo) elemento('p', item, persona.correo, 'muted small mb-1');
        elemento('p', item, 'Apertura: ' + fechaVenta.format(new Date(t.apertura)) + (t.cierre ? ' · Cierre: ' + fechaVenta.format(new Date(t.cierre)) : ''), 'muted small mb-1');
        elemento('p', item, 'Sucursal según: ' + t.origen_sucursal + (locales.length > 1 ? ' · Los importes corresponden al turno completo, no a una sola sucursal.' : ''), 'muted small mb-2');
        const cobros = t.cobros || {};
        const total = Object.values(cobros).reduce((s,p)=>s+Number(p.total || 0),0);
        const esperado = t.cierre ? Number(t.esperado) : Number(t.inicial) + Number(cobros.efectivo?.total || 0);
        const datos = elemento('dl', item, '', 'cupos mb-2');
        function importe(etiqueta, valor) {
          const bloque = elemento('div', datos, '', 'cupo');
          elemento('dt', bloque, etiqueta);
          elemento('dd', bloque, valor, 'mb-0');
        }
        importe('Fondo inicial',usd(t.inicial));
        importe('Total de ventas',usd(total));
        importe('Efectivo esperado',usd(esperado));
        if (t.cierre) {
          importe('Efectivo contado',t.contado == null ? '—' : usd(t.contado));
          const diferencia = Number(t.contado) - esperado;
          importe('Diferencia',t.contado == null || t.esperado == null ? '—' : diferencia === 0 ? 'Cuadrada' : (diferencia > 0 ? 'Sobrante ' : 'Faltante ') + usd(Math.abs(diferencia)));
        }
        elemento('h3', item, 'Cobros por método de pago', 'h6');
        for (const [medio,nombreMedio] of Object.entries(pagosVenta)) elemento('p',item,nombreMedio+' · '+(cobros[medio]?.cantidad || 0)+' ventas · '+usd(cobros[medio]?.total || 0),'small mb-1');
        if (t.cierre && t.denominaciones && Object.keys(t.denominaciones).length) {
          const conteo = elemento('details', item);
          elemento('summary', conteo, 'Ver conteo de monedas y billetes', 'small');
          for (const [clave,cantidad] of Object.entries(t.denominaciones)) {
            elemento('p', conteo, (clave.startsWith('m')?'Monedas':'Billetes')+' de '+usd(Number(clave.slice(1)))+' · '+cantidad+' unidades','small mb-1');
          }
        }
      }
      aviso.textContent = filas.length ? filas.length + ' turno(s) en esta página. Selecciona una caja para ver su detalle.' : 'No hay cajas que coincidan con los filtros.';
      paginas.hidden = offset === 0 && filas.length < 100;
      pagina.textContent = 'Página ' + (Math.floor(offset/100)+1);
      anterior.disabled = offset === 0;
      siguiente.disabled = filas.length < 100;
    } catch (error) {
      if (actual !== version) return;
      lista.replaceChildren();
      paginas.hidden = true;
      aviso.textContent = 'No se pudieron consultar las cajas: ' + error.message;
    } finally { if (actual === version) actualizar.disabled = false; }
  }
  const cambiar = () => { offset=0; void cargar(); };
  sucursal.onchange = estado.onchange = actualizar.onclick = cambiar;
  anterior.onclick = () => { offset=Math.max(0,offset-100); void cargar(); };
  siguiente.onclick = () => { offset+=100; void cargar(); };
  return cargar;
}

async function abrirConteoCaja(parent, turno, usd, recargar) {
  const dialog = elemento('dialog', parent, '', 'conteo-caja');
  dialog.setAttribute('aria-label', 'Conteo de monedas y billetes');
  const marco = elemento('div', dialog, '', 'conteo-marco');
  const form = elemento('form', marco);
  elemento('h2', form, 'Conteo de monedas y billetes', 'h4');
  const grid = elemento('div', form, '', 'conteo-grid');
  const grupos = [];
  let esperado;
  let ocupado = false;
  let contado = 0;
  for (const [titulo, prefijo, valores] of [
    ['Monedas', 'm', [100, 50, 25, 10, 5, 1]],
    ['Billetes', 'b', [10000, 5000, 2000, 1000, 500, 200, 100]]
  ]) {
    const tabla = elemento('table', grid, '', 'table align-middle');
    const cabecera = elemento('tr', elemento('thead', tabla));
    for (const texto of [titulo, 'Cantidad', 'Importe']) elemento('th', cabecera, texto);
    const cuerpo = elemento('tbody', tabla);
    const piezas = valores.map(valor => {
      const fila = elemento('tr', cuerpo);
      elemento('th', fila, usd(valor));
      const input = elemento('input', elemento('td', fila), '', 'form-control');
      Object.assign(input, {type:'number', min:'0', max:'9999999', step:'1', placeholder:'0', inputMode:'numeric'});
      input.setAttribute('aria-label', titulo + ' de ' + usd(valor));
      return {clave: prefijo + valor, valor, input, importe: elemento('td', fila)};
    });
    const pie = elemento('tr', elemento('tfoot', tabla));
    elemento('th', pie, 'Total ' + titulo.toLowerCase()).colSpan = 2;
    grupos.push({piezas, subtotal: elemento('td', pie)});
  }
  const resumen = elemento('div', form, '', 'conteo-grid');
  const efectivo = elemento('section', resumen);
  elemento('h3', efectivo, 'Resumen de efectivo', 'h6');
  function linea(padre, texto) {
    const fila = elemento('div', padre, '', 'd-flex justify-content-between gap-2');
    elemento('span', fila, texto);
    return elemento('strong', fila);
  }
  linea(efectivo, 'Fondo inicial').textContent = usd(turno.inicial);
  const sistema = linea(efectivo, 'Efectivo esperado');
  const fisico = linea(efectivo, 'Efectivo contado');
  const diferencia = linea(efectivo, 'Diferencia');
  const pagos = elemento('section', resumen);
  const aviso = elemento('p', form, '', 'mt-2');
  aviso.setAttribute('role', 'status');
  const acciones = elemento('div', form, '', 'd-flex gap-2 justify-content-end');
  const cancelar = elemento('button', acciones, 'Cancelar', 'btn btn-outline-secondary');
  cancelar.type = 'button';
  cancelar.onclick = () => dialog.close();
  const guardar = elemento('button', acciones, 'Confirmar cierre', 'btn btn-primary');
  dialog.onclose = () => dialog.remove();
  dialog.oncancel = event => { if (ocupado) event.preventDefault(); };
  function calcular() {
    contado = 0;
    for (const grupo of grupos) {
      let suma = 0;
      for (const p of grupo.piezas) {
        const importe = p.valor * (p.input.valueAsNumber || 0);
        p.importe.textContent = usd(importe);
        suma += importe;
      }
      grupo.subtotal.textContent = usd(suma);
      contado += suma;
    }
    fisico.textContent = usd(contado);
    const delta = contado - esperado;
    diferencia.textContent = esperado === undefined ? '—' : delta === 0 ? 'Caja cuadrada'
      : (delta > 0 ? 'Sobrante ' : 'Faltante ') + usd(Math.abs(delta));
    guardar.disabled = ocupado || esperado === undefined || !form.checkValidity();
  }
  async function cargarResumen() {
    esperado = undefined;
    sistema.textContent = '…';
    calcular();
    const filas = await resultado(db.rpc('dan_cobros_turno', {p_caja: turno.id}));
    pagos.replaceChildren();
    elemento('h3', pagos, 'Cobros del turno', 'h6');
    esperado = Number(turno.inicial);
    let total = 0;
    for (const [medio, nombre] of Object.entries(pagosVenta)) {
      const fila = filas.find(f => f.medio === medio);
      const importe = Number(fila?.total || 0);
      linea(pagos, nombre + ' (' + (fila?.cantidad || 0) + ')').textContent = usd(importe);
      total += importe;
      if (medio === 'efectivo') esperado += importe;
    }
    linea(pagos, 'Total cobrado').textContent = usd(total);
    sistema.textContent = usd(esperado);
    calcular();
  }
  form.oninput = calcular;
  form.onsubmit = async event => {
    event.preventDefault();
    if (guardar.disabled || !window.confirm('¿Confirmar el cierre con ' + usd(contado) + ' en efectivo?')) return;
    ocupado = true;
    cancelar.disabled = true;
    calcular();
    const conteo = Object.fromEntries(grupos.flatMap(g => g.piezas.map(p => [p.clave, p.input.valueAsNumber || 0])));
    try {
      await resultado(db.rpc('dan_cerrar_con_conteo', {p_caja: turno.id, p_conteo: conteo, p_esperado: esperado}));
      dialog.close();
      await recargar();
    } catch (error) {
      aviso.textContent = error.message;
      try { await cargarResumen(); } catch { aviso.textContent += ' Vuelve a abrir el conteo.'; }
    } finally { ocupado = false; cancelar.disabled = false; calcular(); }
  };
  // Reservar el tamaño visual exacto del formulario escalado, no su tamaño original.
  const ajustarVista = () => {
    if (!dialog.open) return;
    const viewport = window.visualViewport;
    const ancho = Math.min(window.innerWidth, viewport?.width || window.innerWidth);
    const alto = Math.min(window.innerHeight, viewport?.height || window.innerHeight);
    const estilo = getComputedStyle(dialog);
    const horizontal = parseFloat(estilo.paddingLeft) + parseFloat(estilo.paddingRight)
      + parseFloat(estilo.borderLeftWidth) + parseFloat(estilo.borderRightWidth);
    const vertical = parseFloat(estilo.paddingTop) + parseFloat(estilo.paddingBottom)
      + parseFloat(estilo.borderTopWidth) + parseFloat(estilo.borderBottomWidth);
    const disponibleX = Math.max(1, ancho - horizontal - 16);
    const disponibleY = Math.max(1, alto - vertical - 16);
    form.style.width = Math.max(580, Math.min(820, disponibleX)) + 'px';
    // Conservar el ancho; repartir el espacio vertical libre entre filas y controles.
    form.style.setProperty('--conteo-aire', '0px');
    const baseX = Math.max(form.offsetWidth, form.scrollWidth);
    const escalaAncho = Math.min(1, disponibleX / baseX);
    const objetivo = Math.floor(Math.min(disponibleY, alto * .90) / escalaAncho) - 2;
    // Buscar el mayor espaciado que cabe en la pantalla, sin recortar contenido.
    let bajo = 0;
    let altoAire = 24;
    if (Math.max(form.offsetHeight, form.scrollHeight) <= objetivo) {
      for (let i = 0; i < 7; i++) {
        const medio = (bajo + altoAire) / 2;
        form.style.setProperty('--conteo-aire', medio + 'px');
        if (Math.max(form.offsetHeight, form.scrollHeight) <= objetivo) bajo = medio;
        else altoAire = medio;
      }
    }
    form.style.setProperty('--conteo-aire', bajo.toFixed(2) + 'px');
    const naturalX = Math.max(form.offsetWidth, form.scrollWidth);
    const naturalY = Math.max(form.offsetHeight, form.scrollHeight);
    const escala = Math.min(1, disponibleX / naturalX, disponibleY / naturalY);
    form.style.transform = 'scale(' + escala + ')';
    marco.style.width = Math.ceil(naturalX * escala) + 'px';
    marco.style.height = Math.ceil(naturalY * escala) + 'px';
    dialog.scrollTop = 0;
    dialog.scrollLeft = 0;
  };
  const observador = new ResizeObserver(ajustarVista);
  const cerrarAnterior = dialog.onclose;
  dialog.onclose = () => {
    observador.disconnect();
    window.removeEventListener('resize', ajustarVista);
    window.visualViewport?.removeEventListener('resize', ajustarVista);
    cerrarAnterior();
  };
  dialog.showModal();
  observador.observe(form);
  window.addEventListener('resize', ajustarVista);
  window.visualViewport?.addEventListener('resize', ajustarVista);
  ajustarVista();
  try { await cargarResumen(); } catch { aviso.textContent = 'No se pudo cargar el resumen. Cancela y vuelve a abrir el conteo.'; }
}
