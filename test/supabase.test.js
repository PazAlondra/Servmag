import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { createSupabaseRoute, supabaseConfig, supabaseRequest } from '../server/supabase.js';

const config = { url: 'https://example.supabase.co', publishable: 'sb_publishable_test', secret: 'sb_secret_test' };
const user = { id: randomUUID(), email: 'cliente@example.test', email_confirmed_at: new Date().toISOString(), user_metadata: { name: 'Cliente' } };
const item = { id: 'mantel-ejemplo', name: 'Mantel ejemplo', price: 69000 };

function request(body, accessToken) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  req.headers = { host: 'localhost:5173', 'content-type': 'application/json' };
  if (accessToken) req.headers.authorization = 'Bearer ' + accessToken;
  req.method = body ? 'POST' : 'GET';
  return req;
}

test('el servidor separa la clave publicable de la clave privada', async () => {
  assert.equal(supabaseConfig({}), null);
  assert.throws(() => supabaseConfig({ SUPABASE_URL: config.url }));
  let sent;
  const query = supabaseRequest(config, async (url, options) => {
    sent = { url, options };
    return Response.json([]);
  });
  await query('/rest/v1/trama_pedidos', { token: 'sesión-cliente' });
  assert.deepEqual(sent.options.headers, { apikey: config.publishable, Authorization: 'Bearer sesión-cliente' });
  await query('/rest/v1/trama_pedidos', { admin: true, method: 'POST', body: {} });
  assert.equal(sent.options.headers.apikey, config.secret);
  assert.ok(!('Authorization' in sent.options.headers));
});

test('un pedido Android requiere correo verificado y usa el precio y usuario del servidor', async () => {
  const calls = [];
  const handler = createSupabaseRoute(config, new Map([[item.id, item]]), async (path, options) => {
    calls.push({ path, ...options });
    if (path === '/auth/v1/user') return options.token === 'verificado' ? user : {};
    if (options.method === 'POST') {
      const { id, created, total, items } = options.body;
      return [{ id, created, total, items }];
    }
    return [];
  });
  const order = {
    user_id: randomUUID(), requestId: randomUUID(), items: [{ id: item.id, quantity: 2, price: 1 }], sharedBag: true,
    delivery: { name: 'Cliente', phone: '5551234567', address: 'Domicilio de prueba 123' },
  };
  await assert.rejects(() => handler(request(order), {}, '/api/pedidos'), { status: 401 });
  await assert.rejects(() => handler(request(order, 'sin-verificar'), {}, '/api/pedidos'), { status: 401 });
  const result = await handler(request(order, 'verificado'), {}, '/api/pedidos');
  const submission = calls.find(call => call.admin);
  assert.equal(submission.body.user_id, user.id);
  assert.equal(submission.body.desde_bolsa, true);
  assert.equal(result.order.total, 138000);
  assert.equal(result.order.items[0].price, item.price);
  assert.ok(!('delivery' in result.order));
});

test('la bolsa comparte las cantidades entre sesiones de la misma cuenta y no confía en el usuario del cliente', async () => {
  let bag = {};
  const route = createSupabaseRoute(config, new Map([[item.id, item]]), async (path, options) => {
    if (path === '/auth/v1/user') return user;
    if (path.startsWith('/rest/v1/trama_bolsas?')) {
      assert.equal(new URL(path, config.url).searchParams.get('user_id'), 'eq.' + user.id);
      return [{ items: bag }];
    }
    assert.equal(path, '/rest/v1/rpc/trama_cambiar_bolsa');
    assert.equal(options.admin, true);
    assert.equal(options.body.p_usuario, user.id);
    bag = options.body.p_cambios;
    return bag;
  });
  const change = { action: 'sumar', items: { [item.id]: 1 }, requestId: randomUUID(), user_id: randomUUID() };
  await assert.rejects(() => route(request(change), {}, '/api/bolsa'), { status: 401 });
  await assert.rejects(() => route(request({ ...change, items: { [item.id]: 50 } }, 'android'), {}, '/api/bolsa'), { status: 400 });
  await route(request(change, 'android'), {}, '/api/bolsa');
  const web = request();
  web.headers.cookie = 'trama_access=web';
  assert.deepEqual(await route(web, {}, '/api/bolsa'), { items: { [item.id]: 1 } });
});

test('las vistas de vendedor se autorizan en el servidor y el cliente solo puede acusar recibo', async () => {
  const vendedor = { ...user, id: randomUUID() };
  const pathFolio = 'AABBCCDDEEFF';
  const route = createSupabaseRoute(config, new Map(), async (path, options) => {
    if (path === '/auth/v1/user') return options.token === 'vendedor' ? vendedor : user;
    if (path === '/rest/v1/rpc/trama_acceso_vendedor') {
      assert.equal(options.admin, true);
      return options.body.p_usuario === vendedor.id;
    }
    if (path.startsWith('/rest/v1/trama_pedidos') || path.startsWith('/rest/v1/trama_personalizados')) {
      assert.equal(options.admin, true);
      return [];
    }
    assert.equal(path, '/rest/v1/rpc/trama_cambiar_estado');
    assert.equal(options.body.p_usuario, user.id);
    return options.body.p_destino;
  });
  await assert.rejects(() => route(request(null, 'cliente'), {}, '/api/ventas'), { status: 403 });
  await assert.rejects(() => route(request({ id: pathFolio, custom: false, status: 'enviado' }, 'cliente'), {}, '/api/seguimiento'), { status: 400 });
  assert.deepEqual(await route(request(null, 'vendedor'), {}, '/api/ventas'), { regular: [], custom: [] });
  const received = request({ id: pathFolio, custom: false, status: 'recibido', user_id: vendedor.id }, 'cliente');
  assert.deepEqual(await route(received, {}, '/api/seguimiento'), { estado: 'recibido' });
});

test('el registro permite reenviar y confirma el código antes de iniciar sesión con cookies HttpOnly', async () => {
  const route = createSupabaseRoute(config, new Map(), async (path, options) => {
    if (path === '/auth/v1/resend') {
      assert.deepEqual(options.body, { email: user.email, type: 'signup' });
      return {};
    }
    if (path === '/auth/v1/verify') {
      assert.equal(options.body.email, user.email);
      assert.equal(options.body.type, 'email');
      return { user: options.body.token === '084261' ? user : { ...user, email_confirmed_at: null } };
    }
    assert.equal(path, '/auth/v1/token?grant_type=password');
    return { user, expires_in: 3600, access_token: 'jwt', refresh_token: 'refresh' };
  });
  let cookies;
  const response = { setHeader: (name, value) => { assert.equal(name, 'Set-Cookie'); cookies = value; } };
  assert.deepEqual(await route(request({ email: user.email }), response, '/api/reenviar'), { ok: true });
  await assert.rejects(() => route(request({ email: user.email, code: '012345' }), response, '/api/verificar'), { status: 502 });
  assert.deepEqual(await route(request({ email: user.email, code: '084261' }), response, '/api/verificar'), { ok: true });
  assert.equal(cookies, undefined);
  const result = await route(request({ email: user.email, password: 'un-password' }), response, '/api/entrar');
  assert.deepEqual(result, { user: { name: 'Cliente', email: user.email } });
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every(cookie => /HttpOnly; SameSite=Lax/.test(cookie)));
});
