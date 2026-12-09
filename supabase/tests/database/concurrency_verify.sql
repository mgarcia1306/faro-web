do $$
declare v_start timestamptz; v_end timestamptz; v_used integer;
begin
  select fecha_inicio, fecha_fin into v_start, v_end from public.clientes
    where public.faro_normalizar_rut(rut_empresa) = '1234567-4';
  select count(*) into v_used from public.faro_activation_tokens
    where rut_empresa = (select rut_empresa from public.clientes where public.faro_normalizar_rut(rut_empresa) = '1234567-4')
      and used_at is not null;
  if v_start is null or v_end - v_start <> interval '30 days' or v_used <> 1 then
    raise exception 'La activación concurrente no fue atómica';
  end if;
end; $$;
