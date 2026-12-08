-- Mantener la estructura antigua para compatibilidad con las migraciones previas.
-- El módulo de negocios se retira; los locales se registran en sucursales.
create policy negocios_archivados_sin_altas on public.empresas_administradas as restrictive for insert to authenticated with check (false);
create policy negocios_archivados_sin_edicion on public.empresas_administradas as restrictive for update to authenticated using (false) with check (false);
create policy negocios_archivados_sin_bajas on public.empresas_administradas as restrictive for delete to authenticated using (false);
