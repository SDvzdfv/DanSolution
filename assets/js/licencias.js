function iniciarLicencias(db, empresas) {
  const section = document.querySelector('#superLicencias');
  const selector = section.querySelector('#licenciaEmpresa');
  const estado = section.querySelector('#licenciaEstado');
  const mensaje = section.querySelector('#licenciaMensaje');
  const form = section.querySelector('form');
  const guardar = form.querySelector('button[type="submit"]');
  const campos = ['fecha_inicio', 'fecha_vencimiento', 'limite_usuarios',
    'limite_sucursales', 'limite_empresas', 'estado'];
  let licencia = null;

  function mostrarMensaje(texto, tipo) {
    mensaje.textContent = texto;
    mensaje.className = `alert alert-${tipo}`;
    mensaje.hidden = !texto;
  }

  function mostrarLicencia() {
    const hoy = new Date().toISOString().slice(0, 10);
    const valores = licencia || {
      fecha_inicio: hoy, fecha_vencimiento: '', limite_usuarios: 5,
      limite_sucursales: 1, limite_empresas: 1, estado: 'activa'
    };
    for (const campo of campos) form.elements.namedItem(campo).value = valores[campo];
    let texto = 'Sin licencia';
    if (licencia) {
      if (licencia.estado === 'suspendida') texto = 'Deshabilitada';
      else if (licencia.fecha_vencimiento < hoy) texto = 'Vencida';
      else if (licencia.fecha_inicio > hoy) texto = 'Pendiente de inicio';
      else texto = 'Vigente';
    }
    estado.textContent = texto;
    form.hidden = false;
  }

  for (const empresa of empresas) selector.add(new Option(empresa.nombre, empresa.id));
  selector.disabled = empresas.length === 0;
  section.hidden = false;

  selector.addEventListener('change', async () => {
    form.hidden = true;
    licencia = null;
    estado.textContent = '';
    mostrarMensaje('', 'info');
    const empresa = empresas.find(item => item.id === selector.value);
    if (!empresa) return;
    if (empresa.tipo === 'demo') {
      estado.textContent = 'Empresa demo · no requiere licencia';
      return;
    }

    selector.disabled = true;
    estado.textContent = 'Consultando licencia…';
    try {
      const { data, error } = await db.from('licencias')
        .select(['id', ...campos].join(',')).eq('empresa_id', empresa.id).maybeSingle();
      if (error) throw error;
      licencia = data;
      mostrarLicencia();
    } catch (error) {
      estado.textContent = '';
      mostrarMensaje('No se pudo consultar la licencia. ' + error.message, 'danger');
    } finally {
      selector.disabled = false;
    }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (guardar.disabled || form.hidden) return;
    const valores = Object.fromEntries(new FormData(form));
    if (valores.fecha_vencimiento < valores.fecha_inicio) {
      mostrarMensaje('La fecha de vencimiento debe ser igual o posterior a la de inicio.', 'warning');
      return;
    }
    for (const campo of ['limite_usuarios', 'limite_sucursales', 'limite_empresas']) {
      valores[campo] = Number(valores[campo]);
    }

    selector.disabled = guardar.disabled = true;
    try {
      const tabla = db.from('licencias');
      const consulta = licencia
        ? tabla.update(valores).eq('id', licencia.id)
        : tabla.insert({ ...valores, empresa_id: selector.value });
      const { data, error } = await consulta.select(['id', ...campos].join(',')).single();
      if (error) throw error;
      licencia = data;
      mostrarLicencia();
      mostrarMensaje('Licencia guardada correctamente.', 'success');
    } catch (error) {
      mostrarMensaje('No se pudo guardar la licencia. ' + error.message, 'danger');
    } finally {
      selector.disabled = guardar.disabled = false;
    }
  });
}
