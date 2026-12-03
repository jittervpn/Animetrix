// /api/tg-pedidos — webhook del bot de avisos de pedidos (@Animetrixlat_bot).
// Telegram lo llama con cada mensaje que recibe el bot; se conecta desde animetrix.lat/admin → Pedidos.
//   /start p_<id>  vincula ese pedido con este chat (botón "Activar aviso en Telegram" de la app)
//   /start         guarda el chat de este @: sus pedidos futuros quedan vinculados solos
//   /pedidos       muestra el estado de sus pedidos
//   /baja          deja de recibir avisos
import { timingSafeEqual } from 'node:crypto';
import { del } from '../lib/store.js';
import { securityHeaders, sendJson, logSuspicious } from '../lib/http.js';
import {
  SITE, TYPES, esc, bot, botReady, webhookSecret, getPedido, savePedido, listPedidos, rememberChat, tellDone, watchUrl,
} from '../lib/pedidos.js';

function validSecret(given) {
  const real = webhookSecret();
  if (typeof given !== 'string' || given.length !== real.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(real));
}

const send = (chat, text, extra = {}) => bot('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra });
const pedirBtn = { reply_markup: { inline_keyboard: [[{ text: '📥 Hacer un pedido', url: `${SITE}/#/pedir` }]] } };
const STATE = { pendiente: '⏳ Pendiente', subido: '✅ Subido', descartado: '❌ No disponible' };

/** Pedidos de esta persona (por chat o por su @). */
async function mine(chat, user) {
  const u = String(user || '').toLowerCase();
  return (await listPedidos(300)).filter((p) => p.chat === chat || (u && String(p.tg).toLowerCase() === u));
}

async function onStart(chat, from, arg) {
  const user = from.username || '';
  if (user) await rememberChat(user, chat);

  // Pedidos anteriores con este @ que todavía no tenían aviso: se vinculan.
  const linked = [];
  if (user) {
    for (const p of await mine(chat, user)) {
      if (p.status === 'pendiente' && !p.chat) { p.chat = chat; await savePedido(p); linked.push(p); }
    }
  }

  const m = /^p_([A-Za-z0-9_-]{12})$/.exec(arg || '');
  if (m) {
    const p = await getPedido(m[1]);
    if (!p) return send(chat, 'No encontré ese pedido 🤔. Puedes hacer uno nuevo desde la app.', pedirBtn);
    if (p.chat !== chat) { p.chat = chat; await savePedido(p); }
    if (p.status === 'subido') return tellDone(p);
    if (p.status === 'descartado') return send(chat, `Sobre tu pedido <b>${esc(p.title)}</b>: por ahora no lo pudimos conseguir 😔. Si cambia, lo publicamos en el canal @animetrixlat.`);
    const warn = p.tg && user && p.tg.toLowerCase() !== user.toLowerCase()
      ? `\n\n(En el pedido escribiste @${esc(p.tg)}, pero tu usuario es @${esc(user)}. Te aviso aquí igual.)` : '';
    return send(chat, `✅ ¡Listo${user ? ' @' + esc(user) : ''}! Te aviso aquí apenas subamos:\n\n${TYPES[p.type] || ''} <b>${esc(p.title)}</b>${p.year ? ` (${p.year})` : ''}${warn}`);
  }

  const extra = linked.length ? `\n\nYa quedaron con aviso ${linked.length === 1 ? 'tu pedido' : `tus ${linked.length} pedidos`}: ${linked.map((p) => `<b>${esc(p.title)}</b>`).join(', ')}.` : '';
  return send(chat, `👋 ¡Hola${user ? ' @' + esc(user) : ''}! Soy el bot de avisos de <b>Animetrix</b>.\n\nPide la película, serie o anime que quieras en la app (sección <b>Pedir</b>) con tu @ de Telegram y te aviso aquí cuando lo subamos.${extra}\n\n/pedidos — ver tus pedidos\n/baja — dejar de recibir avisos`, pedirBtn);
}

async function onList(chat, from) {
  const list = (await mine(chat, from.username)).slice(0, 15);
  if (!list.length) return send(chat, 'Todavía no tienes pedidos. ¡Haz uno desde la app!', pedirBtn);
  const lines = list.map((p) => `${STATE[p.status] || p.status} · ${esc(p.title)}${p.status === 'subido' && p.link ? ` — <a href="${watchUrl(p.link.t, p.link.id)}">ver</a>` : ''}`);
  return send(chat, `<b>Tus pedidos</b>\n\n${lines.join('\n')}`);
}

async function onStop(chat, from) {
  if (from.username) await del(`pedidos/tg/${from.username.toLowerCase()}.json`).catch(() => {});
  for (const p of await mine(chat, from.username)) if (p.chat === chat) { p.chat = null; await savePedido(p); }
  return send(chat, 'Listo, ya no te voy a mandar avisos. Si cambias de idea, escribe /start.');
}

export default async function handler(req, res) {
  securityHeaders(res, false);
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return sendJson(res, 405, { error: 'Método no permitido' }); }
  if (!botReady()) return sendJson(res, 503, { error: 'Bot no configurado' });
  if (!validSecret(req.headers['x-telegram-bot-api-secret-token'])) { logSuspicious(req, 'tg-pedidos-bad-secret'); return sendJson(res, 401, { error: 'No autorizado' }); }

  const msg = req.body?.message;
  const chat = msg?.chat?.id;
  // Solo chats privados con texto; lo demás (grupos, fotos, etc.) se ignora.
  if (!msg || msg.chat?.type !== 'private' || typeof msg.text !== 'string' || !msg.from || msg.from.is_bot) return sendJson(res, 200, { ok: true });
  const [cmd, arg] = msg.text.trim().split(/\s+/, 2);
  const c = cmd.toLowerCase().replace(/@\w+$/, '');
  try {
    if (c === '/start') await onStart(chat, msg.from, arg);
    else if (c === '/pedidos' || c === '/mispedidos') await onList(chat, msg.from);
    else if (c === '/baja' || c === '/stop') await onStop(chat, msg.from);
    else await send(chat, 'Te aviso aquí cuando suban lo que pediste 🙌\n\n/pedidos — ver tus pedidos\n/baja — dejar de recibir avisos', pedirBtn);
  } catch (e) {
    console.error('[animetrix-tg-pedidos]', e.message);
  }
  // Siempre 200: si no, Telegram reintenta el mismo mensaje.
  return sendJson(res, 200, { ok: true });
}
