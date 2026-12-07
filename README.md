# DanSolutions

Aplicación multiempresa con Bootstrap 5 y Supabase. Sirve la carpeta con un servidor estático y abre `index.html`. En el navegador solo se usa la clave publicable de Supabase.

El superadministrador registra empresas, administra sus licencias y crea cuentas y asigna cuentas existentes de Supabase Auth por UUID. Cada administrador gestiona sucursales, empresas administradas y usuarios de su empresa. Las licencias vencidas o deshabilitadas dejan esos módulos en solo lectura. Las empresas demo activas no requieren licencia.

La migración en `supabase/migrations/` amplía el esquema existente. El alta desde el panel usa la Edge Function `dan-crear-usuario`. La función comprueba la sesión, la empresa y la licencia. El administrador debe confirmar el correo y entregar la contraseña inicial de forma privada. El titular puede cambiarla desde su perfil. La función usa el origen público de DanSolutions para CORS.
