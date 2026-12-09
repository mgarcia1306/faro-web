# Pruebas PostgreSQL propuestas

Estas pruebas requieren una base Supabase **local y desechable** con una copia compatible de `clientes` y la migración propuesta aplicada. No deben apuntar al proyecto remoto.

1. Ejecutar `registration_contract.sql` con `psql -v ON_ERROR_STOP=1`; la transacción termina en `ROLLBACK`.
2. Ejecutar `concurrency_setup.sql`.
3. Abrir dos sesiones de `psql`. Iniciar `activation_session_a.sql` y, durante su espera, ejecutar `activation_session_b.sql`.
4. Exactamente una sesión debe devolver `true`; la otra debe devolver `false` después de esperar el bloqueo.
5. Ejecutar `concurrency_verify.sql` y finalmente `cleanup.sql`.

El contrato cubre normalización, permisos, correo compartido por empresas distintas, protección contra sobrescritura, token de un solo uso y duración exacta. El par de sesiones cubre la serialización y la activación atómica real.


## Resultados de validacion 2026-12-02

Entorno: PostgreSQL 15 local, conexion loopback.

Pruebas principales aprobadas:

- Registro pendiente y activacion.
- Plan gratuito de 30 dias desde la activacion.
- Reenvio voluntario y control de frecuencia.
- Proteccion contra duplicados.
- Recordatorio automatico para clientes pendientes.
- Exclusion de clientes activos.
- Rechazo de correo y reintento diferido.
- Entrega incierta sin reenvio automatico inmediato.
- Activacion mediante codigo de recordatorio.
- Revocacion de codigos alternativos.
- Instalacion limpia de la migracion consolidada.
- Contratos SQL ampliados y auditoria de permisos.

SHA256 del contrato SQL:
A56AF431768D43D7B340A01C5E334900274B39DBAB873B090510E561F7578C40

SHA256 del esquema local original:
B2585834DF57724967BD6ADBB8BE1770AFA6791B405394F53F452C225C4253B6

Para la instalacion limpia se adaptaron copias temporales
del esquema y del contrato al nombre faro_migracion_ensayo.
Los archivos originales permanecieron intactos.

Limitaciones:

- Los correos de integracion fueron simulados.
- No se ha probado el agotamiento de los tres intentos.
- La recuperacion de claims fue probada mediante SQL,
  no mediante una interrupcion real del proceso.
- No se ha certificado la concurrencia bajo carga.
- No se ha desplegado en Supabase de produccion.
