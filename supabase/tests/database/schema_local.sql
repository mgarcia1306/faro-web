-- Base vacía de ensayo. Ejecutar con psql, exclusivamente en loopback.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'faro_registro_ensayo' OR NOT coalesce(inet_server_addr() IN ('127.0.0.1','::1'),false) THEN
    RAISE EXCEPTION 'Se requiere faro_registro_ensayo en loopback';
  END IF;
END $$;
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;
create table public.clientes (nombre_empresa text not null,
contacto text not null,
correo text not null,
whatsapp text,
region_empresa integer,
experiencia text,
inscrito text,
cobertura integer[],
rubros_macro text[],
productos_estrella text[],
exclusiones text[],
monto_min bigint default 0,
monto_max bigint,
sello_mujer boolean,
plan text,
fecha_inicio timestamp with time zone default now(),
fecha_fin timestamp with time zone,
estado text,
segundo_apellido text,
rut_empresa text not null,
ultima_alerta_at timestamp with time zone,
flexibilidad_comercial text,
cobertura_tipo text,
acepta_terminos boolean,
acepta_alertas boolean,
version_terminos text,
fecha_aceptacion timestamp with time zone,
constraint clientes_cobertura_codigos_validos CHECK (((cobertura IS NULL) OR ((cobertura <@ ARRAY[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]) AND (array_position(cobertura, NULL::integer) IS NULL)))),
constraint clientes_cobertura_tipo_valido CHECK (((cobertura_tipo IS NULL) OR ((cobertura IS NOT NULL) AND (((cobertura_tipo = 'REGIONAL'::text) AND (cardinality(cobertura) > 0)) OR ((cobertura_tipo = 'NACIONAL'::text) AND (cardinality(cobertura) = 0)))))),
constraint clientes_consentimiento_trazable CHECK (((acepta_terminos IS DISTINCT FROM true) OR ((fecha_aceptacion IS NOT NULL) AND (NULLIF(btrim(version_terminos), ''::text) IS NOT NULL)))),
constraint clientes_flexibilidad_valida CHECK ((flexibilidad_comercial = ANY (ARRAY['NO'::text, 'SI_RELACIONADOS'::text, 'SI_ENCARGO'::text]))),
constraint clientes_montos_validos CHECK ((((monto_min IS NULL) OR (monto_min >= 0)) AND ((monto_max IS NULL) OR (monto_max >= 0)) AND ((monto_min IS NULL) OR (monto_max IS NULL) OR (monto_min <= monto_max)))),
constraint clientes_pkey PRIMARY KEY (rut_empresa),
constraint clientes_region_valida CHECK (((region_empresa >= 1) AND (region_empresa <= 16)))
);
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.clientes TO service_role;
COMMIT;
