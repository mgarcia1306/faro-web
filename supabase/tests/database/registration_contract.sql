-- Ejecutar solo en una base local desechable después de aplicar la migración propuesta.
-- Todas las escrituras de esta prueba se revierten.
\set ON_ERROR_STOP on

begin;

do $guard$
begin
    if current_database() <> 'faro_registro_ensayo' then
        raise exception 'Base de datos no autorizada';
    end if;
end;
$guard$;
set local role service_role;

do $$
declare
  v_first record;
  v_second record;
  v_duplicate record;
  v_token_one constant text := repeat('1', 64);
  v_token_two constant text := repeat('2', 64);
  v_token_three constant text := repeat('3', 64);
  v_outbox bigint;
  v_start timestamptz;
  v_end timestamptz;
begin
  if public.faro_normalizar_rut('1.000.005-k') <> '1000005-K'
     or public.faro_normalizar_rut('01.234.567-4') <> '1234567-4'
     or public.faro_normalizar_rut('00.000.000-0') is not null
     or public.faro_normalizar_rut('76x123x456-0') is not null then
    raise exception 'Fallo en el contrato de normalización de RUT';
  end if;

  if has_function_privilege('anon', 'public.faro_activar_cliente(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.faro_activar_cliente(text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.faro_activar_cliente(text)', 'EXECUTE') then
    raise exception 'Permisos de activación incorrectos';
  end if;
  if to_regprocedure(
    'public.faro_finalizar_recordatorio(bigint,boolean,text)'
  ) is not null then
    raise exception 'I08: Sigue disponible la firma antigua';
  end if;

  if has_function_privilege(
    'anon',
    'public.faro_finalizar_recordatorio(bigint,text,boolean,text)',
    'EXECUTE'
  ) or has_function_privilege(
    'authenticated',
    'public.faro_finalizar_recordatorio(bigint,text,boolean,text)',
    'EXECUTE'
  ) or not has_function_privilege(
    'service_role',
    'public.faro_finalizar_recordatorio(bigint,text,boolean,text)',
    'EXECUTE'
  ) then
    raise exception 'I08: Permisos incorrectos';
  end if;

  raise notice 'PASS I08: Firma y permisos correctos';

  if has_table_privilege('anon', 'public.faro_activation_tokens', 'SELECT')
     or has_table_privilege('authenticated', 'public.faro_email_outbox', 'SELECT') then
    raise exception 'Las tablas privadas son visibles para roles públicos';
  end if;

  select * into v_first from public.faro_registrar_cliente_pendiente(
    '{"nombre_empresa":"Empresa SQL Uno","rut_empresa":"12.345.678-5","contacto":"Contacto Uno","correo":"compartido@example.test","whatsapp":null,"region_empresa":10,"experiencia":"OCASIONAL","inscrito":"SI","cobertura_tipo":"REGIONAL","cobertura":[10],"rubros_macro":["Ferretería"],"productos_estrella":["Pernos"],"exclusiones":[],"monto_min":null,"monto_max":5000000,"sello_mujer":null,"flexibilidad_comercial":"SI_ENCARGO","acepta_terminos":true,"acepta_alertas":true}'::jsonb,
    v_token_one, clock_timestamp() + interval '48 hours', 'test-terms', array[repeat('a',64),repeat('b',64)], array[3,3]
  );
  if v_first.outcome <> 'CREATED' then raise exception 'No creó la primera empresa: %', v_first.outcome; end if;

  select * into v_second from public.faro_registrar_cliente_pendiente(
    '{"nombre_empresa":"Empresa SQL Dos","rut_empresa":"1.000.005-k","contacto":"Contacto Dos","correo":"compartido@example.test","whatsapp":null,"region_empresa":14,"experiencia":"NUNCA","inscrito":"NO_SE","cobertura_tipo":"NACIONAL","cobertura":[],"rubros_macro":["Tecnología"],"productos_estrella":["Equipos"],"exclusiones":[],"monto_min":null,"monto_max":null,"sello_mujer":false,"flexibilidad_comercial":"NO","acepta_terminos":true,"acepta_alertas":true}'::jsonb,
    v_token_two, clock_timestamp() + interval '48 hours', 'test-terms', array[repeat('a',64),repeat('c',64)], array[3,3]
  );
  if v_second.outcome <> 'CREATED' then raise exception 'El correo compartido bloqueó otra empresa: %', v_second.outcome; end if;

  -- Rechazo definitivo, intento con otro correo y reintento del destinatario original.
  if not public.faro_registrar_resultado_correo(v_second.token_id,'WELCOME',false,null)
     then raise exception 'No registró rechazo'; end if;
  if public.faro_activar_cliente(v_token_two) then raise exception 'Token fallido sigue activo'; end if;
  select * into v_duplicate from public.faro_registrar_cliente_pendiente(
    '{"rut_empresa":"1000005-K","correo":"otro@example.test"}'::jsonb, repeat('7',64),
    clock_timestamp()+interval '48 hours','test',array[repeat('7',64)],array[10]);
  if v_duplicate.outcome is distinct from 'PROTECTED_DUPLICATE' then raise exception 'Cambió destinatario'; end if;
  select * into v_duplicate from public.faro_registrar_cliente_pendiente(
    '{"rut_empresa":"1000005-K","correo":"compartido@example.test"}'::jsonb, repeat('8',64),
    clock_timestamp()+interval '48 hours','test',array[repeat('8',64)],array[10]);
  if v_duplicate.outcome is distinct from 'CREATED' then raise exception 'No recuperó bienvenida'; end if;
  update public.faro_activation_tokens set created_at=now()-interval '3 days', expires_at=now()-interval '1 hour'
    where id=v_duplicate.token_id;
  if public.faro_activar_cliente(repeat('8',64)) then raise exception 'Aceptó código vencido'; end if;

  -- Entrega del recordatorio: preparar dos veces conserva el primer claim.
  perform public.faro_registrar_resultado_correo(v_first.token_id,'WELCOME',true,'simulated-welcome');
  update public.faro_activation_tokens set created_at=now()-interval '25 hours' where id=v_first.token_id;
  update public.faro_email_outbox set created_at=now()-interval '25 hours', last_attempt_at=now()-interval '25 hours', sent_at=now()-interval '25 hours' where source_token_id=v_first.token_id;
  select outbox_id into strict v_outbox from public.faro_reclamar_recordatorios(1);
  if public.faro_preparar_token_recordatorio(v_outbox,repeat('5',64),now()+interval '48 hours') <> 'READY'
    then raise exception 'No preparó recordatorio'; end if;
  if public.faro_preparar_token_recordatorio(v_outbox,repeat('6',64),now()+interval '48 hours') <> 'STALE'
    then raise exception 'Duplicó la preparación'; end if;
  if not public.faro_finalizar_recordatorio(v_outbox,repeat('5',64),false,null) then raise exception 'No registró rechazo de recordatorio'; end if;
  if public.faro_activar_cliente(repeat('5',64)) then raise exception 'Recordatorio rechazado activó'; end if;
  update public.faro_email_outbox set available_at=now()-interval '1 second' where id=v_outbox;
  select outbox_id into strict v_outbox from public.faro_reclamar_recordatorios(1);
  if public.faro_preparar_token_recordatorio(v_outbox,repeat('6',64),now()+interval '48 hours') <> 'READY'
    then raise exception 'No recuperó recordatorio'; end if;
  if public.faro_finalizar_recordatorio(
    v_outbox,repeat('5',64),false,null
  ) is distinct from false then
    raise exception 'I01: Acepto intento anterior';
  end if;

  if public.faro_finalizar_recordatorio(
    v_outbox,repeat('0',64),true,'incorrecto'
  ) is distinct from false then
    raise exception 'I02: Acepto hash inexistente';
  end if;

  if not exists (
    select 1 from public.faro_email_outbox o
    join public.faro_activation_tokens t
      on t.id=o.delivery_token_id
    where o.id=v_outbox
      and o.status='CLAIMED'
      and t.token_hash=repeat('6',64)
      and t.revoked_at is null
  ) then
    raise exception 'I03: Altero el intento vigente';
  end if;

  raise notice 'PASS I01-I03: Identidad del intento protegida';

  if not public.faro_finalizar_recordatorio(v_outbox,repeat('6',64),true,'simulated-reminder') then raise exception 'No finalizó recordatorio'; end if;

  if not public.faro_activar_cliente(v_token_one) then raise exception 'La primera activación fue rechazada'; end if;
  if public.faro_activar_cliente(v_token_one) then raise exception 'El token pudo reutilizarse'; end if;
  select fecha_inicio, fecha_fin into v_start, v_end from public.clientes where public.faro_normalizar_rut(rut_empresa) = '12345678-5';
  if v_start is null or v_end - v_start <> interval '30 days' then raise exception 'Periodo gratuito incoherente'; end if;

  select * into v_duplicate from public.faro_registrar_cliente_pendiente(
    '{"nombre_empresa":"Intento de sobrescritura","rut_empresa":"12345678-5","contacto":"Atacante","correo":"otro@example.test","whatsapp":null,"region_empresa":1,"experiencia":"NUNCA","inscrito":"NO","cobertura_tipo":"NACIONAL","cobertura":[],"rubros_macro":["Otro"],"productos_estrella":["Otro"],"exclusiones":[],"monto_min":null,"monto_max":null,"sello_mujer":null,"flexibilidad_comercial":"NO","acepta_terminos":true,"acepta_alertas":true}'::jsonb,
    v_token_three, clock_timestamp() + interval '48 hours', 'test-terms', array[repeat('d',64),repeat('e',64)], array[3,3]
  );
  if v_duplicate.outcome <> 'PROTECTED_DUPLICATE' then raise exception 'No protegió el registro activo'; end if;
  if (select nombre_empresa from public.clientes where public.faro_normalizar_rut(rut_empresa) = '12345678-5') <> 'Empresa SQL Uno' then
    raise exception 'Una solicitud pública sobrescribió el registro activo';
  end if;
