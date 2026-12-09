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
    if (!puedeSupervisar) return;
    try {
      const t = await datosCierre(id);
      await abrirConteoCaja(document.body,t,usd,null,{soloLectura:true,mostrarPdf});
    } catch(error) { msg('No se pudo cargar el comprobante: '+error.message,'warning'); }
  }
  const miCaja = caja;
  const vistasMov = Object.fromEntries(['gastosCaja','devolucionesCaja','movimientosCaja'].map(v=>{const s=elemento('section',parent);s.dataset.vista=v;return [v,s];}));
  const cargarMovimientos = vista => montarMovimientosCaja(vistasMov[vista],vista,empresa,usuario,vigente,sucursales,usd);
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
      let consultaCaja = db.from('cajas').select('id,apertura,cierre,inicial,contado,esperado')
        .eq('empresa_id', empresa).eq('responsable', usuario);
      if (!puedeSupervisar) consultaCaja = consultaCaja.is('cierre',null);
      const turnos = await resultado(consultaCaja.order('apertura', { ascending: false }).limit(10));
      if (actual !== version) return;
      caja.replaceChildren();
      const abierta = turnos.find(t => !t.cierre);
      elemento('h2', caja, abierta ? 'Cerrar mi caja' : 'Abrir mi caja', 'h5');
      if (abierta) elemento('p', caja, 'Apertura ' + fechaVenta.format(new Date(abierta.apertura)) + ' · Fondo inicial ' + usd(abierta.inicial));
      if (abierta) {
        const iniciar = elemento('button', caja, 'Contar monedas y billetes', 'btn btn-primary mb-3');
        iniciar.onclick = () => abrirConteoCaja(caja, abierta, usd, cargarCaja, {alCerrar: comprobante => abrirConteoCaja(document.body,{...comprobante,nombreEmpresa,nombreResponsable:correoUsuario || usuario},usd,null,{soloLectura:true,mostrarPdf:true})});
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
      if (!puedeSupervisar) return;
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
  return { cargarCaja, cargarMiCaja, cargarSupervision, cargarReporte, cargarMovimientos };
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
        const item = elemento('article', lista, '', 'panel py-2');
        const encabezado = elemento('div', item, '', 'fw-semibold mb-2');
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
        t.movimientos=await consultarMovimientosCaja(t.id);if(actual!==version)return;
        const eg=resumenMovimientosCaja(t.movimientos);
        const esperado = t.cierre ? Number(t.esperado) : Number(t.inicial) + Number(cobros.efectivo?.total || 0)-eg.efectivo;
        const datos = elemento('dl', item, '', 'cupos mb-2');
        function importe(etiqueta, valor) {
          const bloque = elemento('div', datos, '', 'cupo');
          elemento('dt', bloque, etiqueta);
          elemento('dd', bloque, valor, 'mb-0');
        }
        importe('Fondo inicial',usd(t.inicial));
        for (const medio of ['efectivo', 'transferencia']) {
          const cobro = cobros[medio];
          const cantidad = Number(cobro?.cantidad || 0);
          importe(pagosVenta[medio] + ' · ' + cantidad + (cantidad === 1 ? ' venta' : ' ventas'), usd(cobro?.total || 0));
        }
        importe('Ventas de todos los medios',usd(total));
        importe('Gastos',usd(eg.gastos));importe('Reembolsos',usd(eg.reembolsos));importe('Efectivo esperado en caja',usd(esperado));
        if (!t.cierre) {
          const revisar = elemento('button', item, 'Ver panel de cierre', 'btn btn-outline-primary btn-sm mb-2');
          revisar.type = 'button';
          revisar.onclick = () => abrirConteoCaja(document.body, {...t, nombreSucursal:nombre}, usd, null, {vistaPrevia:true});
          const detalle=elemento('details',item);
          elemento('summary',detalle,'Cobros por método de pago','small');
          for (const [medio,nombreMedio] of Object.entries(pagosVenta)) elemento('p',detalle,nombreMedio+' · '+(cobros[medio]?.cantidad || 0)+' ventas · '+usd(cobros[medio]?.total || 0),'small mb-1');
        } else {
          importe('Diferencia',t.contado == null || t.esperado == null ? '—' : Number(t.contado)===esperado?'Cuadrada':(Number(t.contado)>esperado?'Sobrante ':'Faltante ')+usd(Math.abs(Number(t.contado)-esperado)));
          const ver = elemento('button', item, 'Ver conteo de monedas y billetes', 'btn btn-outline-primary btn-sm mt-2');
          ver.type = 'button';
          ver.onclick = () => abrirConteoCaja(document.body, {...t, nombreEmpresa, nombreSucursal:nombre,
            nombreResponsable:persona?.nombre || persona?.correo || (t.responsable === usuario ? 'Mi cuenta' : t.responsable),
            referenciaSucursal:t.origen_sucursal}, usd, null, {soloLectura:true});
        }
      }
      aviso.textContent = filas.length ? filas.length + ' turno(s) en esta página. Los cierres completos están en Ver conteo.' : 'No hay cajas que coincidan con los filtros.';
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
  if (soloLectura && !Array.isArray(turno.ventas)) {
    try {
      const ventas = await consultarPaginasVentas(() => db.from('ventas')
        .select('id,fecha,pago,items,total_centavos').eq('caja_id',turno.id));
      const cantidad = Object.values(turno.cobros || {}).reduce((s,f) => s + Number(f.cantidad),0);
      if (ventas.length === cantidad) turno.ventas = ventas;
    } catch { /* El comprobante conserva el resumen si falla la consulta del detalle. */ }
  }
  const vistaPrevia = opciones.vistaPrevia === true;
  if(!Array.isArray(turno.movimientos)){try{turno.movimientos=await consultarMovimientosCaja(turno.id);}catch(error){msg('No se pudieron cargar los egresos: '+error.message,'danger');return;}}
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
  if (vistaPrevia) elemento('p', form, turno.nombreSucursal + ' · Caja abierta. El conteo es provisional.', 'small muted mb-1');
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
  const egresos= linea(efectivo,'Egresos en efectivo');
  const sistema = linea(efectivo, 'Efectivo esperado en caja');
  const fisico = linea(efectivo, 'Efectivo contado');
  const diferencia = linea(efectivo, 'Diferencia');
  const pagos = elemento('section', resumen);
  const aviso = elemento('p', form, '', 'mt-2');
  aviso.setAttribute('role', 'status');
  const acciones = elemento('div', form, '', 'd-flex gap-2 justify-content-end conteo-acciones');
  const cancelar = elemento('button', acciones, vistaPrevia ? 'Salir del panel' : soloLectura ? 'Cerrar' : 'Cancelar', 'btn btn-outline-secondary');
  cancelar.type = 'button';
  cancelar.onclick = () => dialog.close();
  const guardar = elemento('button', acciones, 'Confirmar cierre', 'btn btn-primary');
  guardar.hidden = soloLectura || vistaPrevia;
  let abrirPdf;
  if(soloLectura||vistaPrevia){const d=elemento('details',form);elemento('summary',d,'Detalle de gastos y devoluciones');pintarMovimientosCaja(elemento('div',d),turno.movimientos,usd);}
  if (soloLectura) {
    const detalle = elemento('details', form);
    elemento('summary', detalle, 'Detalle de ventas del turno');
    const lista = elemento('div', detalle);
    lista.style.maxHeight = '160px';
    lista.style.overflowY = 'auto';
    for (const fila of detalleVentasCierre(turno,usd)) {
      const linea = elemento('p', lista, fila.filter(Boolean).join(' · '), 'small border-bottom mb-1');
      linea.style.whiteSpace = 'pre-line';
    }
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
    guardar.disabled = vistaPrevia || soloLectura || ocupado || esperado === undefined || !form.checkValidity();
  }
  async function cargarResumen() {
    esperado = undefined;
    sistema.textContent = '…';
    calcular();
    const filas = soloLectura || vistaPrevia ? Object.entries(turno.cobros || {}).map(([medio,f])=>({medio,...f})) : await resultado(db.rpc('dan_cobros_turno', {p_caja: turno.id}));
    pagos.replaceChildren();
    elemento('h3', pagos, 'Ventas por medio de pago', 'h6');
    esperado = Number(turno.inicial);
    let total = 0;
    for (const [medio, nombre] of Object.entries(pagosVenta)) {
      const fila = filas.find(f => f.medio === medio);
      const importe = Number(fila?.total || 0);
      linea(pagos, nombre + ' · ' + (fila?.cantidad || 0) + (Number(fila?.cantidad) === 1 ? ' venta' : ' ventas')).textContent = usd(importe);
      total += importe;
      if (medio === 'efectivo') esperado += importe;
    }
    if(!soloLectura&&!vistaPrevia)turno.movimientos=await consultarMovimientosCaja(turno.id);
    const eg=resumenMovimientosCaja(turno.movimientos);esperado-=eg.efectivo;egresos.textContent='−'+usd(eg.efectivo);
    linea(pagos, 'Ventas de todos los medios').textContent = usd(total);
    linea(pagos,'Gastos').textContent='−'+usd(eg.gastos);linea(pagos,'Reembolsos').textContent='−'+usd(eg.reembolsos);
    linea(pagos,'Transferencias netas').textContent=usd(Number(filas.find(f=>f.medio==='transferencia')?.total||0)-eg.transferencia);
    linea(pagos,'Total neto con fondo').textContent=usd(Number(turno.inicial)+total-eg.gastos-eg.reembolsos);
    if (soloLectura) esperado = turno.esperado == null ? undefined : Number(turno.esperado);
    sistema.textContent = esperado === undefined ? '—' : usd(esperado);
    calcular();
  }
  form.oninput = calcular;
  form.onsubmit = async event => {
    event.preventDefault();
    if (vistaPrevia || soloLectura || guardar.disabled || !window.confirm('¿Confirmar el cierre con ' + usd(contado) + ' en efectivo?')) return;
    ocupado = true;
    cancelar.disabled = true;
    calcular();
    const conteo = Object.fromEntries(grupos.flatMap(g => g.piezas.map(p => [p.clave, p.input.valueAsNumber || 0])));
    let comprobante;
    try {
      comprobante = await resultado(db.rpc('dan_cerrar_caja_comprobante', {p_caja: turno.id, p_conteo: conteo, p_esperado: esperado}));
    } catch (error) {
      aviso.textContent = error.message;
      try { await cargarResumen(); } catch { aviso.textContent += ' Vuelve a abrir el conteo.'; }
      ocupado = false; cancelar.disabled = false; calcular();
      return;
    }
    dialog.close();
    msg('Caja cerrada correctamente.','success');
    try { await recargar(); } catch { msg('Caja cerrada. Actualiza la vista de caja.','warning'); }
    if (opciones.alCerrar) {
      try { await opciones.alCerrar(comprobante); }
      catch { msg('Caja cerrada. Solicita el comprobante al administrador si no aparece.','warning'); }
    }
  };
  // Reservar el tamaño visual exacto del formulario escalado, no su tamaño original.
  const ajustarVista = () => {
    if (!dialog.open) return;
    const viewport = window.visualViewport;
    const ancho = Math.min(window.innerWidth, viewport?.width || window.innerWidth);
    const alto = Math.min(window.innerHeight, viewport?.height || window.innerHeight);
    // En teléfonos, preservar el tamaño táctil y permitir desplazamiento vertical.
    const tactil = window.matchMedia('(max-width: 767.98px), (pointer: coarse) and (max-height: 650px)').matches;
    dialog.classList.toggle('conteo-tactil',tactil);
    if (tactil) {
      form.style.removeProperty('width');
      form.style.removeProperty('transform');
      form.style.removeProperty('--conteo-aire');
      marco.style.removeProperty('width');
      marco.style.removeProperty('height');
      return;
    }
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
  if (window.matchMedia('(max-width: 767.98px), (pointer: coarse)').matches) {
    dialog.tabIndex=-1;
    dialog.focus({preventScroll:true});
  }
  observador.observe(form);
  window.addEventListener('resize', ajustarVista);
  window.visualViewport?.addEventListener('resize', ajustarVista);
  ajustarVista();
  try {
    await cargarResumen();
    if (soloLectura && opciones.mostrarPdf) void abrirPdf();
  } catch { aviso.textContent = 'No se pudo cargar el resumen. Cierra y vuelve a abrir el conteo.'; }
}

