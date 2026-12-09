const $ = s => document.querySelector(s);
const db = window.danDB;
let avisoTimer;
const msg = (text, type = 'info') => {
  const el = $('#message');
  if (!el) return;
  clearTimeout(avisoTimer);
  el.replaceChildren();
  el.className = `alert alert-${type}`;
  el.setAttribute('role', type === 'danger' ? 'alert' : 'status');
  if (document.body.dataset.page === 'dashboard') {
    document.body.append(el);
    el.style.cssText = 'position:fixed;bottom:max(16px,env(safe-area-inset-bottom));right:16px;left:auto;top:auto;width:min(420px,calc(100vw - 32px));max-width:calc(100vw - 32px);z-index:11000;display:flex;align-items:center;gap:12px;box-shadow:0 6px 24px #0003;margin:0;';
    const contenido = document.createElement('span');
    contenido.style.flex = '1';
    contenido.textContent = text;
    const cerrar = document.createElement('button');
    cerrar.type = 'button';
    cerrar.className = 'btn-close';
    cerrar.setAttribute('aria-label','Cerrar notificación');
    cerrar.onclick = () => { clearTimeout(avisoTimer); el.hidden = true; el.style.display = 'none'; };
    el.append(contenido,cerrar);
    avisoTimer = setTimeout(cerrar.onclick, type === 'danger' ? 10000 : 5500);
  } else {
    el.textContent = text;
  }
  el.hidden = false;
};
window.addEventListener('dan:sesion', event => msg(event.detail, 'warning'));
async function init() {
  const toggle = $('#mostrarClave');
  if (toggle) toggle.onclick = () => {
    const campo = $('#password');
    const mostrar = campo.type === 'password';
    campo.type = mostrar ? 'text' : 'password';
    toggle.setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
    toggle.classList.toggle('visible-clave', mostrar);
  };
  if (!window.danReady) {
    msg('Configura la URL y la clave pública en assets/js/config.js.', 'warning');
    return;
  }
  const { data: { session }, error } = await db.auth.getSession();
  if (error) { msg('No se pudo recuperar la sesión. Comprueba tu conexión o vuelve a iniciar sesión.', 'danger'); if(document.body.dataset.page==='dashboard' && ['session_not_found','refresh_token_not_found','refresh_token_already_used'].includes(error.code)) location.replace('index.html'); return; }
  const page = document.body.dataset.page;
  if (page === 'login') {
    if (session) { location.replace('dashboard.html'); return; }
    $('#loginForm').addEventListener('submit', async e => {
      e.preventDefault();
      const btn = $('#loginBtn');
      btn.disabled = true;
      const { error } = await db.auth.signInWithPassword({
        email: $('#email').value.trim(),
        password: $('#password').value
      });
      btn.disabled = false;
      if (error) {
        msg('No se pudo iniciar sesión. Revisa las credenciales.', 'danger');
        return;
      }
      location.replace('dashboard.html');
    });
    return;
  }
  if (!session) { location.replace('index.html'); return; }
  $('#emailLabel').textContent = session.user.email || 'Usuario';
  $('#logout').onclick = async () => {
    const { error } = await db.auth.signOut({scope:'local'});
    if (error) { const {data}=await db.auth.getSession(); if(data?.session) { msg('No se pudo cerrar sesión. Revisa la conexión e inténtalo de nuevo.', 'danger'); return; } }
    location.replace('index.html');
  };
  const pending = await db.rpc('dan_cambio_inicial_pendiente');
  if (pending.error) {
    msg('No se pudo verificar el acceso. Recarga la página para reintentar.', 'danger');
    return;
  }
  if (pending.data) {
    $('#primerAcceso').hidden = false;
    $('#nuevaClave').focus();
    $('#claveInicial').onsubmit = async event => {
      event.preventDefault();
      const password = $('#nuevaClave').value;
      const feedback = $('#estadoClave');
      if (password !== $('#confirmarClave').value) {
        feedback.textContent = 'Las contraseñas deben coincidir.';
        return;
      }
      const button = event.currentTarget.querySelector('button');
      button.disabled = true;
      try {
        const { error } = await db.auth.updateUser({ password });
        if (error) {
          feedback.textContent = error.code === 'same_password'
            ? 'Elige una contraseña diferente de la temporal.'
            : 'No se pudo guardar la contraseña. Revisa la sesión e inténtalo de nuevo.';
          return;
        }
        location.reload();
      } catch {
        feedback.textContent = 'No se pudo confirmar el cambio. Revisa tu conexión.';
      } finally { button.disabled = false; }
    };
    return;
  }
  $('#panelPrincipal').hidden = false;
  await abrirGestion(session.user);
}
document.addEventListener('DOMContentLoaded', () => init().catch(error => msg(error.message, 'danger')));
