function montarCajaReportes(parent, empresa, usuario, vigente, isSuper = false, sucursales = [], directorio = [], nombreEmpresa = '', correoUsuario = '', puedeSupervisar = isSuper, sucursalesPermitidas = sucursales) {
  const caja = elemento('section', parent);
  caja.dataset.vista = 'miCaja';
  const reportes = elemento('section', parent);
  reportes.dataset.vista = 'reportes';
  const usd = cents => monedaVenta.format(Number(cents) / 100);
  let version = 0;
  const nombresSucursal = new Map(sucursales.map(s=>[s.id,s.nombre]));
  async function datosCierre(id) {
    const t = await resultado(db.from('cajas').select('id,responsable,apertura,cierre,inicial,contado,esperado,denominaciones,sucursal_apertura_id').eq('empresa_id',empresa).eq('id',id).single());
    if (!t.cierre) throw new Error('La caja todavía no está cerrada.');
    const filas = await resultado(db.rpc('dan_cobros_turno',{p_caja:id}));
    t.cobros = Object.fromEntries(filas.map(f=>[f.medio,{cantidad:f.cantidad,total:f.total}]));
    t.nombreEmpresa = nombreEmpresa;
    t.nombreSucursal = nombresSucursal.get(t.sucursal_apertura_id) || 'No registrada al abrir';
    t.nombreResponsable = correoUsuario || usuario;
    return t;
  }
  async function verMiCierre(id, mostrarPdf = false) {
    try {
      const t = await datosCierre(id);
      await abrirConteoCaja(document.body,t,usd,null,{soloLectura:true,mostrarPdf});
    } catch(error) { msg('No se pudo cargar el comprobante: '+error.message,'warning'); }
  }
  let miCaja = caja;
   let cargarSupervision;
  if (puedeSupervisar) {
    const supervisar = elemento('section',parent);
    supervisar.dataset.vista = 'caja';
    cargarSupervision = montarSupervisionCajas(supervisar, empresa, usuario, sucursalesPermitidas, directorio, usd, nombreEmpresa, isSuper);
  }

  async function cargarCaja() {
    await cargarMiCaja();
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
        iniciar.onclick = () => abrirConteoCaja(caja, abierta, usd, cargarCaja, {alCerrar: id => verMiCierre(id,true)});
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
        const ver = elemento('button',item,'Ver conteo y comprobante','btn btn-sm btn-outline-primary');
        ver.type = 'button'; ver.onclick = () => verMiCierre(t.id);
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
  const sucursalReporte = elemento('select',elemento('label',form,'Sucursal','form-label'),'', 'form-select');
  sucursalReporte.add(new Option('Todas las autorizadas',''));
  for(const s of sucursalesPermitidas) sucursalReporte.add(new Option(s.nombre,s.id));
  if(sucursalesPermitidas.length===1) { sucursalReporte.value=sucursalesPermitidas[0].id; sucursalReporte.closest('label').hidden=true; }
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
      const filas = await resultado(db.rpc('dan_reporte_ventas_sucursal', { p_empresa: empresa, p_desde: desde.value, p_hasta: hasta.value, p_sucursal:sucursalReporte.value || null }));
      if (actual !== consulta) return;
      const total = filas.reduce((sum, f) => sum + Number(f.total), 0);
      const cantidad = filas.reduce((sum, f) => sum + Number(f.operaciones), 0);
      resumen.replaceChildren();
      elemento('h2', resumen, cantidad + ' ventas · ' + usd(total), 'h5');
      for (const f of filas) elemento('p', resumen, pagosVenta[f.medio] + ' · ' + f.operaciones + ' ventas · ' + usd(f.total));
    } catch (error) { if (actual === consulta) resumen.textContent = error.message; }
  }
  form.onsubmit = event => { event.preventDefault(); void cargarReporte(); };
  return { cargarCaja, cargarMiCaja, cargarSupervision, cargarReporte };
}