const tiposMovCaja={gasto:'Gasto',reembolso:'Devolución de dinero',garantia:'Garantía pendiente',cambio:'Cambio pendiente'};
async function consultarMovimientosCaja(id){return consultarPaginasVentas(()=>db.from('dan_movimientos_caja').select('*').eq('caja_id',id));}
function resumenMovimientosCaja(movimientos=[]){return movimientos.reduce((r,m)=>{const n=Number(m.monto_centavos||0);if(m.tipo==='gasto')r.gastos+=n;if(m.tipo==='reembolso')r.reembolsos+=n;if(m.medio==='efectivo')r.efectivo+=n;if(m.medio==='transferencia')r.transferencia+=n;return r;},{gastos:0,reembolsos:0,efectivo:0,transferencia:0});}
function pintarMovimientosCaja(parent,movs,usd){parent.replaceChildren();if(!movs.length)elemento('p',parent,'Sin movimientos registrados.','small muted');for(const m of movs){const a=elemento('article',parent,'','border-bottom py-2');elemento('strong',a,(tiposMovCaja[m.tipo]||m.tipo)+' · '+usd(m.monto_centavos));elemento('p',a,[m.concepto,m.categoria,m.producto?.descripcion,m.cantidad?'Cantidad: '+m.cantidad:'',m.condicion,pagosVenta[m.medio]||'Sin pago',m.comprobante?'Referencia: '+m.comprobante:'',m.venta_id?'Venta: '+m.venta_id:'',...(m.producto?.imeis||[]).map(i=>[i.imei1,i.imei2].filter(Boolean).join(' / '))].filter(Boolean).join(' · '),'small text-break mb-1');elemento('p',a,fechaVenta.format(new Date(m.fecha)),'small muted');}}
async function montarMovimientosCaja(parent,vista,empresa,usuario,vigente,sucursales,usd){
 const token=String(Number(parent.dataset.movRequest||0)+1);parent.dataset.movRequest=token;parent.textContent='Consultando caja…';
 try{
 const turno=await resultado(db.from('cajas').select('id,sucursal_apertura_id').eq('empresa_id',empresa).eq('responsable',usuario).is('cierre',null).maybeSingle());
 if(parent.dataset.movRequest!==token||!parent.isConnected)return;
 parent.replaceChildren();elemento('h2',parent,{gastosCaja:'Registrar gasto',devolucionesCaja:'Cambios y devoluciones',movimientosCaja:'Movimientos de caja'}[vista],'h5');
 if(!turno){elemento('p',parent,'Abre tu caja para registrar o consultar sus movimientos.');return;}
 const refresh=()=>montarMovimientosCaja(parent,vista,empresa,usuario,vigente,sucursales,usd);
 if(vista==='movimientosCaja'){const movs=await consultarMovimientosCaja(turno.id);if(parent.dataset.movRequest!==token)return;const eg=resumenMovimientosCaja(movs);elemento('p',parent,'Gastos: '+usd(eg.gastos)+' · Reembolsos: '+usd(eg.reembolsos)+' · Egresos en efectivo: '+usd(eg.efectivo),'fw-semibold');pintarMovimientosCaja(elemento('div',parent,'','panel'),movs,usd);const b=elemento('button',parent,'Actualizar','btn btn-outline-primary');b.onclick=refresh;return;}
 if(!vigente){elemento('p',parent,'Licencia no vigente: solo consulta.');return;}
 const form=elemento('form',parent,'','panel');
 const control=(label,tag='input')=>{const l=elemento('label',form,label,'form-label d-block mb-3');return elemento(tag,l,'',tag==='select'?'form-select mt-1':'form-control mt-1');};
 const opt=(s,v,l)=>{const o=elemento('option',s,l);o.value=v;};
 const branch=control('Sucursal','select');branch.required=true;opt(branch,'','Selecciona una sucursal');for(const s of sucursales.filter(s=>s.estado==='activa'&&(!turno.sucursal_apertura_id||s.id===turno.sucursal_apertura_id)))opt(branch,s.id,s.nombre);if(branch.options.length===2)branch.selectedIndex=1;if(turno.sucursal_apertura_id)branch.disabled=true;
 let tipo,medio,monto,categoria,concepto,comprobante,venta,detalle,cantidad,condicion,imeiBox,valor,ventas=[],items=[],imeiInput=null;
 const status=elemento('p',form,'','small text-danger');status.setAttribute('role','status');
 const esGasto=vista==='gastosCaja';
 if(esGasto){concepto=control('Concepto del gasto');categoria=control('Categoría','select');for(const x of ['Limpieza','Transporte','Alimentación','Servicios básicos','Mantenimiento','Materiales','Otros'])opt(categoria,x,x);monto=control('Valor (USD)');Object.assign(monto,{type:'number',min:'0.01',step:'0.01',max:'999999999.99',required:true,inputMode:'decimal'});medio=control('Forma de pago','select');opt(medio,'efectivo','Efectivo');opt(medio,'transferencia','Transferencia');}
 else{
 const search=control('Buscar venta por cliente, producto, IMEI o ID');search.type='search';
 const buscar=elemento('button',form,'Buscar ventas','btn btn-outline-primary mb-3');buscar.type='button';
 venta=control('Venta original','select');venta.required=true;opt(venta,'','Busca una venta');
 detalle=control('Producto de la venta','select');detalle.required=true;opt(detalle,'','Selecciona producto');
 cantidad=control('Cantidad');Object.assign(cantidad,{type:'number',min:'1',step:'1',required:true,value:'1'});
 imeiBox=elemento('div',form,'','mb-3');
 tipo=control('Solución','select');opt(tipo,'reembolso','Devolución de dinero');opt(tipo,'garantia','Recepción en garantía (pendiente)');opt(tipo,'cambio','Solicitud de cambio (pendiente)');
 condicion=control('Estado del producto','select');for(const [v,l] of [['defectuoso','Defectuoso'],['revision','Pendiente de revisión'],['buen_estado','Buen estado']])opt(condicion,v,l);
 concepto=control('Motivo de la devolución');concepto.placeholder='Ej. defecto de fábrica';valor=elemento('p',form,'','fw-semibold');
 elemento('p',form,'Los productos recibidos no vuelven al stock vendible. Los cambios y garantías quedan pendientes de gestión.','small muted');
 function actualizar(){const v=venta.value===''?null:ventas[Number(venta.value)],i=detalle.value===''?null:items[Number(detalle.value)];valor.textContent=tipo.value==='reembolso'&&v&&i?'Reembolso por '+pagosVenta[v.pago]+': '+usd(Number(cantidad.value)*Number(i.precio_centavos)):'Sin salida de dinero';if(comprobante)comprobante.required=tipo.value==='reembolso'&&v?.pago==='transferencia';}
 function producto(){const i=detalle.value===''?null:items[Number(detalle.value)];imeiBox.replaceChildren();imeiInput=null;cantidad.value='1';cantidad.max=String(i?.cantidad||1);if(i?.imeis?.length){const l=elemento('label',imeiBox,'IMEI 1 físico de cada equipo (uno por línea)','form-label d-block');imeiInput=elemento('textarea',l,'','form-control');imeiInput.required=true;imeiInput.rows=2;}actualizar();}
 venta.onchange=()=>{items=venta.value===''?[]:ventas[Number(venta.value)]?.items||[];detalle.replaceChildren();opt(detalle,'','Selecciona producto');items.forEach((i,j)=>opt(detalle,String(j),(i.descripcion||i.observacion||'Producto')+' · '+i.cantidad+' × '+usd(i.precio_centavos)));producto();};
 detalle.onchange=producto;cantidad.oninput=tipo.onchange=actualizar;
 buscar.onclick=async()=>{if(!branch.value){status.textContent='Selecciona una sucursal.';return;}buscar.disabled=true;status.textContent='Buscando…';try{ventas=await resultado(db.rpc('dan_buscar_ventas_devolucion',{p_caja:turno.id,p_sucursal:branch.value,p_busqueda:search.value.trim()}));venta.replaceChildren();opt(venta,'','Selecciona venta');ventas.forEach((v,j)=>opt(venta,String(j),fechaVenta.format(new Date(v.fecha))+' · '+(v.cliente||'Sin nombre')+' · '+usd(v.total_centavos)+' · '+v.id.slice(0,8)));venta.onchange();status.textContent=ventas.length?'':'No hay ventas coincidentes.';}catch(e){status.textContent=e.message;}finally{buscar.disabled=false;}};
 branch.onchange=()=>{ventas=[];venta.replaceChildren();opt(venta,'','Busca una venta');venta.onchange();};search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();buscar.click();}};
 }
 concepto.required=true;concepto.maxLength=500;
 comprobante=control('Comprobante o referencia (obligatorio para transferencias)');comprobante.maxLength=500;if(medio){medio.onchange=()=>comprobante.required=medio.value==='transferencia';medio.onchange();}
 const submit=elemento('button',form,'Registrar movimiento','btn btn-primary');submit.type='submit';const id=crypto.randomUUID();
 form.onsubmit=async e=>{e.preventDefault();status.textContent='';if(!branch.value){status.textContent='Selecciona sucursal.';return;}const v=esGasto?null:ventas[Number(venta.value)],i=esGasto?null:items[Number(detalle.value)];if(!esGasto&&(!v||!i||venta.value===''||detalle.value==='')){status.textContent='Selecciona venta y producto.';return;}let imeis=[];if(imeiInput){const codigos=imeiInput.value.split(/[\s,;]+/).filter(Boolean);imeis=codigos.map(c=>i.imeis.find(p=>String(p.imei1)===c));if(imeis.some(x=>!x)||imeis.length!==Number(cantidad.value)||new Set(codigos).size!==codigos.length){status.textContent='Los IMEI no coinciden con la venta o cantidad.';return;}}
 if(!window.confirm('¿Confirmas que este movimiento corresponde a una operación real?'))return;submit.disabled=true;status.textContent='Guardando…';
 try{await resultado(db.rpc('dan_registrar_movimiento_caja',{p_id:id,p_caja:turno.id,p_sucursal:branch.value,p_tipo:esGasto?'gasto':tipo.value,p_medio:esGasto?medio.value:null,p_monto:esGasto?Math.round(monto.valueAsNumber*100):null,p_concepto:concepto.value.trim(),p_categoria:esGasto?categoria.value:null,p_comprobante:comprobante.value.trim(),p_venta:v?.id||null,p_linea:esGasto?null:Number(detalle.value),p_cantidad:esGasto?null:Number(cantidad.value),p_imeis:imeis,p_condicion:esGasto?null:condicion.value}));msg('Movimiento registrado correctamente.','success');await refresh();}catch(error){status.textContent=error.message;submit.disabled=false;}
 };
 }catch(error){if(parent.dataset.movRequest===token)parent.textContent=error.message;}
}
