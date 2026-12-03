import { createServer } from 'node:http';
import { createReadStream, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { checkOrigin, HttpError, readBody, requireCondition, requireRequestId, text } from './http.js';
import { catalogOrder, customOrder } from './order-input.js';
import { createSupabaseRoute, supabaseConfig } from './supabase.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const catalog = new Map(JSON.parse(readFileSync(resolve(root, 'catalogo.json'), 'utf8')).map(item => [item.id, item]));
const env = process.env;
const supabase = supabaseConfig(env);
const remoteRoute = supabase ? createSupabaseRoute(supabase, catalog) : null;
const databasePath = env.DATABASE_PATH || resolve(root, 'data', 'tienda.sqlite');
if (!remoteRoute && databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true });
const db = remoteRoute ? null : new DatabaseSync(databasePath);
db?.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    password TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS codes (
    email TEXT PRIMARY KEY REFERENCES users(email), token TEXT NOT NULL,
    digest TEXT NOT NULL, expires INTEGER NOT NULL, sent INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS favorites (
    user_id INTEGER REFERENCES users(id), product_id TEXT,
    PRIMARY KEY (user_id, product_id)
  );
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    created TEXT NOT NULL, total INTEGER NOT NULL, items TEXT NOT NULL,
    delivery TEXT NOT NULL, request_id TEXT NOT NULL, UNIQUE(user_id, request_id)
  );
  CREATE TABLE IF NOT EXISTS custom_orders (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    created TEXT NOT NULL, details TEXT NOT NULL, request_id TEXT NOT NULL,
    UNIQUE(user_id, request_id)
  );
  CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
  );
`);

let mailer;
async function sendVerification(email, code) {
  if (!mailer) {
    const { default: nodemailer } = await import('nodemailer');
    mailer = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: Number(env.SMTP_PORT || 587),
      secure: env.SMTP_SECURE === 'true',
      requireTLS: env.SMTP_SECURE !== 'true',
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }
  await mailer.sendMail({
    from: env.SMTP_FROM || env.SMTP_USER,
    to: email,
    subject: 'Tu código de verificación | Trama de Mesa',
    text: `Tu código es ${code}. Vence en 10 minutos. Si no solicitaste este código, ignora este mensaje.`,
  });
}

const minute = 60_000;
const sessionAge = 7 * 24 * 60 * minute;
const derive = promisify(scrypt);
const hash = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('hex');
const cookieName = 'trama_session';

function rateLimit(key, limit, window) {
  const now = Date.now();
  db.prepare('DELETE FROM rate_limits WHERE expires <= ?').run(now);
  const entry = db.prepare(`
    INSERT INTO rate_limits VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = count + 1
    RETURNING count
  `).get(key, now + window);
  requireCondition(entry.count <= limit, 429, 'Demasiados intentos. Vuelve a intentarlo más tarde.');
}

function getSession(req) {
  const cookie = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='));
  const secret = cookie?.slice(cookieName.length + 1);
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return {};
  const digest = hash(secret);
  const user = db.prepare(`
    SELECT users.id, users.name, users.email FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.digest = ? AND sessions.expires > ? AND users.verified = 1
  `).get(digest, Date.now());
  return { user, digest };
}

function setCookie(res, secret, seconds) {
  const secure = env.APP_ORIGIN?.startsWith('https://') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${cookieName}=${secret}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`);
}

function session(res, user) {
  const secret = token();
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash(secret), user.id, Date.now() + sessionAge);
  setCookie(res, secret, sessionAge / 1000);
  return { user: { name: user.name, email: user.email } };
}

async function issueCode(email, challenge, sendCode) {
  const now = Date.now();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const digest = hash(challenge + code);
  const result = db.prepare(`
    INSERT INTO codes (email, token, digest, expires, sent) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET token=excluded.token, digest=excluded.digest,
      expires=excluded.expires, sent=excluded.sent, attempts=0
    WHERE codes.sent <= ?
  `).run(email, hash(challenge), digest, now + 10 * minute, now, now - minute);
  requireCondition(result.changes, 429, 'Espera un minuto antes de solicitar otro código.');
  try {
    await sendCode(email, code);
  } catch (error) {
    db.prepare('DELETE FROM codes WHERE email = ? AND digest = ?').run(email, digest);
    console.error('Error SMTP (%s)', error.code ?? 'sin código');
    throw new HttpError(503, 'No pudimos enviar el correo. Inténtalo de nuevo en unos minutos.');
  }
}

