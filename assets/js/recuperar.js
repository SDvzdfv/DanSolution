(() => {
  const params = new URLSearchParams(location.hash.slice(1));
  const expected = params.get('access_token');
  const type = params.get('type');

  document.addEventListener('DOMContentLoaded', async () => {
    const status = document.querySelector('#estadoRecuperar');
    const form = document.querySelector('#formRecuperar');
    const client = window.danDB;
    const invalid = 'Este enlace ya no es válido. Solicita uno nuevo desde DanSolutions.';
    try {
      if (!client || !expected || !['recovery', 'invite'].includes(type)) {
        status.textContent = invalid;
        return;
      }
      const { data, error } = await client.auth.getSession();
      if (error || data.session?.access_token !== expected) {
        status.textContent = invalid;
        return;
      }
      const account = data.session.user.id;
      history.replaceState(null, '', location.pathname);
      status.textContent = 'Define una contraseña de al menos 12 caracteres.';
      form.hidden = false;
      form.onsubmit = async event => {
        event.preventDefault();
        const password = document.querySelector('#claveNueva').value;
        const confirmation = document.querySelector('#claveConfirmacion').value;
        if (password !== confirmation) {
          status.textContent = 'Las contraseñas deben coincidir.';
          return;
        }
        const button = form.querySelector('button');
        button.disabled = true;
        try {
          const { data: current, error: sessionError } = await client.auth.getSession();
          if (sessionError || current.session?.user.id !== account) {
            status.textContent = invalid;
            return;
          }
          const { error: updateError } = await client.auth.updateUser({ password });
          if (updateError) {
            status.textContent = 'No se pudo guardar la contraseña: ' + updateError.message;
            return;
          }
          form.reset();
          form.hidden = true;
          const { error: signOutError } = await client.auth.signOut({ scope: 'local' });
          status.textContent = signOutError
            ? 'Contraseña guardada. Cierra sesión antes de probarla.'
            : 'Contraseña guardada. Ya puedes iniciar sesión.';
        } catch {
          status.textContent = 'No se pudo conectar. Vuelve a intentarlo.';
        } finally {
          button.disabled = false;
        }
      };
    } catch {
      status.textContent = invalid;
    }
  });
})();
