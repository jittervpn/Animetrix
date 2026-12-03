// ==========================================================================
//  Configuración de AdMob (banner de la app Android).
//  El admin la cambia desde /admin; se guarda en el almacén de tu hosting (config/ads.json).
//  La app la lee en /api/app-config, así se puede encender/apagar el banner o
//  cambiar el ID del bloque de anuncios sin publicar un APK nuevo.
//  (El App ID sí va dentro del APK: el próximo build lo toma de aquí.)
// ==========================================================================
import { get, put } from './store.js';

const PATH = 'config/ads.json';
const TTL = 20_000;
let cache = null;
let cachedAt = 0;

// IDs oficiales de prueba de Google (seguros para probar sin riesgo de baneo).
export const TEST_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
export const TEST_BANNER_ID = 'ca-app-pub-3940256099942544/9214589741';
export const TEST_INTER_ID = 'ca-app-pub-3940256099942544/1033173712';

const APP_ID_RE = /^ca-app-pub-\d{10,20}~\d{6,14}$/;
const UNIT_ID_RE = /^ca-app-pub-\d{10,20}\/\d{6,14}$/;
const POSITIONS = ['bottom', 'top'];
// Zona Video VAST de HilltopAds (animetrix.lat). Se puede cambiar desde /admin.
const DEFAULT_VAST = 'https://unsightlystrain.com/dpm.F/zMdkGyNgvyZ/GXUj/heimN9XuzZ/UQlak/PbTycI2KNpzPUow/NWzOMIt-N_zSYt3vNqTyA/3WNpwx';
const VAST_EVERY = [0, 2, 5, 10, 15, 30, 60];
// App ID de Start.io (portal.start.io). Se puede cambiar desde /admin.
const DEFAULT_SIO_APP = '210948852';
const SIO_APP_RE = /^\d{6,12}$/;
const SIO_EVERY = [1, 2, 5, 10, 15, 30, 60];
const pick = (input, k) => (input[k] === undefined ? DEFAULTS[k] : input[k]);
const VAST_SKIP = [0, 5, 10, 15];

/** URL https válida y razonable para un tag VAST, o '' si no lo es. */
function vastUrlOk(v) {
  if (!v || v.length > 2048 || /\s/.test(v)) return false;
  try { const u = new URL(v); return u.protocol === 'https:' && !!u.hostname; } catch { return false; }
}

export const DEFAULTS = Object.freeze({
  enabled: false,       // banner apagado hasta que el admin lo encienda
  appId: '',            // ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY
  bannerId: '',         // ca-app-pub-XXXXXXXXXXXXXXXX/ZZZZZZZZZZ
  position: 'bottom',   // abajo o arriba de la pantalla
  hideOnPlayer: true,   // no mostrar mientras se ve un video (/ver)
  test: true,           // anuncios de prueba de Google
  // Intersticial (pantalla completa) antes de reproducir un video
  interEnabled: false,
  interId: '',          // ca-app-pub-XXXXXXXXXXXXXXXX/WWWWWWWWWW
  interTest: true,
  interEvery: 5,        // minutos mínimos entre un intersticial y otro
  // Video antes del episodio (VAST, p. ej. HilltopAds). Lo muestra la página /ver,
  // así funciona igual en la web y dentro de la app.
  vastEnabled: true,
  vastUrl: DEFAULT_VAST,
  vastEvery: 0,         // minutos mínimos entre un video y otro (0 = antes de cada video)
  vastSkip: 5,          // segundos hasta poder saltarlo (si el anuncio no trae su propio límite)
  // Start.io en la app Android (reemplaza a AdMob). El App ID se cambia desde /admin sin APK nuevo.
  sioAppId: DEFAULT_SIO_APP,
  sioTest: false,       // anuncios de prueba de Start.io
  sioBanner: true,      // banner nativo arriba o abajo de la app
  sioPosition: 'bottom',
  sioHideOnPlayer: true,
  sioInter: true,       // pantalla completa al tocar Ver (si sale, la web no pasa el video de HilltopAds)
  sioInterEvery: 5,     // minutos mínimos entre uno y otro
  updatedAt: 0,
});

const bad = (msg) => Object.assign(new Error(msg), { userError: true });

