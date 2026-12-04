import { createHash } from 'node:crypto';
import { appOrigin, checkOrigin, HttpError, readBody, requireCondition, requireRequestId, text } from './http.js';
import { catalogOrder, customOrder } from './order-input.js';

const accessCookie = 'trama_access';
const refreshCookie = 'trama_refresh';
const sessionSeconds = 7 * 24 * 60 * 60;

export function supabaseConfig(env = process.env) {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: publishable, SUPABASE_SECRET_KEY: secret } = env;
  if (!url && !publishable && !secret) return null;
  if (!url || !publishable || !secret) throw new Error('Completa SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY y SUPABASE_SECRET_KEY.');
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error('SUPABASE_URL debe contener solo el origen HTTPS del proyecto.');
  }
  return { url: parsed.origin, publishable, secret };
}

export function supabaseRequest(config, send = fetch) {
  return async (path, { method = 'GET', body, token, admin = false, prefer } = {}) => {
    const key = admin ? config.secret : config.publishable;
    const headers = { apikey: key };
    if (token) headers.Authorization = `Bearer ${token}`;
    else if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    let response;
    try {
      response = await send(config.url + path, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
    } catch {
      throw new HttpError(503, 'La tienda no pudo conectarse a Supabase. Inténtalo de nuevo.');
    }
    const payload = await response.text();
    let data = null;
    try { if (payload) data = JSON.parse(payload); } catch { /* La pasarela puede responder en texto. */ }
    if (!response.ok) {
      const code = data?.error_code ?? data?.code;
      if ((path.includes('trama_bolsa') || path.includes('trama_cambiar_bolsa')) &&
          ['PGRST202', 'PGRST205', '42P01'].includes(code)) {
        throw new HttpError(503, 'La bolsa compartida todavía no está habilitada.');
      }
      if (response.status === 409 && code === 'PT409') {
        throw new HttpError(409, text(data?.message, 180) || 'Actualiza la lista antes de continuar.');
      }
      if (response.status === 404 && code === 'PT404') throw new HttpError(404, 'Este pedido no está disponible para tu cuenta.');
      const messages = {
        email_not_confirmed: 'Verifica tu correo antes de iniciar sesión.',
        invalid_credentials: 'Correo o contraseña incorrectos.',
        otp_expired: 'El código es incorrecto o venció. Usa el código del correo más reciente o solicita otro.',
        over_email_send_rate_limit: 'Espera un momento antes de pedir otro código.',
        over_request_rate_limit: 'Hubo demasiados intentos. Espera un momento y vuelve a intentarlo.',
        email_address_not_authorized: 'El envío de correo todavía necesita un SMTP personalizado en Supabase.',
        email_provider_disabled: 'El registro por correo todavía no está habilitado en Supabase.',
        weak_password: 'La contraseña no cumple los requisitos de seguridad.',
        user_already_exists: 'Ya existe una cuenta. Inicia sesión.',
        email_exists: 'Ya existe una cuenta. Inicia sesión.',
      };
      const error = new HttpError(
        response.status >= 500 ? 503 : response.status,
        messages[code] ?? (path.startsWith('/auth/') ? 'Supabase no pudo completar la solicitud de acceso.' : 'Supabase no pudo completar la operación.'),
      );
      if (code === 'email_not_confirmed') error.code = code;
      throw error;
    }
    return data;
  };
}

export function tablePath(table, query = {}) {
  const search = new URLSearchParams(query).toString();
  return `/rest/v1/${table}${search ? '?' + search : ''}`;
}

function sessionCookies(req, res, data) {
  const secure = appOrigin(req).startsWith('https://') ? '; Secure' : '';
  const cookie = (name, value, age) => `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`;
  res.setHeader('Set-Cookie', [
    cookie(accessCookie, data?.access_token ?? '', data ? Number(data.expires_in) || 3600 : 0),
    cookie(refreshCookie, data?.refresh_token ?? '', data ? sessionSeconds : 0),
  ]);
}

function cookieValue(req, name) {
  const prefix = name + '=';
  const match = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(prefix));
  try { return match ? decodeURIComponent(match.slice(prefix.length)) : ''; } catch { return ''; }
}

function verified(user) {
  return Boolean(user?.id && user.email_confirmed_at && !user.is_anonymous);
}

function profile(user) {
  return { name: text(user.user_metadata?.name, 80) || user.email, email: user.email };
}

