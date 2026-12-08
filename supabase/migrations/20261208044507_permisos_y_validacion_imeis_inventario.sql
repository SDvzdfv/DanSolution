grant insert (imeis), update (imeis) on public.inventario to authenticated;
drop trigger dan_validar_imeis on public.inventario;
create trigger dan_validar_imeis before insert or update of imeis, categoria, existencias on public.inventario for each row execute function public.dan_validar_imeis();