function orderFromRow(row) {
  return { id: row.id, created: row.created, total: row.total, items: JSON.parse(row.items) };
}

function customOrderFromRow(row) {
  return { id: row.id, created: row.created, details: JSON.parse(row.details) };
}

async function route(req, res, path, sendCode) {
  const method = req.method;
  const { user, digest } = getSession(req);
  if (method === 'GET' && path === '/api/sesion') {
    return { user: user ? { name: user.name, email: user.email } : null };
  }
  checkOrigin(req);
  if (method === 'POST' && ['/api/registro', '/api/verificar', '/api/reenviar', '/api/entrar'].includes(path)) {
    rateLimit(`auth:${req.socket.remoteAddress}`, 45, 15 * minute);
    const body = await readBody(req);
    const email = text(body.email, 254).toLowerCase();
    requireCondition(/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email), 400, 'Escribe un correo válido.');
    const account = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (path === '/api/registro') {
      requireCondition(sendCode, 503, 'El envío de códigos todavía no está configurado.');
      const name = text(body.name, 80);
      const password = body.password;
      requireCondition(name.length >= 2, 400, 'Escribe tu nombre.');
      requireCondition(typeof password === 'string' && password.length >= 8 && password.length <= 128, 400, 'Usa entre 8 y 128 caracteres en tu contraseña.');
      requireCondition(!account?.verified, 409, 'Ya existe una cuenta. Inicia sesión.');
      const salt = token();
      const derived = await derive(password, salt, 64);
      const previous = db.prepare('SELECT sent FROM codes WHERE email = ?').get(email);
      requireCondition(!previous || Date.now() - previous.sent >= minute, 429, 'Espera un minuto antes de solicitar otro código.');
      const write = db.prepare(`
        INSERT INTO users (email, name, password) VALUES (?, ?, ?)
        ON CONFLICT(email) DO UPDATE SET name=excluded.name, password=excluded.password WHERE users.verified=0
      `).run(email, name, salt + ':' + derived.toString('hex'));
      requireCondition(write.changes, 409, 'Ya existe una cuenta. Inicia sesión.');
      const challenge = token();
      await issueCode(email, challenge, sendCode);
      return { challenge };
    }
    if (path === '/api/entrar') {
      rateLimit(`login:${email}`, 10, 15 * minute);
      const password = body.password;
      requireCondition(typeof password === 'string' && password.length <= 128, 400, 'Escribe tu contraseña.');
      const [salt, stored] = (account?.password ?? `${email}:${'0'.repeat(128)}`).split(':');
      const derived = await derive(password, salt, 64);
      requireCondition(account && timingSafeEqual(derived, Buffer.from(stored, 'hex')), 401, 'Correo o contraseña incorrectos.');
      requireCondition(account.verified, 403, 'Verifica tu correo para entrar. Puedes solicitar un nuevo código al registrarte.');
      if (digest) db.prepare('DELETE FROM sessions WHERE digest = ?').run(digest);
      return session(res, account);
    }
    const challenge = text(body.challenge, 64);
    const pending = db.prepare('SELECT * FROM codes WHERE email = ? AND token = ?').get(email, hash(challenge));
    requireCondition(pending && !account?.verified, 400, 'Vuelve al registro para solicitar un código.');
    if (path === '/api/reenviar') {
      requireCondition(sendCode, 503, 'El envío de códigos todavía no está configurado.');
      await issueCode(email, challenge, sendCode);
      return { ok: true };
    }
    requireCondition(pending.expires > Date.now() && pending.attempts < 5, 400, 'Código vencido o demasiados intentos. Solicita otro código.');
    const code = text(body.code, 6);
    const valid = /^\d{6}$/.test(code) && timingSafeEqual(Buffer.from(hash(challenge + code)), Buffer.from(pending.digest));
    if (!valid) {
      db.prepare('UPDATE codes SET attempts = attempts + 1 WHERE email = ?').run(email);
      throw new HttpError(400, 'El código es incorrecto.');
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE users SET verified=1 WHERE email = ?').run(email);
      db.prepare('DELETE FROM codes WHERE email = ?').run(email);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { ok: true };
  }
  if (method === 'POST' && path === '/api/salir') {
    if (digest) db.prepare('DELETE FROM sessions WHERE digest = ?').run(digest);
    setCookie(res, '', 0);
    return { ok: true };
  }
  requireCondition(user, 401, 'Inicia sesión para continuar.');
  if (path === '/api/favoritos') {
    if (method === 'PUT') {
      const { id, saved } = await readBody(req);
      requireCondition(catalog.has(id) && typeof saved === 'boolean', 400, 'Pieza inválida.');
      if (saved) db.prepare('INSERT OR IGNORE INTO favorites VALUES (?, ?)').run(user.id, id);
      else db.prepare('DELETE FROM favorites WHERE user_id = ? AND product_id = ?').run(user.id, id);
    }
    if (method === 'PUT' || method === 'GET') {
      return { ids: db.prepare('SELECT product_id FROM favorites WHERE user_id = ?').all(user.id).map(row => row.product_id) };
    }
  }
  if (path === '/api/pedidos' && method === 'GET') {
    return { orders: db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created DESC').all(user.id).map(orderFromRow) };
  }
  if (path === '/api/pedidos' && method === 'POST') {
    const body = await readBody(req);
    const { requestId } = body;
    requireRequestId(requestId);
    const existing = db.prepare('SELECT * FROM orders WHERE user_id = ? AND request_id = ?').get(user.id, requestId);
    if (existing) return { order: orderFromRow(existing) };
    const { order, shipping } = catalogOrder(body, catalog);
    db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?)').run(order.id, user.id, order.created, order.total, JSON.stringify(order.items), JSON.stringify(shipping), requestId);
    return { order };
  }
  if (path === '/api/pedidos-personalizados' && method === 'GET') {
    return { orders: db.prepare('SELECT * FROM custom_orders WHERE user_id = ? ORDER BY created DESC').all(user.id).map(customOrderFromRow) };
  }
  if (path === '/api/pedidos-personalizados' && method === 'POST') {
    const body = await readBody(req);
    const { requestId } = body;
    requireRequestId(requestId);
    const existing = db.prepare('SELECT * FROM custom_orders WHERE user_id = ? AND request_id = ?').get(user.id, requestId);
    if (existing) return { order: customOrderFromRow(existing) };
    const order = customOrder(body);
    db.prepare('INSERT INTO custom_orders VALUES (?, ?, ?, ?, ?)').run(order.id, user.id, order.created, JSON.stringify(order.details), requestId);
    return { order };
  }
  throw new HttpError(404, 'Esta página no existe.');
}

