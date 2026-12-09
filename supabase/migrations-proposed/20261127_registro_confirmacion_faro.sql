-- PROPUESTA NO APLICADA. Revisar y probar en una base local antes de producción.
begin;

create or replace function public.faro_normalizar_rut(p_rut text)
returns text language plpgsql immutable strict security invoker set search_path = '' as $$
declare
  v_raw text := btrim(p_rut); v_compact text; v_body text; v_dv text;
  v_sum integer := 0; v_factor integer := 2; v_expected text; v_i integer; v_remainder integer;
begin
  if v_raw ~ '^[0-9]{7,8}-[0-9kK]$' then v_compact := replace(v_raw, '-', '');
  elsif v_raw ~ '^[0-9]{1,2}\.[0-9]{3}\.[0-9]{3}-[0-9kK]$' then v_compact := replace(replace(v_raw, '.', ''), '-', '');
  else return null; end if;
  v_body := left(v_compact, length(v_compact) - 1); v_dv := upper(right(v_compact, 1));
  if v_body ~ '^0+$' then return null; end if;
  for v_i in reverse length(v_body)..1 loop
    v_sum := v_sum + substr(v_body, v_i, 1)::integer * v_factor;
    v_factor := case when v_factor = 7 then 2 else v_factor + 1 end;
  end loop;
  v_remainder := 11 - (v_sum % 11);
  v_expected := case when v_remainder = 11 then '0' when v_remainder = 10 then 'K' else v_remainder::text end;
  if v_dv <> v_expected then return null; end if;
  if length(v_body) = 8 and left(v_body,1) = '0' then v_body := substr(v_body,2); end if;
  return v_body || '-' || v_dv;
end; $$;

do $$
begin
  if exists (select 1 from public.clientes where public.faro_normalizar_rut(rut_empresa) is null) then
    raise exception 'La migración requiere corregir RUT preexistentes inválidos sin exponerlos en el registro.';
  end if;
  if exists (select 1 from public.clientes group by public.faro_normalizar_rut(rut_empresa) having count(*) > 1) then
    raise exception 'La migración detectó RUT preexistentes duplicados; debe resolverse manualmente.';
  end if;
end; $$;

create unique index clientes_rut_normalizado_uidx on public.clientes (public.faro_normalizar_rut(rut_empresa));
-- El correo no identifica a la empresa y deliberadamente no tiene índice único.
-- El registro pasa NULL explícitamente y conserva el default de otros consumidores.

create table public.faro_activation_tokens (
  id bigint generated always as identity primary key,
  rut_empresa text not null references public.clientes(rut_empresa) on update cascade on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null, used_at timestamptz, revoked_at timestamptz,
  initial_email_accepted_at timestamptz, bounce_known boolean not null default false,
  created_at timestamptz not null default now(), check (expires_at > created_at)
);
create index faro_activation_tokens_rut_idx on public.faro_activation_tokens (rut_empresa, id);
create index faro_activation_tokens_pending_idx on public.faro_activation_tokens (expires_at, created_at) where used_at is null and revoked_at is null;

create table public.faro_registration_rate_limits (
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'), bucket_start timestamptz not null,
  attempts integer not null default 1 check (attempts > 0), updated_at timestamptz not null default now(),
  primary key (key_hash, bucket_start)
);
create index faro_registration_rate_limits_cleanup_idx on public.faro_registration_rate_limits (bucket_start);

create table public.faro_email_outbox (
  id bigint generated always as identity primary key,
  rut_empresa text not null references public.clientes(rut_empresa) on update cascade on delete cascade,
  source_token_id bigint not null references public.faro_activation_tokens(id) on delete cascade,
  delivery_token_id bigint references public.faro_activation_tokens(id) on delete set null,
  kind text not null check (kind in ('WELCOME', 'REMINDER', 'RESEND')),
  status text not null default 'PENDING' check (status in (
  'PENDING', 'CLAIMED', 'SENT',
  'FAILED', 'CANCELLED', 'UNCERTAIN'
)),
  available_at timestamptz not null default now(), claimed_at timestamptz, sent_at timestamptz,
  delivery_attempts integer not null default 0,
  last_attempt_at timestamptz, provider_id text, created_at timestamptz not null default now(), unique (source_token_id, kind)
);
create index faro_email_outbox_pending_idx on public.faro_email_outbox (kind, available_at, id) where status = 'PENDING';

