begin;
delete from public.clientes where public.faro_normalizar_rut(rut_empresa) = '1234567-4' and correo = 'concurrency@example.test';
commit;
