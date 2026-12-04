import { Readable } from 'node:stream';
import products from '../catalogo.json' with { type: 'json' };
import { createSupabaseRoute, supabaseConfig } from '../server/supabase.js';

const endpoints = new Set([
  'sesion', 'registro', 'verificar', 'reenviar', 'entrar', 'salir',
  'favoritos', 'bolsa', 'pedidos', 'pedidos-personalizados',
  'disponibilidad', 'vendedor', 'ventas', 'seguimiento', 'conversacion',
]);

function vercelOrigin(url, env) {
  if (env.APP_ORIGIN) return new URL(env.APP_ORIGIN).origin;
  const hostname = env.VERCEL_ENV === 'production'
    ? env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL
    : env.VERCEL_BRANCH_URL || env.VERCEL_URL;
  return hostname ? `https://${hostname}` : url.origin;
}

export function createVercelHandler(env = process.env, suppliedRoute) {
  let route = suppliedRoute;
  return async function handle(request) {
    const headers = new Headers({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    const url = new URL(request.url);
    const endpoint = url.pathname === '/api/tienda'
      ? url.searchParams.get('endpoint')
      : url.pathname.match(/^\/api\/([^/]+)\/?$/)?.[1];
    if (!endpoints.has(endpoint)) {
      return Response.json({ error: 'Esta página no existe.' }, { status: 404, headers });
    }

    if (!route) {
      try {
        const config = supabaseConfig(env);
        if (!config) throw new Error('Supabase no está configurado.');
        route = createSupabaseRoute(config, new Map(products.map(product => [product.id, product])));
      } catch {
        return Response.json({ error: 'La tienda aún no tiene configurada su conexión con Supabase.' }, { status: 503, headers });
      }
    }

    try {
      const req = request.body ? Readable.fromWeb(request.body) : Readable.from([]);
      req.method = request.method;
      req.headers = Object.fromEntries(request.headers);
      req.siteOrigin = vercelOrigin(url, env);
      const res = {
        setHeader(name, value) {
          headers.delete(name);
          for (const entry of Array.isArray(value) ? value : [value]) headers.append(name, entry);
        },
      };
      const result = await route(req, res, '/api/' + endpoint);
      return Response.json(result, { headers });
    } catch (error) {
      if (!error.status) console.error('Error en la API de Trama de Mesa:', error);
      return Response.json(
        {
          error: error.status ? error.message : 'Ocurrió un error. Inténtalo de nuevo.',
          ...(error.code === 'email_not_confirmed' && { code: error.code }),
        },
        { status: error.status ?? 500, headers },
      );
    }
  };
}

export default { fetch: createVercelHandler() };