alter table public.faro_activation_tokens enable row level security;
alter table public.faro_activation_tokens force row level security;
alter table public.faro_registration_rate_limits enable row level security;
alter table public.faro_registration_rate_limits force row level security;
alter table public.faro_email_outbox enable row level security;
alter table public.faro_email_outbox force row level security;
revoke all on public.faro_activation_tokens, public.faro_registration_rate_limits, public.faro_email_outbox from public, anon, authenticated;
grant select, insert, update on public.faro_activation_tokens, public.faro_registration_rate_limits, public.faro_email_outbox to service_role;
grant usage, select on sequence public.faro_activation_tokens_id_seq, public.faro_email_outbox_id_seq to service_role;

create or replace function public.faro_registrar_cliente_pendiente(
  p_cliente jsonb, p_token_hash text, p_token_expires_at timestamptz, p_terms_version text,
  p_rate_keys text[], p_rate_limits integer[]
)
returns table(outcome text, rate_limited boolean, send_email boolean, token_id bigint)
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp(); v_bucket timestamptz := date_trunc('hour', v_now);
  v_count integer; v_i integer; v_rut text := public.faro_normalizar_rut(p_cliente->>'rut_empresa');
  v_existing public.clientes%rowtype; v_token_id bigint;
begin
  if p_token_hash is null or p_token_expires_at is null or jsonb_typeof(p_cliente) <> 'object' or v_rut is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_token_expires_at <= v_now or nullif(btrim(p_terms_version), '') is null then
    raise exception using errcode = '22023', message = 'invalid_registration_contract';
  end if;
  if p_rate_keys is null or p_rate_limits is null or cardinality(p_rate_keys) <> cardinality(p_rate_limits) or cardinality(p_rate_keys) = 0 then
    raise exception using errcode = '22023', message = 'invalid_rate_limit_configuration';
  end if;
  for v_i in 1..cardinality(p_rate_keys) loop
    if p_rate_keys[v_i] is null or p_rate_limits[v_i] is null or p_rate_keys[v_i] !~ '^[0-9a-f]{64}$' or p_rate_limits[v_i] <= 0
       or (v_i > 1 and p_rate_keys[v_i - 1] >= p_rate_keys[v_i]) then
      raise exception using errcode = '22023', message = 'rate_keys_must_be_unique_and_sorted';
    end if;
    insert into public.faro_registration_rate_limits(key_hash, bucket_start, attempts, updated_at)
      values (p_rate_keys[v_i], v_bucket, 1, v_now)
      on conflict (key_hash, bucket_start) do update set attempts = public.faro_registration_rate_limits.attempts + 1, updated_at = v_now
      returning attempts into v_count;
    if v_count > p_rate_limits[v_i] then rate_limited := true; end if;
  end loop;
  if rate_limited then outcome := 'RATE_LIMITED'; send_email := false; token_id := null; return next; return; end if;

  -- Orden único: rate-limit -> advisory por RUT -> cliente -> tokens -> outbox.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(public.faro_normalizar_rut(v_rut), 0));
  select c.* into v_existing from public.clientes c where public.faro_normalizar_rut(c.rut_empresa) = v_rut for update;
  if found and (lower(v_existing.estado) is distinct from 'pendiente_activacion'
     or lower(btrim(v_existing.correo)) is distinct from lower(btrim(p_cliente->>'correo'))) then
    outcome := 'PROTECTED_DUPLICATE'; rate_limited := false; send_email := false; token_id := null; return next; return;
  end if;
  if found then
    perform t.id from public.faro_activation_tokens t where t.rut_empresa = v_existing.rut_empresa order by t.id for update;
    if exists (
      select 1 from public.faro_activation_tokens t
      join public.faro_email_outbox o on o.delivery_token_id = t.id
      where t.rut_empresa = v_existing.rut_empresa and t.used_at is null and t.revoked_at is null
        and t.expires_at > clock_timestamp() and o.status in ('SENT', 'PENDING', 'CLAIMED', 'UNCERTAIN')
    ) then
      outcome := 'PENDING_EXISTS'; rate_limited := false; send_email := false; token_id := null; return next; return;
    end if;
    v_now := clock_timestamp();
    update public.faro_activation_tokens set revoked_at = v_now
      where rut_empresa = v_existing.rut_empresa and used_at is null and revoked_at is null;
    update public.faro_email_outbox set status = 'CANCELLED'
      where rut_empresa = v_existing.rut_empresa and status in ('PENDING','CLAIMED','UNCERTAIN');
  else
    insert into public.clientes(
      rut_empresa, nombre_empresa, contacto, correo, whatsapp, region_empresa, experiencia, inscrito,
      cobertura, rubros_macro, productos_estrella, exclusiones, monto_min, monto_max, sello_mujer,
      flexibilidad_comercial, cobertura_tipo, acepta_terminos, acepta_alertas, version_terminos,
      fecha_aceptacion, plan, estado, fecha_inicio, fecha_fin, ultima_alerta_at
    ) values (
      v_rut, p_cliente->>'nombre_empresa', p_cliente->>'contacto', lower(btrim(p_cliente->>'correo')),
      nullif(btrim(p_cliente->>'whatsapp'), ''), (p_cliente->>'region_empresa')::integer, p_cliente->>'experiencia', p_cliente->>'inscrito',
      array(select jsonb_array_elements_text(p_cliente->'cobertura')::integer), array(select jsonb_array_elements_text(p_cliente->'rubros_macro')),
      array(select jsonb_array_elements_text(p_cliente->'productos_estrella')), array(select jsonb_array_elements_text(p_cliente->'exclusiones')),
      (p_cliente->>'monto_min')::bigint, (p_cliente->>'monto_max')::bigint, (p_cliente->>'sello_mujer')::boolean,
      p_cliente->>'flexibilidad_comercial', p_cliente->>'cobertura_tipo', true, true, p_terms_version,
      v_now, 'gratuito', 'pendiente_activacion', null, null, null
    );
    v_existing.rut_empresa := v_rut;
  end if;
  v_now := clock_timestamp();
  if p_token_expires_at <= v_now then
    raise exception using errcode = '22023', message = 'expired_registration_token';
  end if;
  insert into public.faro_activation_tokens(rut_empresa, token_hash, expires_at, created_at)
    values (v_existing.rut_empresa, p_token_hash, p_token_expires_at, v_now) returning id into v_token_id;
  insert into public.faro_email_outbox(rut_empresa, source_token_id, delivery_token_id, kind, last_attempt_at, created_at, delivery_attempts)
    values (v_existing.rut_empresa, v_token_id, v_token_id, 'WELCOME', v_now, v_now, 1);
  outcome := 'CREATED'; rate_limited := false; send_email := true; token_id := v_token_id; return next;
