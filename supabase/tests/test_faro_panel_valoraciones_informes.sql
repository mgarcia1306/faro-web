-- Solo PostgreSQL efímero, después de test_faro_valoracion_informe.sql.
CREATE ROLE faro_panel_clientes_ro NOLOGIN NOSUPERUSER NOBYPASSRLS;
\ir ../migrations-proposed/faro_panel_valoraciones_informes_propuesto.sql

-- Datos ficticios adicionales: un crítico, un parcial, un satisfecho ya probado,
-- una valoración antigua y una reserva sin respuesta que no debe contar.
INSERT INTO public.faro_informes(mensaje_id,numero,estado) VALUES
 ('<bajo>',50,'aceptado'),('<medio>',51,'aceptado'),('<antiguo>',52,'aceptado'),('<sin-respuesta>',53,'reservado');
INSERT INTO public.faro_valoracion_informes(mensaje_id,token_hash,valor,respondida_at,actualizada_at) VALUES
 ('<bajo>',repeat('d',64),1,now(),now()),
 ('<medio>',repeat('e',64),2,now(),now()),
 ('<antiguo>',repeat('f',64),3,now()-interval '31 days',now()-interval '31 days'),
 ('<sin-respuesta>',repeat('0',64),NULL,NULL,NULL);

SET ROLE faro_panel_clientes_ro;
DO $$
BEGIN
 ASSERT pg_catalog.row_security_active('public.faro_valoracion_informes'::regclass);
 ASSERT has_column_privilege(current_user,'public.faro_valoracion_informes','valor','SELECT');
 ASSERT has_column_privilege(current_user,'public.faro_valoracion_informes','respondida_at','SELECT');
 ASSERT NOT has_column_privilege(current_user,'public.faro_valoracion_informes','token_hash','SELECT');
 ASSERT NOT has_column_privilege(current_user,'public.faro_valoracion_informes','mensaje_id','SELECT');
 ASSERT NOT has_column_privilege(current_user,'public.faro_valoracion_informes','comentario','SELECT');
 ASSERT NOT has_table_privilege(current_user,'public.faro_valoracion_informes','INSERT,UPDATE,DELETE');
 ASSERT NOT has_function_privilege(current_user,'public.faro_informe_valorar(text,text,smallint,text)','EXECUTE');
 ASSERT (SELECT count(valor)=4 FROM public.faro_valoracion_informes);
 ASSERT (SELECT count(valor)=3 FROM public.faro_valoracion_informes WHERE respondida_at>=now()-interval '30 days');
 ASSERT (SELECT count(valor)=1 FROM public.faro_valoracion_informes WHERE respondida_at>=now()-interval '30 days' AND valor=1);
 ASSERT (SELECT count(valor)=1 FROM public.faro_valoracion_informes WHERE respondida_at>=now()-interval '30 days' AND valor=2);
 ASSERT (SELECT count(valor)=1 FROM public.faro_valoracion_informes WHERE respondida_at>=now()-interval '30 days' AND valor=3);
END $$;
RESET ROLE;
SELECT 'PANEL: OK (solo valor y fecha, conteos, RLS, sin datos sensibles ni mutaciones)' AS resultado;
