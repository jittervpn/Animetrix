// POST /api/pedido — un usuario pide una película/serie/anime. Llega por Telegram al administrador
// y queda guardado para avisarle (por Telegram con @Animetrixlat_bot y en la app) cuando se suba.
// GET /api/pedido?ids=a,b — estado de los pedidos de este dispositivo (la app y la web lo consultan).
// Protecciones: solo POST JSON desde la propia web, tamaño máximo, validación en el servidor,
// campo trampa para bots, límite estricto por IP y global, texto escapado antes de enviarlo.
import { asText } from '../lib/inkaflix.js';
import { securityHeaders, sendJson, logSuspicious, rateLimited } from '../lib/http.js';
import { tgUser, newId, validId, getPedido, savePedido, chatOf, botReady, botName, startLink, watchUrl } from '../lib/pedidos.js';

const TYPES = { movie: '🎬 Película', serie: '📺 Serie', anime: '⭐ Anime' };
const perIp = new Map();
let global = { t: 0, n: 0 };

function limited(ip) {
  const now = Date.now();
  const list = (perIp.get(ip) || []).filter((t) => now - t < 10 * 60e3);
  if (list.length >= 3) return true;              // 3 pedidos cada 10 min por IP
  if (now - global.t > 3600e3) global = { t: now, n: 0 };
  if (global.n >= 60) return true;                // 60 por hora en total (por instancia)
  list.push(now); perIp.set(ip, list); global.n++;
  if (perIp.size > 5000) perIp.clear();
  return false;
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 8192) throw new Error('grande'); }
  return JSON.parse(raw || '{}');
}

const REASONS = { consulta: '💬 Consulta', problema: '🛠️ Problema técnico', privacidad: '🔒 Privacidad / datos', derechos: '⚖️ Derechos de autor', otro: '📨 Otro' };


async function toAdmin(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  const chat = process.env.TELEGRAM_ADMIN_CHAT_ID || '';
  if (!token || !chat) return 503;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }), signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error('telegram ' + r.status);
    return 200;
  } catch (e) { console.error('[animetrix-contacto] no se pudo enviar:', e.message); return 502; }
}

// Mensajes de la página /contacto (consultas, privacidad, avisos de derechos de autor).
async function contact(req, res, b, ip) {
  const reason = Object.hasOwn(REASONS, b.reason) ? b.reason : null;
  const msg = typeof b.message === 'string' ? b.message.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, 1500) : '';
  const email = typeof b.email === 'string' ? b.email.trim().slice(0, 100) : '';
  const tg = tgUser(b.tg);
  const name = asText(b.name, 40) || '';
  if (!reason) return sendJson(res, 400, { error: 'Elige el motivo del mensaje' });
  if (msg.length < 10) return sendJson(res, 400, { error: 'Escribe un mensaje un poco más largo' });
  if (email && !/^[^\s@<>]{1,64}@[A-Za-z0-9.-]{1,80}\.[A-Za-z]{2,24}$/.test(email)) return sendJson(res, 400, { error: 'El correo no es válido' });
  if (tg === null) return sendJson(res, 400, { error: 'El usuario de Telegram no es válido (ej: @animetrixlat)' });
  if (!email && !tg) return sendJson(res, 400, { error: 'Deja tu correo o tu usuario de Telegram para poder responderte' });
  if (limited(ip)) { logSuspicious(req, 'contacto-rate-limit'); res.setHeader('Retry-After', '600'); return sendJson(res, 429, { error: 'Ya enviaste varios mensajes. Prueba en unos minutos.' }); }
  console.log(`[animetrix-contacto] ${reason}`);
  const text = `<b>📨 Nuevo mensaje de contacto</b>\n\n${REASONS[reason]}`
    + (name ? `\n👤 ${esc(name)}` : '')
    + (email ? `\n📧 ${esc(email)}` : '')
    + (tg ? `\n✈️ <a href="https://t.me/${tg}">@${tg}</a>` : '')
    + `\n\n${esc(msg)}`;
  const st = await toAdmin(text);
  if (st === 503) return sendJson(res, 503, { error: 'El contacto no está disponible por ahora' });
  if (st !== 200) return sendJson(res, 502, { error: 'No se pudo enviar el mensaje. Intenta más tarde.' });
  return sendJson(res, 200, { ok: true });
}

