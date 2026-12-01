// ==========================================================================
//  Panel de admin — encender/apagar Películas, Series y Anime,
//  el video publicitario (HilltopAds) antes de cada episodio, Start.io en la app
//  y los pedidos de los usuarios (marcar como subido → el bot @Animetrixlat_bot les avisa).
//  Entra en /admin, escribe tu clave (ADMIN_SECRET) y usa los interruptores.
//  La clave nunca viaja en la URL: va en una cabecera y se valida en servidor.
// ==========================================================================
import { timingSafeEqual } from 'node:crypto';
import { securityHeaders, sendJson, rateLimited, logSuspicious } from '../lib/http.js';
import { getFlags, setFlag } from '../lib/flags.js';
import { TYPES } from '../lib/inkaflix.js';
import { getAds, setAds } from '../lib/ads.js';
import { getStatus, publishStatus, setAuto } from '../lib/status.js';
import {
  SITE, esc, bot, botReady, botName, webhookSecret, listPedidos, getPedido, savePedido, markDone,
} from '../lib/pedidos.js';

const HOOK = `${SITE}/api/tg-pedidos`;

/** Enlace de Animetrix → { t, id }. Acepta /abrir?t=…&id=…, /ver?t=…&id=…, #/titulo/tipo/id o "anime/123". */
function parseLink(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  let m = /[?&]t=(movie|serie|anime)&(?:amp;)?id=(\d{1,9})/.exec(s) || /titulo\/(movie|serie|anime)\/(\d{1,9})/.exec(s) || /^(movie|serie|anime)[/: ](\d{1,9})$/.exec(s);
  if (!m) { const e = new Error('No reconozco ese enlace. Copia el de la ficha o de "Compartir" en Animetrix.'); e.userError = true; throw e; }
  return { t: m[1], id: Number(m[2]) };
}

/** Estado del bot de avisos: nombre y si el webhook apunta a este sitio. */
async function botState() {
  if (!botReady()) return { ready: false };
  try {
    const [name, info] = await Promise.all([botName(), bot('getWebhookInfo')]);
    return { ready: true, name, connected: info.url === HOOK, other: info.url && info.url !== HOOK ? info.url : null, error: info.last_error_message || null };
  } catch (e) { return { ready: true, failed: e.message }; }
}

const pubPedido = (p) => ({
  id: p.id, at: p.at, status: p.status, title: p.title, type: p.type, year: p.year, note: p.note, name: p.name,
  tg: p.tg, via: p.via, avisos: !!p.chat, doneAt: p.doneAt || null, by: p.by || null, tgSent: !!p.tgSent, link: p.link || null,
});

