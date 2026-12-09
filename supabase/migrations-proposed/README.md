# Migraciones propuestas de FARO

Este directorio es deliberadamente distinto de `supabase/migrations/`: su contenido es una propuesta revisable y **no debe aplicarse automáticamente**.

Antes de mover una migración al directorio oficial se debe:

1. validar RUT inválidos y RUT normalizados duplicados en una copia local; el correo no es un identificador único;
2. ejecutar las pruebas SQL y de concurrencia;
3. revisar los permisos `service_role`, RLS y los consumidores del estado `activo`;
4. definir secretos y orígenes permitidos;
5. respaldar el proyecto y aprobar una ventana de despliegue.

La propuesta usa funciones `SECURITY INVOKER`, limita las secuencias concedidas a las dos tablas nuevas y serializa las operaciones por RUT antes de bloquear cliente, tokens y outbox. La propia migración se detiene sin mostrar datos personales si detecta RUT preexistentes inválidos o duplicados.


## Validacion local 2026-12-02

Estado: APROBADA EN POSTGRESQL LOCAL.

- Instalacion desde una base limpia: faro_migracion_ensayo.
- Esquema inicial aplicado correctamente.
- Migracion consolidada aplicada con COMMIT.
- Contratos SQL ejecutados sin errores.
- RLS habilitado en las cuatro tablas.
- RLS forzado en las tres tablas nuevas.
- Ocho funciones SECURITY INVOKER con search_path vacio.
- Acceso anon y authenticated restringido en los permisos auditados.
- Sin registros residuales despues de las pruebas.

SHA256 de la migracion validada:
B70E74F36880AACF4D71007D5F42E6FC5140966ADD612E993875EAC8EB588461

Pendiente antes de produccion:

- Verificar compatibilidad con Bestia 2.
- Revisar estructura y permisos efectivos de Supabase FARO.
- Validar configuracion de secretos y correo.
- Aprobar respaldo y ventana de despliegue.

La migracion permanece en migrations-proposed.
No se autoriza su aplicacion automatica.
