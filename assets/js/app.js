const $ = s => document.querySelector(s);
const db = window.danDB;
const msg = (text, type = 'info') => {
  const el = $('#message');
  if (el) {
    el.textContent = text;
    el.className = `alert alert-${type}`;
    el.hidden = false;
  }
};
async function init() {
  if (!window.danReady) {
    msg('Configura la URL y la clave pública en assets/js/config.js.', 'warning');
    return;
  }
  const { data: { session }, error } = await db.auth.getSession();
  if (error) { msg(error.message, 'danger'); return; }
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
    const recovery = $('#recuperarForm');
    recovery.onsubmit = async event => {
      event.preventDefault();
      const button = recovery.querySelector('button');
      const feedback = $('#mensajeRecuperar');
      button.disabled = true;
      try {
        const email = $('#emailRecuperar').value.trim();
        const redirectTo = new URL('recuperar.html', location.href).href;
        const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo });
        feedback.textContent = error
          ? 'No se pudo solicitar el enlace en este momento.'
          : 'Si el correo tiene una cuenta habilitada, revisa tu bandeja de entrada.';
      } catch {
        feedback.textContent = 'No se pudo conectar. Vuelve a intentarlo.';
      } finally {
        button.disabled = false;
      }
    };
    return;
  }
  if (!session) { location.replace('index.html'); return; }
  $('#emailLabel').textContent = session.user.email || 'Usuario';
  $('#logout').onclick = async () => {
    const { error } = await db.auth.signOut();
    if (error) { msg('No se pudo cerrar sesión.', 'danger'); return; }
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
