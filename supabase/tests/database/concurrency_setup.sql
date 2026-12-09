-- Prepara un caso local para las dos sesiones de activación. Persiste hasta cleanup.sql.
select * from public.faro_registrar_cliente_pendiente(
  '{"nombre_empresa":"Empresa Concurrencia","rut_empresa":"01.234.567-4","contacto":"Prueba","correo":"concurrency@example.test","whatsapp":null,"region_empresa":10,"experiencia":"NUNCA","inscrito":"NO_SE","cobertura_tipo":"REGIONAL","cobertura":[10],"rubros_macro":["Prueba"],"productos_estrella":["Prueba"],"exclusiones":[],"monto_min":null,"monto_max":null,"sello_mujer":null,"flexibilidad_comercial":"NO","acepta_terminos":true,"acepta_alertas":true}'::jsonb,
  repeat('f',64), clock_timestamp() + interval '48 hours', 'test-terms', array[repeat('1',64),repeat('2',64)], array[3,3]
);