export function createSupabaseRoute(config, catalog, request = supabaseRequest(config)) {
  const refreshing = new Map();

  async function lookup(token) {
    try {
      const user = await request('/auth/v1/user', { token });
      return verified(user) ? { user, token } : null;
    } catch (error) {
      if (error.status === 401 || error.status === 403) return null;
      throw error;
    }
  }

  async function authSession(req, res) {
    if (req.headers.authorization) {
      const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization);
      return match ? lookup(match[1]) : null;
    }
    const access = cookieValue(req, accessCookie);
    const current = access ? await lookup(access) : null;
    if (current) return current;
    const refresh = cookieValue(req, refreshCookie);
    if (!refresh) return null;
    const digest = createHash('sha256').update(refresh).digest('hex');
    try {
      if (!refreshing.has(digest)) {
        const promise = request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refresh } });
        refreshing.set(digest, promise);
      }
      const data = await refreshing.get(digest);
      if (!verified(data.user)) { sessionCookies(req, res, null); return null; }
      sessionCookies(req, res, data);
      return { user: data.user, token: data.access_token };
    } catch (error) {
      if (![400, 401, 403].includes(error.status)) throw error;
      sessionCookies(req, res, null);
      return null;
    } finally { refreshing.delete(digest); }
  }

  async function accessRequest(path, req, res) {
    const body = await readBody(req);
    const email = text(body.email, 254).toLowerCase();
    requireCondition(/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email), 400, 'Escribe un correo válido.');
    if (path === '/api/registro') {
      const name = text(body.name, 80);
      requireCondition(name.length >= 2, 400, 'Escribe tu nombre.');
      requireCondition(typeof body.password === 'string' && body.password.length >= 8 && body.password.length <= 128, 400, 'Usa entre 8 y 128 caracteres en tu contraseña.');
      const registration = await request('/auth/v1/signup', { method: 'POST', body: { email, password: body.password, data: { name } } });
      requireCondition(!registration?.access_token, 503, 'Activa la confirmación por correo en Supabase para enviar códigos de registro.');
      return { ok: true };
    }
    if (path === '/api/verificar') {
      const token = text(body.code, 32);
      requireCondition(/^\d{6}$/.test(token), 400, 'Escribe el código de seis dígitos.');
      const confirmation = await request('/auth/v1/verify', { method: 'POST', body: { email, token, type: 'email' } });
      requireCondition(verified(confirmation?.user), 502, 'Supabase no confirmó el correo. Intenta iniciar sesión o solicita otro código.');
      return { ok: true };
    }
    if (path === '/api/reenviar') {
      await request('/auth/v1/resend', { method: 'POST', body: { email, type: 'signup' } });
      return { ok: true };
    }
    requireCondition(typeof body.password === 'string' && body.password.length <= 128, 400, 'Escribe tu contraseña.');
    const data = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password: body.password } });
    requireCondition(verified(data.user), 403, 'Verifica tu correo antes de iniciar sesión.');
    sessionCookies(req, res, data);
    return { user: profile(data.user) };
  }

  async function saveOrder(table, user, token, req, custom) {
    const body = await readBody(req);
    requireRequestId(body.requestId);
    const fields = custom ? 'id,created,details' : 'id,created,total,items';
    const where = { user_id: 'eq.' + user.id, request_id: 'eq.' + body.requestId, select: fields, limit: '1' };
    const [existing] = await request(tablePath(table, where), { token });
    if (existing) return { order: existing };
    const order = custom ? customOrder(body) : catalogOrder(body, catalog);
    const row = custom ? order : { ...order.order, delivery: order.shipping,
      ...(body.sharedBag === true && { desde_bolsa: true }) };
    const [created] = await request(tablePath(table, { select: fields, on_conflict: 'user_id,request_id' }), {
      method: 'POST', admin: true, prefer: 'resolution=ignore-duplicates,return=representation',
      body: { ...row, user_id: user.id, request_id: body.requestId },
    });
    if (created) return { order: created };
    const [retried] = await request(tablePath(table, where), { token });
    requireCondition(retried, 503, 'No se pudo confirmar el pedido. Inténtalo de nuevo.');
    return { order: retried };
  }

  async function seller(user) {
    return request('/rest/v1/rpc/trama_acceso_vendedor', {
      method: 'POST', admin: true, body: { p_usuario: user.id, p_email: user.email },
    });
  }

  async function tracking(user, token, sellerView) {
    const options = sellerView ? { admin: true } : { token };
    const filters = sellerView ? {} : { user_id: 'eq.' + user.id };
    const fields = 'id,created,estado,estado_fecha';
    const order = 'created.desc';
    const [regular, custom] = await Promise.all([
      request(tablePath('trama_pedidos', { ...filters, select: fields + ',total,items' + (sellerView ? ',delivery' : ''), order }), options),
      request(tablePath('trama_personalizados', { ...filters, select: fields + ',details', order }), options),
    ]);
    return { regular, custom };
  }

  return async (req, res, path) => {
    checkOrigin(req);
    const method = req.method;
    if (method === 'POST' && ['/api/registro', '/api/verificar', '/api/reenviar', '/api/entrar'].includes(path)) {
      return accessRequest(path, req, res);
    }
    if (method === 'GET' && path === '/api/disponibilidad') {
      const rows = await request(tablePath('trama_productos', { select: 'id,existencias,reservadas' }));
      return { stock: Object.fromEntries(rows.map(row => [row.id, row.existencias - row.reservadas])) };
    }
    const current = await authSession(req, res);
    if (method === 'GET' && path === '/api/sesion') return { user: current ? profile(current.user) : null };
    if (method === 'POST' && path === '/api/salir') {
      sessionCookies(req, res, null);
      if (current) await request('/auth/v1/logout?scope=local', { method: 'POST', token: current.token });
      return { ok: true };
    }
    requireCondition(current, 401, 'Inicia sesión para continuar.');
    const { user, token } = current;
    const owner = { user_id: 'eq.' + user.id };
    if (method === 'GET' && path === '/api/vendedor') return { vendedor: await seller(user) };
    if (path === '/api/ventas' || path === '/api/seguimiento') {
      const sellerView = path === '/api/ventas';
      if (sellerView) requireCondition(await seller(user), 403, 'Esta cuenta no tiene permiso de vendedor.');
      if (method === 'GET') return tracking(user, token, sellerView);
      if (method === 'POST') {
        const { id, custom, status } = await readBody(req);
        requireCondition(typeof id === 'string' && /^(P-)?[A-F0-9]{12}$/.test(id) && typeof custom === 'boolean' &&
          (sellerView ? ['enviado', 'cancelado'].includes(status) : status === 'recibido'), 400, 'Revisa la acción del pedido.');
        return { estado: await request('/rest/v1/rpc/trama_cambiar_estado', {
          method: 'POST', admin: true, body: { p_usuario: user.id, p_folio: id, p_personalizado: custom, p_destino: status },
        }) };
      }
    }
    if (path === '/api/conversacion' && method === 'POST') {
      const { id, message, requestId } = await readBody(req);
      requireCondition(typeof id === 'string' && /^P-[A-F0-9]{12}$/.test(id), 400, 'Elige un pedido personalizado.');
      if (message !== undefined) {
        requireCondition(typeof message === 'string' && message.trim().length > 0 && message.trim().length <= 1000,
          400, 'Escribe un mensaje de hasta 1000 caracteres.');
        requireRequestId(requestId);
      }
      return { messages: await request('/rest/v1/rpc/trama_conversacion', {
        method: 'POST', admin: true, body: { p_usuario: user.id, p_folio: id, p_cuerpo: message?.trim() ?? null, p_clave: requestId ?? null },
      }) };
    }
    if (path === '/api/bolsa') {
      if (method === 'GET') {
        const [row] = await request(tablePath('trama_bolsas', { ...owner, select: 'items' }), { token });
        return { items: row?.items ?? {} };
      }
      if (method === 'POST') {
        const { action, items, requestId } = await readBody(req);
        requireRequestId(requestId);
        requireCondition(['importar', 'sumar', 'quitar'].includes(action) && items && typeof items === 'object' &&
          !Array.isArray(items), 400, 'La bolsa contiene opciones inválidas.');
        const entries = Object.entries(items);
        requireCondition(entries.length > 0 && entries.length <= (action === 'importar' ? 100 : 1) &&
          entries.every(([id, quantity]) => catalog.has(id) && Number.isInteger(quantity) && (
            action === 'importar' ? quantity >= 1 && quantity <= 20 :
              action === 'quitar' ? quantity === 0 : Math.abs(quantity) === 1
          )), 400, 'Revisa las piezas y cantidades de tu bolsa.');
        return { items: await request('/rest/v1/rpc/trama_cambiar_bolsa', {
          method: 'POST', admin: true,
          body: { p_usuario: user.id, p_operacion: requestId, p_tipo: action, p_cambios: items },
        }) };
      }
    }
    if (path === '/api/favoritos' && ['GET', 'PUT'].includes(method)) {
      if (method === 'PUT') {
        const { id, saved } = await readBody(req);
        requireCondition(catalog.has(id) && typeof saved === 'boolean', 400, 'Pieza inválida.');
        if (saved) {
          await request(tablePath('trama_favoritos', { on_conflict: 'user_id,product_id' }), {
            method: 'POST', token, body: { product_id: id }, prefer: 'resolution=ignore-duplicates',
          });
        } else {
          await request(tablePath('trama_favoritos', { ...owner, product_id: 'eq.' + id }), { method: 'DELETE', token });
        }
      }
      const rows = await request(tablePath('trama_favoritos', { ...owner, select: 'product_id' }), { token });
      return { ids: rows.map(row => row.product_id) };
    }
    if (path === '/api/pedidos' || path === '/api/pedidos-personalizados') {
      const custom = path === '/api/pedidos-personalizados';
      const table = custom ? 'trama_personalizados' : 'trama_pedidos';
      if (method === 'POST') return saveOrder(table, user, token, req, custom);
      if (method === 'GET') {
        const fields = custom ? 'id,created,details' : 'id,created,total,items';
        return { orders: await request(tablePath(table, { ...owner, select: fields, order: 'created.desc' }), { token }) };
      }
    }
    throw new HttpError(404, 'Esta página no existe.');
  };
}
