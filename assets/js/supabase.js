window.danReady = false;
window.danDB = null;

function crearFetchDan(url, obtenerCliente, avisar, fetchBase = window.fetch.bind(window)) {
  const base = new URL(url);
  const ruta = base.pathname.replace(/\/$/,'') + '/rest/v1/';
  let renovacion = null;
  function identidad(token) {
    try {
      const b64 = token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      const datos = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length/4)*4,'=')));
      return datos.sub ? {usuario:datos.sub,sesion:datos.session_id || null} : null;
    } catch { return null; }
  }
  function mismaSesion(tokenA, tokenB) {
    const a=identidad(tokenA), b=identidad(tokenB);
    return Boolean(a&&b&&a.usuario===b.usuario&&a.sesion===b.sesion);
  }
  async function renovar(token) {
    if (renovacion) {
      const siguiente=await renovacion;
      return siguiente&&mismaSesion(token,siguiente)?siguiente:null;
    }
    const tarea=(async()=>{
      try {
        const auth=obtenerCliente()?.auth;
        if(!auth)return null;
        const actual=await auth.getSession();
        const actualToken=actual.data?.session?.access_token;
        if(actual.error||!actualToken||!mismaSesion(token,actualToken))return null;
        if(actualToken!==token)return actualToken;
        const nueva=await auth.refreshSession();
        const nuevoToken=nueva.data?.session?.access_token;
        return !nueva.error&&nuevoToken&&mismaSesion(token,nuevoToken)?nuevoToken:null;
      }catch{return null;}
    })();
    renovacion=tarea;
    try{return await tarea;}finally{if(renovacion===tarea)renovacion=null;}
  }
  async function jwtCaducado(respuesta) {
    if(respuesta.status!==401)return false;
    try {
      const error=await respuesta.clone().json();
      return /^(JWT expired|JWT has expired|JWT expiration is invalid)$/i.test(String(error.message||'').trim()) &&
        (!error.code||['PGRST301','PGRST303'].includes(error.code));
    }catch{return false;}
  }
  async function traducir(respuesta) {
    const mensaje='No se pudo renovar tu sesión. Comprueba tu conexión o vuelve a iniciar sesión. No se guardó esta operación.';
    avisar(mensaje);
    const datos=await respuesta.clone().json();
    const headers=new Headers(respuesta.headers);
    headers.delete('content-length');headers.delete('content-encoding');headers.set('content-type','application/json');
    return new Response(JSON.stringify({...datos,message:mensaje}),{status:respuesta.status,statusText:respuesta.statusText,headers});
  }
  return async function(input, init) {
    const destino=new URL(typeof input==='string'||input instanceof URL?input:input.url,base);
    if(destino.origin!==base.origin||!destino.pathname.startsWith(ruta))return fetchBase(input,init);
    const peticion=new Request(input,init);
    const token=(peticion.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
    if(!identidad(token))return fetchBase(peticion);
    const copia=peticion.clone();
    const respuesta=await fetchBase(peticion);
    if(!await jwtCaducado(respuesta)){if(copia.body)void copia.body.cancel().catch(()=>{});return respuesta;}
    const nuevo=await renovar(token);
    if(!nuevo){if(copia.body)void copia.body.cancel().catch(()=>{});return traducir(respuesta);}
    // Repetir solo un rechazo de autenticación previo a ejecutar SQL.
    const headers=new Headers(copia.headers);
    headers.set('authorization','Bearer '+nuevo);
    const repetida=await fetchBase(new Request(copia,{headers}));
    return await jwtCaducado(repetida)?traducir(repetida):repetida;
  };
}

try {
  const {url,key}=window.DAN_CONFIG||{};
  if(url&&key&&!url.includes('TU-PROYECTO')&&!key.startsWith('TU_')&&window.supabase){
    const avisar=mensaje=>window.dispatchEvent(new CustomEvent('dan:sesion',{detail:mensaje}));
    window.danDB=window.supabase.createClient(url,key,{
      auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:true},
      global:{fetch:crearFetchDan(url,()=>window.danDB,avisar)}
    });
    window.danReady=true;
    let comprobando=false;
    async function comprobarSesion(){
      if(comprobando||document.visibilityState==='hidden'||document.body?.dataset.page!=='dashboard')return;
      comprobando=true;
      try{
        const {data,error}=await window.danDB.auth.getSession();
        if(error||!data?.session)avisar('No se pudo comprobar tu sesión. Revisa la conexión o vuelve a iniciar sesión.');
      }catch{avisar('No se pudo comprobar tu sesión. Revisa la conexión.');}
      finally{comprobando=false;}
    }
    document.addEventListener('visibilitychange',comprobarSesion);
    window.addEventListener('online',comprobarSesion);
    window.addEventListener('focus',comprobarSesion);
    window.danDB.auth.onAuthStateChange((evento)=>{
      if(evento==='SIGNED_OUT'&&document.body?.dataset.page==='dashboard'){
        avisar('Tu sesión terminó. Vuelve a iniciar sesión para continuar.');
      }
    });
  }
}catch(error){console.error('Error de configuración de Supabase:',error.message);}
