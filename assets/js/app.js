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
  // La interfaz no concede permisos: las políticas RLS son la autoridad.
  const [superResult, membershipResult] = await Promise.all([
    db.rpc('es_superadministrador'),
    db.from('usuarios_empresas')
      .select('empresa_id,rol,estado,empresas(nombre,estado)')
      .eq('usuario_id', session.user.id)
  ]);
  if (superResult.error) {
    msg('No se pudo verificar el rol: ' + superResult.error.message, 'danger');
    return;
  }
  const isSuper = superResult.data === true;
  $('#roleLabel').textContent = isSuper ? 'Superadministrador' : 'Usuario de empresa';
  $('#superInfo').hidden = !isSuper;
  if (isSuper) {
    const section = $('#superEmpresas');
    if (section) {
      section.hidden = false;
      const form = $('#empresaForm');
      $('#crearEmpresa').onclick = () => { form.hidden = false; $('#empresaNombre').focus(); };
      $('#cancelarEmpresa').onclick = () => { form.reset(); form.hidden = true; };
      form.onsubmit = async event => {
        event.preventDefault();
        const nombre = $('#empresaNombre').value.trim();
        const ruc = $('#empresaRuc').value.trim();
        if (!nombre || !/^\d{13}$/.test(ruc)) { msg('Ingresa un nombre y un RUC de 13 dígitos.', 'warning'); return; }
        const btn = $('#guardarEmpresa');
        btn.disabled = true;
        try {
          const {error} = await db.from('empresas').insert({nombre, ruc, estado: 'activa'});
          if (error) { msg(error.message, 'danger'); return; }
          sessionStorage.setItem('danEmpresaCreada', '1');
          location.reload();
        } catch (error) { msg(error.message, 'danger'); }
        finally { btn.disabled = false; }
      };
      if (sessionStorage.getItem('danEmpresaCreada')) {
        sessionStorage.removeItem('danEmpresaCreada');
        msg('Empresa registrada correctamente.', 'success');
      }
      const { data, error } = await db.from('empresas')
        .select('id,nombre,ruc,estado,tipo').order('nombre');
      if (error) {
        $('#listaEmpresas').innerHTML = '<tr><td colspan="3">No se pudieron cargar las empresas.</td></tr>';
        msg('Error consultando empresas: ' + error.message, 'warning');
      } else {
        const empresas = data || [];
        iniciarLicencias(db, empresas);
        $('#totalEmpresas').textContent = `${empresas.length} empresa${empresas.length === 1 ? '' : 's'}`;
        $('#listaEmpresas').innerHTML = empresas.length
          ? empresas.map(e => `<tr><td>${escapeHTML(e.nombre)}</td><td>${escapeHTML(e.ruc || '—')}</td><td>${escapeHTML(e.estado)}</td></tr>`).join('')
          : '<tr><td colspan="3">No hay empresas registradas.</td></tr>';
      }
    }
  }
  if (membershipResult.error) {
    msg('No se pudieron consultar las empresas asignadas: ' + membershipResult.error.message, 'warning');
    return;
  }
  const rows = membershipResult.data || [];
  $('#memberships').innerHTML = rows.length
    ? rows.map(x => `<tr><td>${escapeHTML(x.empresas?.nombre || x.empresa_id)}</td><td>${escapeHTML(x.rol)}</td><td>${escapeHTML(x.estado)}</td><td class="license" data-id="${escapeHTML(x.empresa_id)}">Consultando...</td></tr>`).join('')
    : '<tr><td colspan="4">No tienes empresas asignadas o no hay permisos de lectura.</td></tr>';
  for (const x of rows) {
    const { data, error } = await db.rpc('licencia_vigente', { p_empresa_id: x.empresa_id });
    const cell = [...document.querySelectorAll('.license')].find(e => e.dataset.id === x.empresa_id);
    if (cell) cell.textContent = error ? 'No disponible' : data ? 'Vigente' : 'No vigente · solo lectura';
  }
}
document.addEventListener('DOMContentLoaded', init);