end; $$;

create or replace function public.faro_solicitar_reenvio(
  p_rut text,
  p_correo text,
  p_token_hash text,
  p_token_expires_at timestamptz,
  p_rate_keys text[],
  p_rate_limits integer[]
)
returns table(
  outcome text,
  rate_limited boolean,
  send_email boolean,
  token_id bigint,
  correo text,
  contacto text,
  nombre_empresa text
)
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_bucket timestamptz := date_trunc('hour', v_now);
  v_rut text := public.faro_normalizar_rut(p_rut);
  v_client public.clientes%rowtype;
  v_count integer;
  v_i integer;
  v_token_id bigint;
begin
  outcome := 'IGNORED';
  rate_limited := false;
  send_email := false;

  if v_rut is null
     or nullif(btrim(p_correo), '') is null
     or p_token_hash is null
     or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_token_expires_at is null
     or p_token_expires_at <= v_now then
    raise exception using errcode = '22023',
      message = 'invalid_resend_contract';
  end if;

  if p_rate_keys is null
     or p_rate_limits is null
     or cardinality(p_rate_keys) = 0
     or cardinality(p_rate_keys) <> cardinality(p_rate_limits) then
    raise exception using errcode = '22023',
      message = 'invalid_rate_limit_configuration';
  end if;

  for v_i in 1..cardinality(p_rate_keys) loop
    if p_rate_keys[v_i] is null
       or p_rate_limits[v_i] is null
       or p_rate_keys[v_i] !~ '^[0-9a-f]{64}$'
       or p_rate_limits[v_i] <= 0
       or (v_i > 1 and p_rate_keys[v_i - 1] >= p_rate_keys[v_i]) then
      raise exception using errcode = '22023',
        message = 'rate_keys_must_be_unique_and_sorted';
    end if;

    insert into public.faro_registration_rate_limits(
      key_hash, bucket_start, attempts, updated_at
    )
    values (p_rate_keys[v_i], v_bucket, 1, v_now)
    on conflict (key_hash, bucket_start) do update
      set attempts = public.faro_registration_rate_limits.attempts + 1,
          updated_at = v_now
    returning attempts into v_count;

    if v_count > p_rate_limits[v_i] then
      rate_limited := true;
    end if;
  end loop;

  if rate_limited then
    outcome := 'RATE_LIMITED';
    return next;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_rut, 0)
  );

  select c.* into v_client
    from public.clientes c
    where public.faro_normalizar_rut(c.rut_empresa) = v_rut
    for update;

  if not found
     or lower(v_client.estado) is distinct from 'pendiente_activacion'
     or lower(btrim(v_client.correo)) is distinct from lower(btrim(p_correo)) then
    return next;
    return;
  end if;

  v_now := clock_timestamp();

  if exists (
    select 1
      from public.faro_email_outbox o
      where o.rut_empresa = v_client.rut_empresa
        and (
          o.last_attempt_at > v_now - interval '15 minutes'
          or o.sent_at > v_now - interval '15 minutes'
        )
  ) then
    outcome := 'COOLDOWN';
    return next;
    return;
  end if;

  select count(*) into v_count
    from public.faro_email_outbox o
    where o.rut_empresa = v_client.rut_empresa
      and o.kind = 'RESEND'
      and o.created_at > v_now - interval '24 hours';

  if v_count >= 2 then
    outcome := 'DAILY_LIMIT';
    return next;
    return;
  end if;

  if p_token_expires_at <= v_now or p_token_expires_at > v_now + interval '48 hours' then
    raise exception using errcode = '22023',
      message = 'expired_resend_token';
  end if;

  insert into public.faro_activation_tokens(
    rut_empresa, token_hash, expires_at, created_at
  )
  values (
    v_client.rut_empresa, p_token_hash,
    p_token_expires_at, v_now
  )
  returning id into v_token_id;

  insert into public.faro_email_outbox(
    rut_empresa, source_token_id, delivery_token_id,
    kind, status, delivery_attempts, created_at, available_at, last_attempt_at
  )
  values (
    v_client.rut_empresa, v_token_id, v_token_id,
    'RESEND', 'PENDING', 1, v_now, v_now, v_now
  );

  outcome := 'CREATED';
  send_email := true;
  token_id := v_token_id;
  correo := v_client.correo;
  contacto := v_client.contacto;
  nombre_empresa := v_client.nombre_empresa;

  return next;
