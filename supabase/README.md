# Supabase para ServimaG

La tienda y la app Android pueden compartir las cuentas de Supabase Auth y las mismas tablas. Los permisos de base de datos se controlan con RLS, las políticas de seguridad por fila de Postgres.

## Activar la conexión

1. Usa un proyecto de Supabase dedicado a la tienda. Ejecuta [esquema.sql](esquema.sql) una sola vez en su SQL Editor.
2. En Authentication, activa la confirmación de correo y configura el SMTP y la plantilla como se indica abajo.
3. En el archivo `.env` de la tienda, guarda `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SECRET_KEY` del mismo proyecto. Guarda la clave privada únicamente en el servidor de la tienda.
4. Ejecuta `npm.cmd run catalogo:supabase` para importar las fichas del catálogo y reinicia el servidor. Repite la sincronización al editar o agregar piezas en `catalogo.json`. La sincronización agrega o actualiza fichas por ID.

Con esas variables vacías, continúa el modo local de SQLite y se usa el SMTP de `.env`. En modo Supabase el correo de registro lo envía Supabase Auth. Las cuentas y pedidos que ya existan en SQLite requerirán una importación antes de cambiar a Supabase. Los dos almacenes son independientes.

[SMTP personalizado de Supabase](https://supabase.com/docs/guides/auth/auth-smtp) · [Plantillas de correo](https://supabase.com/docs/guides/auth/auth-email-templates)

## Bolsa compartida

Ejecuta [bolsa-compartida.sql](bolsa-compartida.sql) en el SQL Editor del mismo proyecto, después de instalar las tablas de la tienda. La web y Android consultan la bolsa al iniciar sesión, al volver a la app y mientras la bolsa está abierta. Las bolsas de invitado se incorporan a la cuenta al sincronizar y, cuando una pieza ya existe, se conserva la cantidad mayor. Un pedido de catálogo descuenta las unidades compradas dentro de la misma operación que guarda el folio.

## Existencias y modo vendedor

Ejecuta [ventas.sql](ventas.sql) y [vendedores-pendientes.sql](vendedores-pendientes.sql) después de la bolsa compartida. Cada pieza del catálogo comienza con una unidad. La disponibilidad es `existencias - reservadas`. Los pedidos de catálogo nuevos reservan sus unidades al guardarse. Un pedido anterior a la migración intenta reservar al marcarse enviado. La cancelación libera la reserva y la confirmación de recepción descuenta las existencias. El vendedor registra el estado de envío desde su panel.

Un administrador del proyecto puede habilitar el modo vendedor para una cuenta existente y verificada desde el SQL Editor. Cambia el correo del ejemplo por el de la cuenta autorizada:

```sql
insert into public.trama_vendedores (user_id)
select id from auth.users
where lower(email) = 'vendedor@example.com' and email_confirmed_at is not null
on conflict do nothing;
```

Los mensajes de un pedido personalizado solo están disponibles para su cliente y las cuentas autorizadas como vendedores.

Para preautorizar un correo que aún no tiene cuenta, agrega su dirección exacta en minúsculas a `public.trama_vendedores_pendientes`. La API canjea esa autorización una sola vez, cuando la cuenta ya está verificada. La dirección se vincula al identificador de la cuenta y se elimina de la lista pendiente.

## Verificación por código con Gmail

1. En **Authentication → Emails → SMTP Settings**, activa **Enable custom SMTP**. Usa `smtp.gmail.com`, puerto `587`, la dirección completa de Gmail como **Sender email address** y **Username**, la contraseña de aplicación de Google como **Password** y `ServimaG` como **Sender name**. Guarda la configuración.
2. En **Authentication → Emails → Templates → Confirm signup**, usa el asunto `Tu código de verificación | ServimaG` y este cuerpo HTML:

   ```html
   <h2>Verifica tu correo para ServimaG</h2>
   <p>Introduce este código en la tienda:</p>
   <p><strong>{{ .Token }}</strong></p>
   ```

3. En el proveedor **Email**, conserva **Confirm email** activado y la longitud del código en seis dígitos. Solicita un nuevo código desde la web y úsalo antes de pedir otro.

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
