begin;
select public.faro_activar_cliente(repeat('f',64)) as session_a_result;
select pg_sleep(5);
commit;