/** Estado de hasta 20 pedidos por su id (los ids son aleatorios: solo los conoce quien hizo el pedido). */
async function status(req, res) {
  if (rateLimited(req, 30)) { res.setHeader('Retry-After', '60'); return sendJson(res, 429, { error: 'Demasiadas peticiones' }); }
  const raw = Array.isArray(req.query?.ids) ? req.query.ids[0] : req.query?.ids;
  const ids = [...new Set(String(raw || '').split(/[,.]/).filter(validId))].slice(0, 20);
  const found = await Promise.all(ids.map((id) => getPedido(id).catch(() => null)));
  const items = found.filter(Boolean).map((p) => ({
    id: p.id, title: p.title, type: p.type, status: p.status,
    tg: !!p.chat, url: p.status === 'subido' ? (p.link ? watchUrl(p.link.t, p.link.id) : null) : null,
  }));
  return sendJson(res, 200, { items });
}

export default async function handler(req, res) {
  securityHeaders(res, false);
  if (req.method === 'GET') return status(req, res);
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return sendJson(res, 405, { error: 'Método no permitido' }); }

  const site = req.headers['sec-fetch-site'];
  const origin = String(req.headers.origin || '');
  if ((site && site !== 'same-origin') || (origin && !/^https:\/\/(www\.)?animetrix\.lat$/.test(origin) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin))) {
    logSuspicious(req, 'pedido-cross-site'); return sendJson(res, 403, { error: 'Origen no permitido' });
  }
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return sendJson(res, 415, { error: 'Formato no válido' });
  if (Number(req.headers['content-length'] || 0) > 8192) return sendJson(res, 413, { error: 'Pedido demasiado largo' });

  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '0').split(',')[0].trim();
  let b;
  try { b = await readBody(req); } catch { return sendJson(res, 400, { error: 'Pedido no válido' }); }

  if (b.website) { logSuspicious(req, 'pedido-honeypot'); return sendJson(res, 200, { ok: true }); } // bot: se ignora en silencio
  if (b.kind === 'contacto') return contact(req, res, b, ip);
  const title = asText(b.title, 80);
  const type = Object.hasOwn(TYPES, b.type) ? b.type : null;
  const year = /^\d{4}$/.test(String(b.year || '')) && +b.year >= 1900 && +b.year <= 2100 ? String(b.year) : '';
  const note = asText(b.note, 200) || '';
  const name = asText(b.name, 24) || '';
  const tg = tgUser(b.tg);
  if (!title || title.length < 2) return sendJson(res, 400, { error: 'Escribe el nombre del título' });
  if (!type) return sendJson(res, 400, { error: 'Elige si es película, serie o anime' });
  if (!tg) return sendJson(res, 400, { error: tg === '' ? 'Escribe tu @ de Telegram para avisarte cuando lo subamos' : 'El usuario de Telegram no es válido (ej: @animetrixlat)' });
  if (limited(ip)) { logSuspicious(req, 'pedido-rate-limit'); res.setHeader('Retry-After', '600'); return sendJson(res, 429, { error: 'Ya enviaste varios pedidos. Prueba en unos minutos.' }); }

  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  const chat = process.env.TELEGRAM_ADMIN_CHAT_ID || '';
  const via = /AnimetrixApp\//.test(String(req.headers['user-agent'] || '')) ? 'app' : 'web';
  console.log(`[animetrix-pedido] ${type} "${title}" ${year} via=${via}`);

  // Se guarda para poder avisar. Si ese @ ya abrió el bot de avisos antes, queda vinculado solo.
  const p = { id: newId(), at: Date.now(), status: 'pendiente', title, type, year, note, name, tg, via, chat: null };
  try { p.chat = await chatOf(tg); } catch { /* sin vínculo */ }
  try { await savePedido(p); } catch (e) {
    console.error('[animetrix-pedido] no se pudo guardar:', e.message);
    return sendJson(res, 502, { error: 'No se pudo enviar el pedido. Intenta más tarde.' });
  }

  const text = `<b>📥 Nuevo pedido</b>\n\n${TYPES[type]}: <b>${esc(title)}</b>${year ? ` (${year})` : ''}`
    + (note ? `\n💬 ${esc(note)}` : '')
    + `\n✈️ Telegram: <a href="https://t.me/${tg}">@${tg}</a>${p.chat ? ' (avisos activos)' : ''}`
    + (name ? `\n👤 Nombre: ${esc(name)}` : '') + `\n📱 Desde la ${via}`
    + `\n\nCuando lo subas, márcalo en animetrix.lat/admin → Pedidos (o se detecta solo si el nombre coincide).`;
  if (token && chat) try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML' }), signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error('telegram ' + r.status);
  } catch (e) {
    // El pedido ya quedó guardado (y se ve en el panel); solo falló el mensaje al administrador.
    console.error('[animetrix-pedido] no se pudo enviar:', e.message);
  }
  const bn = botReady() ? await botName() : null;
  return sendJson(res, 200, { ok: true, id: p.id, linked: !!p.chat, bot: bn, start: bn ? startLink(bn, p.id) : null });
}
