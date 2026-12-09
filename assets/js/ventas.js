const SERVICIO_SIN_MARCA = Object.freeze({
  id: '00000000-0000-4000-8000-000000000001',
  codigo: '001',
  nombre: 'Servicios sin marca',
  categoria: 'Servicios sin marca',
  precio_centavos: null,
  existencias: Infinity
});

const pagosVenta = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', otro: 'Otro' };
const monedaVenta = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
const fechaVenta = new Intl.DateTimeFormat('es-EC', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil'
});

function mostrarReferenciaTransferencia(parent, venta) {
  if (venta.pago === 'transferencia' && venta.transferencia_origen) {
    elemento('p', parent, venta.transferencia_origen + ' · Comprobante ' + venta.transferencia_comprobante, 'small mb-1');
  }
}

function precioEnCentavos(value) {
  const match = value.trim().match(/^(\d{1,7})(?:[.,](\d{1,2}))?$/);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return cents > 0 && cents <= 999999999 ? cents : null;
}

function calcularCambioEfectivo(total, texto) {
  const recibido = precioEnCentavos(texto);
  if (recibido === null || !Number.isSafeInteger(total) || total <= 0) return null;
  return {recibido, cambio: Math.max(0, recibido-total), faltante: Math.max(0,total-recibido)};
}

async function consultarVentasDeHoy(crearConsulta) {
  const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Guayaquil' }).format(new Date());
  const desde = new Date(dia + 'T00:00:00-05:00');
  const hasta = new Date(desde.getTime() + 86400000);
  return consultarPaginasVentas(() => crearConsulta().gte('fecha', desde.toISOString()).lt('fecha', hasta.toISOString()));
}

async function consultarPaginasVentas(crearConsulta) {
  const ventas = [];
  let ultima;
  do {
    let consulta = crearConsulta()
      .order('fecha', {ascending:false}).order('id', {ascending:false}).limit(100);
    if (ultima) consulta = consulta.or('fecha.lt.' + ultima.fecha + ',and(fecha.eq.' + ultima.fecha + ',id.lt.' + ultima.id + ')');
    const {data, error} = await consulta;
    if (error) throw error;
    ventas.push(...data);
    ultima = data.length === 100 ? data[data.length - 1] : null;
  } while (ultima);
  return ventas;
}