/** Valida y normaliza. Lanza Error con un mensaje legible si algo no es válido. */
export function validate(input) {
  if (!input || typeof input !== 'object') throw bad('Datos no válidos');
  const appId = String(input.appId ?? '').trim();
  const bannerId = String(input.bannerId ?? '').trim();
  const interId = String(input.interId ?? '').trim();
  if (appId && !APP_ID_RE.test(appId)) throw bad('El App ID debe tener el formato ca-app-pub-0000000000000000~0000000000');
  if (bannerId && !UNIT_ID_RE.test(bannerId)) throw bad('El ID del banner debe tener el formato ca-app-pub-0000000000000000/0000000000');
  if (appId && bannerId && appId.split('~')[0] !== bannerId.split('/')[0]) throw bad('El App ID y el ID del banner son de cuentas distintas');
  if (interId && !UNIT_ID_RE.test(interId)) throw bad('El ID del intersticial debe tener el formato ca-app-pub-0000000000000000/0000000000');
  if (appId && interId && appId.split('~')[0] !== interId.split('/')[0]) throw bad('El App ID y el ID del intersticial son de cuentas distintas');
  // Los campos del video VAST que no vienen (configuraciones guardadas antes de existir) toman el valor por defecto.
  const vastUrl = input.vastUrl === undefined ? DEFAULTS.vastUrl : String(input.vastUrl ?? '').trim();
  if (vastUrl && !vastUrlOk(vastUrl)) throw bad('El link VAST debe ser una dirección https:// completa (cópiala tal cual desde HilltopAds)');
  const vEvery = Number(input.vastEvery ?? DEFAULTS.vastEvery);
  const vSkip = Number(input.vastSkip ?? DEFAULTS.vastSkip);
  const sioAppId = String(pick(input, 'sioAppId') ?? '').trim();
  if (!SIO_APP_RE.test(sioAppId)) throw bad('El App ID de Start.io son solo números (lo ves en portal.start.io → Apps)');
  const sioEvery = Number(pick(input, 'sioInterEvery'));
  const every = Math.round(Number(input.interEvery));
  const out = {
    enabled: input.enabled === true,
    appId,
    bannerId,
    position: POSITIONS.includes(input.position) ? input.position : 'bottom',
    hideOnPlayer: input.hideOnPlayer !== false,
    test: input.test === true,
    interEnabled: input.interEnabled === true,
    interId,
    interTest: input.interTest !== false,
    interEvery: Number.isFinite(every) ? Math.min(120, Math.max(1, every)) : 5,
    vastEnabled: input.vastEnabled === undefined ? DEFAULTS.vastEnabled : input.vastEnabled === true,
    vastUrl,
    vastEvery: VAST_EVERY.includes(vEvery) ? vEvery : DEFAULTS.vastEvery,
    vastSkip: VAST_SKIP.includes(vSkip) ? vSkip : DEFAULTS.vastSkip,
    sioAppId,
    sioTest: pick(input, 'sioTest') === true,
    sioBanner: pick(input, 'sioBanner') === true,
    sioPosition: POSITIONS.includes(pick(input, 'sioPosition')) ? pick(input, 'sioPosition') : 'bottom',
    sioHideOnPlayer: pick(input, 'sioHideOnPlayer') !== false,
    sioInter: pick(input, 'sioInter') === true,
    sioInterEvery: SIO_EVERY.includes(sioEvery) ? sioEvery : DEFAULTS.sioInterEvery,
  };
  if (out.vastEnabled && !out.vastUrl) throw bad('Para mostrar el video antes del episodio falta el link VAST');
  if (out.enabled && !out.test && !out.bannerId) throw bad('Para mostrar anuncios reales falta el ID del banner');
  if (out.interEnabled && !out.interTest && !out.interId) throw bad('Para el intersticial real falta su ID');
  return out;
}

function clean(obj) {
  try { return { ...DEFAULTS, ...validate(obj), updatedAt: Number(obj?.updatedAt) || 0 }; } catch { return { ...DEFAULTS }; }
}

/** Lee la configuración (con caché). Si algo falla, el banner queda APAGADO. */
export async function getAds() {
  const now = Date.now();
  if (cache && now - cachedAt < TTL) return cache;
  try {
    const r = await get(PATH, { access: 'private' });
    cache = r && r.statusCode === 200 ? clean(JSON.parse(await new Response(r.stream).text())) : { ...DEFAULTS };
  } catch { cache = cache || { ...DEFAULTS }; }
  cachedAt = now;
  return cache;
}

/** Guarda la configuración completa (ya validada). */
export async function setAds(input) {
  const next = { ...validate(input), updatedAt: Date.now() };
  await put(PATH, JSON.stringify(next), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
  cache = next; cachedAt = Date.now();
  return next;
}

/** Config del video VAST para la página /ver, o null si está apagado. */
export function vastView(a) {
  if (!a || !a.vastEnabled || !vastUrlOk(a.vastUrl)) return null;
  return { url: a.vastUrl, every: a.vastEvery, skip: a.vastSkip };
}

/** Lo que recibe la app (nada secreto: estos IDs son públicos por naturaleza). */
export function publicView(a) {
  // AdMob quedó fuera (no aprobó la app): la app nunca muestra banner ni intersticial de AdMob,
  // aunque haya una configuración vieja guardada. El anuncio es el video VAST de /ver.
  const live = false;
  const inter = false;
  return {
    enabled: live,
    appId: null,
    banner: !live ? null : (a.test ? TEST_BANNER_ID : a.bannerId),
    test: a.test,
    position: a.position,
    hideOnPlayer: a.hideOnPlayer,
    inter: inter ? { unit: a.interTest ? TEST_INTER_ID : a.interId, test: a.interTest, every: a.interEvery } : null,
    // Start.io (APK 1.2.x en adelante). Las versiones viejas de la app ignoran este bloque.
    startio: SIO_APP_RE.test(a.sioAppId || '') && (a.sioBanner || a.sioInter) ? {
      appId: a.sioAppId,
      test: !!a.sioTest,
      banner: !!a.sioBanner,
      position: a.sioPosition,
      hideOnPlayer: a.sioHideOnPlayer !== false,
      inter: a.sioInter ? { every: a.sioInterEvery } : null,
    } : null,
    v: a.updatedAt,
  };
}
