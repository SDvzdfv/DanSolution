const bibliotecasReporte = new Map();

function cargarBibliotecaReporte(paquete, integridad) {
  if (!bibliotecasReporte.has(paquete)) {
    const carga = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/' + paquete;
      script.integrity = integridad;
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = () => { script.remove(); reject(new Error('Biblioteca no disponible')); };
      document.head.append(script);
    }).catch(error => { bibliotecasReporte.delete(paquete); throw error; });
    bibliotecasReporte.set(paquete, carga);
  }
  return bibliotecasReporte.get(paquete);
}

async function exportarExistencias(formato, sucursal, productos) {
  const fecha = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Guayaquil' }).format(new Date());
  const archivo = 'Inventario-' + sucursal.replace(/[^\p{L}\p{N} -]/gu, '_') + '-' + fecha;
  const titulo = 'Inventario de ' + sucursal;
  const campos = ['Código', 'Producto', 'Existencias', 'Cliente final (USD)', 'Estado', 'Categoría', 'Por mayor (USD)'];
  const filas = productos.map(p => [p.codigo || '', p.nombre, p.existencias, p.precio_centavos / 100, p.activo ? 'Activo' : 'Inactivo', p.categoria || '', p.precio_mayor_centavos == null ? '' : p.precio_mayor_centavos / 100]);
  if (formato === 'Excel') {
    await cargarBibliotecaReporte('write-excel-file@2.3.10/bundle/write-excel-file.min.js', 'sha384-sx1t5I8vKJeRWONp/F4FwDa+H2dyqiWVpXSfOECttK7zohWHwaic06rOzeiFOpCg');
    const hoja = [[{value: titulo, fontWeight: 'bold'}], [{value: fecha}], campos.map(value => ({
      value, fontWeight: 'bold', backgroundColor: '#194580', color: '#FFFFFF'
    })), ...filas.map(fila => fila.map((value, i) => ({
      value, type: typeof value === 'number' ? Number : String, ...((i === 3 || i === 6) && typeof value === 'number' ? {format: '0.00'} : {})
    })))];
    await window.writeXlsxFile(hoja, {sheet: 'Inventario', columns: [22,48,16,20,14,24,20].map(width => ({width})), fileName: archivo + '.xlsx'});
    return;
  }
  await cargarPdfReportes();
  const pdf = new window.jspdf.jsPDF({orientation: 'landscape'});
  const tituloLineas = pdf.splitTextToSize(titulo, 180);
  pdf.text(tituloLineas, 14, 18);
  const y = 22 + tituloLineas.length * 7;
  pdf.setFontSize(10);
  pdf.text(fecha, 14, y);
  pdf.autoTable({startY: y + 5, head: [campos], body: filas.map(fila => [
    fila[0], fila[1], String(fila[2]), fila[3].toFixed(2), fila[4], fila[5], typeof fila[6] === 'number' ? fila[6].toFixed(2) : '—'
  ]), headStyles: {fillColor: [25,69,128]}});
  pdf.save(archivo + '.pdf');
}

async function cargarPdfReportes() {
  await cargarBibliotecaReporte('jspdf@3.0.4/dist/jspdf.umd.min.js', 'sha384-5D+9rOA7QhIVVlbglgjfeZ3vcuDz3a+TTrJbV3qiZqHpkTOTowdlTqQXF8E8pw/j');
  await cargarBibliotecaReporte('jspdf-autotable@5.0.2/dist/jspdf.plugin.autotable.min.js', 'sha384-voAWf+DQNBx+Eya8tGEw2DHSo8aPM0bTyJhi+ZbLLfV6HzrvPV/UqIvc3+ULj7bS');
}

function montarAccionesPdf(acciones, turno, usd) {
  const ver = elemento('button', acciones, 'Ver PDF', 'btn btn-outline-primary');
  const descargar = elemento('button', acciones, 'Descargar PDF', 'btn btn-outline-primary');
  const imprimir = elemento('button', acciones, 'Imprimir', 'btn btn-primary');
  ver.type = descargar.type = imprimir.type = 'button';
  const archivo = 'Cierre-caja-' + turno.id + '.pdf';
  let generacion;
  function obtener() {
    if (!generacion) generacion = generarPdfCierre(turno,usd).catch(err=>{generacion=null;throw err;});
    return generacion;
  }
  async function ejecutar(accion) {
    try { await accion(await obtener()); }
    catch(err) { msg('No se pudo generar el PDF: '+err.message,'warning'); }
  }
  async function verPdf() {
    await ejecutar(pdf => {
      const url = URL.createObjectURL(pdf.output('blob'));
      const dialog = elemento('dialog', document.body, '', 'pdf-cierre-caja');
      dialog.setAttribute('aria-label','Reporte PDF de cierre de caja');
      const header = elemento('div',dialog,'','d-flex flex-wrap align-items-center gap-2 mb-2');
      elemento('h2',header,'Reporte de cierre de caja','h5 me-auto mb-0');
      const link = elemento('a',header,'Descargar PDF','btn btn-outline-primary btn-sm');
      link.href=url; link.download=archivo;
      const print = elemento('button',header,'Imprimir','btn btn-primary btn-sm');
      print.type='button'; print.onclick=()=>imprimirReporteCaja(turno,usd);
      const cerrar=elemento('button',header,'Cerrar','btn btn-outline-secondary btn-sm');
      cerrar.type='button'; cerrar.onclick=()=>dialog.close();
      const movil=window.matchMedia('(max-width:767.98px), (pointer: coarse)').matches;
      if(movil) elemento('p',dialog,'Si tu celular no muestra el PDF aquí, usa Descargar PDF o Abrir PDF en otra pestaña.','small muted');
      const iframe=elemento('iframe',dialog);
      iframe.src=url; iframe.title='Vista previa del PDF de cierre';
      const abrir=elemento('a',dialog,'Abrir PDF en otra pestaña','small mt-1');
      abrir.href=url; abrir.target='_blank'; abrir.rel='noopener';
      dialog.onclose=()=>{dialog.remove(); URL.revokeObjectURL(url);};
      dialog.showModal();
    });
  }
  ver.onclick=verPdf;
  descargar.onclick=()=>ejecutar(pdf=>pdf.save(archivo));
  imprimir.onclick=()=>imprimirReporteCaja(turno,usd);
  return {ver:verPdf};
}

