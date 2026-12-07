alter policy "Usuarios consultan su licencia" on public.licencias using (public.es_administrador_empresa(empresa_id));
alter policy "Usuarios consultan su licencia" on public.licencias rename to "Administradores consultan su licencia";
