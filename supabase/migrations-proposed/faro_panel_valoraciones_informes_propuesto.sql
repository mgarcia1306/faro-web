-- Candidato: aplicar exclusivamente en FARO después de faro_valoracion_informes_propuesto.sql.
-- El rol restringido del panel ya existe; no crear credenciales ni ampliar acceso a otras tablas.
BEGIN;
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='faro_panel_clientes_ro' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Rol restringido del panel no disponible';
 END IF;
END $$;
REVOKE ALL ON TABLE public.faro_valoracion_informes FROM faro_panel_clientes_ro;
GRANT SELECT (valor, respondida_at) ON TABLE public.faro_valoracion_informes TO faro_panel_clientes_ro;
CREATE POLICY faro_panel_lectura_valoraciones ON public.faro_valoracion_informes
 FOR SELECT TO faro_panel_clientes_ro USING (valor IS NOT NULL);
COMMIT;
