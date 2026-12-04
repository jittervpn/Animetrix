// /api/cron-telegram — lo llama cada 10 minutos el flujo .github/workflows/telegram.yml de este repo
// (con su token OIDC de GitHub, sin secretos) y, si está configurado, cron-job.org con ?key=SECRETO.
// Sin una de las dos no hace nada. Publica en el canal los estrenos y episodios nuevos.
import { timingSafeEqual } from 'node:crypto';
import { runTelegram } from '../lib/telegram.js';
import { fromGithubWorkflow } from '../lib/ghoidc.js';
import { catalogAll, TYPES } from '../lib/inkaflix.js';
import { listPedidos, autoMatch } from '../lib/pedidos.js';
import { securityHeaders, sendJson, rateLimited, logSuspicious } from '../lib/http.js';

let running = false;

function validKey(given) {
  const real = process.env.CRON_SECRET || '';
  if (!real || typeof given !== 'string' || given.length !== real.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(real));
}

/** Pedidos pendientes que ya aparecen en el catálogo (mismo nombre y tipo): se marcan y se avisa. */
async function revisarPedidos() {
  const pend = (await listPedidos(300)).filter((p) => p.status === 'pendiente');
  if (!pend.length) return [];
  const items = [];
  for (const t of TYPES) {
    try { for (const it of (await catalogAll(t)).items || []) items.push({ ty: t, id: it.tmdb, t: it.title, y: it.year }); } catch { /* tipo no disponible */ }
  }
  const done = await autoMatch(items, pend);
  if (done.length) console.log('[animetrix-pedidos] subidos automáticamente:', done.length);
  return done;
}

export default async function handler(req, res) {
  securityHeaders(res, false);
  const key = Array.isArray(req.query?.key) ? req.query.key[0] : req.query?.key;
  if (rateLimited(req, 10)) return sendJson(res, 429, { error: 'Demasiadas peticiones' });
  const ok = validKey(key) || await fromGithubWorkflow(req, { repo: 'jittervpn/Animetrix', workflow: 'telegram.yml', audience: 'animetrix-cron' });
  if (!ok) { logSuspicious(req, 'cron-bad-key'); return sendJson(res, 401, { error: 'No autorizado' }); }
  if (running) return sendJson(res, 200, { ok: true, note: 'ya en curso' });
  running = true;
  try {
    const r = await runTelegram();
    console.log('[animetrix-telegram]', JSON.stringify(r));
    let pedidos = 0;
    try { pedidos = (await revisarPedidos()).length; } catch (e) { console.error('[animetrix-pedidos] revisión:', e.message); }
    return sendJson(res, 200, { ok: true, ...r, pedidos });
  } catch (e) {
    console.error('[animetrix-telegram] error:', e.message);
    return sendJson(res, 500, { ok: false, error: 'Fallo al publicar' });
  } finally {
    running = false;
  }
}
