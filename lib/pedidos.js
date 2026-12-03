// Pedidos de los usuarios: se guardan en el almacén de tu hosting (lib/store.js) para poder avisarles cuando se suben.
// El aviso por Telegram lo manda el bot de avisos (@Animetrixlat_bot, variable PEDIDOS_BOT_TOKEN).
//
//   pedidos/p/<id>.json      un pedido
//   pedidos/tg/<usuario>.json  chat de Telegram de ese @ (se guarda cuando la persona toca "Iniciar" en el bot)
//
// Telegram no deja que un bot le escriba a alguien que nunca lo abrió: por eso, la primera vez la persona
// toca "Activar aviso en Telegram" (abre el bot con /start). Desde ahí, cada pedido nuevo con ese @ ya queda
// vinculado solo.
import { randomBytes, createHash } from 'node:crypto';
import { get, put, list } from './store.js';

export const SITE = 'https://www.animetrix.lat';
export const TYPES = { movie: '🎬 Película', serie: '📺 Serie', anime: '⭐ Anime' };
const DIR = 'pedidos/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const newId = () => randomBytes(9).toString('base64url');          // 12 caracteres, imposible de adivinar
export const validId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{12}$/.test(v);
/** "@Usuario", "t.me/Usuario" o "Usuario" → "Usuario"; '' si está vacío; null si no es válido. */
export function tgUser(v) {
  const t = typeof v === 'string' ? v.trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '') : '';
  if (!t) return '';
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(t) ? t : null;
}
export const watchUrl = (type, id) => `${SITE}/abrir?t=${type}&id=${id}`;

/* ------------------------------------------------------------- almacenamiento */

async function readJson(path) {
  try {
    const r = await get(path, { access: 'private', useCache: false });
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    return JSON.parse(await new Response(r.stream).text());
  } catch { return null; }
}
const writeJson = (path, data) => put(path, JSON.stringify(data), {
  access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60,
});

export const getPedido = (id) => (validId(id) ? readJson(`${DIR}p/${id}.json`) : Promise.resolve(null));
export const savePedido = (p) => writeJson(`${DIR}p/${p.id}.json`, p);

/** Últimos pedidos (los más nuevos primero). */
export async function listPedidos(max = 150) {
  const blobs = [];
  let cursor;
  do {
    const r = await list({ prefix: `${DIR}p/`, limit: 1000, cursor });
    blobs.push(...r.blobs);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor && blobs.length < 5000);
  blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
  const out = [];
  for (let i = 0; i < Math.min(max, blobs.length); i += 20) {
    const part = await Promise.all(blobs.slice(i, i + 20).map((b) => readJson(b.pathname)));
    out.push(...part.filter(Boolean));
  }
  return out.sort((a, b) => (b.at || 0) - (a.at || 0));
}

const userKey = (u) => `${DIR}tg/${String(u).toLowerCase()}.json`;
export async function chatOf(user) { const r = user ? await readJson(userKey(user)) : null; return r?.chat || null; }
export const rememberChat = (user, chat) => writeJson(userKey(user), { chat, at: Date.now() });

/* ------------------------------------------------------------- bot de avisos */

const botToken = () => process.env.PEDIDOS_BOT_TOKEN || '';
export const botReady = () => !!botToken();
/** Clave que Telegram manda en cada llamada al webhook (sale del token, no hace falta otra variable). */
export const webhookSecret = () => createHash('sha256').update('animetrix-pedidos:' + botToken()).digest('hex').slice(0, 48);

export async function bot(method, body = {}) {
  const token = botToken();
  if (!token) throw new Error('Falta PEDIDOS_BOT_TOKEN');
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
    });
    const j = await r.json().catch(() => ({}));
    if (j.ok) return j.result;
    if (j.error_code === 429) { await sleep(((j.parameters?.retry_after) || 2) * 1000 + 200); continue; }
    const e = new Error(`Telegram ${method}: ${j.error_code} ${j.description}`); e.code = j.error_code; throw e;
  }
  throw new Error(`Telegram ${method}: demasiados reintentos`);
}

let nameCache = { t: 0, v: null };
/** Usuario del bot de avisos (sin @). Se pregunta a Telegram y se guarda 1 hora. */
export async function botName() {
  if (!botReady()) return null;
  if (nameCache.v && Date.now() - nameCache.t < 3600e3) return nameCache.v;
  try { nameCache = { t: Date.now(), v: (await bot('getMe')).username || null }; } catch { /* sin conexión: se usa el último */ }
  return nameCache.v || 'Animetrixlat_bot';
}
export const startLink = (name, id) => `https://t.me/${name}?start=p_${id}`;

/** Avisa por Telegram que un pedido ya está. Devuelve true si se mandó. */
export async function tellDone(p) {
  if (!p.chat || !botReady()) return false;
  const url = p.link ? watchUrl(p.link.t, p.link.id) : `${SITE}/#/buscar/${encodeURIComponent(p.title)}`;
  const hi = p.tg ? `¡Hola @${esc(p.tg)}! ` : '¡Hola! ';
  try {
    await bot('sendMessage', {
      chat_id: p.chat, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      text: `🎉 ${hi}Ya subimos tu pedido:\n\n${TYPES[p.type] || ''} <b>${esc(p.title)}</b>${p.year ? ` (${p.year})` : ''}\n\nYa lo puedes ver en Animetrix.`,
      reply_markup: { inline_keyboard: [[{ text: '▶ Ver ahora', url }]] },
    });
    return true;
  } catch (e) {
    console.error('[animetrix-pedidos] no se pudo avisar por Telegram:', e.message);
    return false;
  }
}

/** Marca un pedido como subido, guarda y avisa por Telegram. */
export async function markDone(p, link = null, by = 'admin') {
  p.status = 'subido';
  p.doneAt = Date.now();
  p.by = by;
  if (link) p.link = link;
  p.tgSent = await tellDone(p);
  await savePedido(p);
  return p;
}

/* ------------------------------------------------------------- detección automática */

export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, 'y').replace(/[^a-z0-9]+/g, ' ').trim();
const sameKind = (a, b) => a === b || (a !== 'movie' && b !== 'movie');   // serie y anime se cruzan

/**
 * Busca en el catálogo los pedidos pendientes: si un título del catálogo se llama igual (sin tildes ni signos)
 * y es del mismo tipo, el pedido se marca como subido y se avisa. Si se pidió un año y el título lo tiene,
 * también tiene que coincidir.
 */
export async function autoMatch(items, pendientes) {
  const byName = new Map();
  for (const it of items) {
    const k = norm(it.t);
    if (k) (byName.get(k) || byName.set(k, []).get(k)).push(it);
  }
  const done = [];
  for (const p of pendientes) {
    if (p.status !== 'pendiente') continue;
    const hit = (byName.get(norm(p.title)) || []).find((it) => sameKind(p.type, it.ty) && (!p.year || !it.y || String(it.y) === String(p.year)));
    if (!hit) continue;
    await markDone(p, { t: hit.ty, id: hit.id }, 'auto');
    done.push(p.id);
  }
  return done;
}
