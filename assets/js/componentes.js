const estadosEmpresa = { activa: 'Activa', inactiva: 'Inactiva' };
const estadosUsuario = { activo: 'Activo', inactivo: 'Inactivo' };
const roles = { usuario: 'Vendedor', administrador: 'Administrador' };
const campo = (key, label, properties = {}) => ({ key, label, ...properties });
const datosEmpresa = [
  campo('nombre', 'Nombre', { maxLength: 200 }),
  campo('ruc', 'RUC', { maxLength: 13, pattern: '[0-9]{13}', inputMode: 'numeric' }),
  campo('estado', 'Estado', { options: estadosEmpresa, initial: 'activa' })
];

async function resultado(request) {
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data;
}

async function listado(request) {
  const { data, count, error } = await request;
  if (error) throw new Error(error.message);
  return { rows: data, count };
}

function normalizarBusqueda(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function mostrarCupos(parent, license, counts) {
  const list = elemento('dl', parent, '', 'cupos mb-3');
  list.setAttribute('aria-label', 'Uso de la empresa');
  const items = [
    ['Sucursales', counts.branches, license?.limite_sucursales],
    ['Cuentas activas', counts.users, license?.limite_usuarios],
    ['Negocios del cliente', counts.companies, license?.limite_empresas]
  ];
  for (const [label, used, limit] of items) {
    if (used === null) continue;
    const card = elemento('div', list, '', 'cupo');
    elemento('dt', card, label);
    if (limit == null) {
      elemento('dd', card, used + ' en uso', 'mb-1');
      elemento('dd', card, 'Sin límite', 'muted small mb-0');
      continue;
    }
    elemento('dd', card, used + ' de ' + limit + ' en uso', 'mb-1');
    const remaining = limit - used;
    let available = 'Sin cupos disponibles';
    if (remaining > 0) available = remaining === 1 ? '1 cupo disponible' : remaining + ' cupos disponibles';
    if (remaining < 0) available = Math.abs(remaining) + ' por encima del límite';
    elemento('dd', card, available, 'muted small mb-0');
  }
}

function estadoLicenciaCliente(license, today) {
  if (!license) return { label: 'Sin licencia', attention: true };
  if (license.estado === 'suspendida') return { label: 'Deshabilitada', attention: true };
  if (license.fecha_inicio > today) return { label: 'Pendiente de inicio', attention: false };
  if (license.fecha_vencimiento < today) return { label: 'Vencida', attention: true };
  const days = (Date.parse(license.fecha_vencimiento) - Date.parse(today)) / 86400000;
  if (days <= 30) {
    const label = days === 0 ? 'Vence hoy' : days === 1 ? 'Vence mañana' : 'Vence en ' + days + ' días';
    return { label, attention: true };
  }
  return { label: 'Vigente', attention: false };
}

function elemento(tag, parent, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function formulario(parent, title, fields, values, save) {
  const form = elemento('form', parent, '', 'border border-secondary rounded p-3 mb-3');
  elemento('h3', form, title, 'h6');
  const controls = fields.map(field => {
    const label = elemento('label', form, field.label, 'form-label d-block mb-3');
    const input = elemento(field.options ? 'select' : 'input', label, '',
      field.options ? 'form-select mt-1' : 'form-control mt-1');
    if (field.options) {
      for (const [value, name] of Object.entries(field.options)) input.add(new Option(name, value));
    } else {
      input.type = field.type || 'text';
      if (field.maxLength) input.maxLength = field.maxLength;
      if (field.pattern) input.pattern = field.pattern;
      if (field.inputMode) input.inputMode = field.inputMode;
      if (field.type === 'number') { input.min = 1; input.max = 2147483647; }
    }
    input.name = field.key;
    input.required = !field.optional;
    input.value = values[field.key] ?? field.initial ?? '';
    return [field, input];
  });
  const button = elemento('button', form, 'Guardar', 'btn btn-primary btn-sm');
  const feedback = elemento('p', form, '', 'mt-2 mb-0');
  feedback.setAttribute('role', 'status');
  form.onsubmit = async event => {
    event.preventDefault();
    button.disabled = true;
    feedback.textContent = '';
    feedback.className = 'mt-2 mb-0';
    try {
      const payload = Object.fromEntries(controls.map(([field, input]) => [
        field.key, field.type === 'number' ? input.valueAsNumber : input.value.trim() || null
      ]));
      if (controls.some(([field]) => !field.optional && payload[field.key] === null)) {
        throw new Error('Completa los campos obligatorios.');
      }
      await save(payload);
    } catch (error) {
      feedback.textContent = error.message;
      feedback.className = 'alert alert-danger mt-2 mb-0';
      msg(error.message, 'danger');
    } finally {
      button.disabled = false;
    }
  };
}

function seccion(parent, title, rows, fields, options = {}) {
  const section = elemento('section', parent, '', 'border-top border-secondary pt-3 mb-4');
  section.dataset.vista = options.view;
  elemento('h2', section, title, 'h5');
  if (options.add) {
    const details = elemento('details', section, '', 'mb-3');
    if (options.addFormId) details.id = options.addFormId;
    elemento('summary', details, options.addLabel || 'Agregar');
    formulario(details, options.addLabel || 'Nuevo registro', options.addFields || fields, {}, options.add);
  }
  if (!rows.length) {
    elemento('p', section, 'Sin registros.', 'muted');
    return;
  }

  const filters = elemento('div', section, '', 'dan-filtros mb-3');
  const filter = elemento('label', filters, 'Buscar', 'form-label mb-0');
  const search = elemento('input', filter, '', 'form-control mt-1');
  search.type = 'search';
  search.placeholder = options.searchPlaceholder;
  search.value = options.filters.termino || '';
  const selectors = fields.filter(field => field.options).map(field => {
    const label = elemento('label', filters, field.label, 'form-label mb-0');
    const select = elemento('select', label, '', 'form-select mt-1');
    select.add(new Option('Todos', ''));
    for (const [value, name] of Object.entries(field.options)) select.add(new Option(name, value));
    select.value = options.filters[field.key] || '';
    return [field.key, select];
  });
  const feedback = elemento('p', section, '', 'muted small');
  feedback.setAttribute('role', 'status');
  const entries = rows.map(row => {
    const article = elemento('article', section, '', 'border-top border-secondary py-2');
    const summary = fields.map(f => f.options?.[row[f.key]] || row[f.key]).filter(Boolean).join(' · ');
    elemento('p', article, summary, 'mb-1 text-break');
    if (options.edit && (!options.canEdit || options.canEdit(row))) {
      const details = elemento('details', article);
      elemento('summary', details, 'Editar');
      formulario(details, 'Editar registro', options.editFields || fields, row, payload => options.edit(row, payload));
    }
    return { row, article, text: normalizarBusqueda(summary + ' ' + (options.searchValue?.(row) || '')) };
  });

  function filtrar() {
    const query = normalizarBusqueda(search.value);
    options.filters.termino = search.value;
    selectors.forEach(([key, select]) => { options.filters[key] = select.value; });
    let visible = 0;
    for (const { row, article, text } of entries) {
      article.hidden = !text.includes(query) || selectors.some(([key, select]) => select.value && row[key] !== select.value);
      if (!article.hidden) visible++;
    }
    feedback.textContent = visible ? visible + ' de ' + entries.length + ' registros'
      : 'No hay registros que coincidan con los filtros.';
  }
  search.oninput = filtrar;
  selectors.forEach(([, select]) => { select.onchange = filtrar; });
  filtrar();
}

