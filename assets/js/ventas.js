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
  if (!puedeRegistrar) elemento('p', section, 'Puedes consultar el historial de ventas en modo solo lectura.', 'muted');

  const header = elemento('div', section, '', 'd-flex flex-wrap align-items-center justify-content-between gap-2 mt-4 mb-2');
  elemento('h2', header, 'Historial de ventas', 'h5 mb-0');
  const refresh = elemento('button', header, 'Actualizar', 'btn btn-outline-light btn-sm');
  refresh.type = 'button';
  const feedback = elemento('p', section, '', 'muted small');
  feedback.setAttribute('role', 'status');
  const history = elemento('ul', section, '', 'list-unstyled');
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
    const details = elemento('details', section, '', 'mb-3');
    elemento('summary', details, 'Registrar venta', 'fw-semibold');
    const form = elemento('form', details, '', 'border border-secondary rounded p-3');
    const basics = elemento('div', form, '', 'dan-filtros mb-3');
    const customer = control(basics, 'Cliente (opcional)', 'input');
    customer.maxLength = 160;
    const payment = control(basics, 'Método de pago', 'select');
    for (const [value, label] of Object.entries(pagosVenta)) payment.add(new Option(label, value));
    const branch = control(basics, vendedor ? 'Sucursal asignada' : 'Sucursal (opcional)', 'select');
    branch.add(new Option('Sin sucursal', ''));
    for (const row of sucursales.filter(row => row.estado === 'activa')) branch.add(new Option(row.nombre, row.id));
    if (vendedor) {
      branch.value = sucursalAsignada;
      branch.disabled = true;
    }
    const catalog = elemento('button', form, 'Actualizar catálogo', 'btn btn-outline-light btn-sm mb-2');
    catalog.type = 'button';
    const availability = elemento('p', form, '', 'muted small');
    availability.setAttribute('role', 'status');
    const list = elemento('div', form);
    const add = elemento('button', form, 'Agregar línea', 'btn btn-outline-light btn-sm mb-3');
    add.type = 'button';
    const total = elemento('p', form, '', 'h5');
    total.setAttribute('aria-live', 'polite');
    const submit = elemento('button', form, 'Guardar venta', 'btn btn-primary');
    submit.type = 'submit';
    const status = elemento('p', form, '', 'mt-2 mb-0');
    status.setAttribute('role', 'status');
    const lines = [];
    let products = new Map();
    let refreshing = false;
    let saving = false;
    let saleId = crypto.randomUUID();

    function opcionesProducto(input) {
      const selected = input.value;
      input.replaceChildren(new Option('Selecciona un producto', ''));
      for (const product of products.values()) {
        input.add(new Option(product.nombre + ' · ' + monedaVenta.format(product.precio_centavos / 100)
          + ' · ' + product.existencias + ' disponibles', product.id));
      }
      if (products.has(selected)) input.value = selected;
    }

    async function actualizarProductos() {
      if (refreshing) return;
      refreshing = true;
      catalog.disabled = true;
      availability.textContent = 'Consultando productos…';
      actualizarTotal();
      try {
        const rows = await consultarInventario(empresaId);
        products = new Map(rows.filter(product => product.activo && product.existencias > 0)
          .map(product => [product.id, product]));
        lines.forEach(line => opcionesProducto(line.product));
        availability.textContent = products.size
          ? '' : 'No hay productos con existencias. Revisa el apartado Inventario.';
      } catch {
        availability.textContent = 'No se pudo cargar el catálogo. Pulsa Actualizar catálogo para reintentar.';
      } finally {
        refreshing = false;
        catalog.disabled = false;
        actualizarTotal();
      }
    }

    function valoresLinea(line) {
      const item = products.get(line.product.value);
      return {
        producto_id: item?.id,
        cantidad: Number(line.quantity.value),
        precio_centavos: item?.precio_centavos
      };
    }

    function actualizarTotal() {
      const amount = lines.reduce((sum, line) => {
        const { cantidad, precio_centavos } = valoresLinea(line);
        return sum + (Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= 100000 ? cantidad * (precio_centavos || 0) : 0);
      }, 0);
      total.textContent = 'Total ' + monedaVenta.format(amount / 100);
      add.disabled = lines.length >= 50;
      submit.disabled = saving || refreshing || !products.size;
      for (const line of lines) line.remove.disabled = lines.length === 1;
    }

    function nuevaLinea(focus = false) {
      const group = elemento('fieldset', list, '', 'border-top border-secondary py-2 mb-2');
      elemento('legend', group, 'Producto', 'h6');
      const fields = elemento('div', group, '', 'dan-filtros mb-2');
      const product = control(fields, 'Producto del inventario', 'select');
      product.required = true;
      opcionesProducto(product);
      const quantity = control(fields, 'Cantidad', 'input');
      quantity.type = 'number';
      quantity.min = 1;
      quantity.max = 100000;
      quantity.value = 1;
      quantity.required = true;
      const remove = elemento('button', group, 'Quitar línea', 'btn btn-outline-light btn-sm');
      remove.type = 'button';
      const line = { product, quantity, remove };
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
    catalog.onclick = actualizarProductos;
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
        if (vendedor) branch.value = sucursalAsignada;
        lines.length = 0;
        list.replaceChildren();
        nuevaLinea();
        saleId = crypto.randomUUID();
        await Promise.all([cargar(true), actualizarProductos()]);
      } catch (error) {
        status.textContent = 'No se pudo confirmar la venta: ' + error.message;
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

  return () => {
    if (!loaded) void cargar();
    actualizarCatalogo?.();
  };
}
