-- Ejecutar exclusivamente dentro de una transacción de ensayo que termina con ROLLBACK.
do $test$
declare v_rut text; v_hash text := repeat('c',64); v_result jsonb; v_id bigint;
begin
  if has_function_privilege('anon','public.faro_activar_y_reservar_bienvenida(text)','EXECUTE')
     or has_function_privilege('authenticated','public.faro_activar_y_reservar_bienvenida(text)','EXECUTE')
     or has_function_privilege('anon','public.faro_finalizar_bienvenida_activa(bigint,boolean,text)','EXECUTE')
     or has_function_privilege('authenticated','public.faro_finalizar_bienvenida_activa(bigint,boolean,text)','EXECUTE') then
    raise exception 'RPC expuesta';
  end if;
  if public.faro_activar_y_reservar_bienvenida(repeat('0',64)) <> '{"activated":false}'::jsonb then raise exception 'token inválido'; end if;
  select public.faro_normalizar_rut('99999999-'||digit) into v_rut from unnest(array['0','1','2','3','4','5','6','7','8','9','K']) digit where public.faro_normalizar_rut('99999999-'||digit) is not null;
  if v_rut is null or exists(select 1 from public.clientes where rut_empresa=v_rut) or exists(select 1 from public.faro_activation_tokens where token_hash=v_hash or id=-991927) then raise exception 'fixture ocupada'; end if;
  insert into public.clientes(rut_empresa,nombre_empresa,contacto,correo,estado,plan,fecha_inicio,fecha_fin,region_empresa,cobertura_tipo,cobertura,rubros_macro,productos_estrella,exclusiones,flexibilidad_comercial)
    values(v_rut,'ENSAYO ROLLBACK','Prueba','test@example.invalid','pendiente_activacion','gratuito',null,null,14,'NACIONAL',array[]::integer[],array['Ferretería'],array['Pernos'],array['Arriendo'],'NO');
  insert into public.faro_activation_tokens(id,rut_empresa,token_hash,expires_at) overriding system value values(-991927,v_rut,v_hash,clock_timestamp()+interval '1 hour');
  v_result := public.faro_activar_y_reservar_bienvenida(v_hash);
  if v_result->>'activated' <> 'true' or v_result#>>'{profile,correo}' <> 'test@example.invalid' or v_result#>>'{profile,rubros_macro,0}' <> 'Ferretería' or v_result#>>'{profile,horarios_entrega,0}' <> '09:00:00' then raise exception 'perfil incorrecto'; end if;
  v_id := (v_result->>'outbox_id')::bigint;
  if not exists(select 1 from public.faro_email_outbox where id=v_id and status='CLAIMED' and kind='ACTIVATED_WELCOME' and delivery_attempts=1) then raise exception 'reserva faltante'; end if;
  if public.faro_activar_y_reservar_bienvenida(v_hash) <> '{"activated":false}'::jsonb then raise exception 'duplicado'; end if;
  if not public.faro_finalizar_bienvenida_activa(v_id,null,null) then raise exception 'marca fallida'; end if;
  if public.faro_finalizar_bienvenida_activa(v_id,true,'otra') then raise exception 'resultado duplicado'; end if;
  if not exists(select 1 from public.faro_email_outbox where id=v_id and status='UNCERTAIN' and sent_at is null) then raise exception 'estado incierto incorrecto'; end if;
  if not exists(select 1 from public.clientes where rut_empresa=v_rut and estado='activo' and fecha_fin-fecha_inicio=interval '30 days') then raise exception 'activación incorrecta'; end if;
end; $test$;