end;
$$;


-- FARO_UNCERTAIN_TESTS

do $uncertain$
declare
    v_reg record;
    v_dup record;
    v_outbox bigint;
    v_claim bigint;
    v_cliente jsonb;
    v_i integer;
    v_hash text;
    v_reminder_hash text;
begin
    -- 1. Bienvenida incierta: reutilizar empresa pendiente.
    select * into strict v_reg
    from public.faro_registrar_cliente_pendiente(
        '{"rut_empresa":"1000005-K","correo":"compartido@example.test"}'::jsonb,
        repeat('9',64),
        clock_timestamp()+interval '48 hours',
        'test-terms',
        array[repeat('9',64)],
        array[10]
    );

    if v_reg.outcome is distinct from 'CREATED' then
        raise exception 'U01: No creo nuevo token';
    end if;

    if public.faro_registrar_resultado_correo(
        v_reg.token_id,'WELCOME',null,null
    ) is distinct from true then
        raise exception 'U01: No registro resultado incierto';
    end if;

    if not exists (
        select 1
        from public.faro_activation_tokens t
        join public.faro_email_outbox o
            on o.delivery_token_id=t.id
        where t.id=v_reg.token_id
          and t.revoked_at is null
          and t.used_at is null
          and o.kind='WELCOME'
          and o.status='UNCERTAIN'
    ) then
        raise exception 'U01: No conservo token incierto';
    end if;

    raise notice 'PASS U01: Bienvenida incierta';

    -- 2. Duplicado despues de 15 minutos.
    update public.faro_email_outbox
    set created_at=clock_timestamp()-interval '16 minutes'
    where source_token_id=v_reg.token_id;

    update public.faro_activation_tokens
    set created_at=clock_timestamp()-interval '16 minutes'
    where id=v_reg.token_id;

    select * into strict v_dup
    from public.faro_registrar_cliente_pendiente(
        '{"rut_empresa":"1000005-K","correo":"compartido@example.test"}'::jsonb,
        repeat('a',64),
        clock_timestamp()+interval '48 hours',
        'test-terms',
        array[repeat('9',64)],
        array[10]
    );

    if v_dup.outcome is distinct from 'PENDING_EXISTS'
       or v_dup.send_email is distinct from false
       or v_dup.token_id is not null then
        raise exception 'U02: Duplicado no protegido';
    end if;

    if not exists (
        select 1 from public.faro_activation_tokens
        where id=v_reg.token_id
          and revoked_at is null
          and used_at is null
    ) then
        raise exception 'U02: Revoco token vigente';
    end if;

    raise notice 'PASS U02: Duplicado protegido';

    -- 3. Vencimiento del token incierto.
    update public.faro_activation_tokens
    set created_at=clock_timestamp()-interval '3 days',
        expires_at=clock_timestamp()-interval '1 hour'
    where id=v_reg.token_id;

    if public.faro_activar_cliente(repeat('9',64))
       is distinct from false then
        raise exception 'U03: Acepto token vencido';
    end if;

    select * into strict v_dup
    from public.faro_registrar_cliente_pendiente(
        '{"rut_empresa":"1000005-K","correo":"compartido@example.test"}'::jsonb,
        repeat('a',64),
        clock_timestamp()+interval '48 hours',
        'test-terms',
        array[repeat('9',64)],
        array[10]
    );

    if v_dup.outcome is distinct from 'CREATED'
       or v_dup.send_email is distinct from true then
        raise exception 'U03: No permitio nuevo registro';
    end if;

    if not exists (
        select 1 from public.faro_email_outbox
        where source_token_id=v_reg.token_id
          and kind='WELCOME'
          and status='CANCELLED'
    ) then
        raise exception 'I04: No cancelo correo vencido';
    end if;

    if public.faro_registrar_resultado_correo(
        v_reg.token_id,'WELCOME',true,'late-expired'
    ) is distinct from false then
        raise exception 'I04: Confirmo bienvenida vencida';
    end if;

    raise notice 'PASS I04: Correo vencido protegido';

    raise notice 'PASS U03: Recuperacion tras vencimiento';

    -- 4. Activacion con bienvenida incierta.
    if public.faro_registrar_resultado_correo(
        v_dup.token_id,'WELCOME',null,null
    ) is distinct from true then
        raise exception 'U04: No registro incertidumbre';
    end if;

    if public.faro_activar_cliente(repeat('a',64))
       is distinct from true then
        raise exception 'U04: No activo token incierto';
    end if;

    raise notice 'PASS U04: Activacion incierta';

    -- Dos empresas adicionales para probar recordatorios.
    for v_i in 1..2 loop
        v_cliente := '{
            "nombre_empresa":"Empresa SQL UNCERTAIN",
            "contacto":"Contacto Ensayo",
            "correo":"recordatorio@example.test",
            "whatsapp":null,
            "region_empresa":14,
            "experiencia":"NUNCA",
            "inscrito":"NO",
            "cobertura_tipo":"NACIONAL",
            "cobertura":[],
            "rubros_macro":["Ferreteria"],
            "productos_estrella":["Pernos"],
            "exclusiones":[],
            "monto_min":null,
            "monto_max":null,
            "sello_mujer":false,
            "flexibilidad_comercial":"NO",
            "acepta_terminos":true,
            "acepta_alertas":true
        }'::jsonb;

        v_cliente := v_cliente || jsonb_build_object(
            'rut_empresa',
            case when v_i=1
                then '11111111-1'
                else '22222222-2'
            end
        );

        v_hash := repeat(
            case when v_i=1 then 'b' else 'c' end,64
        );

        v_reminder_hash := repeat(
            case when v_i=1 then 'd' else 'e' end,64
        );

        select * into strict v_reg
        from public.faro_registrar_cliente_pendiente(
            v_cliente,
            v_hash,
            clock_timestamp()+interval '48 hours',
            'test-terms',
            array[repeat('f',64)],
            array[10]
        );

        if v_reg.outcome is distinct from 'CREATED' then
            raise exception 'No creo empresa de recordatorio';
        end if;

        if public.faro_registrar_resultado_correo(
            v_reg.token_id,'WELCOME',null,null
        ) is distinct from true then
            raise exception 'I05: No registro incertidumbre';
        end if;

        if public.faro_registrar_resultado_correo(
            v_reg.token_id,'WELCOME',true,'simulated'
        ) is distinct from true then
            raise exception 'No registro bienvenida';
        end if;

        if not exists (
            select 1
            from public.faro_email_outbox o
            join public.faro_activation_tokens t
              on t.id = o.delivery_token_id
            where o.source_token_id = v_reg.token_id
              and o.kind = 'WELCOME'
              and o.status = 'SENT'
              and o.provider_id = 'simulated'
              and o.sent_at is not null
              and t.initial_email_accepted_at is not null
              and t.revoked_at is null
        ) then
            raise exception 'I05: Confirmacion tardia incorrecta';
        end if;

        update public.faro_activation_tokens
        set created_at=clock_timestamp()-interval '25 hours'
        where id=v_reg.token_id;
        update public.faro_email_outbox set created_at=clock_timestamp()-interval '25 hours', last_attempt_at=clock_timestamp()-interval '25 hours', sent_at=clock_timestamp()-interval '25 hours' where source_token_id=v_reg.token_id;

        select outbox_id into strict v_outbox
        from public.faro_reclamar_recordatorios(1);

        if v_i=1 then
            -- 5. Claim interrumpido sin token.
            update public.faro_email_outbox
            set claimed_at=clock_timestamp()-interval '16 minutes'
            where id=v_outbox;

            select outbox_id into strict v_claim
            from public.faro_reclamar_recordatorios(1);

            if v_claim is distinct from v_outbox then
                raise exception 'U05: No recupero claim';
            end if;

            raise notice 'PASS U05: Claim sin token recuperado';
        end if;

        if public.faro_preparar_token_recordatorio(
            v_outbox,
            v_reminder_hash,
            clock_timestamp()+interval '48 hours'
        ) is distinct from 'READY' then
            raise exception 'No preparo token de recordatorio';
        end if;

        if v_i=1 then
            -- 6. Claim interrumpido con token.
            update public.faro_email_outbox
            set claimed_at=clock_timestamp()-interval '16 minutes'
            where id=v_outbox;

            if exists (
                select 1
                from public.faro_reclamar_recordatorios(1)
            ) then
                raise exception 'U06: Reenvio claim ambiguo';
            end if;
        else
            -- 7. Respuesta incierta del transporte.
            if public.faro_finalizar_recordatorio(
                v_outbox,v_reminder_hash,null,null
            ) is distinct from true then
                raise exception 'U07: No registro incertidumbre';
            end if;
        end if;

        if not exists (
            select 1
            from public.faro_email_outbox o
            join public.faro_activation_tokens t
                on t.id=o.delivery_token_id
            where o.id=v_outbox
              and o.status='UNCERTAIN'
              and o.claimed_at is null
              and t.token_hash=v_reminder_hash
              and t.revoked_at is null
              and t.used_at is null
        ) then
            raise exception 'U06/U07: Token incierto no conservado';
        end if;

        if exists (
            select 1
            from public.faro_reclamar_recordatorios(1)
        ) then
            raise exception 'U06/U07: Reenvio incierto';
        end if;

        if v_i=2 and public.faro_activar_cliente(v_reminder_hash) is distinct from true then
            raise exception 'U07: No activo mientras incierto';
        end if;

        if public.faro_finalizar_recordatorio(
            v_outbox,v_reminder_hash,true,'late-reminder'
        ) is distinct from true then
            raise exception 'I06: No acepto confirmacion tardia';
        end if;

        if not exists (
            select 1 from public.faro_email_outbox
            where id=v_outbox
              and status='SENT'
              and provider_id='late-reminder'
        ) then
            raise exception 'I06: No confirmo envio';
        end if;

        if public.faro_finalizar_recordatorio(
            v_outbox,v_reminder_hash,false,null
        ) is distinct from false then
            raise exception 'I07: Sobrescribio resultado definitivo';
        end if;

        raise notice 'PASS I06-I07: Confirmacion tardia protegida';

        if v_i=1 and public.faro_activar_cliente(v_reminder_hash)
           is distinct from true then
            raise exception 'U06/U07: Token no activo';
        end if;

        if v_i=1 then
            raise notice 'PASS U06: Claim con token protegido';
        else
            raise notice 'PASS U07: Recordatorio incierto protegido';
        end if;
    end loop;
