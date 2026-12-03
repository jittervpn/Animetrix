// Almacén de datos en tu hosting (archivo hosting/animetrix-store.php). Reemplaza a Vercel Blob, que en el
// plan gratis tiene un tope de operaciones al mes y al pasarlo suspende el almacenamiento 30 días.
// Tiene la misma forma que @vercel/blob (get / put / list / del) para no cambiar el resto del código.
// Variables de entorno en Vercel: STORE_URL (https://tu-dominio/animetrix-store.php) y STORE_KEY (la clave).
// Opcional: STORE_TLS_NAME = nombre del servidor del hosting (p. ej. server66.shared.spaceship.host). Sirve
// mientras el subdominio todavía no tiene su propio certificado: se verifica el certificado del servidor
// (que es válido) en vez del del subdominio. La conexión sigue cifrada y verificada.

import https from 'node:https';
import { Readable } from 'node:stream';

export class BlobNotFoundError extends Error {
  constructor(path = '') { super(`No existe: ${path}`); this.name = 'BlobNotFoundError'; }
}

const base = () => (process.env.STORE_URL || '').trim();
const secret = () => (process.env.STORE_KEY || '').trim();
const tlsName = () => (process.env.STORE_TLS_NAME || '').trim();
export const storeReady = () => Boolean(base() && secret());

async function call(op, params, { method = 'GET', body, type, timeout = 15000 } = {}) {
  if (!storeReady()) throw new Error('Falta configurar STORE_URL y STORE_KEY en Vercel');
  const u = new URL(base());
  u.searchParams.set('op', op);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const headers = { 'X-Store-Key': secret(), ...(type ? { 'Content-Type': type } : {}) };
  if (tlsName() && u.protocol === 'https:') return viaServerName(u, { method, body, headers, timeout });
  return fetch(u, { method, body, headers, redirect: 'error', signal: AbortSignal.timeout(timeout) });
}

// Igual que fetch, pero verificando el certificado con el nombre del servidor (STORE_TLS_NAME).
function viaServerName(u, { method, body, headers, timeout }) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(body);
    if (data) headers['Content-Length'] = String(data.length);
    const req = https.request(u, { method, headers, servername: tlsName(), timeout }, (res) => {
      const st = res.statusCode || 0;
      if (st >= 300 && st < 400) { res.resume(); reject(new Error('unexpected redirect')); return; }
      const empty = st === 204 || st === 304;
      if (empty) res.resume();
      resolve(new Response(empty ? null : Readable.toWeb(res), {
        status: st, headers: { 'Content-Type': String(res.headers['content-type'] || '') },
      }));
    });
    req.on('timeout', () => req.destroy(new Error('Almacén: tiempo agotado')));
    req.on('error', reject);
    req.end(data || undefined);
  });
}

/** Lee un archivo. null si no existe. */
export async function get(path) {
  const r = await call('get', { path });
  if (r.status === 404) { try { await r.body?.cancel(); } catch { /* nada */ } return null; }
  if (!r.ok) throw new Error(`Almacén: error ${r.status} al leer`);
  return { statusCode: 200, stream: r.body, pathname: path };
}

/** Guarda (o reemplaza) un archivo. */
export async function put(path, body, opts = {}) {
  const data = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
  const r = await call('put', { path }, { method: 'POST', body: data, type: opts.contentType || 'application/octet-stream', timeout: 30000 });
  if (!r.ok) throw new Error(`Almacén: error ${r.status} al guardar`);
  await r.body?.cancel().catch(() => {});
  return { pathname: path, url: '' };
}

/** Borra uno o varios archivos (si no existen, no pasa nada). */
export async function del(paths) {
  for (const p of [].concat(paths)) {
    const r = await call('del', { path: p }, { method: 'POST' });
    if (!r.ok) throw new Error(`Almacén: error ${r.status} al borrar`);
    await r.body?.cancel().catch(() => {});
  }
}

/** Archivos que empiezan con prefix (los más nuevos primero). */
export async function list({ prefix = '', limit = 1000 } = {}) {
  const r = await call('list', prefix ? { prefix } : {});
  if (!r.ok) throw new Error(`Almacén: error ${r.status} al listar`);
  const j = await r.json();
  const blobs = (Array.isArray(j.blobs) ? j.blobs : []).slice(0, limit)
    .map((b) => ({ pathname: b.pathname, size: b.size, uploadedAt: new Date(b.uploadedAt) }));
  return { blobs, hasMore: false, cursor: undefined };
}
