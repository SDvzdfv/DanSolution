async function consultarInventario(empresaId, sucursalId) {
  const all = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const page = await resultado(db.from('inventario')
      .select('id,nombre,codigo,precio_centavos,existencias,activo')
      .eq('empresa_id', empresaId).eq('sucursal_id', sucursalId).order('nombre').order('id').range(offset, offset + size - 1));
    all.push(...page);
    if (page.length < size) return all;
  }
}

function montarInventario(parent, empresaId, puedeEditar, sucursales, manager) {
  const section = elemento('section', parent, '', 'border-top border-secondary pt-3 mb-4');
  section.dataset.vista = 'inventario';
  if (!sucursales.length) {
    elemento('p', section, manager ? 'Registra una sucursal para comenzar su inventario.' : 'Pide al administrador que te asigne una sucursal.');
    return;
  }
  const label = elemento('label', section, 'Inventario de la sucursal', 'form-label');
  const selector = elemento('select', label, '', 'form-select');
  selector.disabled = !manager;
  for (const local of sucursales) selector.add(new Option(local.nombre, local.id));
  const contenido = elemento('div', section);
  let cargar;
  function seleccionar() {
    contenido.replaceChildren();
    const local = sucursales.find(s => s.id === selector.value);
    cargar = inventarioLocal(contenido, empresaId, local.id, local.nombre, puedeEditar && local.estado === 'activa');
  }
  seleccionar();
  selector.onchange = () => { seleccionar(); void cargar(); };
  return () => cargar();
}

function inventarioLocal(section, empresaId, sucursalId, nombreSucursal, puedeEditar) {
  const header = elemento('div', section, '', 'd-flex flex-wrap justify-content-between gap-2 align-items-center mb-3');
  elemento('h2', header, 'Productos', 'h5 mb-0');
  const refresh = elemento('button', header, 'Actualizar inventario', 'btn btn-outline-light btn-sm');
  refresh.type = 'button';
  refresh.onclick = cargar;
  for (const formato of ['Excel', 'PDF']) {
    const boton = elemento('button', header, 'Descargar ' + formato, 'btn btn-outline-primary btn-sm');
    boton.type = 'button';
    boton.onclick = async () => {
      boton.disabled = true;
      try {
        const filas = await consultarInventario(empresaId, sucursalId);
        await exportarExistencias(formato, nombreSucursal, filas);
      } catch {
        status.textContent = 'No se pudo descargar el reporte. Revisa tu conexión e inténtalo de nuevo.';
      } finally { boton.disabled = false; }
    };
  }
  if (puedeEditar) {
    const details = elemento('details', section, '', 'mb-3');
    elemento('summary', details, 'Agregar producto');
    editor(details);
  } else {
    elemento('p', section, 'Inventario en solo lectura.', 'muted');
  }
  const label = elemento('label', section, 'Buscar por nombre o código', 'form-label d-block');
  const search = elemento('input', label, '', 'form-control mt-1');
  search.type = 'search';
  const status = elemento('p', section, '', 'muted small');
  status.setAttribute('role', 'status');
  const list = elemento('div', section);
  let productos = [];
  let loading;
  search.oninput = mostrar;

  function mostrar() {
    list.replaceChildren();
    const query = normalizarBusqueda(search.value);
    const visible = productos.filter(row => normalizarBusqueda(row.nombre + ' ' + (row.codigo || '')).includes(query));
    status.textContent = visible.length ? visible.length + ' productos'
      : productos.length ? 'No hay productos que coincidan con la búsqueda.' : 'Todavía no hay productos.';
    for (const row of visible) {
      const entry = elemento('article', list, '', 'border-top border-secondary py-2');
      elemento('strong', entry, row.nombre);
      const code = row.codigo ? row.codigo + ' · ' : '';
      const total = row.existencias === 1 ? '1 unidad' : row.existencias + ' unidades';
      const inactive = row.activo ? '' : ' · Inactivo';
      elemento('p', entry, code + monedaVenta.format(row.precio_centavos / 100) + ' · ' + total + inactive, 'muted mb-1');
      if (puedeEditar) {
        const details = elemento('details', entry);
        elemento('summary', details, 'Editar producto');
        editor(details, row);
      }
    }
  }

  function cargar() {
    if (loading) return loading;
    refresh.disabled = true;
    status.textContent = 'Consultando inventario…';
    loading = consultarInventario(empresaId, sucursalId).then(rows => {
      productos = rows;
      mostrar();
    }).catch(() => {
      status.textContent = 'No se pudo cargar el inventario. Pulsa Actualizar inventario para reintentar.';
    }).finally(() => {
      loading = null;
      refresh.disabled = false;
    });
    return loading;
  }

  function editor(container, row) {
    const fields = [
      campo('nombre', 'Nombre del producto', { maxLength: 160 }),
      campo('codigo', 'Código (opcional)', { optional: true, maxLength: 60 }),
      campo('precio', 'Precio de venta (USD)', { inputMode: 'decimal' }),
      campo('stock', 'Existencias', { inputMode: 'numeric', pattern: '[0-9]{1,10}', initial: '0' }),
      campo('estado', 'Estado', { options: { disponible: 'Activo', inactivo: 'Inactivo' }, initial: 'disponible' })
    ];
    const values = row ? { ...row, precio: (row.precio_centavos / 100).toFixed(2), stock: row.existencias,
      estado: row.activo ? 'disponible' : 'inactivo' } : {};
    formulario(container, row ? 'Datos del producto' : 'Nuevo producto', fields, values, async ({ nombre, codigo, precio, stock, estado }) => {
      const cents = precioEnCentavos(precio);
      const quantity = Number(stock);
      if (cents === null || !Number.isInteger(quantity) || quantity < 0 || quantity > 1000000000) {
        throw new Error('Ingresa un precio mayor que cero y una cantidad entera de existencias.');
      }
      const payload = { nombre, codigo, precio_centavos: cents, existencias: quantity, activo: estado === 'disponible' };
      if (row) {
        let update = db.from('inventario').update(payload).eq('id', row.id).eq('empresa_id', empresaId).eq('sucursal_id', sucursalId)
          .eq('nombre', row.nombre).eq('existencias', row.existencias)
          .eq('precio_centavos', row.precio_centavos).eq('activo', row.activo);
        update = row.codigo === null ? update.is('codigo', null) : update.eq('codigo', row.codigo);
        const saved = await resultado(update.select('id').maybeSingle());
        if (!saved) throw new Error('El producto cambió. Pulsa Actualizar inventario y vuelve a editarlo.');
      } else {
        await resultado(db.from('inventario').insert({ ...payload, empresa_id: empresaId, sucursal_id: sucursalId }));
        container.querySelector('form').reset();
      }
      container.open = false;
      msg(row ? 'Producto actualizado.' : 'Producto agregado al inventario.', 'success');
      await cargar();
    });
  }

  return cargar;
}
