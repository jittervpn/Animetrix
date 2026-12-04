// Plantilla HTML común (cabecera, navegación y pie).
import { esc } from './inkaflix.js';
import { ASSETS } from './assets.js';
import { LINKS } from './legal.js';

// Google AdSense (solo web: la app bloquea estos dominios). No se carga en la página del reproductor.
export const ADSENSE_CLIENT = 'ca-pub-5047047508633424';

const SITE = 'Animetrix';

export function pageStart({ title = '', description = '', bodyClass = '', preloadHome = false, watch = false, canonical = '', jsonld = null, image = '' } = {}) {
  const full = title ? `${title} · ${SITE}` : `${SITE} — Películas, series y anime online`;
  const desc = description || `Mira películas, series y anime en ${SITE}. Estrenos, catálogo completo y tu lista personal.`;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="monetag" content="48516435a2ab721976eef2f6d684e558">
<meta name="dbfe49be1d7716417ea14b162b19a1b70b6d2707" content="dbfe49be1d7716417ea14b162b19a1b70b6d2707" />
<title>${esc(full)}</title>
<meta name="description" content="${esc(desc.slice(0, 300))}">
<meta name="theme-color" content="#07080c">
<meta name="google-site-verification" content="cN-LkgWD5aBZMER1whLJIyLNWZ-a7F6I-sAXlmJY_6s">
<meta name="google-adsense-account" content="${ADSENSE_CLIENT}">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(desc.slice(0, 300))}">
<meta property="og:type" content="website">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">\n<meta property="og:url" content="${esc(canonical)}">` : ''}
${image ? `<meta property="og:image" content="${esc(image)}">` : ''}
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
<link rel="icon" href="/assets/logo.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" href="/fonts/manrope.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/unbounded.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preconnect" href="https://image.tmdb.org">
${watch ? '<link rel="preconnect" href="https://api.inkaflix.space">\n<link rel="preconnect" href="https://animetrixlat.vercel.app">' : ''}
${preloadHome ? '<link rel="preload" href="/api/data?a=home" as="fetch" crossorigin="anonymous">' : ''}
<script src="/assets/inapp-3.js"></script>
<link rel="stylesheet" href="${ASSETS.css}">
<script src="${ASSETS.js}" defer></script>
${watch ? '' : `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}" crossorigin="anonymous"></script>`}
</head>
<body class="${esc(bodyClass)}">
<div class="intro" id="intro" aria-hidden="true">
  <div class="intro-stage">
    <div class="intro-rays"></div><div class="intro-ring"></div><div class="intro-ring r2"></div>
    <div class="intro-parts"><i style="--a:-2deg;--d:139px;--s:0.78;--t:0.01s"></i><i style="--a:20deg;--d:132px;--s:0.76;--t:0.01s"></i><i style="--a:33deg;--d:124px;--s:0.56;--t:0.05s"></i><i style="--a:46deg;--d:190px;--s:0.8;--t:0.1s"></i><i style="--a:61deg;--d:148px;--s:0.94;--t:0.07s"></i><i style="--a:77deg;--d:194px;--s:0.78;--t:0.12s"></i><i style="--a:93deg;--d:137px;--s:0.7;--t:0.02s"></i><i style="--a:110deg;--d:159px;--s:0.89;--t:0.08s"></i><i style="--a:126deg;--d:193px;--s:0.95;--t:0.04s"></i><i style="--a:148deg;--d:128px;--s:0.9;--t:0.07s"></i><i style="--a:164deg;--d:188px;--s:0.8;--t:0.04s"></i><i style="--a:181deg;--d:178px;--s:0.75;--t:0.03s"></i><i style="--a:193deg;--d:151px;--s:0.56;--t:0.04s"></i><i style="--a:213deg;--d:163px;--s:1.01;--t:0.03s"></i><i style="--a:235deg;--d:135px;--s:0.86;--t:0.02s"></i><i style="--a:244deg;--d:182px;--s:0.8;--t:0.12s"></i><i style="--a:257deg;--d:191px;--s:0.9;--t:0.11s"></i><i style="--a:276deg;--d:208px;--s:0.75;--t:0.06s"></i><i style="--a:298deg;--d:128px;--s:1.09;--t:0.11s"></i><i style="--a:311deg;--d:205px;--s:0.55;--t:0.09s"></i><i style="--a:325deg;--d:193px;--s:1.2;--t:0.1s"></i><i style="--a:341deg;--d:169px;--s:1.12;--t:0.04s"></i></div>
    <svg class="intro-logo" viewBox="0 0 64 64"><defs><linearGradient id="ig" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c8ff2e"/><stop offset="1" stop-color="#7b5cff"/></linearGradient></defs><path class="intro-a" d="M14 50 30 12h4l16 38h-8.5l-3.4-8.6H25.9L22.5 50z"/><path class="intro-notch" d="M28.4 34.6h7.2L32 25z"/></svg>
    <div class="intro-word"><span style="--i:0">A</span><span style="--i:1">N</span><span style="--i:2">I</span><span style="--i:3">M</span><span style="--i:4">E</span><span style="--i:5">T</span><span style="--i:6">R</span><span style="--i:7">I</span><span style="--i:8">X</span><b class="intro-shine"></b></div>
    <p class="intro-tag">Películas · Series · Anime</p>
  </div>
