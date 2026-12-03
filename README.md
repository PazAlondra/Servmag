# Trama de Mesa

Tienda en español para explorar servilletas, manteles y carpetas decorativas. React y Vite sirven la interfaz. Un servidor de Node.js guarda las cuentas, favoritos y pedidos en SQLite.

## Arranque en Windows

Desde esta carpeta, con Node.js 24:

```powershell
npm.cmd install
Copy-Item .env.example .env
npm.cmd run dev
```

Abre [la tienda local](http://127.0.0.1:5173). La portada muestra la selección de temporada y el botón **Iniciar** abre el panel de productos en `/coleccion`. El catálogo y la bolsa funcionan antes de configurar el envío de correos.

## Correo con contraseña de aplicación

En `.env`, asigna `SMTP_HOST` y `SMTP_PORT` según tu proveedor. En `SMTP_USER` pon la dirección completa del correo que enviará los códigos. Pega en `SMTP_PASS` la contraseña de aplicación que generaste para esa cuenta. Deja `SMTP_FROM` vacío para enviar desde la misma dirección o pon un remitente que tu proveedor permita. Para un puerto de TLS directo usa `SMTP_SECURE=true`. Para STARTTLS usa `SMTP_SECURE=false`.

Reinicia el servidor después de guardar. Registra una cuenta con un correo al que puedas acceder y verifica que llegue el código. Tiene seis dígitos, dura diez minutos y se usa una vez. Después de verificarlo inicia sesión para guardar favoritos o enviar un pedido.

`.env` y la base de datos local están excluidos del control de versiones.

## Catálogo y pedidos

Las fotos provienen de `servilletas`, `manteles` y `carpetas`, al lado del proyecto. Las subcarpetas generan los filtros por temática o acabado. La portada navideña usa fotos de `servilletas/navidad`. Las imágenes se sirven en WebP con una versión ligera para el catálogo y una mayor para la foto ampliada. Puedes editar nombres y precios de referencia en `catalogo.json`. Los importes están en centavos de peso mexicano.

Al añadir o mover fotos, ejecuta `python scripts/catalogo.py` con Pillow instalado y reinicia el servidor. En producción, vuelve a compilar con `npm.cmd run build`. El importador conserva los nombres y precios editados al reorganizar una foto dentro de su categoría.

Los pedidos se guardan con estado pendiente de confirmación. La persona que vende confirma disponibilidad, envío y cobro por su cuenta. Para consultar la lista de folios y abrir un pedido desde el equipo que ejecuta la tienda:

```powershell
npm.cmd run pedidos
npm.cmd run pedidos -- FOLIO
```

La página `/pedidos-personalizados` guarda las solicitudes por cotizar con folios que empiezan por `P-`. El cliente inicia sesión con un correo verificado antes de abrir el formulario. Después de enviarlo puede consultar el folio en **Mi cuenta**. El comando de pedidos también muestra las solicitudes personalizadas y el correo del cliente al abrir un folio.

## Pruebas y compilación

```powershell
npm.cmd test
npm.cmd run build
npm.cmd start
```

La prueba de registro usa un receptor simulado. Para publicar, ejecuta el servidor de Node en un alojamiento con HTTPS, disco persistente para SQLite y salida SMTP. Configura `APP_ORIGIN` con el origen HTTPS público y `HOST` con la interfaz requerida por el alojamiento. El servidor sirve el resultado de Vite y la API bajo el mismo origen.

## Base compartida con Android

Consulta [la integración con Supabase](supabase/README.md) para activar las cuentas, los favoritos y los pedidos compartidos, sincronizar el catálogo y configurar los permisos de la app Android.

## Publicación en Vercel

Importa la carpeta `trama-de-mesa` como raíz del proyecto, con el preset **Vite**. La configuración sirve `/coleccion` y `/pedidos-personalizados` desde Vite, y dirige las rutas `/api` a una Vercel Function con Node.js 24.

Agrega `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SECRET_KEY` en **Production**. Marca la clave privada como **Sensitive**. Configura `APP_ORIGIN` con el dominio público de tu tienda, incluyendo `https://`. Si queda vacío, la función usa el dominio de producción que Vercel expone mediante sus variables de sistema. Vuelve a desplegar tras cambiar variables.

Prepara las tablas y el catálogo en ServimaG como indica la [guía de Supabase](supabase/README.md) y configura ahí el SMTP y el correo de confirmación por código. En Vercel, el registro, los favoritos y los pedidos usan Supabase. Si la conexión está pendiente, puedes abrir el catálogo mientras la API devuelve un aviso de conexión pendiente.
