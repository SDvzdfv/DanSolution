# DanSolutions

Aplicación multiempresa con Bootstrap 5 y Supabase. Sirve la carpeta con un servidor estático y abre `index.html`. El navegador usa la clave publicable del proyecto.

El superadministrador registra empresas, crea y renueva licencias desde **Licencias de clientes** y puede consultar el **Historial**. Cada administrador gestiona sucursales, negocios y usuarios de su empresa. Los módulos de la empresa quedan en solo lectura cuando vence o se deshabilita la licencia. El superadministrador conserva acceso a la gestión de licencias. Las empresas demo activas operan sin licencia.

El alta usa la Edge Function `dan-crear-usuario`. El administrador puede crear una contraseña inicial o enviar una invitación por correo. El directorio de la empresa permite buscar por nombre, correo e ID. Solo los administradores autorizados consultan ese directorio.

Para invitaciones y recuperación por correo, configura SMTP en Supabase Auth y agrega `https://dansolutions.foamyonyx32.chatgpt.site/recuperar.html` a las URL de redirección permitidas. Verifica ambos flujos con un correo de prueba antes de ofrecerlos a clientes. Las URL y el origen de CORS deben corresponder al sitio publicado.

Las migraciones amplían el esquema existente. La prueba `supabase/tests/piloto_roles.sql` usa datos sintéticos y revierte sus cambios. Para el piloto de navegador, inicia sesión con cuentas de prueba de los tres roles y comprueba el aislamiento de empresas, las licencias vencidas y la entrega de correos.
