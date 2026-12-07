const bibliotecasStock = new Map();

function cargarBibliotecaStock(paquete, integridad) {
  if (!bibliotecasStock.has(paquete)) {
    const carga = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/' + paquete;
      script.integrity = integridad;
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = () => { script.remove(); reject(new Error('Biblioteca no disponible')); };
      document.head.append(script);
    }).catch(error => { bibliotecasStock.delete(paquete); throw error; });
    bibliotecasStock.set(paquete, carga);
  }
  return bibliotecasStock.get(paquete);
}

async function exportarExistencias(formato, sucursal, productos) {
  const fecha = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Guayaquil' }).format(new Date());
  const archivo = 'Inventario-' + sucursal.replace(/[^\p{L}\p{N} -]/gu, '_') + '-' + fecha;
  const titulo = 'Inventario de ' + sucursal;
  const campos = ['Código', 'Producto', 'Existencias', 'Cliente final (USD)', 'Estado', 'Categoría', 'Por mayor (USD)'];
  const filas = productos.map(p => [p.codigo || '', p.nombre, p.existencias, p.precio_centavos / 100, p.activo ? 'Activo' : 'Inactivo', p.categoria || '', p.precio_mayor_centavos == null ? '' : p.precio_mayor_centavos / 100]);
  if (formato === 'Excel') {
    await cargarBibliotecaStock('write-excel-file@2.3.10/bundle/write-excel-file.min.js', 'sha384-sx1t5I8vKJeRWONp/F4FwDa+H2dyqiWVpXSfOECttK7zohWHwaic06rOzeiFOpCg');
    const hoja = [[{value: titulo, fontWeight: 'bold'}], [{value: fecha}], campos.map(value => ({
      value, fontWeight: 'bold', backgroundColor: '#194580', color: '#FFFFFF'
    })), ...filas.map(fila => fila.map((value, i) => ({
      value, type: typeof value === 'number' ? Number : String, ...((i === 3 || i === 6) && typeof value === 'number' ? {format: '0.00'} : {})
    })))];
    await window.writeXlsxFile(hoja, {sheet: 'Inventario', columns: [22,48,16,20,14,24,20].map(width => ({width})), fileName: archivo + '.xlsx'});
    return;
  }
  await cargarBibliotecaStock('jspdf@3.0.4/dist/jspdf.umd.min.js', 'sha384-5D+9rOA7QhIVVlbglgjfeZ3vcuDz3a+TTrJbV3qiZqHpkTOTowdlTqQXF8E8pw/j');
  await cargarBibliotecaStock('jspdf-autotable@5.0.2/dist/jspdf.plugin.autotable.min.js', 'sha384-voAWf+DQNBx+Eya8tGEw2DHSo8aPM0bTyJhi+ZbLLfV6HzrvPV/UqIvc3+ULj7bS');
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
