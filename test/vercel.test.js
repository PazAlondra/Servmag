import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVercelHandler } from '../api/tienda.js';
import { createSupabaseRoute, supabaseRequest } from '../server/supabase.js';

const site = 'https://tienda-prueba.vercel.app';
const config = { url: 'https://example.supabase.co', publishable: 'sb_publishable_test', secret: 'sb_secret_test' };
const env = {
  VERCEL_ENV: 'production',
  VERCEL_PROJECT_PRODUCTION_URL: 'tienda-prueba.vercel.app',
  VERCEL_URL: 'deployment-prueba.vercel.app',
};

function credentials(origin) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: 'cliente@example.test', password: 'clave-de-prueba' }),
  };
}

test('Vercel reenvía la sesión a Supabase, acepta el dominio de producción y conserva ambas cookies', async () => {
  let calls = 0;
  const route = createSupabaseRoute(config, new Map(), async (path, options) => {
    calls++;
    assert.equal(path, '/auth/v1/token?grant_type=password');
    assert.deepEqual(options.body, { email: 'cliente@example.test', password: 'clave-de-prueba' });
    return {
      user: { id: 'cliente', email: 'cliente@example.test', email_confirmed_at: '2026-12-03', user_metadata: { name: 'Cliente' } },
      access_token: 'access', refresh_token: 'refresh', expires_in: 3600,
    };
  });
  const handler = createVercelHandler(env, route);
  const wrong = await handler(new Request(site + '/api/entrar', credentials('https://otro.example')));
  assert.equal(wrong.status, 403);
  assert.equal(calls, 0);
  const response = await handler(new Request(site + '/api/tienda?endpoint=entrar', credentials(site)));
  assert.equal(response.status, 200);
  assert.equal(calls, 1);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every(cookie => cookie.includes('HttpOnly') && cookie.includes('Secure')));
  assert.deepEqual(await response.json(), { user: { name: 'Cliente', email: 'cliente@example.test' } });
});

test('una API sin Supabase configurado responde sin intentar abrir SQLite', async () => {
  const handler = createVercelHandler({});
  for (const path of ['/api/sesion', '/api/tienda?endpoint=sesion']) {
    const response = await handler(new Request(site + path));
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /Supabase/);
  }
  assert.equal((await handler(new Request(site + '/api/tienda?endpoint=ajena'))).status, 404);
});

test('Vercel informa a la web cuando el correo todavía falta por confirmar', async () => {
  const upstream = supabaseRequest(config, async () => Response.json({ error_code: 'email_not_confirmed' }, { status: 400 }));
  const handler = createVercelHandler(env, createSupabaseRoute(config, new Map(), upstream));
  const response = await handler(new Request(site + '/api/entrar', credentials(site)));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, 'email_not_confirmed');
  assert.deepEqual(response.headers.getSetCookie(), []);
});
