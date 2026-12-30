# Entorno local de registro FARO

Para desarrollo local usar `EMAIL_TRANSPORT=simulation`. El proyecto alojado aplica controles propios antes de registrar o reenviar.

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

El piloto carece de webhook de rebotes. Para automatizar el tratamiento de rebotes se deberá implementar un endpoint interno autenticado que valide la firma del proveedor, relacione su identificador con `faro_email_outbox.provider_id` y marque `bounce_known` en los tokens asociados. El evento debe ser idempotente, no aceptar datos desde el navegador y bloquear cualquier recordatorio posterior. Este trabajo queda pendiente y no se simula como verificado.

## Ensayo sin Docker

Con PostgreSQL nativo en loopback, crea la base vacía faro_registro_ensayo. Ejecuta schema_local.sql dentro de esa base, luego la migración propuesta y las pruebas descritas en tests/database/README.md. La estructura de ensayo reproduce columnas, tipos, defaults y restricciones consultados en el catálogo de FARO el 1 de diciembre de 2026. Los clientes del ensayo se generan mediante las pruebas. Usa una instancia de desarrollo dedicada, ya que los roles de PostgreSQL pertenecen a la instancia.

Una bienvenida rechazada permite reingresar el mismo RUT y correo y emitir otro código. Una solicitud inconclusa admite ese reintento después de 15 minutos. El reintento conserva la ficha. Un recordatorio rechazado expresamente vuelve a la cola tras 15 minutos, hasta tres intentos en total y solo mientras el token de origen cumpla sus condiciones. Un intento cuyo resultado sea incierto queda disponible para conciliación manual. En local se usa el transporte simulado.

## Destinatario del piloto

En FARO alojado, registrar-cliente y solicitar-reenvio usan Gmail con TLS implícito por 465 y los secretos SMTP_USER y SMTP_PASSWORD. EMAIL_TEST_MODE debe ser true. La lista de dos huellas SHA-256 se comprueba antes de la RPC y antes de abrir el sobre. La dirección primaria es el remitente. Los alias no están autorizados.

FARO_ACTIVATION_TRANSPORT toma el valor smtp por defecto en ese proyecto, incluso con el antiguo EMAIL_TRANSPORT=resend. Para revertir manualmente solo el buzón original, configurar FARO_ACTIVATION_TRANSPORT=resend con los secretos previos RESEND_API_KEY, EMAIL_FROM y EMAIL_TEST_RECIPIENT. No se intenta otro proveedor al fallar SMTP. No reenviar una operación incierta sin conciliar la bandeja de salida.

Las RPC conservan los límites y emiten una sola reserva por solicitud elegible. Cada mensaje usa una huella de su clave de idempotencia como Message-ID. Una desconexión después de iniciar el contenido deja un resultado incierto. El código se suministra en el cuerpo HTML, nunca en la URL ni en los registros. La activación sigue siendo de un solo uso.

Desde supabase/functions ejecutar `deno test --allow-env _tests/email_test.ts _tests/http_test.ts _tests/resend_test.ts`. Inyectar FARO_PILOTO_2 en el entorno local para incluir la segunda dirección sin publicarla en Git. Las pruebas usan conexiones simuladas.

## Selector de rubros v4 (candidato de desarrollo, 18-12-2026)

Se reutiliza `data/rubros_faro.json` (seis áreas, 39 rubros); IDs, nombres y
códigos UNSPSC de v3 se conservan. El formulario carga únicamente este mapa.
Puede seleccionar rubros de distintas áreas, quitar selecciones o ingresar
un texto manual. Solo una equivalencia completa, normalizada y única
permite sugerir un rubro, que requiere confirmación. Una señal de búsqueda
no es una equivalencia de interfaz. Si falla la carga, permanece el ingreso manual.

Sin migración: `rubros_macro` es el arreglo de texto existente, máximo 20 valores
de 120 caracteres. Se guardan los textos originales primero (normalización de
espacios y deduplicación sin distinguir mayúsculas) más los nombres canónicos
confirmados, sin incorporar campos administrativos. La asociación individual
original→canónico no se persiste como metadato; requeriría otro contrato.
La lista de destinatarios, las funciones de registro y su transporte no se modifican.

Pruebas: `node --test tests/sugerencias.test.js` (incluye validador real).
Abrir `tests/registration-flow.test.html` en un servidor local para el flujo
simulado. Para probar el formulario completo sin conexión a producción:
`python tests/rubros-browser.test.py` con Playwright y Chromium instalados
(`CHROMIUM_PATH` opcional). El ensayo automatizado usa loopback, bloquea toda
solicitud externa y no envía mensajes. Ejecutar antes de Firebase Hosting:
la disponibilidad de Chromium y la batería Deno siguen siendo requisitos de
validación del despliegue. No desplegar ni fusionar este candidato automáticamente.

## Bienvenida posterior a activación

Aplicar la propuesta `20261219_bienvenida_activacion.sql` antes de desplegar
`activar-cliente`. Se conserva `WELCOME` para el primer correo con código.
`ACTIVATED_WELCOME` se reserva en la misma transacción de una activación nueva,
se envía a la dirección registrada usando las restricciones SMTP existentes y
se finaliza con SENT, FAILED o UNCERTAIN. Una activación anterior no reserva
nada. Una reserva CLAIMED interrumpida o UNCERTAIN exige conciliación manual:
nunca se reenvía automáticamente. FAILED también se revisa manualmente en el
piloto. La entrega no condiciona la confirmación de una activación ya realizada.
No se publica el perfil ni identificadores del outbox en la respuesta HTTP.
El correo se compone desde el perfil persistido y los horarios aplicables.
El envío no tiene cron ni tarea de recuperación automática.
Pruebas sin correo real: `node --test tests/activation-welcome.test.mjs`.

## Valoración individual de oportunidades (candidato 18-12-2026)

`valoracion.html` con sus CSS y JS integra la futura valoración (confirmación
obligatoria y motivo negativo opcional). Apertura por loopback: demostración
sin petición a Supabase, sin datos guardados. En Hosting, sólo los dos dominios
existentes de faro-testing aceptan un enlace con token opaco. El token se extrae
del fragmento, se retira del historial y se usa exclusivamente al confirmar;
no hay clave Supabase ni identificador de cliente en la página.

`node --test tests/valoracion.test.mjs tests/sugerencias.test.js` prueba
la lógica del navegador con un DOM simulado. Se añaden sólo tres archivos
públicos a la lista de `preparar-hosting.ps1`; nunca el panel de administración.
El endpoint y SQL propuestos están en el candidato separado de fap y pertenecen
a radar_faro (no al proyecto de clientes). No se conectan ni despliegan sin
validar PostgreSQL, Deno, navegador real y sin autorización expresa.

## Valoración por informe (30-12-2026)

Las migraciones de valoración y permisos del panel se aplicaron en FARO y se verificó RLS. La función registrar-valoracion-informe está desplegada; nunca registra al abrir el enlace. Preparar Hosting con `preparar-hosting.ps1` y publicar en faro-testing. No habilitar el envío de enlaces en fap hasta verificar la página publicada y el endpoint. La valoración individual de oportunidades sigue independiente.
