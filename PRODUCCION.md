# FARO — preparación de la web de producción

Esta rama contiene una vista previa comercial separada de `main` y del sitio
`faro-testing.web.app`. No se ha configurado ni publicado un sitio de producción.
El dominio de pruebas sigue usando su propia configuración.

## Vista previa local

- Ejecutar `./preparar-hosting.ps1` desde PowerShell para copiar exclusivamente
  las páginas y activos comerciales a `preview-produccion`. El script comprueba
  los hashes y el inventario.
- Abrir `preview-produccion/index.html` en el navegador o usar Live Server
  de VS Code sobre ese directorio (no sobre la raíz del repositorio).
- Los botones de registro y pago están deshabilitados. No se conectan a la base
  de datos, ni a Mercado Pago. No publicar la vista previa como producción.
- Los activos son los originales del sitio de prueba (mismos hashes).
- Las páginas incluyen noindex. `.firebaserc` no contiene un proyecto por
  defecto y `firebase.json` apunta a `public-produccion`, directorio no
  generado por el script de vista previa. Así se evita desplegar en testing.

## Antes de publicar

1. Confirmar precios CLP, impuestos y descuentos de 1, 3, 6 y 12 meses para
   los tres planes. Los descuentos semestral y anual están propuestos, sin
   porcentajes inventados; tomar una decisión sobre la opción trimestral.
2. Definir modalidad de renovación (automática autorizada o prepago manual),
   cancelación y devolución. Usar Mercado Pago Checkout/planes; no registrar
   tarjetas, credenciales ni access token en el sitio. El enlace de pago se
   asocia al cliente/plan/período y nunca es evidencia suficiente de pago.
3. Implementar y probar en entorno de prueba el flujo conjunto de registro,
   selección, confirmación del pago en backend, webhook verificado e
   idempotencia. La prueba pública empieza sin tarjeta y sin cobros, al
   confirmar la activación; queda pausada si no se contrata.
4. Completar y revisar identidad legal del prestador, términos y privacidad.
   Aprobar el borrador antes de habilitar formularios y cobros. Confirmar
   retención y procedimiento para reactivar o eliminar cuentas.
5. Revisar la tabla de planes y la lógica del motor: piloto 30 días,
   prueba de entrada 15 días (ambas con beneficios Pro), Básico, Pro y Premium.
   Horarios propuestos: 3, 6 y 17 respectivamente. No se envían informes vacíos;
   horarios candidatos, no configuración aplicada.
6. Crear/seleccionar un proyecto Firebase Hosting separado, con dominio de
   producción. Revisar URLs de activación/valoración y fuentes de datos,
   usando configuración propia; no copiar secretos ni el destino de testing.
   Sólo tras autorización explícita generar `public-produccion`,
   eliminar noindex y publicar con --project y destino explícitos.
