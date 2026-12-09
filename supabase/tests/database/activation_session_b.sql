-- Iniciar mientras activation_session_a.sql mantiene abierta su transacción.
select public.faro_activar_cliente(repeat('f',64)) as session_b_result;