function montarSupervisionCajas(parent, empresa, usuario, sucursales, directorio, usd, nombreEmpresa, isSuper = false) {
  const panel = elemento('section', parent, '', 'mb-3');
  elemento('h2', panel, 'Supervisión de cajas', 'h5 mb-1');
  elemento('p', panel, isSuper ? 'Consulta los turnos de la empresa sin abrir tu propia caja. Esta vista es de solo lectura.' : 'Consulta únicamente las cajas de las sucursales a tu cargo, sin abrir tu propia caja.', 'muted small');
  const nombres = new Map(sucursales.map(s => [s.id,s.nombre]));
  const personas = new Map(directorio.map(p => [p.usuario_id,p]));
  const filtros = elemento('div', panel, '', 'dan-filtros mb-3');
  const sucursal = elemento('select', elemento('label', filtros, 'Sucursal', 'form-label'), '', 'form-select');
  sucursal.add(new Option(isSuper ? 'Todas las sucursales' : 'Todas mis sucursales',''));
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
      if (!isSuper && !sucursales.length) {
        lista.replaceChildren();
        paginas.hidden = true;
        aviso.textContent = 'No tienes sucursales asignadas para supervisar cajas. Solicita la asignación al superadministrador.';
        return;
      }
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
        if (t.cierre) {
          const ver = elemento('button', item, 'Ver conteo de monedas y billetes', 'btn btn-outline-primary btn-sm mt-2');
          ver.type = 'button';
          ver.onclick = () => abrirConteoCaja(document.body, {...t, nombreEmpresa, nombreSucursal:nombre,
            nombreResponsable:persona?.nombre || persona?.correo || (t.responsable === usuario ? 'Mi cuenta' : t.responsable),
            referenciaSucursal:t.origen_sucursal}, usd, null, {soloLectura:true});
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

async function abrirConteoCaja(parent, turno, usd, recargar, opciones = {}) {
  const soloLectura = opciones.soloLectura === true;
  const tieneConteo = Boolean(turno.denominaciones && Object.keys(turno.denominaciones).length);
  const dialog = elemento('dialog', parent, '', 'conteo-caja');
  dialog.setAttribute('aria-label', 'Conteo de monedas y billetes');
  const marco = elemento('div', dialog, '', 'conteo-marco');
  const form = elemento('form', marco);
  elemento('h2', form, soloLectura ? 'Comprobante de cierre de caja' : 'Conteo de monedas y billetes', 'h4');
  if (soloLectura) {
    elemento('p',form,[turno.nombreEmpresa,turno.nombreSucursal,turno.nombreResponsable].filter(Boolean).join(' · '),'small mb-1');
    elemento('p',form,'Apertura: '+fechaVenta.format(new Date(turno.apertura))+' · Cierre: '+fechaVenta.format(new Date(turno.cierre)),'small muted mb-1');
    if (!tieneConteo) elemento('p',form,'Este cierre no conserva el desglose de denominaciones. Se muestran los totales registrados.','small text-secondary mb-1');
  }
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
      if (soloLectura) {
        input.readOnly = true;
        input.value = tieneConteo ? String(turno.denominaciones[prefijo+valor] ?? 0) : '';
        if (!tieneConteo) input.placeholder = '—';
      }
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
  const cancelar = elemento('button', acciones, soloLectura ? 'Cerrar' : 'Cancelar', 'btn btn-outline-secondary');
  cancelar.type = 'button';
  cancelar.onclick = () => dialog.close();
  const guardar = elemento('button', acciones, 'Confirmar cierre', 'btn btn-primary');
  guardar.hidden = soloLectura;
  let abrirPdf;
  if (soloLectura) {
    const botones = montarAccionesPdf(acciones,turno,usd);
    abrirPdf = botones.ver;
  }
  dialog.onclose = () => dialog.remove();
  dialog.oncancel = event => { if (ocupado) event.preventDefault(); };
  function calcular() {
    contado = 0;
    for (const grupo of grupos) {
      let suma = 0;
      for (const p of grupo.piezas) {
        const importe = p.valor * (p.input.valueAsNumber || 0);
        p.importe.textContent = soloLectura && !tieneConteo ? '—' : usd(importe);
        suma += importe;
      }
      grupo.subtotal.textContent = soloLectura && !tieneConteo ? '—' : usd(suma);
      contado += suma;
    }
    if (soloLectura) contado = turno.contado == null ? null : Number(turno.contado);
    fisico.textContent = contado == null ? '—' : usd(contado);
    const delta = contado - esperado;
    diferencia.textContent = esperado === undefined || contado == null ? '—' : delta === 0 ? 'Caja cuadrada'
      : (delta > 0 ? 'Sobrante ' : 'Faltante ') + usd(Math.abs(delta));
    guardar.disabled = soloLectura || ocupado || esperado === undefined || !form.checkValidity();
  }
  async function cargarResumen() {
    esperado = undefined;
    sistema.textContent = '…';
    calcular();
    const filas = soloLectura ? Object.entries(turno.cobros || {}).map(([medio,f])=>({medio,...f})) : await resultado(db.rpc('dan_cobros_turno', {p_caja: turno.id}));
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
    if (soloLectura) esperado = turno.esperado == null ? undefined : Number(turno.esperado);
    sistema.textContent = esperado === undefined ? '—' : usd(esperado);
    calcular();
  }
  form.oninput = calcular;
  form.onsubmit = async event => {
    event.preventDefault();
    if (soloLectura || guardar.disabled || !window.confirm('¿Confirmar el cierre con ' + usd(contado) + ' en efectivo?')) return;
    ocupado = true;
    cancelar.disabled = true;
    calcular();
    const conteo = Object.fromEntries(grupos.flatMap(g => g.piezas.map(p => [p.clave, p.input.valueAsNumber || 0])));
    try {
      await resultado(db.rpc('dan_cerrar_con_conteo', {p_caja: turno.id, p_conteo: conteo, p_esperado: esperado}));
    } catch (error) {
      aviso.textContent = error.message;
      try { await cargarResumen(); } catch { aviso.textContent += ' Vuelve a abrir el conteo.'; }
      ocupado = false; cancelar.disabled = false; calcular();
      return;
    }
    dialog.close();
    msg('Caja cerrada correctamente.','success');
    try { await recargar(); } catch { msg('Caja cerrada. Actualiza la vista para consultar el historial.','warning'); }
    if (opciones.alCerrar) await opciones.alCerrar(turno.id);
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
  try {
    await cargarResumen();
    if (soloLectura && opciones.mostrarPdf) void abrirPdf();
  } catch { aviso.textContent = 'No se pudo cargar el resumen. Cierra y vuelve a abrir el conteo.'; }
}


function montarAccionesPdf(acciones, turno, usd) {
  const ver = elemento('button', acciones, 'Ver PDF', 'btn btn-outline-primary');
  const descargar = elemento('button', acciones, 'Descargar PDF', 'btn btn-outline-primary');
  const imprimir = elemento('button', acciones, 'Imprimir', 'btn btn-primary');
  ver.type = descargar.type = imprimir.type = 'button';
  const archivo = 'Cierre-caja-' + turno.id + '.pdf';
  let generacion;
  function obtener() {
    if (!generacion) generacion = generarPdfCierre(turno,usd).catch(err=>{generacion=null;throw err;});
    return generacion;
  }
  async function ejecutar(accion) {
    try { await accion(await obtener()); }
    catch(err) { msg('No se pudo generar el PDF: '+err.message,'warning'); }
  }
  async function verPdf() {
    await ejecutar(pdf => {
      const url = URL.createObjectURL(pdf.output('blob'));
      const dialog = elemento('dialog', document.body, '', 'pdf-cierre-caja');
      dialog.setAttribute('aria-label','Reporte PDF de cierre de caja');
      const header = elemento('div',dialog,'','d-flex flex-wrap align-items-center gap-2 mb-2');
      elemento('h2',header,'Reporte de cierre de caja','h5 me-auto mb-0');
      const link = elemento('a',header,'Descargar PDF','btn btn-outline-primary btn-sm');
      link.href=url; link.download=archivo;
      const print = elemento('button',header,'Imprimir','btn btn-primary btn-sm');
      print.type='button'; print.onclick=()=>imprimirReporteCaja(turno,usd);
      const cerrar=elemento('button',header,'Cerrar','btn btn-outline-secondary btn-sm');
      cerrar.type='button'; cerrar.onclick=()=>dialog.close();
      const iframe=elemento('iframe',dialog);
      iframe.src=url; iframe.title='Vista previa del PDF de cierre';
      const abrir=elemento('a',dialog,'Abrir PDF en otra pestaña','small mt-1');
      abrir.href=url; abrir.target='_blank'; abrir.rel='noopener';
      dialog.onclose=()=>{dialog.remove(); URL.revokeObjectURL(url);};
      dialog.showModal();
    });
  }
  ver.onclick=verPdf;
  descargar.onclick=()=>ejecutar(pdf=>pdf.save(archivo));
  imprimir.onclick=()=>imprimirReporteCaja(turno,usd);
  return {ver:verPdf};
}

function contenidoReporteCaja(turno,usd) {
  const tieneConteo=Boolean(turno.denominaciones && Object.keys(turno.denominaciones).length);
  const monto=v=>v == null ? 'No registrado' : usd(v);
  const cobros=turno.cobros || {};
  const meta=[
    ['Empresa',turno.nombreEmpresa || 'No registrada'],
    ['Sucursal',turno.nombreSucursal || 'No registrada'],
    ['Responsable',turno.nombreResponsable || turno.responsable || 'No registrado'],
    ['Apertura',fechaVenta.format(new Date(turno.apertura))],
    ['Cierre',fechaVenta.format(new Date(turno.cierre))],
    ['Referencia',turno.id]
  ];
  if(turno.referenciaSucursal) meta.splice(2,0,['Origen de sucursal',turno.referenciaSucursal]);
  const tablaConteo=(prefijo,valores)=> {
    let subtotal=0;
    const filas=valores.map(valor=>{
      const n=tieneConteo ? Number(turno.denominaciones[prefijo+valor] ?? 0) : null;
      if(n!==null)subtotal+=n*valor;
      return [usd(valor),n===null?'—':String(n),n===null?'—':usd(n*valor)];
    });
    filas.push(['Subtotal','',tieneConteo?usd(subtotal):'—']);
    return filas;
  };
  const diferencia=turno.contado == null || turno.esperado == null ? null : Number(turno.contado)-Number(turno.esperado);
  return {meta,tieneConteo,monedas:tablaConteo('m',[100,50,25,10,5,1]),billetes:tablaConteo('b',[10000,5000,2000,1000,500,200,100]),
    efectivo:[['Fondo inicial',monto(turno.inicial)],['Efectivo esperado',monto(turno.esperado)],['Efectivo contado',monto(turno.contado)],['Diferencia',diferencia===null?'No registrada':diferencia===0?'Caja cuadrada':(diferencia>0?'Sobrante ':'Faltante ')+usd(Math.abs(diferencia))]],
    pagos:[...Object.entries(pagosVenta).map(([medio,nombre])=>[nombre,String(cobros[medio]?.cantidad || 0),usd(cobros[medio]?.total || 0)]),['Total',String(Object.values(cobros).reduce((s,f)=>s+Number(f.cantidad||0),0)),usd(Object.values(cobros).reduce((s,f)=>s+Number(f.total||0),0))]]
  };
}

async function generarPdfCierre(turno,usd) {
  await cargarBibliotecaStock('jspdf@3.0.4/dist/jspdf.umd.min.js','sha384-5D+9rOA7QhIVVlbglgjfeZ3vcuDz3a+TTrJbV3qiZqHpkTOTowdlTqQXF8E8pw/j');
  await cargarBibliotecaStock('jspdf-autotable@5.0.2/dist/jspdf.plugin.autotable.min.js','sha384-voAWf+DQNBx+Eya8tGEw2DHSo8aPM0bTyJhi+ZbLLfV6HzrvPV/UqIvc3+ULj7bS');
  const r=contenidoReporteCaja(turno,usd);
  const pdf=new window.jspdf.jsPDF({unit:'mm',format:'a4'});
  pdf.setProperties({title:'DanSolutions | Cierre de caja'});
  pdf.setTextColor(20,46,75); pdf.setFontSize(18); pdf.setFont('helvetica','bold'); pdf.text('DanSolutions',14,17);
  pdf.setFontSize(13); pdf.text('Comprobante de cierre de caja',14,25);
  const base={theme:'grid',styles:{fontSize:9,cellPadding:2,textColor:[23,45,70]},headStyles:{fillColor:[25,69,128]},margin:{left:14,right:14}};
  pdf.autoTable({...base,startY:30,body:r.meta,columnStyles:{0:{cellWidth:38,fontStyle:'bold'}}});
  let y=pdf.lastAutoTable.finalY+4;
  if(!r.tieneConteo){pdf.setFontSize(9);pdf.setFont('helvetica','normal');pdf.text('Desglose de denominaciones no registrado en este cierre.',14,y);y+=5;}
  const lado=88;
  pdf.autoTable({...base,startY:y,tableWidth:lado,margin:{left:14,right:108},head:[['Monedas','Cantidad','Importe']],body:r.monedas});
  const finMonedas=pdf.lastAutoTable.finalY;
  pdf.autoTable({...base,startY:y,tableWidth:lado,margin:{left:108,right:14},head:[['Billetes','Cantidad','Importe']],body:r.billetes});
  y=Math.max(finMonedas,pdf.lastAutoTable.finalY)+5;
  pdf.autoTable({...base,startY:y,head:[['Resumen de efectivo','Valor']],body:r.efectivo});
  pdf.autoTable({...base,startY:pdf.lastAutoTable.finalY+4,head:[['Método de pago','Ventas','Total']],body:r.pagos});
  return pdf;
}

function imprimirReporteCaja(turno,usd) {
  const ventana=window.open('','_blank');
  if(!ventana){msg('Permite las ventanas emergentes o abre el PDF y usa su opción de impresión.','warning');return;}
  ventana.opener=null;
  const d=ventana.document, r=contenidoReporteCaja(turno,usd);
  d.title='DanSolutions | Cierre de caja';
  const style=d.createElement('style');
  style.textContent='@page{size:A4;margin:12mm}body{font:11px Arial,sans-serif;color:#172d46;margin:16px}h1{font-size:20px;margin:0 0 5px}h2{font-size:15px;margin:0 0 10px}table{border-collapse:collapse;width:100%;margin-bottom:10px;break-inside:avoid}th,td{padding:4px 6px;border:1px solid #bccbda;text-align:left}th{background:#194580;color:#fff;print-color-adjust:exact;-webkit-print-color-adjust:exact}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}button{padding:8px 14px;margin:8px 0}@media print{button{display:none}body{margin:0}}';
  d.head.append(style);
  function el(tag,parent,txt){const e=d.createElement(tag);if(txt!==undefined)e.textContent=txt;parent.append(e);return e;}
  el('h1',d.body,'DanSolutions');el('h2',d.body,'Comprobante de cierre de caja');
  const btn=el('button',d.body,'Imprimir');btn.onclick=()=>ventana.print();
  function tabla(parent,headers,filas){const t=el('table',parent);if(headers){const tr=el('tr',el('thead',t));headers.forEach(h=>el('th',tr,h));}const tb=el('tbody',t);filas.forEach(f=>{const tr=el('tr',tb);f.forEach(v=>el('td',tr,String(v)));});}
  tabla(d.body,null,r.meta);
  if(!r.tieneConteo)el('p',d.body,'Desglose de denominaciones no registrado en este cierre.');
  const grid=el('div',d.body);grid.className='grid';
  tabla(grid,['Monedas','Cantidad','Importe'],r.monedas);tabla(grid,['Billetes','Cantidad','Importe'],r.billetes);
  tabla(d.body,['Resumen de efectivo','Valor'],r.efectivo);tabla(d.body,['Método de pago','Ventas','Total'],r.pagos);
  ventana.focus();ventana.setTimeout(()=>ventana.print(),150);
}
