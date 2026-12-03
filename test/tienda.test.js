import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { christmasPhotos } from '../src/seleccion.js';

const catalog = JSON.parse(readFileSync(new URL('../catalogo.json', import.meta.url), 'utf8'));
process.env.DATABASE_PATH = ':memory:';
delete process.env.APP_ORIGIN;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_PUBLISHABLE_KEY;
delete process.env.SUPABASE_SECRET_KEY;
const { createHandler } = await import('../server/index.js');

const base = 'http://127.0.0.1:5173';

async function request(handler, path, { method = 'GET', body, origin = base, cookie } = {}) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  req.method = method;
  req.url = '/api/' + path;
  req.headers = { host: '127.0.0.1:5173', origin };
  if (body) req.headers['content-type'] = 'application/json';
  if (cookie) req.headers.cookie = cookie;
  req.socket = { remoteAddress: '127.0.0.1' };
  const res = {
    statusCode: 200,
    headers: new Map(),
    setHeader(name, value) { this.headers.set(name.toLowerCase(), value); },
    end(value) { this.body = JSON.parse(value); },
  };
  await handler(req, res);
  return res;
}

test('catálogo y variantes de imagen', () => {
  assert.ok(catalog.length > 50);
  assert.equal(new Set(catalog.map(item => item.id)).size, catalog.length);
  for (const item of catalog) {
    assert.ok(Number.isInteger(item.price) && item.price > 0);
    assert.equal(new Set(item.themes.map(theme => theme.id)).size, item.themes.length);
    for (const url of [item.image, item.thumbnail]) {
      const file = readFileSync(new URL('../public' + url, import.meta.url));
      assert.equal(file.toString('ascii', 8, 12), 'WEBP');
    }
  }
  for (const id of christmasPhotos) {
    const item = catalog.find(product => product.id === id);
    assert.equal(item.category, 'servilletas');
    assert.ok(item.themes.some(theme => theme.id === 'navidad'));
  }
  for (const id of ['flores', 'frutas', 'dia-muertos', 'sin-bordado', 'sin-orilla']) {
    assert.ok(catalog.some(item => item.themes.some(theme => theme.id === id)), id);
  }
});

test('registro, código de un solo uso, favoritos y pedidos con sesión', async () => {
  let sent;
  const handler = createHandler(null, async (email, code) => { sent = { email, code }; });
  let cookie;

  async function call(path, status, options = {}) {
    const response = await request(handler, path, { ...options, cookie });
    assert.equal(response.statusCode, status, JSON.stringify(response.body));
    const updated = response.headers.get('set-cookie');
    if (updated) {
      assert.match(updated, /HttpOnly; SameSite=Lax/);
      cookie = updated.split(';')[0];
    }
    return response.body;
  }

  const product = catalog[0];
  const credentials = { email: 'cliente@example.test', password: 'contraseña-local-2026' };
  const orderBody = {
    items: [{ id: product.id, quantity: 2, price: 1 }],
    delivery: { name: 'Cliente de prueba', phone: '5550101234', address: 'Calle de prueba número 18' },
    requestId: randomUUID(),
  };
  await call('pedidos', 401, { method: 'POST', body: orderBody });
  await call('pedidos-personalizados', 401, { method: 'POST', body: {} });
  await call('registro', 403, { method: 'POST', body: credentials, origin: 'https://ejemplo.test' });
  const registration = await call('registro', 200, { method: 'POST', body: { ...credentials, name: 'Ángela' } });
  assert.deepEqual(Object.keys(registration), ['challenge']);
  assert.equal(sent.email, credentials.email);
  assert.match(sent.code, /^\d{6}$/);
  await call('entrar', 403, { method: 'POST', body: credentials });
  await call('pedidos-personalizados', 401, { method: 'POST', body: {} });
  const verification = { email: credentials.email, challenge: registration.challenge, code: sent.code };
  await call('verificar', 400, { method: 'POST', body: { ...verification, code: sent.code === '000000' ? '000001' : '000000' } });
  await call('verificar', 200, { method: 'POST', body: verification });
  await call('verificar', 400, { method: 'POST', body: verification });
  assert.equal((await call('sesion', 200)).user, null);
  await call('entrar', 401, { method: 'POST', body: { ...credentials, password: 'incorrecta' } });
  assert.equal((await call('entrar', 200, { method: 'POST', body: credentials })).user.name, 'Ángela');
  assert.equal((await call('sesion', 200)).user.email, credentials.email);
  const saved = await call('favoritos', 200, { method: 'PUT', body: { id: product.id, saved: true } });
  assert.deepEqual(saved.ids, [product.id]);
  assert.deepEqual((await call('favoritos', 200)).ids, [product.id]);
  const { order } = await call('pedidos', 200, { method: 'POST', body: orderBody });
  assert.equal(order.total, product.price * 2);
  assert.equal((await call('pedidos', 200, { method: 'POST', body: orderBody })).order.id, order.id);
  assert.deepEqual((await call('pedidos', 200)).orders, [order]);
  const customBody = {
    requestId: randomUUID(), tipo: 'servilleta', forma: 'rectangular',
    medidas: { ancho: 40, largo: 40.5 }, cantidad: 6,
    bordado: { tecnica: 'mano', tema: 'navidad', figura: 'Esferas' }, orilla: true,
    colores: ['#004182', '#387B82', '#f8f7f3'], notas: '   Hilo mate   ',
  };
  await call('pedidos-personalizados', 400, { method: 'POST', body: { ...customBody, colores: ['#004182', '#004182', '#f8f7f3'] } });
  await call('pedidos-personalizados', 400, { method: 'POST', body: { ...customBody, orilla: null } });
  await call('pedidos-personalizados', 400, { method: 'POST', body: { ...customBody, bordado: { ...customBody.bordado, tecnica: '' } } });
  const custom = (await call('pedidos-personalizados', 200, { method: 'POST', body: customBody })).order;
  assert.match(custom.id, /^P-/);
  assert.deepEqual(custom.details.medidas, { ancho: 40, largo: 40.5 });
  assert.deepEqual(custom.details.bordado, customBody.bordado);
  assert.deepEqual(custom.details.colores, ['#004182', '#387b82', '#f8f7f3']);
  assert.equal(custom.details.notas, 'Hilo mate');
  assert.deepEqual((await call('pedidos-personalizados', 200, { method: 'POST', body: customBody })).order, custom);
  const carpetBody = { ...customBody, requestId: randomUUID(), tipo: 'carpeta', forma: 'redonda', medidas: { diametro: 25, ancho: 11 }, bordado: null };
  const carpet = (await call('pedidos-personalizados', 200, { method: 'POST', body: carpetBody })).order;
  assert.deepEqual(carpet.details.medidas, { diametro: 25 });
  assert.equal(carpet.details.orilla, null);
  assert.equal(carpet.details.bordado, null);
  const history = (await call('pedidos-personalizados', 200)).orders;
  assert.deepEqual(new Set(history.map(item => item.id)), new Set([custom.id, carpet.id]));
  await call('salir', 200, { method: 'POST' });
  await call('favoritos', 401);
  await call('pedidos-personalizados', 401);
});

test('registro muestra el estado de SMTP sin configurar', async () => {
  const result = await request(createHandler(null, null), 'registro', {
    method: 'POST',
    body: { email: 'otra-cuenta@example.test', name: 'Otra persona', password: 'ocho-caracteres' },
  });
  assert.equal(result.statusCode, 503);
  assert.equal(result.body.error, 'El envío de códigos todavía no está configurado.');
});