end; $$;

revoke all on function public.faro_solicitar_reenvio(
  text,text,text,timestamptz,text[],integer[]
) from public, anon, authenticated;

grant execute on function public.faro_solicitar_reenvio(
  text,text,text,timestamptz,text[],integer[]
) to service_role;

create or replace function public.faro_registrar_resultado_correo(
  p_token_id bigint,
  p_kind text,
  p_accepted boolean,
  p_provider_id text
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_rut text;
  v_now timestamptz;
  v_rows integer;
  v_token public.faro_activation_tokens%rowtype;
begin
  if p_kind is null or p_kind not in ('WELCOME','RESEND') then
    return false;
  end if;

  select rut_empresa into v_rut
    from public.faro_activation_tokens
    where id = p_token_id;

  if not found then return false; end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(public.faro_normalizar_rut(v_rut), 0)
  );

  select * into v_token
    from public.faro_activation_tokens
    where id = p_token_id
    for update;

  if not found then return false; end if;

  v_now := clock_timestamp();


  update public.faro_email_outbox
    set status = case
      when p_accepted is true then 'SENT'
      when p_accepted is false then 'FAILED'
      else 'UNCERTAIN'
    end,
    sent_at = case when p_accepted is true then v_now else null end,
    provider_id = p_provider_id
    where source_token_id = p_token_id
      and delivery_token_id = p_token_id
      and kind = p_kind
      and status in ('PENDING','CLAIMED','UNCERTAIN');

  get diagnostics v_rows = row_count;

  if v_rows <> 1 then return false; end if;

  if p_accepted is false then
    update public.faro_activation_tokens
      set revoked_at = v_now
      where id = p_token_id
        and used_at is null
        and revoked_at is null;
  elsif p_accepted is true then
    update public.faro_activation_tokens
      set initial_email_accepted_at = v_now
      where id = p_token_id;
  end if;

  return true;
