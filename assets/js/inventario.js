function esCategoriaCelular(categoria) {
  return ['celular', 'celulares', 'telefono', 'telefonos'].includes(normalizarBusqueda(categoria));
}

async function consultarCategorias(empresaId) {
  const filas=await resultado(db.from('categorias_producto').select('nombre').eq('empresa_id',empresaId).order('nombre'));
  return filas.map(c=>c.nombre);
}
async function registrarCategoria(empresaId,nombre) {
  const respuesta=await db.from('categorias_producto').insert({empresa_id:empresaId,nombre});
  if(respuesta.error&&respuesta.error.code!=='23505')throw new Error(respuesta.error.message);
  return {categorias:await consultarCategorias(empresaId),existente:Boolean(respuesta.error)};
}
function montarCategorias(parent,empresaId,puedeEditar) {
  const section=elemento('section',parent);section.dataset.vista='categorias';
  elemento('h2',section,'Categorías de productos','h5');
  const lista=elemento('ul',section,'','list-group mb-3');
  const estado=elemento('p',section,'','muted small');estado.setAttribute('role','status');
  let version=0;
  function pintar(nombres){
    lista.replaceChildren();
    for(const nombre of nombres)elemento('li',lista,nombre,'list-group-item');
    estado.textContent=nombres.length?nombres.length+' categorías':'Todavía no hay categorías.';
  }
  async function cargar(){
    const actual=++version;estado.textContent='Consultando categorías…';
    try{const nombres=await consultarCategorias(empresaId);if(actual===version)pintar(nombres);}
    catch(e){if(actual===version)estado.textContent=e.message;}
  }
  if(puedeEditar){
    const alta=elemento('div',section);
    formulario(alta,'Agregar categoría',[campo('nombre','Nombre de la categoría',{maxLength:100})],{},async({nombre})=>{
      const {categorias,existente}=await registrarCategoria(empresaId,nombre);
      version++;pintar(categorias);alta.querySelector('form').reset();
      msg(existente?'La categoría ya existe.':'Categoría agregada.','success');
    });
  }
  return cargar;
}

async function consultarInventario(empresaId, sucursalId) {
  const all = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const page = await resultado(db.from('inventario')
      .select('id,nombre,codigo,categoria,precio_mayor_centavos,precio_centavos,existencias,activo,imeis,imeis_vendidos')
      .eq('empresa_id', empresaId).eq('sucursal_id', sucursalId).order('nombre').order('id').range(offset, offset + size - 1));
    all.push(...page);
    if (page.length < size) return all;
  }
}