function detalleVentasCierre(turno, usd) {
  if (!Array.isArray(turno.ventas)) return [['Detalle no disponible', '', '', '']];
  if (!turno.ventas.length) return [['Turno sin ventas', '', '', '']];
  return turno.ventas.map(venta => [
    fechaVenta.format(new Date(venta.fecha)),
    venta.items.map(item => (item.observacion || item.descripcion) + ' · ' + item.cantidad + ' × ' + usd(item.precio_centavos)).join('\n'),
    pagosVenta[venta.pago] || venta.pago,
    usd(venta.total_centavos)
  ]);
}

function contenidoReporteCaja(turno,usd) {
  const tieneConteo=Boolean(turno.denominaciones && Object.keys(turno.denominaciones).length);
  const monto=v=>v == null ? 'No registrado' : usd(v);
  const cobros=turno.cobros || {};
  const meta=[
    ['Empresa',turno.nombreEmpresa || 'No registrada'],
    ['Sucursal',turno.nombreSucursal || 'No registrada'],
    ['Responsable',turno.nombreResponsable || turno.responsable || 'No registrado'],
    ['Apertura',fechaVenta.format(new Date(turno.apertura))],
    ['Cierre',fechaVenta.format(new Date(turno.cierre))],
    ['Referencia',turno.id]
  ];
  if(turno.referenciaSucursal) meta.splice(2,0,['Origen de sucursal',turno.referenciaSucursal]);
  const tablaConteo=(prefijo,valores)=> {
    let subtotal=0;
    const filas=valores.map(valor=>{
      const n=tieneConteo ? Number(turno.denominaciones[prefijo+valor] ?? 0) : null;
      if(n!==null)subtotal+=n*valor;
      return [usd(valor),n===null?'—':String(n),n===null?'—':usd(n*valor)];
    });
    filas.push(['Subtotal','',tieneConteo?usd(subtotal):'—']);
    return filas;
  };
  const eg=resumenMovimientosCaja(turno.movimientos||[]);
  const movimientos=(turno.movimientos||[]).map(m=>[fechaVenta.format(new Date(m.fecha)),tiposMovCaja[m.tipo]||m.tipo,[m.concepto,m.producto?.descripcion,m.cantidad?'Cantidad: '+m.cantidad:'',m.condicion,m.venta_id?'Venta '+m.venta_id:'',m.comprobante?'Ref. '+m.comprobante:'',...(m.producto?.imeis||[]).map(i=>[i.imei1,i.imei2].filter(Boolean).join(' / '))].filter(Boolean).join('\n'),pagosVenta[m.medio]||'Sin pago',usd(m.monto_centavos)]);
  const diferencia=turno.contado == null || turno.esperado == null ? null : Number(turno.contado)-Number(turno.esperado);
  return {meta,tieneConteo,movimientos,ventas:detalleVentasCierre(turno,usd),monedas:tablaConteo('m',[100,50,25,10,5,1]),billetes:tablaConteo('b',[10000,5000,2000,1000,500,200,100]),
    efectivo:[['Fondo inicial',monto(turno.inicial)],['Egresos en efectivo',usd(eg.efectivo)],['Gastos totales',usd(eg.gastos)],['Reembolsos totales',usd(eg.reembolsos)],['Transferencias netas',usd(Number(cobros.transferencia?.total||0)-eg.transferencia)],['Efectivo esperado',monto(turno.esperado)],['Efectivo contado',monto(turno.contado)],['Diferencia',diferencia===null?'No registrada':diferencia===0?'Caja cuadrada':(diferencia>0?'Sobrante ':'Faltante ')+usd(Math.abs(diferencia))]],
    pagos:[...Object.entries(pagosVenta).map(([medio,nombre])=>[nombre,String(cobros[medio]?.cantidad || 0),usd(cobros[medio]?.total || 0)]),['Total',String(Object.values(cobros).reduce((s,f)=>s+Number(f.cantidad||0),0)),usd(Object.values(cobros).reduce((s,f)=>s+Number(f.total||0),0))]]
  };
}