</div>
<a class="skip" href="#app">Saltar al contenido</a>
<header class="topbar" id="topbar">
  <button class="menu-btn" id="menuBtn" type="button" aria-label="Abrir menú" aria-controls="drawer" aria-expanded="false">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10"/></svg>
  </button>
  <a class="brand" href="/" aria-label="${SITE} inicio">
    <img src="/assets/logo.svg" alt="" width="30" height="30">
    <span>${SITE}</span>
  </a>
  <nav class="nav" aria-label="Secciones">
    <a href="/#/" data-nav="home">Inicio</a>
    <a href="/#/peliculas" data-nav="movie">Películas</a>
    <a href="/#/series" data-nav="serie">Series</a>
    <a href="/#/anime" data-nav="anime">Anime</a>
    <a href="/#/mi-lista" data-nav="list">Mi lista</a>
  </nav>
  <form class="search" role="search" action="/" id="searchForm">
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input id="q" name="q" type="search" placeholder="Buscar títulos…" maxlength="60" autocomplete="off" aria-label="Buscar">
  </form>
  <div class="top-actions">
    <button class="avatar no-name" id="avatarBtn" type="button" aria-label="Tu perfil y menú"><span id="avatarTx"></span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.4-3.6 4.3-5.4 7.5-5.4s6.1 1.8 7.5 5.4"/></svg></button>
    <a class="bell" href="/app-accion?a=notificaciones" aria-label="Notificaciones"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 16v-5a6 6 0 1 0-12 0v5l-2 2h16zM10 21h4"/></svg></a>
  </div>
</header>
`;
}

export function pageEnd() {
  return `<nav class="tabbar" aria-label="Navegación móvil">
  <a href="/#/" data-nav="home"><svg viewBox="0 0 24 24"><path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/></svg>Inicio</a>
  <a href="/#/peliculas" data-nav="movie"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M8 5v4M16 5v4"/></svg>Películas</a>
  <a href="/#/series" data-nav="serie"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="m9 3 3 3 3-3"/></svg>Series</a>
  <a href="/#/anime" data-nav="anime"><svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.6L20 9.5l-4 4.1.9 5.9L12 16.8 7.1 19.5l.9-5.9-4-4.1 5.4-.9z"/></svg>Anime</a>
  <a href="/#/mi-lista" data-nav="list"><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg>Mi lista</a>
</nav>
<div class="drawer" id="drawer" hidden>
  <div class="drawer-bg" data-dclose></div>
  <aside class="drawer-panel" role="dialog" aria-modal="true" aria-label="Menú" tabindex="-1">
    <div class="drawer-head">
      <span class="brand"><img src="/assets/logo.svg" alt="" width="30" height="30"><span>${SITE}</span></span>
      <button class="drawer-x" type="button" data-dclose aria-label="Cerrar menú"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>
    <nav class="drawer-nav" aria-label="Menú principal">
      <p class="drawer-sec">Para ti</p>
      <a href="/#/seguir"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg> Seguir viendo <small>donde lo dejaste</small></a>
      <a href="/#/azar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"/></svg> ¿Qué veo hoy? <small>al azar</small></a>
      <p class="drawer-sec">Comunidad</p>
      <a href="/#/pedir" class="drawer-req"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3"/></svg> Pedir una película o anime</a>
      <a href="https://t.me/animetrixlat" target="_blank" rel="noopener" class="drawer-tg"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.5 4.3 2.9 11.4c-1 .4-1 1.8.1 2.1l4.6 1.5 1.8 5.5c.3.8 1.3 1 1.9.4l2.6-2.5 4.8 3.5c.7.5 1.7.1 1.9-.7l3.2-15c.2-1-.8-1.8-1.7-1.4Z"/><path d="m7.6 15 10-7.2-7.8 8.6"/></svg> Canal de Telegram <small>@animetrixlat</small></a>
      <a href="/app-accion?a=compartir" data-act="share-app"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a3 3 0 1 0-2.8-4M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg> Compartir Animetrix</a>
      <a href="/app" class="web-only"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2h10v20H7zM11 18h2"/></svg> Descargar la app</a>
      <div class="app-only">
        <p class="drawer-sec">Aplicación</p>
        <a href="/app-accion?a=notificaciones"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 16v-5a6 6 0 1 0-12 0v5l-2 2h16zM10 21h4"/></svg> Notificaciones</a>
        <a href="/app-accion?a=actualizar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/></svg> Buscar actualización</a>
        <a href="/app-accion?a=limpiar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg> Liberar espacio <small>borra la caché</small></a>
        <a href="/contacto"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg> Reportar un problema</a>
      </div>
      <p class="drawer-sec">Información</p>
      <div class="drawer-legal">${LINKS.map(([s, t]) => `<a href="/${s}">${t}</a>`).join('')}</div>
    </nav>
    <p class="drawer-foot"><span id="appVer"></span>Datos de TMDB · © ${new Date().getFullYear()} ${SITE}</p>
  </aside>
</div>
<footer class="foot">
  <p><strong>${SITE}</strong> · Reproductor provisto por InkaCat. Este sitio no aloja archivos de video.</p>
  <p class="foot-links"><a href="/#/pedir">📥 Pedir una película o anime</a> · <a href="https://t.me/animetrixlat" target="_blank" rel="noopener">Canal de Telegram</a> · <a href="/app">📲 App para Android</a></p>
  <p class="foot-links foot-legal">${LINKS.map(([s, t]) => `<a href="/${s}">${t}</a>`).join(' · ')}</p>
  <p class="foot-tmdb">Datos e imágenes de TMDB. Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.</p>
  <p>© ${new Date().getFullYear()} ${SITE}</p>
</footer>
</body>
</html>
`;
}