function montarVentas(parent, empresaId, userId, sucursales, puedeRegistrar, sucursalAsignada, directorio = []) {
  const section = elemento('section', parent, '', 'border-top border-secondary pt-3 mb-4');
  section.dataset.vista = 'ventas';
  const nombres = new Map(sucursales.map(row => [row.id, row.nombre]));
  const vendedor = sucursalAsignada !== undefined;
  const asignacionActiva = sucursales.some(s => s.id === sucursalAsignada && s.estado === 'activa');
  if (vendedor && !asignacionActiva) {
    puedeRegistrar = false;
    elemento('p', section, 'Pide al administrador que te asigne una sucursal activa para registrar ventas.', 'muted');
  }
  const opciones = vendedor ? elemento('div', section, '', 'd-flex gap-2 mb-3') : null;
  const nueva = elemento('div', section);
  const actualizarCatalogo = puedeRegistrar ? agregarFormulario() : null;
  if (vendedor) {
    const panel = elemento('section', section);
    panel.hidden = true;
    const botonNueva = elemento('button', opciones, 'Nueva venta');
    const botonHoy = elemento('button', opciones, 'Mis ventas de hoy');
    const estado = elemento('p', panel, '', 'small mb-2');
    estado.setAttribute('role', 'status');
    const lista = elemento('div', panel);
    let version = 0;
    function cambiar(verHoy) {
      version++;
      nueva.hidden = verHoy;
      panel.hidden = !verHoy;
      section.dataset.titulo = verHoy ? 'Mis ventas de hoy' : 'Nueva venta';
      if (section.getClientRects().length) document.getElementById('tituloPanel').textContent = section.dataset.titulo;
      for (const [boton, activo] of [[botonHoy, verHoy], [botonNueva, !verHoy]]) {
        boton.type = 'button';
        boton.className = activo ? 'btn btn-primary' : 'btn btn-outline-primary';
        boton.setAttribute('aria-pressed', String(activo));
      }
      if (verHoy) void consultarHoy(version);
    }
    async function consultarHoy(actual) {
      lista.replaceChildren();
      if (!sucursalAsignada) { estado.textContent = 'Sin sucursal asignada.'; return; }
      estado.textContent = 'Consultando ventas de hoy…';
      try {
        const ventas = await consultarVentasDeHoy(() => db.from('ventas').select('id,fecha,items,pago,total_centavos,transferencia_origen,transferencia_comprobante')
          .eq('empresa_id', empresaId).eq('creado_por', userId).eq('sucursal_id', sucursalAsignada));
        if (actual !== version) return;
        if (!ventas.length) { estado.textContent = 'Hoy todavía no tienes ventas en esta sucursal.'; return; }
        const importes = {};
        let total = 0;
        for (const venta of ventas) {
          const monto = Number(venta.total_centavos);
          total += monto;
          importes[venta.pago] = (importes[venta.pago] || 0) + monto;
          const detalle = elemento('details', lista, '', 'border-top py-2');
          const primero = venta.items[0];
          const titulo = primero?.observacion || primero?.descripcion || 'Venta';
          const extra = venta.items.length > 1 ? ' (+' + (venta.items.length - 1) + ')' : '';
          elemento('summary', detalle, fechaVenta.format(new Date(venta.fecha)) + ' · ' + titulo + extra + ' · ' + pagosVenta[venta.pago] + ' · ' + monedaVenta.format(monto / 100));
          mostrarReferenciaTransferencia(detalle, venta);
          for (const item of venta.items) elemento('p', detalle, (item.observacion || item.descripcion) + ' · ' + item.cantidad + ' × ' + monedaVenta.format(item.precio_centavos / 100), 'small mb-1');
        }
        const medios = Object.entries(pagosVenta).filter(([clave]) => clave === 'efectivo' || clave === 'transferencia' || importes[clave]);
        estado.textContent = ventas.length + (ventas.length === 1 ? ' venta' : ' ventas') + ' · Total vendido ' + monedaVenta.format(total / 100) + ' · ' + medios.map(([clave, nombre]) => nombre + ' ' + monedaVenta.format((importes[clave] || 0) / 100)).join(' · ');
      } catch {
        if (actual === version) estado.textContent = 'No se pudieron cargar las ventas. Pulsa Mis ventas de hoy para reintentar.';
      }
    }
    botonHoy.onclick = () => cambiar(true);
    botonNueva.onclick = () => cambiar(false);
    cambiar(!puedeRegistrar);
  }
  if (!puedeRegistrar) elemento('p', section, 'Consulta el historial de ventas en el menú Ventas.', 'muted');

  const historial = elemento('section', parent);
  historial.dataset.vista = 'historialVentas';
  const header = elemento('div', historial, '', 'd-flex flex-wrap align-items-center justify-content-between gap-2 mt-4 mb-2');
  elemento('h2', header, vendedor ? 'Ventas de mi caja abierta' : 'Ventas de hoy · cajas abiertas', 'h5 mb-0');
  const refresh = elemento('button', header, 'Actualizar', 'btn btn-outline-light btn-sm');
  refresh.type = 'button';
  let filtroSucursal;
  const personas = new Map(directorio.map(persona => [persona.usuario_id, persona]));
  if (!vendedor) {
    const filtros = elemento('div', historial, '', 'd-flex flex-wrap gap-2 align-items-end mb-3');
    const etiqueta = elemento('label', filtros, 'Sucursal', 'form-label mb-0');
    filtroSucursal = elemento('select', etiqueta, '', 'form-select mt-1');
    const opcion = (valor, texto) => { const o = elemento('option', filtroSucursal, texto); o.value = valor; };
    opcion('', 'Todas mis sucursales');
    for (const s of sucursales) opcion(s.id, s.nombre);
    filtroSucursal.onchange = () => cargar(true);
    elemento('p', filtros, 'Solo ventas de hoy (hora de Ecuador) de cajas que continúan abiertas.', 'small muted mb-1');
  }
  const feedback = elemento('p', historial, '', 'muted small');
  feedback.setAttribute('role', 'status');
  const history = elemento('ul', historial, '', 'list-unstyled');
  let pending = false;
  let reloadAfterSave = false;
  refresh.onclick = () => cargar();

  async function cargar(afterSave = false) {
    if (pending) {
      reloadAfterSave ||= afterSave;
      return;
    }
    pending = true;
    refresh.disabled = true;
    feedback.textContent = 'Consultando ventas…';
    try {
      history.replaceChildren();
      const columnas = 'id,cliente,pago,items,total_centavos,fecha,sucursal_id,transferencia_origen,transferencia_comprobante';
      let data;
      if (vendedor) {
        const {data: caja, error} = await db.from('cajas').select('id').eq('empresa_id', empresaId)
          .eq('responsable', userId).is('cierre', null).maybeSingle();
        if (error) throw error;
        if (!caja) { feedback.textContent = 'No tienes una caja abierta en esta empresa.'; return; }
        data = await consultarPaginasVentas(() => db.from('ventas').select(columnas).eq('empresa_id', empresaId).eq('caja_id', caja.id));
      } else {
        const seleccion = filtroSucursal.value;
        const permitidas = sucursales.map(s=>s.id).filter(id=>!seleccion || id===seleccion);
        if (!permitidas.length) { feedback.textContent = 'No tienes sucursales autorizadas para consultar ventas.'; return; }
        data = await consultarVentasDeHoy(() => db.from('ventas')
          .select(columnas + ',creado_por,caja_id,caja:cajas!ventas_caja_id_fkey!inner(id,cierre,empresa_id)')
          .eq('empresa_id', empresaId).eq('caja.empresa_id', empresaId)
          .in('sucursal_id', permitidas).is('caja.cierre', null));
        if (seleccion !== filtroSucursal.value) { reloadAfterSave = true; return; }
      }
      history.replaceChildren();
      for (const row of data) {
        const li = elemento('li', history, '', 'border-top border-secondary py-2');
        const info = elemento('details', li);
        const label = row.cliente || 'Consumidor final';
        const sucursalNombre = nombres.get(row.sucursal_id) || 'Sucursal no disponible';
        elemento('summary', info, (vendedor ? '' : sucursalNombre + ' · ') + label + ' · ' + monedaVenta.format(row.total_centavos / 100));
        const branch = row.sucursal_id ? ' · ' + (nombres.get(row.sucursal_id) || 'Sucursal asignada') : '';
        elemento('p', info, fechaVenta.format(new Date(row.fecha)) + ' · ' + pagosVenta[row.pago] + branch, 'muted small');
        if (!vendedor) {
          const persona = personas.get(row.creado_por);
          elemento('p', info, 'Vendedor: ' + (row.creado_por === userId ? 'Mi cuenta' : persona?.nombre || persona?.correo || row.creado_por || 'No disponible') + ' · Caja abierta: ' + row.caja_id, 'small text-break mb-1');
        }
        mostrarReferenciaTransferencia(info, row);
        const items = elemento('ul', info);
        for (const item of row.items) {
          const detalle = elemento('li', items, item.descripcion + (item.observacion ? ' — ' + item.observacion : '') + ' · ' + item.cantidad + ' × ' + monedaVenta.format(item.precio_centavos / 100));
          for (const par of item.imeis || []) elemento('div', detalle, 'IMEI 1: ' + par.imei1 + ' · IMEI 2: ' + par.imei2, 'small text-break');
        }
      }
      if (vendedor) {
        feedback.textContent = data.length ? data.length + (data.length === 1 ? ' venta en esta caja.' : ' ventas en esta caja.') : 'Esta caja todavía no tiene ventas.';
      } else {
        if (!data.length) { feedback.textContent = 'No hay ventas de hoy en las cajas abiertas de las sucursales seleccionadas.'; return; }
        const importes = {};
        for (const row of data) importes[row.pago] = (importes[row.pago] || 0) + Number(row.total_centavos);
        const total = data.reduce((s,row)=>s+Number(row.total_centavos),0);
        feedback.textContent = data.length + ' venta(s) · ' + new Set(data.map(row=>row.caja_id)).size + ' caja(s) con ventas · Total vendido ' + monedaVenta.format(total/100) + ' · ' +
          Object.entries(pagosVenta).filter(([k])=>k==='efectivo'||k==='transferencia'||importes[k]).map(([k,l])=>l+' '+monedaVenta.format((importes[k]||0)/100)).join(' · ');
      }
    } catch {
      feedback.textContent = 'No se pudo cargar el historial. Pulsa Actualizar para reintentar.';
    } finally {
      pending = false;
      refresh.disabled = false;
      if (reloadAfterSave) {
        reloadAfterSave = false;
        void cargar();
      }
    }
  }

  function agregarFormulario() {
    const form = elemento('form', nueva, '', 'venta-hoja');
    form.dataset.bsTheme = 'light';
    const encabezado = elemento('header', form, '', 'venta-encabezado');
    const tituloVenta=elemento('h2', encabezado, 'Comprobante de venta');
    tituloVenta.tabIndex=-1;
    const fecha = elemento('time', encabezado, new Intl.DateTimeFormat('es-EC', {
      dateStyle: 'medium', timeZone: 'America/Guayaquil'
    }).format(new Date()));
    fecha.setAttribute('aria-label', 'Fecha de venta');
    const basics = elemento('div', form, '', 'venta-datos');
    const customer = control(basics, 'Cliente', 'input');
    customer.placeholder = 'Consumidor final';
    customer.maxLength = 160;
    const payment = control(basics, 'Método de pago', 'select');
    for (const [value, label] of Object.entries(pagosVenta)) payment.add(new Option(label, value));
    const institucion = control(basics, 'Banco o cooperativa de origen', 'select');
    institucion.add(new Option('Selecciona la institución', ''));
    for (const nombre of ['Banco Pichincha', 'Banco Guayaquil', 'Banco del Pacífico', 'Banco del Austro', 'Produbanco', 'Cooperativa JEP', 'Cooperativa Jardín Azuayo', 'Cooperativa Policía Nacional']) {
      institucion.add(new Option(nombre, nombre));
    }
    institucion.add(new Option('Otro banco o cooperativa', 'otro'));
    const otra = control(basics, 'Nombre del banco o cooperativa', 'input');
    otra.maxLength = 120;
    const comprobante = control(basics, 'Número de comprobante', 'input');
    comprobante.maxLength = 80;
    function camposTransferencia(bloqueado = false) {
      const transferencia = payment.value === 'transferencia';
      for (const [campo, visible] of [[institucion, transferencia], [otra, transferencia && institucion.value === 'otro'], [comprobante, transferencia]]) {
        campo.parentElement.hidden = !visible;
        campo.disabled = !visible || bloqueado;
        campo.required = visible;
      }
    }
    payment.addEventListener('change', () => camposTransferencia());
    institucion.onchange = () => camposTransferencia();
    camposTransferencia();
    const branch = control(basics, vendedor ? 'Sucursal asignada' : 'Sucursal', 'select');
    branch.required = true;
    branch.add(new Option('Selecciona una sucursal', ''));
    for (const row of sucursales.filter(row => row.estado === 'activa')) branch.add(new Option(row.nombre, row.id));
    if (!vendedor && branch.options.length === 2) branch.selectedIndex = 1;
    if (vendedor) {
      branch.value = sucursalAsignada;
      branch.disabled = true;
    }
    if (sucursales.filter(s=>s.estado==='activa').length===1) branch.closest('label').hidden = true;
    const toolbar = elemento('div', form, '', 'venta-herramientas');
    elemento('h3', toolbar, 'Detalle de productos');
    const availability = elemento('p', form, '', 'venta-aviso');
    availability.setAttribute('role', 'status');
    const tabla = elemento('div', form, '', 'venta-detalle');
    const cabecera = elemento('div', tabla, '', 'venta-columnas');
    cabecera.setAttribute('aria-hidden', 'true');
    for (const nombre of ['Código', 'Detalle', 'Cantidad', 'V. unitario', 'Importe', 'Acciones']) elemento('span', cabecera, nombre);
    const list = elemento('div', tabla);
    const status = elemento('p', form, '', 'venta-estado');
    status.setAttribute('role', 'status');
    const pie = elemento('div', form, '', 'venta-pie');
    elemento('span', pie, 'Total a cobrar');
    const total = elemento('strong', pie);
    total.setAttribute('aria-live', 'polite');
    const cobro = elemento('div', pie, '', 'venta-cobro-efectivo');
    const recibido = control(cobro, 'Dinero recibido (USD)', 'input');
    recibido.type='text'; recibido.inputMode='decimal'; recibido.placeholder='Ej. 20.00'; recibido.maxLength=10; recibido.autocomplete='off';
    const exacto = elemento('button', cobro, 'Pago exacto', 'btn btn-outline-primary btn-sm');
    exacto.type='button';
    const resumenCambio = elemento('div', cobro, '', 'venta-cambio');
    const etiquetaCambio = elemento('span', resumenCambio, 'Cambio a entregar');
    const cambio = elemento('output', resumenCambio, '—');
    cambio.setAttribute('aria-live','polite');
    let importeCobro=0;
    function actualizarCambio(){
      const efectivo=payment.value==='efectivo';
      cobro.hidden=!efectivo;
      recibido.disabled=!efectivo||saving;
      exacto.disabled=!efectivo||saving||importeCobro<=0||importeCobro>999999999;
      recibido.required=efectivo;
      const calculo=efectivo?calcularCambioEfectivo(importeCobro,recibido.value):null;
      etiquetaCambio.textContent=calculo?.faltante?'Falta recibir':'Cambio a entregar';
      cambio.textContent=calculo?monedaVenta.format((calculo.faltante||calculo.cambio)/100):'—';
      resumenCambio.classList.toggle('venta-cambio-faltante',Boolean(calculo?.faltante));
      recibido.setCustomValidity(efectivo&&recibido.value.trim()&&(calculo===null||calculo.faltante)?(calculo?.faltante?'El dinero recibido es menor al total de la venta.':'Ingresa un valor válido con hasta dos decimales.'):'');
      return !efectivo||Boolean(calculo&&!calculo.faltante);
    }
    exacto.onclick=()=>{recibido.value=(importeCobro/100).toFixed(2);actualizarTotal();};
    recibido.oninput=()=>actualizarTotal();
    payment.addEventListener('change',()=>{recibido.value='';recibido.setCustomValidity('');actualizarTotal();});
    const submit = elemento('button', pie, 'Guardar venta', 'btn btn-primary');
    submit.type = 'submit';
    const tactil = window.matchMedia('(pointer:coarse), (max-width:1099.98px)');
    // Evitar que el pie flotante reduzca el área de edición con el teclado abierto.
    function ajustarTeclado(){
      const viewport=window.visualViewport;
      const editando=form.contains(document.activeElement)&&document.activeElement.matches('input:not([readonly]),textarea');
      form.classList.toggle('venta-teclado',Boolean(tactil.matches&&editando&&viewport&&window.innerHeight-viewport.height>100));
    }
    window.visualViewport?.addEventListener('resize',ajustarTeclado);
    form.addEventListener('focusin',ajustarTeclado);
    form.addEventListener('focusout',()=>requestAnimationFrame(ajustarTeclado));
    const observadorVenta=new MutationObserver(()=>{
      if(!form.isConnected){window.visualViewport?.removeEventListener('resize',ajustarTeclado);observadorVenta.disconnect();}
    });
    observadorVenta.observe(parent,{childList:true,subtree:true});
    const lines = [];
    let products = new Map();
    let refreshing = false;
    let saving = false;
    let saleId = crypto.randomUUID();

    const normalizar = normalizarBusqueda;

    function coincidenciasProducto(catalogo, texto, soloCodigo = false) {
      const consulta = normalizar(texto);
      if (!consulta) return [];
      const palabras = consulta.split(/\s+/);
      const puntuacion = item => {
        const codigo = normalizar(item.codigo);
        const nombre = normalizar(item.nombre);
        if (codigo && codigo === consulta) return 0;
        if (codigo && codigo.startsWith(consulta)) return 1;
        if (soloCodigo) return codigo.includes(consulta) ? 3 : 4;
        if (nombre === consulta) return 2;
        if (palabras.every(p => nombre.includes(p) || codigo.includes(p))) return 3;
        return 4;
      };
      return [...catalogo].map(item => ({item, orden:puntuacion(item)}))
        .filter(x => x.orden < 4).sort((a,b) => a.orden-b.orden).map(x=>x.item);
    }

    function elegirProducto(line, item, enfocar = true) {
      line.productoId = item.id;
      line.imeis = [];
      line.cantidadConfirmada = null;
      line.unitario.value = item.precio_centavos == null ? '' : (item.precio_centavos / 100).toFixed(2);
      line.product.value = item.nombre;
      line.codigo.value = item.codigo || '';
      line.resultados.replaceChildren();
      actualizarTotal();
      if (enfocar && !tactil.matches) line.quantity.focus();
    }

    function confirmarCodigo(line, enfocar = true) {
      if (line.productoId || line.campoBusqueda !== 'codigo') return;
      line.resultados.replaceChildren();
      const codigo = normalizar(line.codigo.value);
      if (!codigo) return;
      if (refreshing || saving) return;
      const exactos = [...products.values()].filter(item => item.codigo && normalizar(item.codigo) === codigo);
      if (exactos.length === 1) {
        elegirProducto(line, exactos[0], enfocar);
      } else {
        const texto = exactos.length ? 'Código repetido. Busca por detalle.' : 'Código no encontrado en el stock disponible.';
        elemento('small', line.resultados, texto, 'text-danger');
      }
    }

    function buscarProducto(line) {
      const { product, resultados } = line;
      resultados.replaceChildren();
      if (line.campoBusqueda === 'codigo') return;
      const consulta = normalizar(product.value);
      if (!consulta || line.productoId) return;
      const encontrados = coincidenciasProducto(products.values(), consulta);
      if (!encontrados.length) elemento('small', resultados, 'Sin coincidencias.');
      for (const item of encontrados.slice(0, 8)) {
        const opcion = elemento('button', resultados, item.nombre, 'venta-coincidencia');
        opcion.type = 'button';
        opcion.onclick = () => elegirProducto(line, item);
      }
      if (encontrados.length > 8) elemento('small', resultados, 'Escribe más del nombre para afinar la búsqueda.');
    }

    let consulta = 0;
    async function actualizarProductos() {
      const actual = ++consulta;
      refreshing = true;

      availability.textContent = 'Consultando productos…';
      actualizarTotal();
      try {
        const rows = branch.value ? await consultarInventario(empresaId, branch.value) : [];
        if (actual !== consulta) return;
        products = new Map(rows.filter(product => product.activo && product.existencias > 0)
          .map(product => [product.id, product]));
        if (branch.value) products.set(SERVICIO_SIN_MARCA.id, SERVICIO_SIN_MARCA);
        for (const line of lines) {
          const seleccionado = products.get(line.productoId);
          if (seleccionado) { line.product.value = seleccionado.nombre; line.codigo.value = seleccionado.codigo || ''; }
          else { if (line.productoId) { line.codigo.value = ''; line.product.value = ''; } line.productoId = null; line.imeis = []; line.cantidadConfirmada = null; line.unitario.value = ''; }
          if (seleccionado && Number(line.quantity.value) > seleccionado.existencias) line.cantidadConfirmada = null;
          if (seleccionado) line.imeis = line.imeis.filter(p => disponibles(seleccionado).some(q => claveImei(q) === claveImei(p)));
          buscarProducto(line);
        }
        availability.textContent = products.size
          ? '' : (branch.value ? 'Sin existencias en esta sucursal.' : 'Selecciona una sucursal.');
      } catch {
        if (actual !== consulta) return;
        products.clear();
        availability.textContent = 'No se pudo cargar el catálogo. Vuelve a abrir Ventas para reintentar.';
      } finally {
        if (actual !== consulta) return;
        refreshing = false;

        actualizarTotal();
      }
    }

    const claveImei = p => p.imei1 + '/' + p.imei2;
    function disponibles(item) {
      const vendidos = new Set((item.imeis_vendidos || []).map(claveImei));
      return (item.imeis || []).filter(p => !vendidos.has(claveImei(p)));
    }
    function verificarCantidad(line, enfocar = true) {
      const producto = products.get(line.productoId);
      const cantidad = Number(line.quantity.value);
      const otras = lines.filter(l => l !== line && l.productoId === line.productoId).reduce((s,l) => s + (Number(l.quantity.value) || 0),0);
      if (!producto || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 100000 || cantidad + otras > producto.existencias) {
        line.cantidadConfirmada = null;
        const aviso = producto ? 'Cantidad inválida o superior al stock disponible de ' + producto.nombre + '.' : 'Selecciona un producto primero.';
        status.textContent = aviso;
        msg(aviso, 'warning');
        actualizarTotal();
        line.quantity.focus();
        return false;
      }
      line.cantidadConfirmada = cantidad;
      status.textContent = '';
      actualizarTotal();
      if (enfocar && !tactil.matches) { line.unitario.focus(); line.unitario.select(); }
      return true;
    }

    function seleccionarImeis(line) {
      const item = products.get(line.productoId);
      if (!item || !esCategoriaCelular(item.categoria) || saving) return;
      const cantidad = Number(line.quantity.value);
      if (line.cantidadConfirmada !== cantidad) {
        status.textContent = 'Verifica la cantidad antes de seleccionar los IMEI.';
        return;
      }
      if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > item.existencias) {
        status.textContent = 'Ingresa una cantidad válida antes de seleccionar IMEI.';
        return;
      }
      const otros = new Set(lines.filter(l => l !== line && l.productoId === item.id).flatMap(l => l.imeis.map(claveImei)));
      const opciones = disponibles(item).filter(p => !otros.has(claveImei(p)));
      const elegidos = new Set(line.imeis.map(claveImei).filter(k=>opciones.some(p=>claveImei(p)===k)));
      const dialog = elemento('dialog', section, '', 'rounded-4 border shadow p-3 dan-imei-dialog');
      dialog.style.cssText = 'width:min(560px,94vw);max-height:88dvh;overflow:auto;color:#172d48;background:white;border-color:#cbd5e1';
      dialog.setAttribute('aria-label','Seleccionar IMEI del celular');
      elemento('h2', dialog, 'Seleccionar IMEI', 'h5');
      elemento('p', dialog, item.nombre + ' · Selecciona ' + cantidad + ' equipo(s)', 'text-secondary small');
      const search = elemento('input', dialog, '', 'form-control mb-2');
      search.type = 'search'; search.inputMode='numeric'; search.placeholder = 'Buscar IMEI 1 o IMEI 2'; search.setAttribute('aria-label','Buscar IMEI');
      const contador = elemento('p', dialog, '', 'small fw-semibold');
      const lista = elemento('div', dialog, '', 'd-grid gap-2 mb-3');
      const aviso = elemento('p', dialog, '', 'small text-danger');
      if (opciones.length < cantidad) aviso.textContent = 'No hay suficientes equipos con IMEI registrados. Completa sus IMEI en Stock.';
      const acciones = elemento('div', dialog, '', 'd-flex justify-content-end gap-2 dan-imei-acciones');
      const cancelar = elemento('button', acciones, 'Cancelar', 'btn btn-outline-secondary');
      const guardar = elemento('button', acciones, 'Guardar IMEI', 'btn btn-primary');
      cancelar.type = guardar.type = 'button';
      function pintar() {
        contador.textContent = elegidos.size + ' de ' + cantidad + ' seleccionados';
        guardar.disabled = elegidos.size !== cantidad;
        lista.replaceChildren();
        const filtradas = opciones.filter(p=>claveImei(p).includes(search.value.trim()));
        if (!filtradas.length) elemento('p', lista, 'No hay IMEI disponibles que coincidan.', 'text-secondary small');
        for (const par of filtradas) {
          const key = claveImei(par);
          const label = elemento('label', lista, '', 'border rounded p-2 d-flex gap-2 align-items-center');
          const check = elemento('input', label, '', 'form-check-input flex-shrink-0');
          check.type = 'checkbox'; check.checked = elegidos.has(key);
          check.disabled = !check.checked && elegidos.size >= cantidad;
          const detalle = elemento('div', label, '', 'small text-break');
          elemento('div', detalle, 'IMEI 1: ' + par.imei1);
          elemento('div', detalle, 'IMEI 2: ' + par.imei2);
          check.onchange = () => { if(check.checked) elegidos.add(key); else elegidos.delete(key); pintar(); };
        }
      }
      search.oninput = pintar;
      cancelar.onclick = () => dialog.close();
      guardar.onclick = () => {
        if (elegidos.size !== cantidad) return;
        line.imeis = opciones.filter(p=>elegidos.has(claveImei(p))).map(p=>({imei1:p.imei1,imei2:p.imei2}));
        dialog.close();
        actualizarTotal();
      };
      dialog.onclose = () => dialog.remove();
      pintar();
      dialog.showModal();
      if (window.matchMedia('(pointer: coarse)').matches) { dialog.tabIndex=-1;dialog.focus({preventScroll:true}); }
      else search.focus();
    }

    function valoresLinea(line) {
      const item = products.get(line.productoId);
      return {
        producto_id: item?.id,
        cantidad: Number(line.quantity.value),
        precio_centavos: item ? precioEnCentavos(line.unitario.value) : null,
        ...(item?.id === SERVICIO_SIN_MARCA.id ? { observacion: line.observacion.value.trim() } : {}),
        ...(item && esCategoriaCelular(item.categoria) ? { imeis: line.imeis } : {})
      };
    }

    function filaVacia(line) {
      return !line.productoId && !line.codigo.value.trim() && !line.product.value.trim();
    }

    function filaLista(line) {
      const producto = products.get(line.productoId);
      const cantidad = Number(line.quantity.value);
      if (!producto || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > producto.existencias || cantidad > 100000
        || line.cantidadConfirmada !== cantidad || precioEnCentavos(line.unitario.value) === null) return false;
      if (producto.id === SERVICIO_SIN_MARCA.id && !line.observacion.value.trim()) return false;
      if (!esCategoriaCelular(producto.categoria)) return true;
      const disponiblesAhora = new Set(disponibles(producto).map(claveImei));
      return line.imeis.length === cantidad && new Set(line.imeis.map(claveImei)).size === cantidad
        && line.imeis.every(p => disponiblesAhora.has(claveImei(p)));
    }

    function enfocarSiguiente(line) {
      const siguiente = lines.slice(lines.indexOf(line) + 1).find(filaVacia) || lines.find(filaVacia);
      if(tactil.matches)return;
      if (siguiente) siguiente.codigo.focus();
      else submit.focus();
    }

    function actualizarTotal() {
      const amount = lines.reduce((sum, line) => {
        const { cantidad, precio_centavos } = valoresLinea(line);
        const parcial = (Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= 100000 ? cantidad * (precio_centavos || 0) : 0);
        const producto = products.get(line.productoId);
        const confirmado = Boolean(producto && line.cantidadConfirmada === cantidad && Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= producto.existencias);
        line.group.classList.toggle('venta-seleccionada',Boolean(producto));
        line.group.classList.toggle('venta-vacia',filaVacia(line));
        line.buscarCodigo.disabled=saving||refreshing||!line.codigo.value.trim();
        line.codigo.disabled=line.product.disabled=saving;
        line.quantity.disabled = saving || !producto;
        line.confirmar.disabled = saving || refreshing || !producto;
        line.confirmar.textContent = confirmado ? '✓' : 'Verificar';
        line.confirmar.className = confirmado ? 'btn btn-sm btn-outline-success' : 'btn btn-sm btn-outline-primary';
        line.confirmar.setAttribute('aria-label', confirmado ? 'Cantidad verificada' : 'Verificar cantidad');
        const servicio = producto?.id === SERVICIO_SIN_MARCA.id;
        line.obsWrap.hidden = !servicio;
        line.observacion.required = servicio;
        line.observacion.disabled = !servicio || saving;
        if (!servicio) line.observacion.value = '';
        line.unitario.readOnly = !confirmado || saving || refreshing;
        line.imeiButton.hidden = !producto || !esCategoriaCelular(producto.categoria);
        line.imeiButton.textContent = line.imeis.length === cantidad && confirmado ? '✓ IMEI (' + line.imeis.length + '/' + cantidad + ')' : 'Seleccionar IMEI';
        line.imeiButton.disabled = saving || refreshing || !confirmado;
        line.importe.textContent = monedaVenta.format(parcial / 100);
        return sum + parcial;
      }, 0);
      const vacias = lines.filter(filaVacia);
      if (vacias.length > 1) {
        const mantener = vacias.find(line => line.codigo === document.activeElement || line.product === document.activeElement) || vacias[vacias.length - 1];
        for (const line of vacias) if (line !== mantener) {
          line.codigo.closest('fieldset').remove();
          lines.splice(lines.indexOf(line), 1);
        }
      }
      total.textContent = monedaVenta.format(amount / 100);
      importeCobro=amount;
      const cobroValido=actualizarCambio();
      customer.disabled=payment.disabled=saving;
      camposTransferencia(saving);
      branch.disabled=vendedor||saving;
      submit.disabled = saving || refreshing || !products.size || !lines.some(line => !filaVacia(line)) || !cobroValido;
      for (const line of lines) {
        line.remove.hidden = filaVacia(line);
        line.remove.disabled = saving;
      }
      // Dejar una fila libre cuando todos los productos de la venta estén preparados.
      // La fila vacía no es un artículo de la venta.
      if (!saving && !refreshing && lines.length < 50 && lines.every(filaLista)) nuevaLinea();
    }

    function nuevaLinea(focus = false) {
      const group = elemento('fieldset', list, '', 'venta-fila');
      elemento('legend', group, 'Producto', 'visually-hidden');
      function dato(nombre) {
        const cell = elemento('div', group, '', 'venta-celda');
        elemento('small', cell, nombre);
        return elemento('span', cell);
      }
      const codigoWrap = elemento('div', group, '', 'venta-codigo');
      const codigo = control(codigoWrap, 'Código', 'input');
      codigo.type = 'text';
      codigo.placeholder = 'Código';
      codigo.autocomplete = 'off';
      codigo.enterKeyHint = 'search';
      codigo.spellcheck = false;
      const buscarCodigo=elemento('button',codigoWrap,'Buscar','btn btn-outline-primary venta-buscar-codigo');
      buscarCodigo.type='button';
      buscarCodigo.setAttribute('aria-label','Buscar por código');
      const buscador = elemento('div', group, '', 'venta-buscador');
      const product = control(buscador, 'Producto', 'input');
      product.placeholder = 'Nombre del producto';
      product.autocomplete = 'off';
      product.enterKeyHint = 'search';
      product.required = false;

      const cantidadWrap = elemento('div', group, '', 'venta-cantidad');
      const quantity = control(cantidadWrap, 'Cantidad', 'input');
      quantity.type = 'number';
      quantity.inputMode = 'numeric';
      quantity.min = 1;
      quantity.max = 100000;
      quantity.value = 1;
      quantity.required = false;
      const confirmar = elemento('button', cantidadWrap, 'Verificar', 'btn btn-sm btn-outline-primary');
      confirmar.type = 'button';
      const precioWrap = elemento('div', group, '', 'venta-precio');
      const unitario = control(precioWrap, 'Precio unitario', 'input');
      unitario.type = 'text';
      unitario.inputMode = 'decimal';
      unitario.placeholder = '0.00';
      unitario.readOnly = true;
      const importe = dato('Importe');
      const acciones = elemento('div', group, '', 'venta-acciones');
      const imeiButton = elemento('button', acciones, 'Seleccionar IMEI', 'btn btn-outline-primary btn-sm');
      imeiButton.type = 'button'; imeiButton.hidden = true;
      const remove = elemento('button', acciones, 'Quitar', 'btn btn-sm btn-outline-secondary');
      remove.type = 'button';
      const obsWrap = elemento('div', buscador);
      const observacion = control(obsWrap, 'Observación · ¿Qué producto vendiste?', 'input');
      observacion.maxLength = 200;
      observacion.placeholder = 'Ej. Estuche transparente para Redmi Note 10';
      observacion.oninput = actualizarTotal;
      const resultados = elemento('div', group, '', 'venta-resultados');
      resultados.setAttribute('aria-label', 'Coincidencias de productos');
      const line = { group, obsWrap, observacion, buscarCodigo, product, productoId: null, resultados, quantity, remove, codigo, unitario, importe, imeis: [], imeiButton, confirmar, cantidadConfirmada: null, campoBusqueda: 'detalle' };
      buscarCodigo.onclick=()=>{confirmarCodigo(line,false);};
      imeiButton.onclick = () => seleccionarImeis(line);
      confirmar.onclick = () => verificarCantidad(line);
      quantity.oninput = () => { line.cantidadConfirmada = null; line.imeis = []; actualizarTotal(); };
      quantity.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); verificarCantidad(line); } };
      unitario.oninput = actualizarTotal;
      unitario.onchange = () => { const cents = precioEnCentavos(unitario.value); if (cents !== null) unitario.value = (cents / 100).toFixed(2); };
      unitario.onkeydown = event => {
        if (event.key === 'Enter') { event.preventDefault(); if (!obsWrap.hidden && !observacion.value.trim()) observacion.focus(); else if (!imeiButton.hidden && !filaLista(line)) imeiButton.focus(); else enfocarSiguiente(line); }
      };
      for (const [campo, input, otro] of [['detalle', product, codigo], ['codigo', codigo, product]]) {
        input.oninput = () => {
          line.productoId = null;
          line.imeis = [];
          line.cantidadConfirmada = null;
          line.unitario.value = '';
          line.campoBusqueda = campo;
          otro.value = '';
          buscarProducto(line);
        };
      }
      const navegarResultados = event => {
        if (event.key === 'Enter' || event.key === 'ArrowDown') {
          event.preventDefault();
          const first = resultados.querySelector('button');
          if (event.key === 'Enter' && resultados.querySelectorAll('button').length === 1) first.click();
          else first?.focus();
        }
      };
      product.onkeydown = navegarResultados;
      codigo.onkeydown = event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          confirmarCodigo(line);
        }
      };
      codigo.onchange = () => confirmarCodigo(line, false);
      codigo.title = 'Escribe el código completo y pulsa Buscar o Enter';
      lines.push(line);
      remove.onclick = () => {
        if (saving) return;
        lines.splice(lines.indexOf(line), 1);
        group.remove();
        actualizarTotal();
        enfocarSiguiente(line);
      };
      group.addEventListener('input', actualizarTotal);
      actualizarTotal();
      if (focus) codigo.focus();
    }

    nuevaLinea();
    branch.onchange = () => {
      recibido.value='';
      lines.length = 0;
      list.replaceChildren();
      products.clear();
      nuevaLinea();
      actualizarProductos();
    };
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving || refreshing) return;
      const origen = institucion.value === 'otro' ? otra.value.trim() : institucion.value;
      if (payment.value === 'transferencia' && (!origen || !comprobante.value.trim())) {
        status.textContent = 'Indica la institución de origen y el número de comprobante.';
        return;
      }
      const activas = lines.filter(line => !filaVacia(line));
      if (!activas.length) {
        status.textContent = 'Agrega al menos un producto para registrar la venta.';
        return;
      }
      const items = activas.map(valoresLinea);
      const cantidades = new Map();
      const imeisUsados = new Set();
      for (const [index, { producto_id, cantidad, precio_centavos, imeis }] of items.entries()) {
        if (!producto_id || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 100000) {
          status.textContent = 'Selecciona un producto e ingresa una cantidad válida en cada línea.';
          msg(status.textContent,'warning');
          activas[index].group.scrollIntoView({block:'center'});
          return;
        }
        if(!products.has(producto_id)){status.textContent='El producto ya no está disponible.';msg(status.textContent,'warning');return;}
        if (producto_id === SERVICIO_SIN_MARCA.id && !items[index].observacion) {
          status.textContent = 'Especifica qué producto vendiste con el código 001.';
          activas[index].observacion.focus();
          return;
        }
        const totalUnits = (cantidades.get(producto_id) || 0) + cantidad;
        if (totalUnits > products.get(producto_id).existencias) {
          status.textContent = 'La cantidad supera el stock de ' + products.get(producto_id).nombre + '.';
          return;
        }
        const producto = products.get(producto_id);
        if (activas[index].cantidadConfirmada !== cantidad) {
          status.textContent = 'Verifica la cantidad de ' + producto.nombre + ' antes de guardar.';
          msg(status.textContent, 'warning');
          activas[index].confirmar.focus();
          return;
        }
        if (precio_centavos === null || !Number.isInteger(precio_centavos) || precio_centavos < 1) {
          status.textContent = 'Ingresa un precio unitario válido para ' + producto.nombre + '.';
          msg(status.textContent, 'warning');
          activas[index].unitario.focus();
          return;
        }
        if (esCategoriaCelular(producto.categoria)) {
          const opciones = new Set(disponibles(producto).map(claveImei));
          if (!imeis || imeis.length !== cantidad || imeis.some(p=>!opciones.has(claveImei(p)) || imeisUsados.has(claveImei(p))) || new Set(imeis.map(claveImei)).size !== cantidad) {
            status.textContent = 'Selecciona los IMEI correctos para ' + producto.nombre + '.';
            seleccionarImeis(activas[index]);
            return;
          }
          imeis.forEach(p=>imeisUsados.add(claveImei(p)));
        }
        cantidades.set(producto_id, totalUnits);
      }
      const importeFinal=items.reduce((s,i)=>s+i.cantidad*i.precio_centavos,0);
      const efectivo=payment.value==='efectivo'?calcularCambioEfectivo(importeFinal,recibido.value):null;
      if(payment.value==='efectivo'&&(!efectivo||efectivo.faltante)){
        status.textContent='Ingresa el efectivo recibido. Debe cubrir el total de la venta.';
        recibido.focus();return;
      }
      saving = true;
      actualizarTotal();
      status.textContent = 'Guardando…';
      try {
        const payload = {
          id: saleId, empresa_id: empresaId, cliente: customer.value.trim() || null,
          sucursal_id: vendedor ? sucursalAsignada : branch.value || null, pago: payment.value, items,
          ...(payment.value === 'transferencia' ? {transferencia_origen: origen, transferencia_comprobante: comprobante.value.trim()} : {})
        };
        const { error } = await db.from('ventas').insert(payload);
        if (error) {
          const previous = await db.from('ventas').select('cliente,sucursal_id,pago,items,transferencia_origen,transferencia_comprobante').eq('id', saleId)
            .eq('empresa_id', empresaId).eq('creado_por', userId).maybeSingle();
          if (previous.error || !previous.data) throw new Error(error.message);
          const saved = previous.data;
          const same = saved.cliente === payload.cliente && saved.sucursal_id === payload.sucursal_id
            && saved.transferencia_origen === (payload.transferencia_origen ?? null)
            && saved.transferencia_comprobante === (payload.transferencia_comprobante ?? null)
            && saved.pago === payload.pago && saved.items.length === items.length
            && items.every((item, index) => Object.entries(item).every(([key, value]) => key === 'imeis' ? Array.isArray(saved.items[index][key]) && saved.items[index][key].length === value.length && value.every((p,j)=>claveImei(p)===claveImei(saved.items[index][key][j])) : saved.items[index][key] === value));
          if (!same) {
            saleId = crypto.randomUUID();
            void cargar(true);
            status.textContent = 'La venta anterior ya estaba guardada. Revisa el historial antes de guardar estos cambios como otra venta.';
            return;
          }
        }
        status.textContent = 'Venta registrada.';
        msg(efectivo?'Venta registrada. Cambio a entregar: '+monedaVenta.format(efectivo.cambio/100):'Venta registrada.', 'success');
        form.reset();
        branch.value = payload.sucursal_id;
        lines.length = 0;
        list.replaceChildren();
        nuevaLinea();
        saleId = crypto.randomUUID();
        await Promise.all([cargar(true), actualizarProductos()]);
      } catch (error) {
        status.textContent = 'No se pudo confirmar la venta: ' + error.message;
        await actualizarProductos();
      } finally {
        saving = false;
        actualizarTotal();
      }
    };
    return () => { if (!saving) void actualizarProductos(); };
  }

  function control(parent, labelText, tag) {
    const label = elemento('label', parent, labelText, 'form-label mb-0');
    return elemento(tag, label, '', tag === 'select' ? 'form-select mt-1' : 'form-control mt-1');
  }

  return { actualizarCatalogo, cargarHistorial() { void cargar(); } };
}
