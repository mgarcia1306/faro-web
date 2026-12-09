# Entorno local de registro FARO

Esta implementación no contiene transporte de correo real. `EMAIL_TRANSPORT` debe permanecer en `simulation`; cualquier otro valor hace fallar el transporte de forma cerrada.

Flujo previsto para revisión local:

1. copiar `.env.example` a un archivo local no versionado y reemplazar únicamente los secretos de desarrollo;
2. revisar y aplicar la migración propuesta a una base local desechable;
3. servir las funciones con Supabase CLI;
4. ejecutar `deno test supabase/functions/_tests`;
5. abrir `tests/registration-flow.test.html` mediante un servidor HTTP local.

La función de recordatorio no tiene cron ni automatización asociada. Solo acepta POST con el secreto interno `REMINDER_JOB_SECRET`.

## IP confiable y límites

La función no confía por defecto en `X-Forwarded-For` ni en otro encabezado enviado por el navegador. El límite por IP se habilita solo mediante `TRUSTED_CLIENT_IP_HEADER`, después de confirmar que el gateway controlado sobrescribe ese encabezado y no acepta valores aportados por el cliente. Aunque no exista IP confiable, siguen vigentes los límites persistentes por correo y RUT.

El cuerpo JSON se lee como flujo y se rechaza al superar 64 KiB (registro) o 1 KiB (activación), incluso cuando falta o se falsifica `Content-Length`.

## Recordatorios y recuperación

Antes de preparar un recordatorio se vuelven a comprobar cliente pendiente, token original vigente y no utilizado, aceptación del correo inicial y ausencia de rebote conocido. Un `CLAIMED` de más de 15 minutos sin token de entrega vuelve a `PENDING`; si ya existe un token de entrega se marca `FAILED`, porque un fallo posterior al intento de envío es ambiguo y no debe provocar un correo duplicado.

## Rebotes cuando exista transporte real

Todavía no hay proveedor ni webhook de correo. Antes de habilitar un transporte real se deberá implementar un endpoint interno autenticado que valide la firma del proveedor, relacione su identificador con `faro_email_outbox.provider_id` y marque `bounce_known` en los tokens asociados. El evento debe ser idempotente, no aceptar datos desde el navegador y bloquear cualquier recordatorio posterior. Este trabajo queda pendiente y no se simula como verificado.

## Ensayo sin Docker

Con PostgreSQL nativo en loopback, crea la base vacía faro_registro_ensayo. Ejecuta schema_local.sql dentro de esa base, luego la migración propuesta y las pruebas descritas en tests/database/README.md. La estructura de ensayo reproduce columnas, tipos, defaults y restricciones consultados en el catálogo de FARO el 1 de diciembre de 2026. Los clientes del ensayo se generan mediante las pruebas. Usa una instancia de desarrollo dedicada, ya que los roles de PostgreSQL pertenecen a la instancia.

Una bienvenida rechazada permite reingresar el mismo RUT y correo y emitir otro código. Una solicitud inconclusa admite ese reintento después de 15 minutos. El reintento conserva la ficha. Un recordatorio rechazado expresamente vuelve a la cola tras 15 minutos, hasta tres intentos en total y solo mientras el token de origen cumpla sus condiciones. Un intento cuyo resultado sea incierto queda disponible para conciliación manual. En esta versión el transporte es simulado y el job se invoca manualmente.

## Destinatario del piloto

En el piloto alojado, Resend entrega la activación exclusivamente a `faro.radar@gmail.com`. Configurar `EMAIL_TEST_MODE=true`, `EMAIL_TEST_RECIPIENT` con ese buzón y `EMAIL_FROM` con el remitente autorizado de Resend. La simulación descrita arriba corresponde al entorno local.
