async function consultarInventario(empresaId, sucursalId) {
  const all = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const page = await resultado(db.from('inventario')
      .select('id,nombre,codigo,categoria,precio_mayor_centavos,precio_centavos,existencias,activo')
      .eq('empresa_id', empresaId).eq('sucursal_id', sucursalId).order('nombre').order('id').range(offset, offset + size - 1));
    all.push(...page);
    if (page.length < size) return all;
  }
}

function montarInventario(parent, empresaId, puedeEditar, sucursales, manager) {
  const section = elemento('section', parent, '', 'border-top border-secondary pt-3 mb-4');
  section.dataset.vista = manager ? 'inventario altaProducto' : 'inventario';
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
  let vistaAlta = false;
  function seleccionar() {
    contenido.replaceChildren();
    const local = sucursales.find(s => s.id === selector.value);
    cargar = inventarioLocal(contenido, empresaId, local.id, local.nombre, puedeEditar && local.estado === 'activa');
  }
  seleccionar();
  selector.onchange = () => { seleccionar(); void cargar(vistaAlta); };
  return (alta = false) => { vistaAlta = alta; return cargar(alta); };
}

function inventarioLocal(section, empresaId, sucursalId, nombreSucursal, puedeEditar) {
  const nav = elemento('div', section, '', 'd-flex gap-2 mb-3');
  const catalogo = elemento('div', section);
  const alta = elemento('div', section);
  alta.hidden = true;
  function cambiarAlta(abierto) {
    catalogo.hidden = abierto;
    alta.hidden = !abierto;
    for (const b of nav.children) {
      const actual = (b.dataset.vistaProducto === 'alta') === abierto;
      b.className = actual ? 'btn btn-primary' : 'btn btn-outline-primary';
      b.setAttribute('aria-pressed', String(actual));
    }
  }
  let categorias = [];
  function llenarCategorias(select, valor) {
    const nombres = new Set(categorias);
    if (valor) nombres.add(valor);
    select.replaceChildren(new Option('Selecciona una categoría', ''), ...[...nombres].map(n => new Option(n, n)));
    select.value = valor || '';
  }
  if (puedeEditar) {
    const nueva = elemento('details', alta, '', 'mb-3');
    elemento('summary', nueva, 'Agregar categoría');
    formulario(nueva, 'Nueva categoría', [campo('nombre', 'Nombre de la categoría', {maxLength: 100})], {}, async ({nombre}) => {
      const respuesta = await db.from('categorias_producto').insert({empresa_id: empresaId, nombre});
      if (respuesta.error && respuesta.error.code !== '23505') throw new Error(respuesta.error.message);
      const filas = await resultado(db.from('categorias_producto').select('nombre').eq('empresa_id', empresaId).order('nombre'));
      categorias = filas.map(c => c.nombre);
      const elegida = categorias.find(c => c.toLowerCase() === nombre.toLowerCase());
      for (const select of section.querySelectorAll('select[name="categoria"]')) {
        llenarCategorias(select, alta.contains(select) ? elegida : select.value);
      }
      nueva.querySelector('form').reset();
      nueva.open = false;
      msg(respuesta.error ? 'La categoría ya existe.' : 'Categoría agregada.', 'success');
    });
    for (const [vista, texto] of [['catalogo','Existencias'],['alta','Agregar producto']]) {
      const boton = elemento('button', nav, texto);
      boton.type = 'button';
      boton.dataset.vistaProducto = vista;
      boton.onclick = () => cambiarAlta(vista === 'alta');
    }
    editor(alta);
    cambiarAlta(false);
  } else nav.hidden = true;
  const header = elemento('div', catalogo, '', 'd-flex flex-wrap justify-content-between gap-2 align-items-center mb-3');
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
  if (!puedeEditar) elemento('p', catalogo, 'Inventario en solo lectura.', 'muted');
  const label = elemento('label', catalogo, 'Buscar por nombre o código', 'form-label d-block');
  const search = elemento('input', label, '', 'form-control mt-1');
  search.type = 'search';
  const status = elemento('p', catalogo, '', 'muted small');
  status.setAttribute('role', 'status');
  const list = elemento('div', catalogo);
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
      elemento('p', entry, code + (row.categoria || 'Sin categoría') + ' · Mayor: ' + (row.precio_mayor_centavos == null ? '—' : monedaVenta.format(row.precio_mayor_centavos / 100)) + ' · Cliente final: ' + monedaVenta.format(row.precio_centavos / 100) + ' · ' + total + inactive, 'muted mb-1');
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
    loading = Promise.all([consultarInventario(empresaId, sucursalId), puedeEditar
      ? resultado(db.from('categorias_producto').select('nombre').eq('empresa_id', empresaId).order('nombre')) : []]).then(([rows, opciones]) => {
      categorias = opciones.map(c => c.nombre);
      const select = alta.querySelector('select[name="categoria"]');
      if (select) llenarCategorias(select, select.value);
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
      campo('categoria', 'Categoría', { options: Object.fromEntries([['','Selecciona una categoría'], ...categorias.map(c => [c,c]), ...(row?.categoria ? [[row.categoria,row.categoria]] : [])]) }),
      campo('mayor', 'Precio al por mayor (USD)', { inputMode: 'decimal' }),
      campo('precio', 'Precio al cliente final (USD)', { inputMode: 'decimal' }),
      campo('stock', 'Stock (cantidad)', { inputMode: 'numeric', pattern: '[0-9]{1,10}', initial: '0' }),
      campo('estado', 'Estado', { options: { disponible: 'Activo', inactivo: 'Inactivo' }, initial: 'disponible' })
    ];
    const values = row ? { ...row, mayor: row.precio_mayor_centavos == null ? '' : (row.precio_mayor_centavos / 100).toFixed(2), precio: (row.precio_centavos / 100).toFixed(2), stock: row.existencias,
      estado: row.activo ? 'disponible' : 'inactivo' } : {};
    formulario(container, row ? 'Datos del producto' : 'Nuevo producto', fields, values, async ({ nombre, codigo, categoria, mayor, precio, stock, estado }) => {
      const cents = precioEnCentavos(precio);
      const mayorCentavos = precioEnCentavos(mayor);
      const quantity = Number(stock);
      if (mayorCentavos === null || cents === null || !Number.isInteger(quantity) || quantity < 0 || quantity > 1000000000) {
        throw new Error('Ingresa ambos precios mayores que cero y una cantidad entera de existencias.');
      }
      const payload = { nombre, codigo, categoria, precio_mayor_centavos: mayorCentavos, precio_centavos: cents, existencias: quantity, activo: estado === 'disponible' };
      if (row) {
        let update = db.from('inventario').update(payload).eq('id', row.id).eq('empresa_id', empresaId).eq('sucursal_id', sucursalId)
          .eq('nombre', row.nombre).eq('existencias', row.existencias)
          .eq('precio_centavos', row.precio_centavos).eq('activo', row.activo);
        update = row.codigo === null ? update.is('codigo', null) : update.eq('codigo', row.codigo);
        for (const campo of ['categoria', 'precio_mayor_centavos']) {
          update = row[campo] === null ? update.is(campo, null) : update.eq(campo, row[campo]);
        }
        const saved = await resultado(update.select('id').maybeSingle());
        if (!saved) throw new Error('El producto cambió. Pulsa Actualizar inventario y vuelve a editarlo.');
      } else {
        await resultado(db.from('inventario').insert({ ...payload, empresa_id: empresaId, sucursal_id: sucursalId }));
        container.querySelector('input[name="precio"]').form.reset();
        cambiarAlta(false);
      }
      container.open = false;
      msg(row ? 'Producto actualizado.' : 'Producto agregado al inventario.', 'success');
      await cargar();
    });
  }

  return (abrirAlta) => { cambiarAlta(Boolean(abrirAlta) && puedeEditar); return cargar(); };
}
