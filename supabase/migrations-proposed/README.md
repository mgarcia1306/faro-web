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

## Limpieza de registros nunca activados (20-12-2026)

**Aplicada en el proyecto de clientes FARO** (migración Supabase `20261220051203`); el archivo es respaldo de la migración ya aplicada, no una instrucción para ejecutarla de nuevo.

- La tarea `faro-limpiar-registros-pendientes-14-dias` usa el `pg_cron` existente y se ejecuta a diario a las 07:15 UTC. Revisa hasta 100 registros por ciclo.
- Antigüedad mínima: 14 días desde `fecha_aceptacion`, sin reiniciar el plazo por reenvíos. Sin fecha trazable o con RUT inválido se requiere revisión manual.
- Se exige estado pendiente de activación, fechas de inicio y fin nulas, ausencia de alertas previas, tokens usados y bienvenida de activación. Se conservan códigos vigentes y envíos reclamados en los últimos 15 minutos; se revisarán de nuevo después de expirar.
- Se reutiliza el bloqueo por RUT del registro y la activación. Se omiten clientes con bloqueos concurrentes, y se comprueban las condiciones de nuevo antes de borrar. Los tokens y los registros de correo dependientes se eliminan por las claves foráneas existentes.
- Solo el rol de mantenimiento `postgres` puede ejecutar la función SECURITY INVOKER. No se exponen RUT ni correos en el registro agregado. No se modifican clientes activos, vencidos, ni la base radar_faro.
- La migración contiene un ensayo con ocho casos y reversión de todos los cambios de prueba. Verificación inicial: tres activos, cero pendientes, cero fixtures y ejecución manual de comprobación con cero eliminaciones. La próxima ejecución automática queda por observar.

Para desactivar temporalmente la rutina sin tocar los registros, un administrador puede ejecutar `select cron.unschedule('faro-limpiar-registros-pendientes-14-dias');`. Para una solicitud de eliminación individual, comprobar primero identidad, estado y evidencia de activación y obtener autorización.
