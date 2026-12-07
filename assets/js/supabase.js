window.danReady = false;
window.danDB = null;
try {
  const {url, key} = window.DAN_CONFIG || {};
  if (url && key && !url.includes('TU-PROYECTO') && !key.startsWith('TU_') && window.supabase) {
    window.danDB = window.supabase.createClient(url, key);
    window.danReady = true;
  }
} catch (error) { console.error('Error de configuración de Supabase:', error.message); }