end;
$uncertain$;

-- Ejecutar dentro de la transaccion reversible del contrato existente.
do $resend$
declare
 r constant text := '1234567-4';
 e constant text := 'reenvio@example.test';
 k text[] := array[md5('resend-rate')||md5('resend-rate')];
 h0 text := md5('welcome-r')||md5('welcome-r');
 h1 text := md5('resend-1')||md5('resend-1');
 h2 text := md5('resend-2')||md5('resend-2');
 h3 text := md5('resend-3')||md5('resend-3');
 hm text := md5('reminder-r')||md5('reminder-r');
 a record; b record; c record; w bigint; m bigint; t1 bigint; t2 bigint;
 sig text := 'public.faro_solicitar_reenvio(text,text,text,timestamptz,text[],integer[])';
begin
 select * into a from public.faro_registrar_cliente_pendiente(
 jsonb_build_object('nombre_empresa','Ensayo reenvio','rut_empresa',r,'contacto','Ensayo','correo',e,'region_empresa',14,'experiencia','NUNCA','inscrito','NO_SE','cobertura_tipo','NACIONAL','cobertura','[]'::jsonb,'rubros_macro','["Tecnologia"]'::jsonb,'productos_estrella','["Equipos"]'::jsonb,'exclusiones','[]'::jsonb,'flexibilidad_comercial','NO','acepta_terminos',true,'acepta_alertas',true),h0,clock_timestamp()+interval '48 hours','test',k,array[100]);
 if a.outcome is distinct from 'CREATED' then raise exception 'Fixture reenvio'; end if;
 w:=a.token_id;
 if public.faro_registrar_resultado_correo(w,'WELCOME',true,'test') is distinct from true then raise exception 'Fixture correo'; end if;
 select * into b from public.faro_solicitar_reenvio(r,e,h1,clock_timestamp()+interval '48 hours',k,array[100]);
 if b.outcome is distinct from 'COOLDOWN' or b.send_email is distinct from false then raise exception 'R02'; end if;
 raise notice 'PASS R02';
 update public.faro_activation_tokens set created_at=clock_timestamp()-interval '25 hours' where id=w;
 update public.faro_email_outbox set created_at=clock_timestamp()-interval '25 hours',last_attempt_at=clock_timestamp()-interval '25 hours',sent_at=clock_timestamp()-interval '25 hours' where source_token_id=w;
 perform public.faro_reclamar_recordatorios(100);
 select id into strict m from public.faro_email_outbox where source_token_id=w and kind='REMINDER';
 select * into b from public.faro_solicitar_reenvio(r,e,h1,clock_timestamp()+interval '48 hours',k,array[100]);
 if b.outcome is distinct from 'CREATED' or b.send_email is distinct from true or b.correo is distinct from e then raise exception 'R01'; end if;
 t1:=b.token_id; raise notice 'PASS R01';
 if public.faro_preparar_token_recordatorio(m,hm,clock_timestamp()+interval '48 hours') is distinct from 'DEFERRED' then raise exception 'R13 defer'; end if;
 if public.faro_registrar_resultado_correo(t1,'RESEND',null,null) is distinct from true then raise exception 'R11 uncertain'; end if;
 update public.faro_email_outbox set last_attempt_at=clock_timestamp()-interval '16 minutes' where source_token_id=t1;
 select * into b from public.faro_solicitar_reenvio(r,e,h2,clock_timestamp()+interval '48 hours',k,array[100]);
 if b.outcome is distinct from 'CREATED' then raise exception 'R03'; end if;
 t2:=b.token_id; raise notice 'PASS R03';
 if public.faro_registrar_resultado_correo(t2,'RESEND',false,null) is distinct from true then raise exception 'R11 rejected'; end if;
 update public.faro_email_outbox set last_attempt_at=clock_timestamp()-interval '16 minutes' where source_token_id=t2;
 select * into b from public.faro_solicitar_reenvio(r,e,h3,clock_timestamp()+interval '48 hours',k,array[100]);
 if b.outcome is distinct from 'DAILY_LIMIT' or b.send_email is distinct from false then raise exception 'R04/R11'; end if;
 raise notice 'PASS R04 R11';
 update public.faro_email_outbox set created_at=clock_timestamp()-interval '25 hours' where source_token_id=t1;
 select * into b from public.faro_solicitar_reenvio(r,'wrong@example.test',h3,clock_timestamp()+interval '48 hours',k,array[100]);
 if b.outcome is distinct from 'IGNORED' or b.send_email is distinct from false or b.correo is not null then raise exception 'R06'; end if;
 select * into b from public.faro_solicitar_reenvio('1000000-9',e,h3,clock_timestamp()+interval '48 hours',k,array[100]);
 if b.outcome is distinct from 'IGNORED' or b.send_email is distinct from false then raise exception 'R07'; end if;
 raise notice 'PASS R06 R07';
 begin
 perform public.faro_solicitar_reenvio(r,e,h3,clock_timestamp()+interval '49 hours',k,array[100]);
 raise exception 'R15: accepted excessive expiry';
 exception when invalid_parameter_value then null; end;
 raise notice 'PASS R15';
 update public.faro_email_outbox set available_at=clock_timestamp()-interval '1 second' where id=m;
 perform public.faro_reclamar_recordatorios(100);
 if public.faro_preparar_token_recordatorio(m,hm,clock_timestamp()+interval '48 hours') is distinct from 'READY' then raise exception 'R13 prepare'; end if;
 select * into b from public.faro_solicitar_reenvio(r,e,h3,clock_timestamp()+interval '48 hours',k,array[100]);
 if b.outcome is distinct from 'COOLDOWN' then raise exception 'R13 cooldown'; end if;
 if public.faro_finalizar_recordatorio(m,hm,true,'test') is distinct from true then raise exception 'R13 finalize'; end if;
 perform public.faro_reclamar_recordatorios(100);
 if (select count(*) from public.faro_email_outbox where source_token_id=w and kind='REMINDER')<>1 then raise exception 'R13 duplicate'; end if;
 raise notice 'PASS R13';
 update public.faro_email_outbox set last_attempt_at=clock_timestamp()-interval '16 minutes',sent_at=clock_timestamp()-interval '16 minutes' where id=m;
 select * into b from public.faro_solicitar_reenvio(r,e,h3,clock_timestamp()+interval '48 hours',k,array[100]);
 if b.outcome is distinct from 'CREATED' then raise exception 'R05'; end if;
 raise notice 'PASS R05';
 if not exists(select 1 from public.faro_activation_tokens where id=w and used_at is null and revoked_at is null and expires_at>clock_timestamp()) then raise exception 'R09'; end if;
 raise notice 'PASS R09';
 if public.faro_activar_cliente(h3) is distinct from true or public.faro_activar_cliente(h0) is distinct from false or public.faro_activar_cliente(h1) is distinct from false or public.faro_activar_cliente(hm) is distinct from false then raise exception 'R10'; end if;
 if exists(select 1 from public.faro_activation_tokens where rut_empresa=r and token_hash<>h3 and revoked_at is null) then raise exception 'R10 revoke'; end if;
 raise notice 'PASS R10';
 select * into c from public.faro_solicitar_reenvio(r,e,h0,clock_timestamp()+interval '48 hours',k,array[100]);
 if c.outcome is distinct from 'IGNORED' or c.send_email is distinct from false then raise exception 'R08'; end if;
 raise notice 'PASS R08';
 if has_function_privilege('anon',sig,'EXECUTE') or has_function_privilege('authenticated',sig,'EXECUTE') or not has_function_privilege('service_role',sig,'EXECUTE') then raise exception 'R14'; end if;
 raise notice 'PASS R14';
end;
$resend$;

rollback;
