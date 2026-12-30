-- FARO (proyecto de clientes). Revisar a diario; retención mínima 14 días.
-- El código vigente y el envío reciente en curso se respetan hasta que expiren.
create or replace function public.faro_limpiar_registros_pendientes()
returns integer
language plpgsql
security invoker
set search_path to ''
as $function$
declare
  v_now timestamptz := clock_timestamp();
  v_rut text;
  v_normalizado text;
  v_eliminados integer := 0;
  v_filas integer;
begin
  for v_rut in
    select c.rut_empresa from public.clientes c
    where lower(c.estado) = 'pendiente_activacion'
      and c.fecha_aceptacion <= v_now - interval '14 days'
      and c.fecha_inicio is null and c.fecha_fin is null and c.ultima_alerta_at is null
      and not exists (
        select 1 from public.faro_activation_tokens t
        where t.rut_empresa = c.rut_empresa
          and (t.used_at is not null or (t.revoked_at is null and t.expires_at > v_now)))
      and not exists (
        select 1 from public.faro_email_outbox o
        where o.rut_empresa = c.rut_empresa and
          (o.kind = 'ACTIVATED_WELCOME' or
           (o.status = 'CLAIMED' and coalesce(o.claimed_at,o.last_attempt_at,o.created_at) > v_now - interval '15 minutes')))
    order by c.fecha_aceptacion,c.rut_empresa
    limit 100
  loop
    v_normalizado := public.faro_normalizar_rut(v_rut);
    -- Un RUT legado no válido requiere revisión manual. Compartir el orden de
    -- bloqueo de registro/activación/reenvío y no esperar si hay operación activa.
    if v_normalizado is null or not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(v_normalizado,0)) then
      continue;
    end if;
    perform 1 from public.clientes c where c.rut_empresa=v_rut for update skip locked;
    if not found then continue; end if;
    -- Nueva comprobación después del bloqueo; la clave primaria no cambia.
    delete from public.clientes c
      where c.rut_empresa = v_rut and lower(c.estado) = 'pendiente_activacion'
        and c.fecha_aceptacion <= v_now - interval '14 days'
        and c.fecha_inicio is null and c.fecha_fin is null and c.ultima_alerta_at is null
        and not exists (
          select 1 from public.faro_activation_tokens t
          where t.rut_empresa=c.rut_empresa and
            (t.used_at is not null or (t.revoked_at is null and t.expires_at > v_now)))
        and not exists (
          select 1 from public.faro_email_outbox o
          where o.rut_empresa=c.rut_empresa and
            (o.kind='ACTIVATED_WELCOME' or
             (o.status='CLAIMED' and coalesce(o.claimed_at,o.last_attempt_at,o.created_at) > v_now - interval '15 minutes')));
    get diagnostics v_filas = row_count;
    v_eliminados := v_eliminados + v_filas;
  end loop;
  raise log 'FARO limpieza registros pendientes: % eliminados',v_eliminados;
  return v_eliminados;
end;
$function$;

revoke all on function public.faro_limpiar_registros_pendientes() from public, anon, authenticated, service_role;
comment on function public.faro_limpiar_registros_pendientes() is
  'Limpieza diaria de hasta 100 registros nunca activados de 14 o más días. Respeta códigos vigentes, envíos en curso y evidencia de activación. Solo mantenimiento postgres.';

-- Prueba transaccional: los fixtures y cualquier eliminación de prueba se revierten,
-- incluso cuando todos los asertos pasan. No se invoca ninguna función de correo.
do $test$
declare
  v_ids text[] := array['99123450-0','99123451-9','99123452-7','99123453-5','99123454-3','99123455-1','99123456-K','99123457-8'];
  v_now timestamptz := clock_timestamp();
  v_token bigint;
  v_n integer;
begin
  if exists(select 1 from public.clientes where rut_empresa=any(v_ids)) then
    raise exception 'cleanup_fixture_collision';
  end if;
  if exists(select 1 from unnest(v_ids) r where public.faro_normalizar_rut(r) is distinct from r) then
    raise exception 'cleanup_fixture_rut_invalid';
  end if;
  if has_function_privilege('anon','public.faro_limpiar_registros_pendientes()','EXECUTE') or
     has_function_privilege('authenticated','public.faro_limpiar_registros_pendientes()','EXECUTE') or
     has_function_privilege('service_role','public.faro_limpiar_registros_pendientes()','EXECUTE') then
    raise exception 'cleanup_privilege_exposed';
  end if;
  begin
    insert into public.clientes(rut_empresa,nombre_empresa,contacto,correo,estado,plan,fecha_aceptacion,fecha_inicio,fecha_fin)
    select r,'FARO FIXTURE LIMPIEZA','Test','test@example.invalid',
      case when i=3 then 'activo' else 'pendiente_activacion' end,'gratuito',
      case when i=2 then v_now-interval '13 days' when i=5 then null else v_now-interval '15 days' end,
      case when i=3 or i=4 then v_now-interval '15 days' else null end,
      case when i=3 or i=4 then v_now-interval '1 day' else null end
    from unnest(v_ids) with ordinality as u(r,i);
    -- 1: nunca activado, vencido; 6: código aún vigente; 7: token usado;
    -- 8: envío reclamado recientemente, aun con código vencido.
    for i in 1..8 loop
      if i not in (1,6,7,8) then continue; end if;
      insert into public.faro_activation_tokens(rut_empresa,token_hash,created_at,expires_at,used_at)
      values(v_ids[i],encode(sha256(convert_to('faro-cleanup-test-'||v_ids[i],'UTF8')),'hex'),
        v_now-interval '15 days',
        case when i=6 then v_now+interval '1 hour' else v_now-interval '13 days' end,
        case when i=7 then v_now-interval '14 days' else null end)
      returning id into v_token;
      insert into public.faro_email_outbox(rut_empresa,source_token_id,delivery_token_id,kind,status,claimed_at)
      values(v_ids[i],v_token,v_token,'WELCOME',case when i=8 then 'CLAIMED' else 'SENT' end,
        case when i=8 then v_now else null end);
    end loop;
    v_n := public.faro_limpiar_registros_pendientes();
    if v_n<1 or exists(select 1 from public.clientes where rut_empresa=v_ids[1]) or
       exists(select 1 from public.faro_activation_tokens where rut_empresa=v_ids[1]) or
       exists(select 1 from public.faro_email_outbox where rut_empresa=v_ids[1]) or
       (select count(*) from public.clientes where rut_empresa=any(v_ids[2:8]))<>7 then
      raise exception 'cleanup_contract_failed';
    end if;
    raise exception using errcode='ZX014',message='cleanup_test_rollback';
  exception when sqlstate 'ZX014' then
    raise notice 'FARO limpieza 14 días: casos y cascada verificados; fixtures revertidos';
  end;
  if exists(select 1 from public.clientes where rut_empresa=any(v_ids)) then
    raise exception 'cleanup_fixture_not_rolled_back';
  end if;
end $test$;

-- Revisión diaria a las 07:15 UTC (04:15 en verano / 03:15 en invierno de Chile continental).
-- El calendario es diario; el umbral de antigüedad y las excepciones están en la función.
select cron.schedule('faro-limpiar-registros-pendientes-14-dias','15 7 * * *',
                     'select public.faro_limpiar_registros_pendientes();');