function validKey(given) {
  const real = process.env.ADMIN_SECRET || '';
  if (!real || typeof given !== 'string' || given.length !== real.length) return false;
  try { return timingSafeEqual(Buffer.from(given), Buffer.from(real)); } catch { return false; }
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 2048) throw new Error('grande'); chunks.push(c); }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export default async function handler(req, res) {
  // GET sin clave: muestra la página (shell). La clave se pide en el navegador.
  if (req.method === 'GET') {
    securityHeaders(res, true);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // CSP propia del panel: es una página aislada (sin contenido de usuario) y usa script en línea.
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.end(PAGE); return;
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return sendJson(res, 405, { error: 'Método no permitido' }); }

  securityHeaders(res, false);
  res.setHeader('Cache-Control', 'no-store');
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') { logSuspicious(req, 'admin-cross-site'); return sendJson(res, 403, { error: 'Origen no permitido' }); }
  if (rateLimited(req, 30)) { res.setHeader('Retry-After', '60'); return sendJson(res, 429, { error: 'Demasiados intentos' }); }

  if (!validKey(req.headers['x-admin-key'])) { logSuspicious(req, 'admin-bad-key'); return sendJson(res, 401, { error: 'Clave incorrecta' }); }

  let b;
  try { b = await readBody(req); } catch { return sendJson(res, 400, { error: 'Petición no válida' }); }

  try {
    // Solo leer el estado (al abrir el panel)
    if (b.action === 'get') {
      const [flags, ads, status] = await Promise.all([getFlags(), getAds(), getStatus()]);
      return sendJson(res, 200, { flags, ads, status });
    }

    // Estado del reproductor: el bot lo publica en el canal de Telegram
    if (b.action === 'status' && (b.state === 'ok' || b.state === 'maint')) {
      try {
        const status = await publishStatus(b.state, typeof b.note === 'string' ? b.note : '');
        console.log(`[animetrix-admin] estado del reproductor -> ${b.state}`);
        return sendJson(res, 200, { status });
      } catch (e) {
        if (e && e.userError) return sendJson(res, 400, { error: e.message });
        console.error('[animetrix-admin] telegram:', e.message);
        return sendJson(res, 502, { error: 'Telegram no respondió. Probá de nuevo en un momento.' });
      }
    }
    if (b.action === 'status-auto' && typeof b.on === 'boolean') {
      return sendJson(res, 200, { status: await setAuto(b.on) });
    }

    // Guardar la configuración de anuncios (video VAST de HilltopAds)
    if (b.action === 'ads' && b.ads && typeof b.ads === 'object') {
      let ads;
      try { ads = await setAds(b.ads); } catch (e) {
        if (e && e.userError) return sendJson(res, 400, { error: e.message });
        throw e;
      }
      console.log(`[animetrix-admin] video VAST -> ${ads.vastEnabled ? 'ON' : 'OFF'}`);
      return sendJson(res, 200, { ads });
    }

    // Pedidos de los usuarios
    if (b.action === 'pedidos') {
      const [list, botInfo] = await Promise.all([listPedidos(150), botState()]);
      return sendJson(res, 200, { pedidos: list.map(pubPedido), bot: botInfo });
    }
    if ((b.action === 'pedido-done' || b.action === 'pedido-drop' || b.action === 'pedido-reopen') && typeof b.id === 'string') {
      const p = await getPedido(b.id);
      if (!p) return sendJson(res, 404, { error: 'Ese pedido ya no existe' });
      if (b.action === 'pedido-done') {
        let link;
        try { link = parseLink(b.link); } catch (e) { return sendJson(res, 400, { error: e.message }); }
        await markDone(p, link, 'admin');
        console.log(`[animetrix-admin] pedido subido (aviso Telegram: ${p.tgSent ? 'sí' : 'no'})`);
      } else if (b.action === 'pedido-drop') {
        p.status = 'descartado'; p.doneAt = Date.now();
        if (p.chat && botReady()) {
          try { await bot('sendMessage', { chat_id: p.chat, parse_mode: 'HTML', text: `Sobre tu pedido <b>${esc(p.title)}</b>: por ahora no lo pudimos conseguir 😔. Si aparece, lo publicamos en el canal @animetrixlat.` }); } catch { /* sin aviso */ }
        }
        await savePedido(p);
      } else {
        p.status = 'pendiente'; p.doneAt = null; p.tgSent = false; await savePedido(p);
      }
      return sendJson(res, 200, { pedido: pubPedido(p) });
    }
    // Conectar el bot de avisos: Telegram le manda los mensajes del bot a /api/tg-pedidos
    if (b.action === 'bot-connect') {
      if (!botReady()) return sendJson(res, 400, { error: 'Primero agrega PEDIDOS_BOT_TOKEN en Vercel (token de @Animetrixlat_bot de @BotFather) y vuelve a desplegar.' });
      const now = await botState();
      if (now.other && b.force !== true) return sendJson(res, 409, { error: 'Ese bot ya está conectado a otro lugar', other: now.other });
      await bot('setWebhook', { url: HOOK, secret_token: webhookSecret(), allowed_updates: ['message'], drop_pending_updates: true, max_connections: 10 });
      try {
        await bot('setMyCommands', { commands: [{ command: 'pedidos', description: 'Ver tus pedidos' }, { command: 'baja', description: 'Dejar de recibir avisos' }] });
        await bot('setMyDescription', { description: 'Te aviso cuando Animetrix sube la película, serie o anime que pediste. Haz tu pedido en la app y toca "Activar aviso en Telegram".' });
      } catch { /* opcional */ }
      console.log('[animetrix-admin] bot de avisos conectado');
      return sendJson(res, 200, { bot: await botState() });
    }

    // Cambiar un interruptor
    if (b.action === 'set' && TYPES.includes(b.type) && typeof b.on === 'boolean') {
      const flags = await setFlag(b.type, b.on);
      console.log(`[animetrix-admin] ${b.type} -> ${b.on ? 'ON' : 'OFF'}`);
      return sendJson(res, 200, { flags });
    }
  } catch (e) {
    console.error('[animetrix-admin] error:', e.message);
    return sendJson(res, 502, { error: 'No se pudo guardar el cambio, intenta de nuevo' });
  }
  return sendJson(res, 400, { error: 'Acción no válida' });
}

