# DanSolutions

Aplicación multiempresa con Bootstrap 5 y Supabase. Sirve la carpeta con un servidor estático y abre `index.html`. En el navegador solo se usa la clave publicable de Supabase.

El superadministrador registra empresas, administra sus licencias y asigna cuentas existentes de Supabase Auth por UUID. Cada administrador gestiona sucursales, empresas administradas y usuarios de su empresa. Las licencias vencidas o deshabilitadas dejan esos módulos en solo lectura. Las empresas demo activas no requieren licencia.

La migración en `supabase/migrations/` amplía el esquema existente. La creación de cuentas de identidad se realiza en Supabase Auth antes de asignarlas desde el panel.
