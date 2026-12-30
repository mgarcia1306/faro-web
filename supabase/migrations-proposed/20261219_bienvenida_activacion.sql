-- Bienvenida posterior a activación. Aplicar antes de desplegar activar-cliente.
-- Conserva la RPC anterior, todas las reservas existentes y la seguridad RLS.
alter table public.faro_email_outbox drop constraint faro_email_outbox_kind_check;
alter table public.faro_email_outbox add constraint faro_email_outbox_kind_check
  check (kind in ('WELCOME','REMINDER','RESEND','ACTIVATED_WELCOME'));

create function public.faro_activar_y_reservar_bienvenida(p_token_hash text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_token public.faro_activation_tokens%rowtype;
  v_client public.clientes%rowtype;
  v_outbox_id bigint;
  v_profile jsonb;
begin
  -- Misma transacción: si la activación no es nueva, no hay reserva ni datos.
  if not public.faro_activar_cliente(p_token_hash) then
    return jsonb_build_object('activated', false);
  end if;
  select * into strict v_token from public.faro_activation_tokens where token_hash = p_token_hash and used_at is not null;
  select * into strict v_client from public.clientes where rut_empresa = v_token.rut_empresa;
  insert into public.faro_email_outbox(rut_empresa,source_token_id,kind,status,delivery_attempts,claimed_at,last_attempt_at)
    values(v_client.rut_empresa,v_token.id,'ACTIVATED_WELCOME','CLAIMED',1,clock_timestamp(),clock_timestamp())
    returning id into v_outbox_id;
  -- Solo datos necesarios para el correo; la Edge Function nunca devuelve este perfil al navegador.
  select jsonb_build_object(
    'correo',v_client.correo,'contacto',v_client.contacto,'nombre_empresa',v_client.nombre_empresa,
    'region_empresa',v_client.region_empresa,'rubros_macro',v_client.rubros_macro,
    'productos_estrella',v_client.productos_estrella,'exclusiones',v_client.exclusiones,
    'cobertura_tipo',v_client.cobertura_tipo,'cobertura',v_client.cobertura,
    'monto_min',v_client.monto_min::text,'monto_max',v_client.monto_max::text,
    'flexibilidad_comercial',v_client.flexibilidad_comercial,'sello_mujer',v_client.sello_mujer,
    'plan',v_client.plan,'fecha_inicio',v_client.fecha_inicio,'fecha_fin',v_client.fecha_fin,
    'inmediato',coalesce(p.inmediato,false),'horarios_entrega',coalesce(to_jsonb(v_client.horarios_entrega),to_jsonb(p.horarios_entrega))
  ) into v_profile from (select 1) q left join public.planes p on p.codigo = v_client.plan;
  return jsonb_build_object('activated',true,'outbox_id',v_outbox_id,'profile',v_profile);
end; $$;

create function public.faro_finalizar_bienvenida_activa(p_outbox_id bigint,p_accepted boolean,p_provider_id text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v_rows integer;
begin
  update public.faro_email_outbox set
    status = case when p_accepted is true then 'SENT' when p_accepted is false then 'FAILED' else 'UNCERTAIN' end,
    sent_at = case when p_accepted is true then clock_timestamp() else null end,
    claimed_at = null, provider_id = p_provider_id
  where id=p_outbox_id and kind='ACTIVATED_WELCOME' and status='CLAIMED';
  get diagnostics v_rows = row_count;
  return v_rows=1;
end; $$;
revoke all on function public.faro_activar_y_reservar_bienvenida(text) from public, anon, authenticated;
revoke all on function public.faro_finalizar_bienvenida_activa(bigint,boolean,text) from public, anon, authenticated;
grant execute on function public.faro_activar_y_reservar_bienvenida(text) to service_role;
grant execute on function public.faro_finalizar_bienvenida_activa(bigint,boolean,text) to service_role;
