# Supabase para Trama de Mesa

La tienda y la app Android pueden compartir las cuentas de Supabase Auth y las mismas tablas. Los permisos de base de datos se controlan con RLS, las políticas de seguridad por fila de Postgres.

## Activar la conexión

1. Usa un proyecto de Supabase dedicado a la tienda. Ejecuta [esquema.sql](esquema.sql) una sola vez en su SQL Editor.
2. En Authentication, activa la confirmación de correo. Configura el SMTP personalizado y pon `{{ .Token }}` en la plantilla **Confirm signup** para enviar el código que solicita la tienda. Si usas Gmail, configura allí el mismo remitente y la contraseña de aplicación que generaste. Mantén la longitud del código en seis dígitos.
3. En el archivo `.env` de la tienda, guarda `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SECRET_KEY` del mismo proyecto. Guarda la clave privada únicamente en el servidor de la tienda.
4. Ejecuta `npm.cmd run catalogo:supabase` para importar las fichas del catálogo y reinicia el servidor. Repite la sincronización al editar o agregar piezas en `catalogo.json`. La sincronización agrega o actualiza fichas por ID.

Con esas variables vacías, continúa el modo local de SQLite y se usa el SMTP de `.env`. En modo Supabase el correo de registro lo envía Supabase Auth. Las cuentas y pedidos que ya existan en SQLite requerirán una importación antes de cambiar a Supabase. Los dos almacenes son independientes.

[SMTP personalizado de Supabase](https://supabase.com/docs/guides/auth/auth-smtp) · [Plantillas de correo](https://supabase.com/docs/guides/auth/auth-email-templates)

## Conectar desde Android Studio

Agrega el permiso `android.permission.INTERNET` a `AndroidManifest.xml`. Configura el cliente Kotlin con la URL y la **clave publicable** del proyecto, con los módulos Auth y Postgrest. El cliente inicia sesión en Supabase Auth por correo y contraseña y usa el token de esa sesión para operar como `authenticated`. [Cliente Supabase para Kotlin](https://supabase.com/docs/reference/kotlin/introduction)

| Tabla | Acceso desde Android |
| --- | --- |
| `trama_productos` | Consultar el catálogo activo, incluso como visitante. |
| `trama_favoritos` | Consultar, guardar y quitar los favoritos de la propia cuenta. Al guardar, envía solo `product_id`. |
| `trama_pedidos` | Consultar los pedidos de catálogo propios. |
| `trama_personalizados` | Consultar las solicitudes personalizadas propias. |

Para enviar pedidos desde la app, usa las rutas `POST /api/pedidos` y `POST /api/pedidos-personalizados` del servidor de la tienda con `Authorization: Bearer <token de acceso de Supabase>`. El servidor verifica la cuenta, calcula el total del catálogo y valida los datos antes de guardar. Usa un `requestId` único por solicitud y reutilízalo al reintentar. Puedes tomar el formato de los cuerpos de las pruebas de [la tienda](../test/tienda.test.js).

Los campos `image` y `thumbnail` contienen rutas de las fotos en la tienda. En Android combina esas rutas con la URL HTTPS del sitio donde se sirvan. La clave privada, la contraseña SMTP y las credenciales de Postgres se guardan fuera de la app Android.

[Permisos de Data API y RLS](https://supabase.com/docs/guides/api/securing-your-api)