async function generarPdfCierre(turno,usd) {
  await cargarPdfReportes();
  const r=contenidoReporteCaja(turno,usd);
  const pdf=new window.jspdf.jsPDF({unit:'mm',format:'a4'});
  pdf.setProperties({title:'DanSolutions | Cierre de caja'});
  pdf.setTextColor(20,46,75); pdf.setFontSize(18); pdf.setFont('helvetica','bold'); pdf.text('DanSolutions',14,17);
  pdf.setFontSize(13); pdf.text('Comprobante de cierre de caja',14,25);
  const base={theme:'grid',styles:{fontSize:9,cellPadding:2,textColor:[23,45,70]},headStyles:{fillColor:[25,69,128]},margin:{left:14,right:14}};
  pdf.autoTable({...base,startY:30,body:r.meta,columnStyles:{0:{cellWidth:38,fontStyle:'bold'}}});
  let y=pdf.lastAutoTable.finalY+4;
  if(!r.tieneConteo){pdf.setFontSize(9);pdf.setFont('helvetica','normal');pdf.text('Desglose de denominaciones no registrado en este cierre.',14,y);y+=5;}
  const lado=88;
  pdf.autoTable({...base,startY:y,tableWidth:lado,margin:{left:14,right:108},head:[['Monedas','Cantidad','Importe']],body:r.monedas});
  const finMonedas=pdf.lastAutoTable.finalY;
  pdf.autoTable({...base,startY:y,tableWidth:lado,margin:{left:108,right:14},head:[['Billetes','Cantidad','Importe']],body:r.billetes});
  y=Math.max(finMonedas,pdf.lastAutoTable.finalY)+5;
  pdf.autoTable({...base,startY:y,head:[['Resumen de efectivo','Valor']],body:r.efectivo});
  pdf.autoTable({...base,startY:pdf.lastAutoTable.finalY+4,head:[['Método de pago','Ventas','Total']],body:r.pagos});
  pdf.autoTable({...base,startY:pdf.lastAutoTable.finalY+4,head:[['Fecha de venta','Detalle de productos','Pago','Total']],body:r.ventas});
  if(r.movimientos.length)pdf.autoTable({...base,startY:pdf.lastAutoTable.finalY+4,head:[['Fecha','Movimiento','Detalle','Medio','Valor']],body:r.movimientos});
  return pdf;
}

function imprimirReporteCaja(turno,usd) {
  const ventana=window.open('','_blank');
  if(!ventana){msg('Permite las ventanas emergentes o abre el PDF y usa su opción de impresión.','warning');return;}
  ventana.opener=null;
  const d=ventana.document, r=contenidoReporteCaja(turno,usd);
  d.title='DanSolutions | Cierre de caja';
  const style=d.createElement('style');
  style.textContent='@page{size:A4;margin:12mm}body{font:11px Arial,sans-serif;color:#172d46;margin:16px}h1{font-size:20px;margin:0 0 5px}h2{font-size:15px;margin:0 0 10px}table{border-collapse:collapse;width:100%;margin-bottom:10px;break-inside:avoid}td{white-space:pre-line}th,td{padding:4px 6px;border:1px solid #bccbda;text-align:left}th{background:#194580;color:#fff;print-color-adjust:exact;-webkit-print-color-adjust:exact}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}button{padding:8px 14px;margin:8px 0}@media print{button{display:none}body{margin:0}}';
  d.head.append(style);
  function el(tag,parent,txt){const e=d.createElement(tag);if(txt!==undefined)e.textContent=txt;parent.append(e);return e;}
  el('h1',d.body,'DanSolutions');el('h2',d.body,'Comprobante de cierre de caja');
  const btn=el('button',d.body,'Imprimir');btn.onclick=()=>ventana.print();
  function tabla(parent,headers,filas){const t=el('table',parent);if(headers){const tr=el('tr',el('thead',t));headers.forEach(h=>el('th',tr,h));}const tb=el('tbody',t);filas.forEach(f=>{const tr=el('tr',tb);f.forEach(v=>el('td',tr,String(v)));});}
  tabla(d.body,null,r.meta);
  if(!r.tieneConteo)el('p',d.body,'Desglose de denominaciones no registrado en este cierre.');
  const grid=el('div',d.body);grid.className='grid';
  tabla(grid,['Monedas','Cantidad','Importe'],r.monedas);tabla(grid,['Billetes','Cantidad','Importe'],r.billetes);
  tabla(d.body,['Resumen de efectivo','Valor'],r.efectivo);tabla(d.body,['Método de pago','Ventas','Total'],r.pagos);
  el('h2',d.body,'Detalle de ventas');
  tabla(d.body,['Fecha de venta','Detalle de productos','Pago','Total'],r.ventas);
  if(r.movimientos.length){el('h2',d.body,'Gastos y devoluciones');tabla(d.body,['Fecha','Movimiento','Detalle','Medio','Valor'],r.movimientos);}
  ventana.focus();ventana.setTimeout(()=>ventana.print(),150);
}
