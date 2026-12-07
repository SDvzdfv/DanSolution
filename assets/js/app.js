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
function escapeHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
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
    return;
  }
  if (!session) { location.replace('index.html'); return; }
  $('#emailLabel').textContent = session.user.email || 'Usuario';
  $('#logout').onclick = async () => {
    const { error } = await db.auth.signOut();
    if (error) { msg('No se pudo cerrar sesión.', 'danger'); return; }
    location.replace('index.html');
  };
  await abrirGestion(session.user);
}
document.addEventListener('DOMContentLoaded', () => init().catch(error => msg(error.message, 'danger')));
