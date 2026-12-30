-- Proyecto FARO; depende de public.faro_informes. NO aplicar hasta aprobar el flujo completo.
begin;
create table public.faro_valoracion_informes (
  mensaje_id text primary key references public.faro_informes(mensaje_id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  creada_at timestamptz not null default clock_timestamp(),
  expira_at timestamptz not null default (clock_timestamp()+interval '30 days'),
  valor smallint check (valor between 1 and 3),
  comentario text check (char_length(comentario)<=500),
  respondida_at timestamptz,
  actualizada_at timestamptz,
  check (expira_at>creada_at),
  check ((valor is null)=(respondida_at is null)),
  check ((valor is null)=(actualizada_at is null)),
  check (valor is not null or comentario is null)
);
alter table public.faro_valoracion_informes enable row level security;
revoke all on public.faro_valoracion_informes from public,anon,authenticated,service_role;
grant select,insert,update on public.faro_valoracion_informes to service_role;
create index faro_valoracion_informes_actualizada_idx
  on public.faro_valoracion_informes(actualizada_at desc) where valor is not null;

-- Solo el motor comercial reserva tokens (el token original no llega a esta tabla).
create function public.faro_informe_token_reservar(p_mensaje text,p_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare h text;
begin
  perform 1 from public.faro_informes where mensaje_id=p_mensaje and estado='reservado' for update;
  if not found then return false; end if;
  insert into public.faro_valoracion_informes(mensaje_id,token_hash)
    values(p_mensaje,p_hash) on conflict(mensaje_id) do nothing;
  select token_hash into h from public.faro_valoracion_informes where mensaje_id=p_mensaje;
  return h=p_hash;
end $$;

-- La sola lectura de un enlace no modifica la valoración.
create function public.faro_informe_valorar(p_hash text,p_accion text,p_valor smallint default null,p_comentario text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare f public.faro_valoracion_informes%rowtype; n bigint; c text; t timestamptz;
begin
  if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_accion is null or p_accion not in ('info','registrar')
  then return jsonb_build_object('status','no_disponible'); end if;
  if p_accion='registrar' and (p_valor is null or p_valor not between 1 and 3
     or char_length(p_comentario)>500)
  then return jsonb_build_object('status','invalido'); end if;
  if p_accion='info' and (p_valor is not null or p_comentario is not null)
  then return jsonb_build_object('status','invalido'); end if;
  if p_accion='registrar' then
    select v.* into f from public.faro_valoracion_informes v
       where v.token_hash=p_hash and v.expira_at>clock_timestamp() for update;
  else
    select v.* into f from public.faro_valoracion_informes v
       where v.token_hash=p_hash and v.expira_at>clock_timestamp();
  end if;
  if not found then return jsonb_build_object('status','no_disponible'); end if;
  select numero into n from public.faro_informes where mensaje_id=f.mensaje_id and estado='aceptado';
  if not found or n is null then return jsonb_build_object('status','no_disponible'); end if;
  if p_accion='info' then
    return jsonb_build_object('status','disponible','numero',n);
  end if;
  c:=nullif(btrim(p_comentario),'');
  if f.valor is not distinct from p_valor and f.comentario is not distinct from c then
    return jsonb_build_object('status','sin_cambios');
  end if;
  t:=clock_timestamp();
  update public.faro_valoracion_informes
    set valor=p_valor,comentario=c,respondida_at=coalesce(respondida_at,t),actualizada_at=t
    where mensaje_id=f.mensaje_id;
  return jsonb_build_object('status',case when f.valor is null then 'registrada' else 'actualizada' end);
end $$;
revoke all on function public.faro_informe_token_reservar(text,text),
  public.faro_informe_valorar(text,text,smallint,text) from public,anon,authenticated;
grant execute on function public.faro_informe_token_reservar(text,text),
  public.faro_informe_valorar(text,text,smallint,text) to service_role;
commit;
