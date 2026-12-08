function montarInicio(parent,empresa,nombre,sucursales,usuario,manager) {
  const vista=elemento('section',parent); vista.dataset.vista='inicio';
  elemento('h2',vista,nombre,'h5 mb-3');
  const resumen=elemento('dl',vista,'','cupos mb-3');
  const nota=elemento('p',vista,'','muted small'); nota.setAttribute('role','status');
  const actualizar=elemento('button',vista,'Actualizar resumen','btn btn-outline-primary btn-sm'); actualizar.type='button';
  let version=0;
  async function cargar(){
    const actual=++version; actualizar.disabled=true; nota.textContent='Consultando indicadores…';
    const hoy=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Guayaquil'}).format(new Date());
    try {
      const [ventas,cajas,stock]=await Promise.all([
        resultado(db.rpc('dan_reporte_ventas_sucursal',{p_empresa:empresa,p_desde:hoy,p_hasta:hoy,p_sucursal:null})),
        manager ? resultado(db.rpc('dan_supervision_cajas',{p_empresa:empresa,p_sucursal:null,p_estado:'abiertas',p_offset:0})) : resultado(db.from('cajas').select('id').eq('empresa_id',empresa).eq('responsable',usuario).is('cierre',null)),
        listado(db.from('inventario').select('id',{count:'exact',head:true}).eq('empresa_id',empresa).eq('activo',true).lte('existencias',5))
      ]);
      if(actual!==version)return;
      resumen.replaceChildren();
      const total=ventas.reduce((s,f)=>s+Number(f.total||0),0);
      const cantidad=ventas.reduce((s,f)=>s+Number(f.operaciones||0),0);
      for(const [etiqueta,valor] of [['Ventas de hoy',monedaVenta.format(total/100)],['Operaciones de hoy',cantidad],['Cajas abiertas',manager&&cajas.length===100?'100 o más':cajas.length],['Productos con stock ≤ 5',stock.count],['Sucursales activas',sucursales.filter(s=>s.estado==='activa').length]]){
        const bloque=elemento('div',resumen,'','cupo'); elemento('dt',bloque,etiqueta); elemento('dd',bloque,String(valor),'mb-0');
      }
      nota.textContent='Indicadores de las operaciones y sucursales autorizadas.';
    }catch(e){if(actual===version)nota.textContent='No se pudo cargar el resumen: '+e.message;}
    finally{if(actual===version)actualizar.disabled=false;}
  }
  actualizar.onclick=cargar; return cargar;
}
