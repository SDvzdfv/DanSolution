function montarCajaReportes(parent, empresa, usuario, vigente) {
  const caja = elemento('section', parent);
  caja.dataset.vista = 'caja';
  const reportes = elemento('section', parent);
  reportes.dataset.vista = 'reportes';
  const usd = cents => monedaVenta.format(Number(cents) / 100);
  let version = 0;

  async function cargarCaja() {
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
      if (abierta || vigente) {
        const form = elemento('form', caja, '', 'panel mb-3');
        const label = elemento('label', form, abierta ? 'Efectivo contado en caja (USD)' : 'Efectivo inicial (USD)', 'form-label');
        const input = elemento('input', label, '', 'form-control mt-1');
        Object.assign(input, { type: 'number', min: '0', max: '999999999.99', step: '0.01', required: true });
        const btn = elemento('button', form, abierta ? 'Confirmar cierre' : 'Abrir caja', 'btn btn-primary d-block');
        const feedback = elemento('p', form, '', 'mt-2');
        feedback.setAttribute('role', 'status');
        form.onsubmit = async event => {
          event.preventDefault();
          const monto = Math.round(input.valueAsNumber * 100);
          if (abierta && !window.confirm('¿Cerrar esta caja con ' + usd(monto) + ' contados?')) return;
          btn.disabled = true;
          try {
            await resultado(abierta ? db.rpc('dan_cerrar_caja', {p_caja: abierta.id, p_contado: monto})
              : db.rpc('dan_abrir_caja', {p_empresa: empresa, p_inicial: monto}));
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
      const filas = await resultado(db.rpc('dan_reporte_ventas', { p_empresa: empresa, p_desde: desde.value, p_hasta: hasta.value }));
      if (actual !== consulta) return;
      const total = filas.reduce((sum, f) => sum + Number(f.total), 0);
      const cantidad = filas.reduce((sum, f) => sum + Number(f.operaciones), 0);
      resumen.replaceChildren();
      elemento('h2', resumen, cantidad + ' ventas · ' + usd(total), 'h5');
      for (const f of filas) elemento('p', resumen, pagosVenta[f.medio] + ' · ' + f.operaciones + ' ventas · ' + usd(f.total));
    } catch (error) { if (actual === consulta) resumen.textContent = error.message; }
  }
  form.onsubmit = event => { event.preventDefault(); void cargarReporte(); };
  return { cargarCaja, cargarReporte };
}