const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

function staticFile(req, res, path) {
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
  const dist = resolve(root, 'dist');
  const appRoutes = ['', '/coleccion', '/pedidos-personalizados'];
  const file = resolve(dist, '.' + (appRoutes.includes(path.replace(/\/$/, '')) ? '/index.html' : path));
  const stats = file.startsWith(dist + sep) ? statSync(file, { throwIfNoEntry: false }) : undefined;
  if (!stats?.isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream', 'Content-Length': stats.size, 'X-Content-Type-Options': 'nosniff' });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
}

export function createHandler(middleware, sendCode = env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS ? sendVerification : null) {
  return async (req, res) => {
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
    catch { res.writeHead(400).end(); return; }
    if (!path.startsWith('/api/')) {
      if (middleware) middleware(req, res);
      else staticFile(req, res, path);
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      res.end(JSON.stringify(await (remoteRoute ?? route)(req, res, path, sendCode)));
    } catch (error) {
      res.statusCode = error.status ?? 500;
      if (!error.status) console.error(error);
      res.end(JSON.stringify({
        error: error.status ? error.message : 'Ocurrió un error. Inténtalo de nuevo.',
        ...(error.code === 'email_not_confirmed' && { code: error.code }),
      }));
    }
  };
}

export function start(middleware) {
  const server = createServer(createHandler(middleware));
  const port = Number(env.PORT || 5173);
  const host = env.HOST || '127.0.0.1';
  server.listen(port, host, () => console.log(`Trama de Mesa: http://${host}:${server.address().port}`));
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