function montarInventario(parent, empresaId, puedeEditar, sucursales, manager) {
  const section = elemento('section', parent, '', 'border-top border-secondary pt-3 mb-4');
  section.dataset.vista = manager ? 'inventario altaProducto' : 'inventario';
  if (!sucursales.length) {
    elemento('p', section, manager ? 'Registra una sucursal o solicita su asignación para gestionar el inventario.' : 'Pide al administrador que te asigne una sucursal.');
    return () => {};
  }
  const label = elemento('label', section, 'Inventario de la sucursal', 'form-label');
  const selector = elemento('select', label, '', 'form-select');
  selector.disabled = !manager;
  for (const local of sucursales) selector.add(new Option(local.nombre, local.id));
  if (sucursales.length === 1) label.hidden = true;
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
  const catalogo = elemento('div', section);
  const alta = elemento('div', section);
  alta.hidden = true;
  function cambiarAlta(abierto) {
    catalogo.hidden = abierto;
    alta.hidden = !abierto;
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
      const registro=await registrarCategoria(empresaId,nombre);
      categorias = registro.categorias;
      const elegida = categorias.find(c => c.toLowerCase() === nombre.toLowerCase());
      for (const select of section.querySelectorAll('select[name="categoria"]')) {
        llenarCategorias(select, alta.contains(select) ? elegida : select.value);
        select.dispatchEvent(new Event('change'));
      }
      nueva.querySelector('form').reset();
      nueva.open = false;
      msg(registro.existente ? 'La categoría ya existe.' : 'Categoría agregada.', 'success');
    });
    editor(alta);
    cambiarAlta(false);
  } else elemento('p', alta, 'No se pueden agregar productos a esta sucursal en este momento.', 'muted');
  const header = elemento('div', catalogo, '', 'd-flex flex-wrap justify-content-between gap-2 align-items-center mb-3');
  elemento('h2', header, 'Stock de productos', 'h5 mb-0');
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
  const label = elemento('label', catalogo, 'Buscar por nombre, código o IMEI', 'form-label d-block');
  const search = elemento('input', label, '', 'form-control mt-1');
  search.type = 'search';
  const status = elemento('p', catalogo, '', 'muted small');
  status.setAttribute('role', 'status');
  const filtros = elemento('div',catalogo,'','d-flex flex-wrap gap-2 mb-2');
  const categoriaFiltro=elemento('select',elemento('label',filtros,'Categoría','form-label flex-fill'),'', 'form-select');
  categoriaFiltro.add(new Option('Todas',''));
  const estadoFiltro=elemento('select',elemento('label',filtros,'Estado','form-label flex-fill'),'', 'form-select');
  for(const [valor,nombre] of [['','Todos'],['activo','Activo'],['inactivo','Inactivo']])estadoFiltro.add(new Option(nombre,valor));
  const list = elemento('div', catalogo, '', 'table-responsive dan-stock-table');
  const pie=elemento('div',catalogo,'','d-flex justify-content-between align-items-center gap-2 mt-2');
  const anterior=elemento('button',pie,'Anterior','btn btn-outline-primary btn-sm');
  const indicador=elemento('span',pie,'','small muted');
  const siguiente=elemento('button',pie,'Siguiente','btn btn-outline-primary btn-sm');
  anterior.type=siguiente.type='button';
  let productos = [];
  let loading;
  let pagina=0;
  const tamano=50;
  const filtrar=()=>{pagina=0;mostrar();};
  search.oninput = categoriaFiltro.onchange = estadoFiltro.onchange = filtrar;
  anterior.onclick=()=>{pagina=Math.max(0,pagina-1);mostrar();};
  siguiente.onclick=()=>{pagina++;mostrar();};

  function mostrar() {
    list.replaceChildren();
    const query = normalizarBusqueda(search.value);
    const visible = productos.filter(row => (!categoriaFiltro.value||row.categoria===categoriaFiltro.value) && (!estadoFiltro.value || row.activo===(estadoFiltro.value==='activo')) && normalizarBusqueda(row.nombre + ' ' + (row.codigo || '') + ' ' + (row.imeis || []).flatMap(p => [p.imei1,p.imei2]).join(' ')).includes(query));
    pagina=Math.min(pagina,Math.max(0,Math.ceil(visible.length/tamano)-1));
    status.textContent = visible.length ? visible.length + ' de '+productos.length+' productos'
      : productos.length ? 'No hay productos que coincidan con la búsqueda.' : 'Todavía no hay productos.';
    pie.hidden=visible.length<=tamano;
    anterior.disabled=pagina===0;
    siguiente.disabled=(pagina+1)*tamano>=visible.length;
    indicador.textContent='Página '+(pagina+1)+' de '+Math.max(1,Math.ceil(visible.length/tamano));
    if(!visible.length)return;
    const tabla=elemento('table',list,'','table align-middle table-hover');
    tabla.setAttribute('role','table');
    const cabecera=elemento('thead',tabla);cabecera.setAttribute('role','rowgroup');
    const tr=elemento('tr',cabecera);tr.setAttribute('role','row');
    const columnas=['Código','Producto','Categoría','Mayor','Cliente final','Stock','Estado','Acciones'];
    for(const nombre of columnas){
      const th=elemento('th',tr,nombre);th.scope='col';th.setAttribute('role','columnheader');
    }
    const cuerpo=elemento('tbody',tabla);cuerpo.setAttribute('role','rowgroup');
    for (const row of visible.slice(pagina*tamano,(pagina+1)*tamano)) {
      const entry=elemento('tr',cuerpo,'','dan-stock-producto');
      entry.setAttribute('role','row');
      elemento('td',entry,row.codigo || '—','text-break');
      const producto=elemento('td',entry,'','text-break');
      elemento('strong',producto,row.nombre);
      elemento('td',entry,row.categoria||'Sin categoría');
      elemento('td',entry,row.precio_mayor_centavos == null ? '—' : monedaVenta.format(row.precio_mayor_centavos/100),'text-nowrap');
      elemento('td',entry,monedaVenta.format(row.precio_centavos/100),'text-nowrap');
      elemento('td',entry,String(row.existencias),row.existencias<=5?'fw-semibold text-warning-emphasis':'fw-semibold');
      const estado=elemento('td',entry);
      elemento('span',estado,row.activo?'Activo':'Inactivo',row.activo?'badge text-bg-success':'badge text-bg-secondary');
      const acciones=elemento('td',entry,'','text-nowrap');
      [...entry.cells].forEach((celda,n)=>{celda.dataset.label=columnas[n];celda.setAttribute('role','cell');});
      const celular=esCategoriaCelular(row.categoria);
      if(!celular&&!puedeEditar){acciones.textContent='—';continue;}
      const detalles=elemento('tr',cuerpo,'','dan-stock-detalles');detalles.hidden=true;
      detalles.setAttribute('role','row');
      const contenedor=elemento('td',detalles);contenedor.colSpan=8;contenedor.setAttribute('role','cell');contenedor.setAttribute('aria-colspan','8');
      const boton=elemento('button',acciones,puedeEditar?'Ver / editar':'Ver IMEI','btn btn-outline-primary btn-sm');
      boton.type='button';boton.setAttribute('aria-expanded','false');
      let creado=false;
      boton.onclick=()=>{
        detalles.hidden=!detalles.hidden;boton.setAttribute('aria-expanded',String(!detalles.hidden));
        if(detalles.hidden||creado)return;creado=true;
        if(celular){
          const pares=row.imeis||[];
          const vendidos=new Set((row.imeis_vendidos||[]).map(p=>p.imei1+'|'+p.imei2));
          const pendientes=Math.max(0,row.existencias-pares.length+vendidos.size);
          if(pendientes)elemento('p',contenedor,pendientes+' celular(es) pendientes de registrar IMEI.','text-warning-emphasis small mb-1');
          const imeis=elemento('details',contenedor,'','mb-2');
          elemento('summary',imeis,'IMEI registrados: '+pares.length);
          if(!pares.length)elemento('p',imeis,'Todavía no hay IMEI registrados.','muted small');
          for(const [i,par] of pares.entries())elemento('p',imeis,'Equipo '+(i+1)+' · IMEI 1: '+par.imei1+' · IMEI 2: '+par.imei2+(vendidos.has(par.imei1+'|'+par.imei2)?' · Vendido':' · Disponible'),'small mb-1 text-break');
        }
        if(puedeEditar)editor(contenedor,row);
      };
    }
  }

  function cargar() {
    if (loading) return loading;
    refresh.disabled = true;
    status.textContent = 'Consultando inventario…';
    loading = Promise.all([consultarInventario(empresaId, sucursalId), puedeEditar
      ? consultarCategorias(empresaId) : []]).then(([rows, opciones]) => {
      categorias = opciones;
      const select = alta.querySelector('select[name="categoria"]');
      if (select) { llenarCategorias(select, select.value); select.dispatchEvent(new Event('change')); }
      productos = rows;
      const valor=categoriaFiltro.value;
      categoriaFiltro.replaceChildren(new Option('Todas',''),...[...new Set(rows.map(r=>r.categoria).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es')).map(n=>new Option(n,n)));
      categoriaFiltro.value=[...categoriaFiltro.options].some(o=>o.value===valor)?valor:'';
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
    const previos = row?.imeis || [];
    const vendidos = row?.imeis_vendidos || [];
    const vendido = par => Boolean(par && vendidos.some(p => p.imei1 === par.imei1 && p.imei2 === par.imei2));
    let paresInputs = [];
    const borradores = previos.map(p => [p.imei1,p.imei2]);
    formulario(container, row ? 'Datos del producto' : 'Nuevo producto', fields, values, async ({ nombre, codigo, categoria, mayor, precio, stock, estado }) => {
      const cents = precioEnCentavos(precio);
      const mayorCentavos = precioEnCentavos(mayor);
      const quantity = Number(stock);
      if (mayorCentavos === null || cents === null || !Number.isInteger(quantity) || quantity < 0 || quantity > 1000000000) {
        throw new Error('Ingresa ambos precios mayores que cero y una cantidad entera de existencias.');
      }
      const payload = { nombre, codigo, categoria, precio_mayor_centavos: mayorCentavos, precio_centavos: cents, existencias: quantity, activo: estado === 'disponible' };
      if (esCategoriaCelular(categoria)) {
        if (quantity > 500 || paresInputs.length > 500) throw new Error('Registra hasta 500 celulares por operación.');
        const pares = paresInputs.map(([a,b]) => ({imei1:a.value.trim(),imei2:b.value.trim()}));
        if (pares.some(p => Boolean(p.imei1) !== Boolean(p.imei2) || (p.imei1 && !/^[0-9]{15}$/.test(p.imei1)) || (p.imei2 && !/^[0-9]{15}$/.test(p.imei2)))) throw new Error('Completa ambos IMEI con 15 dígitos por equipo.');
        const completos = pares.filter(p => p.imei1 && p.imei2);
        if (!row && completos.length !== quantity) throw new Error('Registra los dos IMEI de cada celular nuevo.');
        if (vendidos.some(p => !completos.some(q => q.imei1 === p.imei1 && q.imei2 === p.imei2))) throw new Error('No se pueden modificar los IMEI de equipos vendidos.');
        if (completos.length - vendidos.length > quantity) throw new Error('Hay más celulares con IMEI que unidades en stock. Quita los IMEI de los equipos que ya no están en inventario.');
        const numeros = completos.flatMap(p => [p.imei1,p.imei2]);
        if (new Set(numeros).size !== numeros.length) throw new Error('Hay un IMEI repetido.');
        payload.imeis = completos;
      } else if (previos.length) throw new Error('No puedes cambiar de categoría un producto con IMEI registrados.');
      if (row) {
        let update = db.from('inventario').update(payload).eq('id', row.id).eq('empresa_id', empresaId).eq('sucursal_id', sucursalId)
          .eq('nombre', row.nombre).eq('existencias', row.existencias)
          .eq('precio_centavos', row.precio_centavos).eq('activo', row.activo);
        update = row.codigo === null ? update.is('codigo', null) : update.eq('codigo', row.codigo);
        if (payload.imeis) update = update.eq('imeis', JSON.stringify(previos));
        for (const campo of ['categoria', 'precio_mayor_centavos']) {
          update = row[campo] === null ? update.is(campo, null) : update.eq(campo, row[campo]);
        }
        const saved = await resultado(update.select('id').maybeSingle());
        if (!saved) throw new Error('El producto cambió. Pulsa Actualizar inventario y vuelve a editarlo.');
      } else {
        await resultado(db.from('inventario').insert({ ...payload, empresa_id: empresaId, sucursal_id: sucursalId }));
        form.reset();
        borradores.length = 0;
        paresInputs = [];
        actualizarImeis();
      }
      container.open = false;
      msg(row ? 'Producto actualizado.' : 'Producto agregado al inventario.', 'success');
      await cargar();
    });
    const form = container.querySelector('input[name="precio"]').form;
    const categoria = form.querySelector('[name="categoria"]');
    const stock = form.querySelector('[name="stock"]');
    const grupo = document.createElement('fieldset');
    grupo.className = 'border rounded p-3 mb-3';
    stock.closest('label').after(grupo);
    function actualizarImeis() {
      paresInputs.forEach(([a,b],i) => { borradores[i] = [a.value,b.value]; });
      paresInputs = [];
      grupo.replaceChildren();
      grupo.hidden = !esCategoriaCelular(categoria.value);
      if (grupo.hidden) return;
      elemento('legend', grupo, 'IMEI de los celulares', 'h6');
      const n = Number(stock.value);
      if (!Number.isInteger(n) || n < 0 || n > 500) { elemento('p', grupo, 'Ingresa una cantidad válida de hasta 500 unidades.', 'text-danger'); return; }
      const cantidad = row ? Math.max(n + vendidos.length, previos.length) : n;
      if (cantidad > 500) { elemento('p', grupo, 'Máximo 500 registros por operación.', 'text-danger'); return; }
      elemento('p', grupo, row ? 'Puedes guardar la cantidad y completar los IMEI pendientes después. Para reducir el stock, quita los IMEI de los equipos retirados. Los vendidos no se pueden editar.' : 'Ingresa los dos IMEI de cada equipo (15 dígitos cada uno).', 'muted small');
      const resumen = elemento('p', grupo, '', 'small fw-semibold');
      function actualizarResumen() {
        const completos = paresInputs.filter(([a,b]) => /^[0-9]{15}$/.test(a.value.trim()) && /^[0-9]{15}$/.test(b.value.trim())).length - vendidos.length;
        resumen.textContent = Math.max(0,completos) + ' de ' + n + ' equipos en stock con IMEI · ' + Math.max(0,n-completos) + ' pendientes';
        resumen.classList.toggle('text-danger', completos > n);
      }
      for (let i=0;i<cantidad;i++) {
        const bloque = elemento('div', grupo, '', 'border rounded p-2 mb-2');
        elemento('strong', bloque, 'Celular ' + (i+1), 'small');
        const fila = elemento('div', bloque, '', 'row g-2');
        const bloqueado = vendido(previos[i]);
        const obligatorio = !row || bloqueado;
        if (bloqueado) elemento('span', bloque, ' · Vendido', 'text-secondary small');
        paresInputs.push([0,1].map(j => {
          const label = elemento('label', fila, 'IMEI ' + (j+1), 'col-12 col-sm-6 small');
          const input = elemento('input', label, '', 'form-control form-control-sm');
          Object.assign(input,{type:'text',inputMode:'numeric',maxLength:15,pattern:'[0-9]{15}',required:obligatorio,readOnly:bloqueado,autocomplete:'off',value:borradores[i]?.[j] || ''});
          input.addEventListener('input', actualizarResumen);
          return input;
        }));
        if (row && !bloqueado) {
          const quitar = elemento('button', bloque, 'Quitar IMEI', 'btn btn-sm btn-outline-secondary mt-2');
          quitar.type = 'button';
          quitar.onclick = () => {
            if (paresInputs[i].some(input => input.value) && !window.confirm('¿Quitar este par de IMEI del inventario?')) return;
            paresInputs[i].forEach(input => { input.value = ''; });
            actualizarResumen();
          };
        }
      }
      actualizarResumen();
    }
    categoria.addEventListener('change', actualizarImeis);
    stock.addEventListener('input', actualizarImeis);
    actualizarImeis();
  }

  return (abrirAlta) => { cambiarAlta(Boolean(abrirAlta)); return cargar(); };
}
