const pagosVenta = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', otro: 'Otro' };
const monedaVenta = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
const fechaVenta = new Intl.DateTimeFormat('es-EC', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil'
});

function precioEnCentavos(value) {
  const match = value.trim().match(/^(\d{1,7})(?:[.,](\d{1,2}))?$/);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return cents > 0 && cents <= 999999999 ? cents : null;
}

function montarVentas(parent, empresaId, userId, sucursales, puedeRegistrar, sucursalAsignada) {
  const section = elemento('section', parent, '', 'border-top border-secondary pt-3 mb-4');
  section.dataset.vista = 'ventas';
  const nombres = new Map(sucursales.map(row => [row.id, row.nombre]));
  const vendedor = sucursalAsignada !== undefined;
  const asignacionActiva = sucursales.some(s => s.id === sucursalAsignada && s.estado === 'activa');
  if (vendedor && !asignacionActiva) {
    puedeRegistrar = false;
    elemento('p', section, 'Pide al administrador que te asigne una sucursal activa para registrar ventas.', 'muted');
  }
  const actualizarCatalogo = puedeRegistrar ? agregarFormulario() : null;
  if (!puedeRegistrar) elemento('p', section, 'Consulta el historial de ventas en Empresas.', 'muted');

  const historial = elemento('section', parent);
  historial.dataset.vista = 'empresas';
  const header = elemento('div', historial, '', 'd-flex flex-wrap align-items-center justify-content-between gap-2 mt-4 mb-2');
  elemento('h2', header, 'Historial de ventas', 'h5 mb-0');
  const refresh = elemento('button', header, 'Actualizar', 'btn btn-outline-light btn-sm');
  refresh.type = 'button';
  const feedback = elemento('p', historial, '', 'muted small');
  feedback.setAttribute('role', 'status');
  const history = elemento('ul', historial, '', 'list-unstyled');
  let pending = false;
  let loaded = false;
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
      const { data, error } = await db.from('ventas')
        .select('id,cliente,pago,items,total_centavos,fecha,sucursal_id')
        .eq('empresa_id', empresaId).order('fecha', { ascending: false })
        .order('id', { ascending: false }).limit(50);
      if (error) throw new Error(error.message);
      history.replaceChildren();
      for (const row of data) {
        const li = elemento('li', history, '', 'border-top border-secondary py-2');
        const info = elemento('details', li);
        const label = row.cliente || 'Consumidor final';
        elemento('summary', info, label + ' · ' + monedaVenta.format(row.total_centavos / 100));
        const branch = row.sucursal_id ? ' · ' + (nombres.get(row.sucursal_id) || 'Sucursal asignada') : '';
        elemento('p', info, fechaVenta.format(new Date(row.fecha)) + ' · ' + pagosVenta[row.pago] + branch, 'muted small');
        const items = elemento('ul', info);
        for (const item of row.items) {
          elemento('li', items, item.descripcion + ' · ' + item.cantidad + ' × ' + monedaVenta.format(item.precio_centavos / 100));
        }
      }
      feedback.textContent = data.length ? 'Últimas ' + data.length + ' ventas disponibles.' : 'Todavía no hay ventas registradas.';
      loaded = true;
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
    const form = elemento('form', section, '', 'venta-hoja');
    form.dataset.bsTheme = 'light';
    const encabezado = elemento('header', form, '', 'venta-encabezado');
    elemento('h2', encabezado, 'Comprobante de venta');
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
    const branch = control(basics, vendedor ? 'Sucursal asignada' : 'Sucursal', 'select');
    branch.required = true;
    branch.add(new Option('Selecciona una sucursal', ''));
    for (const row of sucursales.filter(row => row.estado === 'activa')) branch.add(new Option(row.nombre, row.id));
    if (!vendedor && branch.options.length === 2) branch.selectedIndex = 1;
    if (vendedor) {
      branch.value = sucursalAsignada;
      branch.disabled = true;
    }
    const toolbar = elemento('div', form, '', 'venta-herramientas');
    elemento('h3', toolbar, 'Detalle de productos');
    const availability = elemento('p', form, '', 'venta-aviso');
    availability.setAttribute('role', 'status');
    const tabla = elemento('div', form, '', 'venta-detalle');
    const cabecera = elemento('div', tabla, '', 'venta-columnas');
    cabecera.setAttribute('aria-hidden', 'true');
    for (const nombre of ['Código', 'Detalle', 'Cantidad', 'V. unitario', 'Importe', '']) elemento('span', cabecera, nombre);
    const list = elemento('div', tabla);
    const add = elemento('button', tabla, '+ Agregar producto', 'btn btn-sm btn-outline-primary');
    add.type = 'button';
    const pie = elemento('div', form, '', 'venta-pie');
    elemento('span', pie, 'Total a cobrar');
    const total = elemento('strong', pie);
    total.setAttribute('aria-live', 'polite');
    const submit = elemento('button', pie, 'Guardar venta', 'btn btn-primary');
    submit.type = 'submit';
    const status = elemento('p', form, '', 'mt-2 mb-0');
    status.setAttribute('role', 'status');
    const lines = [];
    let products = new Map();
    let refreshing = false;
    let saving = false;
    let saleId = crypto.randomUUID();

    const normalizar = texto => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

    function buscarProducto(line) {
      const { product, resultados } = line;
      resultados.replaceChildren();
      const consulta = normalizar(product.value);
      if (!consulta || line.productoId) return;
      const palabras = consulta.split(/\s+/);
      const encontrados = [...products.values()].filter(item =>
        palabras.every(palabra => normalizar(item.nombre).includes(palabra)));
      if (!encontrados.length) elemento('small', resultados, 'Sin coincidencias.');
      for (const item of encontrados.slice(0, 8)) {
        const opcion = elemento('button', resultados, item.nombre + (item.codigo ? ' · ' + item.codigo : '')
          + ' · ' + monedaVenta.format(item.precio_centavos / 100) + ' · Stock ' + item.existencias, 'venta-coincidencia');
        opcion.type = 'button';
        opcion.onclick = () => {
          line.productoId = item.id;
          product.value = item.nombre;
          resultados.replaceChildren();
          actualizarTotal();
          line.quantity.focus();
        };
      }
      if (encontrados.length > 8) elemento('small', resultados, 'Escribe más letras para afinar la búsqueda.');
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
        for (const line of lines) {
          const seleccionado = products.get(line.productoId);
          if (seleccionado) line.product.value = seleccionado.nombre;
          else line.productoId = null;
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

    function valoresLinea(line) {
      const item = products.get(line.productoId);
      return {
        producto_id: item?.id,
        cantidad: Number(line.quantity.value),
        precio_centavos: item?.precio_centavos
      };
    }

    function actualizarTotal() {
      const amount = lines.reduce((sum, line) => {
        const { cantidad, precio_centavos } = valoresLinea(line);
        const parcial = (Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= 100000 ? cantidad * (precio_centavos || 0) : 0);
        line.codigo.textContent = products.get(line.productoId)?.codigo || '—';
        line.unitario.textContent = monedaVenta.format((precio_centavos || 0) / 100);
        line.importe.textContent = monedaVenta.format(parcial / 100);
        return sum + parcial;
      }, 0);
      total.textContent = monedaVenta.format(amount / 100);
      add.disabled = lines.length >= 50;
      submit.disabled = saving || refreshing || !products.size;
      for (const line of lines) line.remove.disabled = lines.length === 1;
    }

    function nuevaLinea(focus = false) {
      const group = elemento('fieldset', list, '', 'venta-fila');
      elemento('legend', group, 'Producto', 'visually-hidden');
      function dato(nombre) {
        const cell = elemento('div', group, '', 'venta-celda');
        elemento('small', cell, nombre);
        return elemento('span', cell);
      }
      const codigo = dato('Código');
      const buscador = elemento('div', group, '', 'venta-buscador');
      const product = control(buscador, 'Buscar producto', 'input');
      product.placeholder = 'Escribe el nombre del producto';
      product.autocomplete = 'off';
      const resultados = elemento('div', buscador);
      resultados.setAttribute('aria-label', 'Coincidencias de productos');
      product.required = true;

      const quantity = control(group, 'Cantidad', 'input');
      quantity.type = 'number';
      quantity.min = 1;
      quantity.max = 100000;
      quantity.value = 1;
      quantity.required = true;
      const unitario = dato('V. unitario');
      const importe = dato('Importe');
      const remove = elemento('button', group, 'Quitar', 'btn btn-sm btn-outline-secondary');
      remove.type = 'button';
      const line = { product, productoId: null, resultados, quantity, remove, codigo, unitario, importe };
      product.oninput = () => {
        line.productoId = null;
        buscarProducto(line);
      };
      product.onkeydown = event => {
        if (event.key === 'Enter' || event.key === 'ArrowDown') {
          event.preventDefault();
          const first = resultados.querySelector('button');
          if (event.key === 'Enter' && resultados.querySelectorAll('button').length === 1) first.click();
          else first?.focus();
        }
      };
      lines.push(line);
      remove.onclick = () => {
        if (lines.length === 1) return;
        lines.splice(lines.indexOf(line), 1);
        group.remove();
        actualizarTotal();
        add.focus();
      };
      group.addEventListener('input', actualizarTotal);
      actualizarTotal();
      if (focus) product.focus();
    }

    nuevaLinea();
    add.onclick = () => nuevaLinea(true);
    branch.onchange = () => { products.clear(); actualizarProductos(); };
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving || refreshing) return;
      const items = lines.map(valoresLinea);
      const cantidades = new Map();
      for (const { producto_id, cantidad } of items) {
        if (!producto_id || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 100000) {
          status.textContent = 'Selecciona un producto e ingresa una cantidad válida en cada línea.';
          return;
        }
        const totalUnits = (cantidades.get(producto_id) || 0) + cantidad;
        if (totalUnits > products.get(producto_id).existencias) {
          status.textContent = 'La cantidad supera el stock de ' + products.get(producto_id).nombre + '.';
          return;
        }
        cantidades.set(producto_id, totalUnits);
      }
      saving = true;
      actualizarTotal();
      status.textContent = 'Guardando…';
      try {
        const payload = {
          id: saleId, empresa_id: empresaId, cliente: customer.value.trim() || null,
          sucursal_id: vendedor ? sucursalAsignada : branch.value || null, pago: payment.value, items
        };
        const { error } = await db.from('ventas').insert(payload);
        if (error) {
          const previous = await db.from('ventas').select('cliente,sucursal_id,pago,items').eq('id', saleId)
            .eq('empresa_id', empresaId).eq('creado_por', userId).maybeSingle();
          if (previous.error || !previous.data) throw new Error(error.message);
          const saved = previous.data;
          const same = saved.cliente === payload.cliente && saved.sucursal_id === payload.sucursal_id
            && saved.pago === payload.pago && saved.items.length === items.length
            && items.every((item, index) => Object.entries(item).every(([key, value]) => saved.items[index][key] === value));
          if (!same) {
            saleId = crypto.randomUUID();
            void cargar(true);
            status.textContent = 'La venta anterior ya estaba guardada. Revisa el historial antes de guardar estos cambios como otra venta.';
            return;
          }
        }
        status.textContent = 'Venta registrada.';
        msg('Venta registrada.', 'success');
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

  return { actualizarCatalogo, cargarHistorial() { if (!loaded) void cargar(); } };
}