const PAGE = `<!doctype html><html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="monetag" content="48516435a2ab721976eef2f6d684e558">
<meta name="dbfe49be1d7716417ea14b162b19a1b70b6d2707" content="dbfe49be1d7716417ea14b162b19a1b70b6d2707" />
<title>Admin · Animetrix</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#07080c;color:#eef1f7;
  min-height:100dvh;display:grid;place-items:center;padding:24px}
.card{width:min(440px,100%);background:#0f1118;border:1px solid #20242f;border-radius:20px;padding:26px}
h1{font-size:22px;margin:0 0 4px}
.sub{color:#9aa3b2;font-size:14px;margin:0 0 22px}
label{display:block;font-size:13px;font-weight:700;color:#9aa3b2;margin:0 0 6px}
input[type=password]{width:100%;padding:13px 15px;border-radius:12px;border:1px solid #20242f;background:#0b0d13;color:#eef1f7;font:inherit}
button{font:inherit;cursor:pointer}
.btn{width:100%;margin-top:14px;padding:13px;border-radius:12px;border:0;background:#c8ff2e;color:#07080c;font-weight:800}
.btn:disabled{opacity:.5}
.err{color:#ff6b6b;font-size:14px;margin:12px 0 0;min-height:18px}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 0;border-top:1px solid #20242f}
.row:first-of-type{border-top:0}
.row b{font-size:17px}
.row .st{font-size:12.5px;font-weight:700}
.on{color:#5bd66a}.off{color:#ff8f8f}
.sw{position:relative;width:54px;height:30px;flex:none;border-radius:999px;background:#2a2f3c;transition:background .2s;border:0}
.sw.active{background:#3aa84b}
.sw::after{content:"";position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;transition:transform .2s}
.sw.active::after{transform:translateX(24px)}
.sw:disabled{opacity:.6}
.hide{display:none}
.foot{margin-top:20px;font-size:12px;color:#6b7280;text-align:center}
.foot a{color:#9aa3b2}
.sec{margin-top:26px;padding-top:22px;border-top:1px solid #20242f}
.sec h2{font-size:18px;margin:0 0 4px}
.field{margin-top:14px}
.field input[type=text],.field select{width:100%;padding:12px 14px;border-radius:12px;border:1px solid #20242f;background:#0b0d13;color:#eef1f7;font:14px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace}
.field select{font-family:inherit}
.field input.bad{border-color:#ff6b6b}
.hint{font-size:12px;color:#6b7280;margin:5px 0 0}
.pill{display:inline-block;font-size:11px;font-weight:800;padding:2px 8px;border-radius:999px;background:#2a2f3c;color:#cfd5e1;margin-left:6px;vertical-align:middle}
.pill.live{background:#1f4d27;color:#8ff59c}.pill.test{background:#4d3f12;color:#ffd75e}
.dirty{color:#ffd75e!important}
.ok{color:#5bd66a;font-size:14px;margin:12px 0 0;min-height:18px}
.ped{border:1px solid #20242f;border-radius:14px;padding:12px 14px;margin-top:10px;background:#0b0d13}
.ped b{font-size:15.5px}.ped .meta{font-size:12.5px;color:#9aa3b2;margin-top:2px}
.ped .tgx{font-size:12.5px;margin-top:6px}.ped .tgx a{color:#7cc4ff}
.ped .acts{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.ped .acts button{flex:1;min-width:120px;padding:9px;border-radius:10px;border:0;font-weight:800;background:#c8ff2e;color:#07080c}
.ped .acts button.sec2{background:#2a2f3c;color:#eef1f7}
.ped .lnk{display:none;margin-top:10px}.ped.open .lnk{display:block}
.ped .lnk input{width:100%;padding:10px 12px;border-radius:10px;border:1px solid #20242f;background:#07080c;color:#eef1f7;font:13px/1.4 system-ui}
.tabs{display:flex;gap:6px;margin-top:14px}.tabs button{flex:1;padding:8px;border-radius:10px;border:1px solid #20242f;background:#0b0d13;color:#9aa3b2;font-weight:700;font-size:13px}
.tabs button.on{background:#c8ff2e;color:#07080c;border-color:#c8ff2e}
.botbox{font-size:13.5px;margin-top:12px;padding:10px 12px;border-radius:12px;border:1px solid #20242f;background:#0b0d13}
.note{font-size:12.5px;color:#9aa3b2;background:#0b0d13;border:1px solid #20242f;border-radius:12px;padding:10px 12px;margin-top:14px}
</style></head><body>
<div class="card">
  <div id="login">
    <h1>Panel de admin</h1>
    <p class="sub">Enciende o apaga cada sección de Animetrix.</p>
    <label for="k">Clave de administrador</label>
    <input id="k" type="password" autocomplete="current-password" placeholder="••••••••••••">
    <button class="btn" id="enter">Entrar</button>
    <p class="err" id="e1"></p>
  </div>
  <div id="panel" class="hide">
    <h1>Secciones</h1>
    <p class="sub">Un cambio se aplica en todo el sitio y la app en ~20 segundos.</p>
    <div id="rows"></div>
    <p class="err" id="e2"></p>

    <div class="sec" id="pedsec">
      <h2>Pedidos <span class="pill" id="pcount">—</span></h2>
      <p class="sub" style="margin:0">Lo que piden los usuarios. Al marcar <b>Subido</b>, el bot de avisos le escribe por Telegram y la app le muestra una notificación. Si el nombre coincide con un título del catálogo, se marca solo (revisión cada 10 min).</p>
      <div class="botbox" id="botbox">Cargando bot de avisos…</div>
      <div class="tabs"><button data-f="pendiente" class="on">Pendientes</button><button data-f="subido">Subidos</button><button data-f="descartado">No disponibles</button></div>
      <div id="peds"></div>
      <p class="err" id="e7"></p><p class="ok" id="o7"></p>
    </div>

    <div class="sec" id="estado">
      <h2>Estado del reproductor <span class="pill" id="stp">—</span></h2>
      <p class="sub" style="margin:0">El bot lo publica al instante en el canal de Telegram.</p>
      <div class="field">
        <label for="stnote">Nota (opcional)</label>
        <input id="stnote" type="text" maxlength="300" autocomplete="off" placeholder="Ej.: Free vip vuelve en unos minutos" style="font-family:inherit">
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <button class="btn" id="st-ok" style="margin-top:14px">✅ Funcionando</button>
        <button class="btn" id="st-maint" style="margin-top:14px;background:#ffd75e">🛠️ Mantenimiento</button>
      </div>
      <div class="row">
        <div><b>Aviso automático</b><div class="st" style="color:#9aa3b2">Si el reproductor se cae ~20 min, el bot avisa solo (y cuando vuelve)</div></div>
        <button class="sw" id="sw-auto" aria-label="Aviso automático"></button>
      </div>
      <p class="hint" id="stlast"></p>
      <p class="err" id="e4"></p><p class="ok" id="o4"></p>
    </div>

    <div class="sec" id="siosec">
      <h2>Start.io · App Android <span class="pill" id="sst">—</span></h2>
      <p class="sub" style="margin:0">Anuncios de Start.io dentro de la app (reemplazan a AdMob). Los cambios llegan a la app en ~1 minuto, sin publicar un APK nuevo.</p>
      <div class="row" style="border-top:0">
        <div><b>Banner</b><div class="st" id="sbon">—</div></div>
        <button class="sw" id="sw-sban" aria-label="Mostrar banner de Start.io"></button>
      </div>
      <div class="field">
        <label for="spos">Posición del banner</label>
        <select id="spos"><option value="bottom">Abajo</option><option value="top">Arriba</option></select>
      </div>
      <div class="row">
        <div><b>Ocultar banner en el reproductor</b><div class="st" style="color:#9aa3b2">No mostrarlo mientras se ve un video</div></div>
        <button class="sw" id="sw-shide" aria-label="Ocultar banner en el reproductor"></button>
      </div>
      <div class="row">
        <div><b>Pantalla completa al tocar Ver</b><div class="st" id="sion">—</div></div>
        <button class="sw" id="sw-sint" aria-label="Mostrar anuncio de pantalla completa de Start.io"></button>
      </div>
      <div class="field">
        <label for="severy">Como máximo uno cada</label>
        <select id="severy"><option value="1">1 minuto</option><option value="2">2 minutos</option><option value="5">5 minutos</option><option value="10">10 minutos</option><option value="15">15 minutos</option><option value="30">30 minutos</option><option value="60">1 hora</option></select>
        <p class="hint">Cuando sale este anuncio, ese episodio no pasa además el video de HilltopAds (nunca dos anuncios seguidos).</p>
      </div>
      <div class="row">
        <div><b>Modo prueba</b><div class="st" style="color:#9aa3b2">Anuncios de prueba de Start.io (para revisar que se vean)</div></div>
        <button class="sw" id="sw-stest" aria-label="Modo prueba de Start.io"></button>
      </div>
      <div class="field">
        <label for="sapp">App ID de Start.io</label>
        <input id="sapp" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="210948852">
        <p class="hint">portal.start.io → Apps. Son solo números.</p>
      </div>
      <button class="btn" id="ssave">Guardar Start.io</button>
      <p class="err" id="e6"></p><p class="ok" id="o6"></p>
    </div>
    <div class="sec" id="vastsec">
      <h2>Video antes del episodio (HilltopAds) <span class="pill" id="vst">—</span></h2>
      <p class="sub" style="margin:0">Anuncio de video (VAST) que se pasa al tocar Ver, antes de que arranque el episodio. Funciona en la web y en la app. Si el anuncio no llega en unos segundos, el episodio arranca igual.</p>
      <div class="row" style="border-top:0">
        <div><b>Mostrar video</b><div class="st" id="von">—</div></div>
        <button class="sw" id="sw-ven" aria-label="Mostrar video antes del episodio"></button>
      </div>
      <div class="field">
        <label for="vurl">Link VAST</label>
        <input id="vurl" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…">
        <p class="hint">HilltopAds → Manage Site &amp; Zones → tu zona Video VAST → código <b>VAST</b> (no el de Google IMA).</p>
      </div>
      <div class="field">
        <label for="vevery">Frecuencia</label>
        <select id="vevery"><option value="0">Antes de cada video</option><option value="2">Como máximo uno cada 2 minutos</option><option value="5">Uno cada 5 minutos</option><option value="10">Uno cada 10 minutos</option><option value="15">Uno cada 15 minutos</option><option value="30">Uno cada 30 minutos</option><option value="60">Uno por hora</option></select>
      </div>
      <div class="field">
        <label for="vskip">Botón "Saltar anuncio"</label>
        <select id="vskip"><option value="5">A los 5 segundos</option><option value="10">A los 10 segundos</option><option value="15">A los 15 segundos</option><option value="0">Sin botón (se ve completo)</option></select>
        <p class="hint">Si el anuncio trae su propio tiempo para saltar, se usa ese.</p>
      </div>
      <p class="note">Los cambios tardan hasta 10 minutos en llegar a todos (caché de las páginas).</p>
      <button class="btn" id="vsave">Guardar video</button>
      <p class="err" id="e5"></p><p class="ok" id="o5"></p>
    </div>
    <p class="foot">Sesión solo en este dispositivo · <a href="#" id="out">Salir</a></p>
  </div>
</div>
<script>
const NAMES={movie:'Películas',serie:'Series',anime:'Anime'};
const $=s=>document.querySelector(s);
let KEY=sessionStorage.getItem('ax_admin')||'';
async function call(body){
  const r=await fetch('/api/admin',{method:'POST',headers:{'Content-Type':'application/json','x-admin-key':KEY},body:JSON.stringify(body)});
  if(r.status===401){throw new Error('401')}
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.error||'Error');
  return d;
}
function render(flags){
  const box=$('#rows');box.textContent='';
  for(const t of ['movie','serie','anime']){
    const on=flags[t]!==false;
    const row=document.createElement('div');row.className='row';
    const left=document.createElement('div');
    const b=document.createElement('b');b.textContent=NAMES[t];
    const st=document.createElement('div');st.className='st '+(on?'on':'off');st.textContent=on?'Activa':'Desactivada';
    left.append(b,st);
    const sw=document.createElement('button');sw.className='sw'+(on?' active':'');sw.setAttribute('aria-label',NAMES[t]);
    sw.onclick=async()=>{
      sw.disabled=true;$('#e2').textContent='';
      try{const d=await call({action:'set',type:t,on:!on});render(d.flags)}
      catch(ex){if(ex.message==='401'){logout()}else{$('#e2').textContent=ex.message;sw.disabled=false}}
    };
    row.append(left,sw);box.append(row);
  }
}
let ADS={};
function setSw(el,on){el.classList.toggle('active',!!on);el.dataset.on=on?'1':''}
function swOn(el){return el.dataset.on==='1'}
function pill(el,en,test){if(!en){el.textContent='Apagado';el.className='pill'}else if(test){el.textContent='Prueba';el.className='pill test'}else{el.textContent='En vivo';el.className='pill live'}}
// AdMob se quitó: la app ya no muestra sus anuncios. Esta config guarda solo el video de HilltopAds.
function renderAds(a){ADS=a||{};renderVast(ADS);renderSio(ADS)}
function sioStatus(){
  const b=swOn($('#sw-sban')),i=swOn($('#sw-sint')),t=swOn($('#sw-stest'));
  pill($('#sst'),b||i,t);
  const sb=$('#sbon');sb.textContent=b?'Activo':'Desactivado';sb.className='st '+(b?'on':'off');
  const si=$('#sion');si.textContent=i?'Activo':'Desactivado';si.className='st '+(i?'on':'off');
}
function renderSio(a){
  a=a||{};setSw($('#sw-sban'),a.sioBanner);setSw($('#sw-shide'),a.sioHideOnPlayer!==false);
  setSw($('#sw-sint'),a.sioInter);setSw($('#sw-stest'),a.sioTest);
  $('#spos').value=a.sioPosition==='top'?'top':'bottom';
  const ev=String(a.sioInterEvery||5);$('#severy').value=[...$('#severy').options].some(o=>o.value===ev)?ev:'5';
  $('#sapp').value=a.sioAppId||'';$('#sapp').classList.remove('bad');sioStatus();
}
for(const id of ['#sw-sban','#sw-shide','#sw-sint','#sw-stest'])$(id).onclick=()=>{setSw($(id),!swOn($(id)));sioStatus();$('#o6').textContent='Tienes cambios sin guardar'};
for(const id of ['#spos','#severy','#sapp'])$(id).addEventListener('change',()=>{$('#o6').textContent='Tienes cambios sin guardar'});
$('#ssave').onclick=async()=>{
  $('#e6').textContent='';$('#o6').textContent='';
  const app=$('#sapp').value.trim();const okApp=/^\\d{6,12}$/.test(app);$('#sapp').classList.toggle('bad',!okApp);
  if(!okApp){$('#e6').textContent='El App ID de Start.io son solo números (portal.start.io → Apps)';return}
  const ads={...ADS,enabled:false,interEnabled:false,sioAppId:app,sioBanner:swOn($('#sw-sban')),sioHideOnPlayer:swOn($('#sw-shide')),
    sioPosition:$('#spos').value,sioInter:swOn($('#sw-sint')),sioInterEvery:Number($('#severy').value),sioTest:swOn($('#sw-stest'))};
  $('#ssave').disabled=true;
  try{const d=await call({action:'ads',ads});renderAds(d.ads);$('#o6').textContent='Guardado ✓'}
  catch(ex){if(ex.message==='401'){logout()}else{$('#e6').textContent=ex.message}}
  finally{$('#ssave').disabled=false}
};
function vastStatus(){
  const on=swOn($('#sw-ven'));pill($('#vst'),on,false);
  const v=$('#von');v.textContent=on?'Activo':'Desactivado';v.className='st '+(on?'on':'off');
}
function renderVast(a){
  a=a||{};setSw($('#sw-ven'),a.vastEnabled);$('#vurl').value=a.vastUrl||'';$('#vurl').classList.remove('bad');
  const pick=(el,val,def)=>{const v=String(val??def);el.value=[...el.options].some(o=>o.value===v)?v:String(def)};
  pick($('#vevery'),a.vastEvery,0);pick($('#vskip'),a.vastSkip,5);vastStatus();
}
$('#sw-ven').onclick=()=>{setSw($('#sw-ven'),!swOn($('#sw-ven')));vastStatus();$('#o5').textContent='Tienes cambios sin guardar'};
for(const id of ['#vurl','#vevery','#vskip'])$(id).addEventListener('change',()=>{$('#o5').textContent='Tienes cambios sin guardar'});
$('#vsave').onclick=async()=>{
  $('#e5').textContent='';$('#o5').textContent='';
  const url=$('#vurl').value.trim();
  const okUrl=!url||/^https:\\/\\/[^\\s]+$/.test(url);$('#vurl').classList.toggle('bad',!okUrl);
  if(!okUrl){$('#e5').textContent='El link VAST debe empezar con https:// (cópialo tal cual de HilltopAds)';return}
  if(swOn($('#sw-ven'))&&!url){$('#e5').textContent='Pega el link VAST para poder mostrar el video';return}
  const ads={...ADS,enabled:false,interEnabled:false,vastEnabled:swOn($('#sw-ven')),vastUrl:url,vastEvery:Number($('#vevery').value),vastSkip:Number($('#vskip').value)};
  $('#vsave').disabled=true;
  try{const d=await call({action:'ads',ads});renderAds(d.ads);$('#o5').textContent='Guardado ✓'}
  catch(ex){if(ex.message==='401'){logout()}else{$('#e5').textContent=ex.message}}
  finally{$('#vsave').disabled=false}
};
function renderStatus(s){
  s=s||{};const p=$('#stp');
  if(s.state==='maint'){p.textContent='Mantenimiento';p.className='pill test'}else{p.textContent='Funcionando';p.className='pill live'}
  setSw($('#sw-auto'),s.auto!==false);
  const fmt=(t)=>t?new Date(t).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'}):'';
  const parts=[];
  if(s.postedAt)parts.push('Último aviso: '+fmt(s.postedAt)+(s.source==='auto'?' (automático)':''));
  if(s.lastCheck)parts.push('Último chequeo: '+fmt(s.lastCheck.at)+' · '+(s.lastCheck.ok?'responde bien':s.lastCheck.detail));
  $('#stlast').textContent=parts.join(' · ');
}
async function sendStatus(state){
  $('#e4').textContent='';$('#o4').textContent='';$('#o4').className='ok';
  const btns=[$('#st-ok'),$('#st-maint')];btns.forEach(b=>b.disabled=true);
  try{const d=await call({action:'status',state,note:$('#stnote').value.trim()});renderStatus(d.status);$('#stnote').value='';
    $('#o4').textContent=state==='ok'?'Publicado en el canal: funcionando ✓':'Publicado en el canal: mantenimiento ✓'}
  catch(ex){if(ex.message==='401'){logout()}else{$('#e4').textContent=ex.message}}
  finally{btns.forEach(b=>b.disabled=false)}
}
$('#st-ok').onclick=()=>sendStatus('ok');
$('#st-maint').onclick=()=>sendStatus('maint');
$('#sw-auto').onclick=async()=>{const on=!swOn($('#sw-auto'));setSw($('#sw-auto'),on);$('#e4').textContent='';
  try{const d=await call({action:'status-auto',on});renderStatus(d.status);$('#o4').textContent=on?'Aviso automático encendido ✓':'Aviso automático apagado ✓'}
  catch(ex){setSw($('#sw-auto'),!on);if(ex.message==='401'){logout()}else{$('#e4').textContent=ex.message}}};
/* ---- pedidos ---- */
const TNAME={movie:'🎬 Película',serie:'📺 Serie',anime:'⭐ Anime'};
let PEDS=[],PF='pendiente';
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e};
function renderBot(b){
  const box=$('#botbox');box.textContent='';
  if(!b||!b.ready){box.append(el('span','off','⚠️ Falta el bot de avisos. '),el('span','','En Vercel → animetrix → Settings → Environment Variables agrega PEDIDOS_BOT_TOKEN con el token de @Animetrixlat_bot (te lo da @BotFather) y vuelve a desplegar.'));return}
  if(b.failed){box.append(el('span','off','⚠️ Telegram no responde con ese token: '+b.failed));return}
  const name='@'+(b.name||'Animetrixlat_bot');
  if(b.connected){box.append(el('span','on','✅ '+name+' conectado'),el('span','',' — los usuarios activan el aviso desde la app.'));if(b.error)box.append(el('div','hint','Último error de Telegram: '+b.error));return}
  box.append(el('span','dirty',name+' todavía no recibe mensajes. '));
  const btn=el('button','btn','Conectar '+name);btn.style.marginTop='10px';
  btn.onclick=async()=>{btn.disabled=true;$('#e7').textContent='';
    try{let d;try{d=await call({action:'bot-connect'})}catch(ex){
        if(ex.message==='Ese bot ya está conectado a otro lugar'&&confirm('Ese bot ya recibe sus mensajes en otro servicio ('+(b.other||'otro lugar')+'). ¿Conectarlo a Animetrix igual? El otro servicio dejará de recibir mensajes de ese bot.')){d=await call({action:'bot-connect',force:true})}else throw ex}
      renderBot(d.bot);$('#o7').textContent='Bot conectado ✓'}
    catch(ex){if(ex.message==='401'){logout()}else{$('#e7').textContent=ex.message;btn.disabled=false}}};
  box.append(btn);
  if(b.other)box.append(el('div','hint','Ahora está conectado a: '+b.other));
}
function fmtDate(t){return t?new Date(t).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'}):''}
function renderPeds(){
  const box=$('#peds');box.textContent='';
  const pend=PEDS.filter(p=>p.status==='pendiente').length;$('#pcount').textContent=pend+' pendiente'+(pend===1?'':'s');
  const list=PEDS.filter(p=>p.status===PF);
  if(!list.length){box.append(el('p','hint',PF==='pendiente'?'No hay pedidos pendientes 🎉':'Nada por aquí.'));return}
  for(const p of list){
    const c=el('div','ped');
    c.append(el('b','',p.title),el('div','meta',[TNAME[p.type]||p.type,p.year,fmtDate(p.at),'desde la '+p.via].filter(Boolean).join(' · ')));
    if(p.note)c.append(el('div','meta','💬 '+p.note));
    const t=el('div','tgx');
    if(p.tg){const a=el('a','','@'+p.tg);a.href='https://t.me/'+p.tg;a.target='_blank';a.rel='noopener';t.append('✈️ ',a,el('span',p.avisos?'on':'off',p.avisos?'  · aviso por Telegram activo':'  · todavía no activó el aviso en el bot'))}
    else t.append('✈️ sin Telegram');
    c.append(t);
    if(p.status==='subido')c.append(el('div','meta','✅ Subido '+fmtDate(p.doneAt)+(p.by==='auto'?' (detectado solo)':'')+(p.tgSent?' · avisado por Telegram':' · sin aviso por Telegram')));
    const acts=el('div','acts');
    if(p.status==='pendiente'){
      const lnk=el('div','lnk');const inp=el('input');inp.placeholder='Enlace en Animetrix (opcional): ficha o Compartir';inp.autocomplete='off';
      const ok=el('button','','Confirmar: ya está subido');ok.style.marginTop='8px';ok.style.width='100%';
      lnk.append(inp,ok);
      const done=el('button','','✅ Subido');done.onclick=()=>{c.classList.toggle('open');inp.focus()};
      const drop=el('button','sec2','❌ No disponible');
      ok.onclick=()=>act(p,'pedido-done',{link:inp.value.trim()},ok);
      drop.onclick=()=>{if(confirm('¿Marcar "'+p.title+'" como no disponible?'+(p.avisos?' El bot le avisará.':'')))act(p,'pedido-drop',{},drop)};
      acts.append(done,drop);c.append(acts,lnk);
    }else{
      const re=el('button','sec2','↩ Volver a pendiente');re.onclick=()=>act(p,'pedido-reopen',{},re);acts.append(re);c.append(acts);
    }
    box.append(c);
  }
}
async function act(p,action,extra,btn){
  btn.disabled=true;$('#e7').textContent='';$('#o7').textContent='';
  try{const d=await call({action,id:p.id,...extra});PEDS=PEDS.map(x=>x.id===p.id?d.pedido:x);renderPeds();
    $('#o7').textContent=action==='pedido-done'?(d.pedido.tgSent?'Marcado como subido y avisado por Telegram ✓':'Marcado como subido ✓ (la app le avisará'+(d.pedido.avisos?'':'; no activó el aviso de Telegram')+')'):'Listo ✓'}
  catch(ex){if(ex.message==='401'){logout()}else{$('#e7').textContent=ex.message;btn.disabled=false}}
}
for(const b of document.querySelectorAll('.tabs button'))b.onclick=()=>{PF=b.dataset.f;document.querySelectorAll('.tabs button').forEach(x=>x.classList.toggle('on',x===b));renderPeds()};
async function loadPeds(){
  try{const d=await call({action:'pedidos'});PEDS=d.pedidos||[];renderBot(d.bot);renderPeds()}
  catch(ex){if(ex.message==='401'){logout()}else{$('#botbox').textContent='';$('#e7').textContent='No se pudieron cargar los pedidos: '+ex.message}}
}
function logout(){KEY='';sessionStorage.removeItem('ax_admin');$('#panel').classList.add('hide');$('#login').classList.remove('hide');$('#e1').textContent='La sesión expiró, entra de nuevo.'}
async function open(){
  try{const d=await call({action:'get'});$('#login').classList.add('hide');$('#panel').classList.remove('hide');render(d.flags);renderAds(d.ads);renderStatus(d.status);loadPeds()}
  catch(ex){if(ex.message==='401'){$('#e1').textContent='Clave incorrecta'}else{$('#e1').textContent=ex.message}KEY='';sessionStorage.removeItem('ax_admin')}
}
$('#enter').onclick=()=>{KEY=$('#k').value.trim();if(!KEY)return;sessionStorage.setItem('ax_admin',KEY);$('#enter').disabled=true;open().finally(()=>{$('#enter').disabled=false})};
$('#k').addEventListener('keydown',e=>{if(e.key==='Enter')$('#enter').click()});
$('#out').onclick=e=>{e.preventDefault();logout()};
if(KEY)open();
</script>
</body></html>`;
