// /api/notify — lo consulta la app de Android cada ~30 min para mostrar notificaciones.
// Devuelve: catálogo compacto (para detectar estrenos y episodios nuevos),
// el aviso activo (mantenimiento) y la última versión de la app.
// Con ?ped=id1.id2 (pedidos hechos desde ese teléfono) también devuelve los que ya se subieron.
import { catalogAll, TYPES, asText } from '../lib/inkaflix.js';
import { securityHeaders, rateLimited, sendJson } from '../lib/http.js';
import avisos from '../avisos.js';
import { validId, getPedido, watchUrl } from '../lib/pedidos.js';

const REPO = 'jittervpn/Animetrix';
let appCache = { t: 0, v: null };

const TAG_RE = /^app-v(\d+)\.(\d+)\.(\d+)$/;
const asVersion = (tag) => {
  const m = TAG_RE.exec(String(tag || ''));
  return m ? { code: Number(m[3]), name: `${m[1]}.${m[2]}.${m[3]}`, url: `https://github.com/${REPO}/releases/latest/download/Animetrix.apk` } : null;
};

/**
 * Última versión publicada de la app. Primero se lee la redirección de github.com/…/releases/latest
 * (no tiene el límite de 60 consultas por hora de la API de GitHub, que en Vercel se agota porque la IP es
 * compartida y dejaba a la app sin aviso de actualización); si falla, la API.
 */
async function latestApp() {
  if (Date.now() - appCache.t < (appCache.v ? 10 : 1) * 60e3) return appCache.v;
  let v = null;
  try {
    const r = await fetch(`https://github.com/${REPO}/releases/latest`, {
      headers: { 'User-Agent': 'Animetrix' }, redirect: 'manual', signal: AbortSignal.timeout(5000),
    });
    const loc = r.headers.get('location') || '';
    v = asVersion(decodeURIComponent(loc.split('/releases/tag/')[1] || ''));
  } catch { /* se prueba con la API */ }
  if (!v) {
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Animetrix' },
        redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      if (r.ok) v = asVersion((await r.json()).tag_name);
      else console.error('[animetrix-notify] GitHub API', r.status);
    } catch { /* sin datos de versión */ }
  }
  appCache = { t: Date.now(), v: v ?? appCache.v };
  return appCache.v;
}

export default async function handler(req, res) {
  securityHeaders(res, false);
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return sendJson(res, 405, { error: 'Método no permitido' }); }
  if (rateLimited(req, 30)) { res.setHeader('Retry-After', '60'); return sendJson(res, 429, { error: 'Demasiadas peticiones' }); }

  const items = [];
  await Promise.all(TYPES.map(async (t) => {
    try {
      for (const it of (await catalogAll(t)).items || []) {
        items.push({ k: `${t}:${it.tmdb}`, ty: t, id: it.tmdb, t: it.title, e: it.episodes || 0 });
      }
    } catch { /* tipo no disponible ahora */ }
  }));

  const a = avisos?.aviso || {};
  const notice = a.activo
    ? { id: asText(a.id, 60) || 'aviso', title: asText(a.titulo, 80) || 'Animetrix', body: asText(a.mensaje, 240) || '' }
    : null;

  const raw = Array.isArray(req.query?.ped) ? req.query.ped[0] : req.query?.ped;
  const ids = [...new Set(String(raw || '').split(/[.,]/).filter(validId))].slice(0, 20);
  const ped = (await Promise.all(ids.map((id) => getPedido(id).catch(() => null))))
    .filter((p) => p && p.status === 'subido')
    .map((p) => ({ id: p.id, title: p.title, url: p.link ? watchUrl(p.link.t, p.link.id) : 'https://www.animetrix.lat/' }));

  return sendJson(res, 200, { v: 1, app: await latestApp(), notice, items, ped }, ids.length ? 0 : 120);
}
