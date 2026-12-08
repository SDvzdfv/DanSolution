alter table public.ventas
  add column transferencia_origen text,
  add column transferencia_comprobante text,
  add constraint ventas_datos_transferencia check (
    case when pago = 'transferencia' then
      transferencia_origen is not null and length(btrim(transferencia_origen)) between 1 and 120 and transferencia_origen ~ '[^[:space:]]'
      and transferencia_comprobante is not null and length(btrim(transferencia_comprobante)) between 1 and 80 and transferencia_comprobante ~ '[^[:space:]]'
    else transferencia_origen is null and transferencia_comprobante is null end
  ) not valid;
grant insert (transferencia_origen,transferencia_comprobante) on public.ventas to authenticated;