end; $$;

create or replace function public.faro_activar_cliente(p_token_hash text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v_token public.faro_activation_tokens%rowtype; v_client public.clientes%rowtype;
  v_now timestamptz := clock_timestamp(); v_rows integer;
begin
  select * into v_token from public.faro_activation_tokens where token_hash = p_token_hash;
  if not found then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(public.faro_normalizar_rut(v_token.rut_empresa), 0));
  select * into v_client from public.clientes where rut_empresa = v_token.rut_empresa for update;
  if not found then return false; end if;
  perform t.id from public.faro_activation_tokens t where t.rut_empresa = v_token.rut_empresa order by t.id for update;
  v_now := clock_timestamp();
  select * into v_token from public.faro_activation_tokens
    where token_hash = p_token_hash and used_at is null and revoked_at is null and expires_at > v_now;
  if not found or lower(v_client.estado) <> 'pendiente_activacion' then return false; end if;
  update public.clientes set estado = 'activo', fecha_inicio = v_now, fecha_fin = v_now + interval '30 days'
    where rut_empresa = v_token.rut_empresa and lower(estado) = 'pendiente_activacion';
  get diagnostics v_rows = row_count; if v_rows <> 1 then return false; end if;
  update public.faro_activation_tokens set
    used_at = case when id = v_token.id then v_now else used_at end,
    revoked_at = case when id <> v_token.id and used_at is null then v_now else revoked_at end
    where rut_empresa = v_token.rut_empresa;
  return true;
end; $$;

create or replace function public.faro_reclamar_recordatorios(p_limit integer default 50)
returns table(outbox_id bigint, contacto text, nombre_empresa text, correo text)
language plpgsql security invoker set search_path = '' as $$
declare v_now timestamptz := clock_timestamp();
begin
  -- Sin token de entrega, el claim es recuperable. Con token, el resultado es ambiguo y no se reenvía.
  update public.faro_email_outbox set status = case
  when delivery_token_id is null then 'PENDING'
  else 'UNCERTAIN'
