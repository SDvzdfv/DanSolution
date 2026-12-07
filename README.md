# DanSolutions

Abre la carpeta con Live Server en Visual Studio Code. La página inicial usa
Supabase Auth y requiere un usuario creado en el proyecto DanSolutions.

El superadministrador puede registrar empresas y gestionar una licencia por
empresa cliente. Para renovar una licencia, actualiza su fecha de vencimiento
en el panel. Las empresas de demostración no requieren licencia.

El frontend usa la clave publicable de Supabase. Las políticas RLS controlan
quién puede consultar y modificar empresas y licencias.
