export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireCondition(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}

export const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export async function readBody(req) {
  requireCondition(req.headers['content-type']?.split(';')[0] === 'application/json', 415, 'Formato de solicitud inválido.');
  req.setEncoding('utf8');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    requireCondition(body.length <= 16000, 413, 'La solicitud es demasiado grande.');
  }
  let value;
  try { value = JSON.parse(body); } catch { throw new HttpError(400, 'Solicitud inválida.'); }
  requireCondition(value && typeof value === 'object' && !Array.isArray(value), 400, 'Solicitud inválida.');
  return value;
}

export function requireRequestId(value) {
  requireCondition(typeof value === 'string' && /^[\w-]{20,80}$/.test(value), 400, 'Solicitud inválida.');
}

export function appOrigin(req) {
  return req.siteOrigin || process.env.APP_ORIGIN || `http://${req.headers.host}`;
}

export function checkOrigin(req) {
  if (req.method === 'GET') return;
  requireCondition(!req.headers.origin || req.headers.origin === appOrigin(req), 403, 'Origen de solicitud inválido.');
}