end, claimed_at = null
    where kind = 'REMINDER' and status = 'CLAIMED' and claimed_at < v_now - interval '15 minutes';
  insert into public.faro_email_outbox(rut_empresa, source_token_id, kind, available_at)
  select t.rut_empresa, t.id, 'REMINDER', t.created_at + interval '24 hours'
    from public.faro_activation_tokens t join public.clientes c on c.rut_empresa = t.rut_empresa
    where lower(c.estado) = 'pendiente_activacion' and t.initial_email_accepted_at is not null and not t.bounce_known
      and t.created_at <= v_now - interval '24 hours' and t.used_at is null and t.revoked_at is null and t.expires_at > v_now
      and exists (select 1 from public.faro_email_outbox w where w.source_token_id = t.id and w.kind = 'WELCOME' and w.status = 'SENT')
    on conflict (source_token_id, kind) do nothing;
  return query with claimed as (
    select o.id from public.faro_email_outbox o
      where o.kind = 'REMINDER' and o.status = 'PENDING' and o.available_at <= v_now
      order by o.available_at, o.id for update skip locked limit least(greatest(coalesce(p_limit, 50), 1), 100)
  ), updated as (
    update public.faro_email_outbox o set status = 'CLAIMED', claimed_at = v_now
      from claimed where o.id = claimed.id returning o.id, o.rut_empresa
  ) select u.id, c.contacto, c.nombre_empresa, c.correo
      from updated u join public.clientes c on c.rut_empresa = u.rut_empresa;
end; $$;

create or replace function public.faro_preparar_token_recordatorio(p_outbox_id bigint, p_token_hash text, p_token_expires_at timestamptz)
returns text language plpgsql security invoker set search_path = '' as $$
declare v_outbox public.faro_email_outbox%rowtype; v_source public.faro_activation_tokens%rowtype;
  v_client public.clientes%rowtype; v_token_id bigint; v_now timestamptz := clock_timestamp();
begin
  select * into v_outbox from public.faro_email_outbox where id = p_outbox_id;
  if not found or v_outbox.kind <> 'REMINDER' then return 'STALE'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(public.faro_normalizar_rut(v_outbox.rut_empresa), 0));
  select * into v_client from public.clientes where rut_empresa = v_outbox.rut_empresa for update;
  select * into v_source from public.faro_activation_tokens where id = v_outbox.source_token_id for update;
  select * into v_outbox from public.faro_email_outbox where id = p_outbox_id for update;
  v_now := clock_timestamp();
  if v_outbox.delivery_token_id is not null then return 'STALE'; end if;
  if not found or lower(coalesce(v_client.estado, '')) <> 'pendiente_activacion'
     or v_outbox.status <> 'CLAIMED' or v_outbox.delivery_token_id is not null
     or v_outbox.claimed_at < v_now - interval '15 minutes'
     or v_source.used_at is not null or v_source.revoked_at is not null or v_source.expires_at <= v_now
     or v_source.initial_email_accepted_at is null or v_source.bounce_known
     or not exists (select 1 from public.faro_email_outbox w where w.source_token_id = v_source.id and w.kind = 'WELCOME' and w.status = 'SENT') then
    update public.faro_email_outbox set status = 'CANCELLED' where id = p_outbox_id and status = 'CLAIMED';
    return 'STALE';
  end if;
  -- Evitar envios demasiado proximos a otros intentos.
  if exists (
    select 1
    from public.faro_email_outbox o
    where o.rut_empresa = v_outbox.rut_empresa
      and o.id <> p_outbox_id
      and (
        o.last_attempt_at > v_now - interval '15 minutes'
          or o.sent_at > v_now - interval '15 minutes'
      )
  ) then
    update public.faro_email_outbox
      set status = 'PENDING',
          claimed_at = null,
          available_at = v_now + interval '15 minutes'
      where id = p_outbox_id
        and status = 'CLAIMED'
        and delivery_token_id is null;

    return 'DEFERRED';
  end if;

  if p_token_hash is null or p_token_expires_at is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_token_expires_at <= v_now then
    raise exception using errcode = '22023', message = 'invalid_reminder_token';
  end if;
  insert into public.faro_activation_tokens(rut_empresa, token_hash, expires_at, created_at)
    values (v_outbox.rut_empresa, p_token_hash, p_token_expires_at, v_now) returning id into v_token_id;
  update public.faro_email_outbox set delivery_token_id = v_token_id, delivery_attempts = delivery_attempts + 1, last_attempt_at = v_now where id = p_outbox_id;
  return 'READY';
