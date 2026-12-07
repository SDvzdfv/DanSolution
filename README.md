# DanSolutions

Frontend conectado al proyecto DanSolutions en Supabase. Para probarlo en local, sirve esta carpeta con Live Server, abre `index.html` e inicia sesión con un usuario existente.

`assets/js/config.js` contiene la URL y la clave publicable del proyecto. Usa únicamente claves publicables en el navegador.

Requiere las tablas empresas y usuarios_empresas, las funciones RPC es_superadministrador y licencia_vigente y permisos RLS existentes. El registro envía nombre, ruc y estado activa; si la base exige otros campos o rechaza el INSERT, revisar el esquema y las políticas sin desactivar RLS. No se han verificado las funciones ni los triggers contra la base real. No incluye migraciones ni copia de la base de datos. El módulo de administración de licencias queda pendiente.