end; $$;

create or replace function public.faro_finalizar_recordatorio(
  p_outbox_id bigint,
  p_token_hash text,
  p_accepted boolean,
  p_provider_id text
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_rut text;
  v_now timestamptz;
  v_rows integer;
  v_token public.faro_activation_tokens%rowtype;
begin
  if p_token_hash is null
     or p_token_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  select rut_empresa into v_rut
    from public.faro_email_outbox
    where id = p_outbox_id
      and kind = 'REMINDER';

  if not found then return false; end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(public.faro_normalizar_rut(v_rut), 0)
  );

  select t.* into v_token
    from public.faro_activation_tokens t
    join public.faro_email_outbox o
      on o.delivery_token_id = t.id
    where o.id = p_outbox_id
      and o.kind = 'REMINDER'
      and t.rut_empresa = v_rut
      and t.token_hash = p_token_hash
    for update of t;

  if not found then return false; end if;

  v_now := clock_timestamp();


  update public.faro_email_outbox
    set status = case
      when p_accepted is true then 'SENT'
      when p_accepted is null then 'UNCERTAIN'
      when delivery_attempts < 3 and v_token.used_at is null
        and v_token.revoked_at is null and v_token.expires_at > v_now
        and exists (select 1 from public.clientes c where c.rut_empresa = v_rut and lower(c.estado) = 'pendiente_activacion') then 'PENDING'
      else 'FAILED'
    end,
    delivery_token_id = case
      when p_accepted is false then null
      else delivery_token_id
    end,
    claimed_at = null,
    available_at = v_now + interval '15 minutes',
    sent_at = case when p_accepted is true then v_now else null end,
    provider_id = p_provider_id
    where id = p_outbox_id
      and kind = 'REMINDER'
      and status in ('CLAIMED','UNCERTAIN')
      and delivery_token_id = v_token.id;

  get diagnostics v_rows = row_count;

  if v_rows <> 1 then return false; end if;

  if p_accepted is false then
    update public.faro_activation_tokens
      set revoked_at = v_now
      where id = v_token.id
        and used_at is null
        and revoked_at is null;
  end if;

  return true;
end; $$;

revoke all on function public.faro_normalizar_rut(text) from public, anon, authenticated;
revoke all on function public.faro_registrar_cliente_pendiente(jsonb,text,timestamptz,text,text[],integer[]) from public, anon, authenticated;
revoke all on function public.faro_registrar_resultado_correo(bigint,text,boolean,text) from public, anon, authenticated;
revoke all on function public.faro_activar_cliente(text) from public, anon, authenticated;
revoke all on function public.faro_reclamar_recordatorios(integer) from public, anon, authenticated;
revoke all on function public.faro_preparar_token_recordatorio(bigint,text,timestamptz) from public, anon, authenticated;
revoke all on function public.faro_finalizar_recordatorio(bigint,text,boolean,text) from public, anon, authenticated;
grant execute on function public.faro_normalizar_rut(text) to service_role;
grant execute on function public.faro_registrar_cliente_pendiente(jsonb,text,timestamptz,text,text[],integer[]) to service_role;
grant execute on function public.faro_registrar_resultado_correo(bigint,text,boolean,text) to service_role;
grant execute on function public.faro_activar_cliente(text) to service_role;
grant execute on function public.faro_reclamar_recordatorios(integer) to service_role;
grant execute on function public.faro_preparar_token_recordatorio(bigint,text,timestamptz) to service_role;
grant execute on function public.faro_finalizar_recordatorio(bigint,text,boolean,text) to service_role;
commit;
