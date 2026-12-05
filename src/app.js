/* Animetrix — frontend. Todo el texto se inserta con textContent (sin innerHTML con datos). */
(() => {
  'use strict';

  const TYPES = { movie: 'Películas', serie: 'Series', anime: 'Anime' };
  const SINGULAR = { movie: 'Película', serie: 'Serie', anime: 'Anime' };
  const SLUG = { peliculas: 'movie', series: 'serie', anime: 'anime' };
  const SLUG_OF = { movie: 'peliculas', serie: 'series', anime: 'anime' };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------- DOM seguro ---------- */
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
    return el;
  }
  const svg = (d) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p);
    return s;
  };
  const ICON = {
    play: 'M7 4.5v15l13-7.5z', plus: 'M12 5v14M5 12h14', check: 'm5 12 5 5 9-10',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', close: 'M6 6l12 12M18 6 6 18', left: 'M15 5l-7 7 7 7', right: 'm9 5 7 7-7 7',
    info: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18zM12 11v5M12 7.5v.01', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 1 0 0-14zm9 16-3.5-3.5',
  };
  /** Ícono de "reproducir" dentro de un círculo (botón Ver ahora de la app). */
  const playCircle = () => {
    const s = svg('M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18z'); s.classList.add('ic-pc');
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'path'); t.setAttribute('d', 'M10 8.3v7.4l6-3.7z'); t.setAttribute('class', 'tri');
    s.append(t); return s;
  };
  const safeImg = (u) => (typeof u === 'string' && /^https:\/\/image\.tmdb\.org\//.test(u) ? u : null);
  const sized = (u, w) => u && u.replace(/\/t\/p\/(w\d+|original)\//, '/t/p/' + w + '/');
  const big = (u) => sized(u, window.innerWidth > 900 ? 'w1280' : 'w780');

  /* ---------- almacenamiento local (por navegador) ---------- */
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem('ax_' + k)); return v ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('ax_' + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
  };
  const slim = (it) => ({ type: it.type, tmdb: it.tmdb, title: String(it.title || '').slice(0, 140), year: it.year || null, poster: safeImg(it.poster),
    backdrop: safeImg(it.backdrop), episodes: Number.isInteger(it.episodes) && it.episodes > 0 ? it.episodes : null });
  const keyOf = (it) => it.type + ':' + it.tmdb;
  const favs = {
    all: () => store.get('list', []).filter((x) => x && TYPES[x.type] && Number.isInteger(x.tmdb)),
    has: (it) => favs.all().some((x) => keyOf(x) === keyOf(it)),
    toggle(it) {
      const l = favs.all(); const i = l.findIndex((x) => keyOf(x) === keyOf(it));
      if (i >= 0) l.splice(i, 1); else l.unshift(slim(it));
      store.set('list', l.slice(0, 300)); return i < 0;
    },
  };
  const seen = {
    all: () => store.get('history', []).filter((x) => x && TYPES[x.type] && Number.isInteger(x.tmdb)),
    get: (it) => seen.all().find((x) => keyOf(x) === keyOf(it)),
    push(it, se, ep) {
      const l = seen.all().filter((x) => keyOf(x) !== keyOf(it));
      l.unshift({ ...slim(it), se: se ?? null, ep: ep ?? null, at: Date.now() });
      store.set('history', l.slice(0, 40));
    },
    remove(it) { store.set('history', seen.all().filter((x) => keyOf(x) !== keyOf(it))); },
  };

  /* ---------- API (vía /api.php, nunca directo a InkaCat) ---------- */
  const memo = new Map();
  async function api(action, params) {
    const qs = new URLSearchParams({ a: action, ...params }).toString();
    if (memo.has(qs)) return memo.get(qs);
    const p = fetch('/api/data?' + qs, { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
        return j;
      });
    memo.set(qs, p);
    p.catch(() => memo.delete(qs));
    return p;
  }

  const watchUrl = (it, se, ep) => {
    const q = new URLSearchParams({ t: it.type, id: it.tmdb });
    if (it.type !== 'movie') { q.set('se', se ?? 1); q.set('ep', ep ?? 1); }
    return '/ver?' + q;
  };

  /* ---------- utilidades de datos ---------- */
  const fmtRate = (r) => Number(r).toFixed(1);
  const rateClass = (r) => (r >= 7.5 ? 'hi' : r >= 6 ? 'mid' : 'lo');
  const fold = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const fmtRuntime = (m) => (m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60 ? (m % 60) + ' min' : '') : m + ' min').trim();


  /* ---------- componentes ---------- */
  // `it.atx` marca un ítem de la API de AnimetrixLat (en paralelo a InkaCat): se mezcla directamente
  // en las filas y grillas de Películas/Series/Anime, con su propia ficha (#/atx-titulo/...) y reproductor (/ver?atx=...).
  function poster(it, cls = 'poster') {
    const src = it.atx ? (typeof it.poster === 'string' && /^https:\/\//.test(it.poster) ? it.poster : null) : safeImg(it.poster);
    if (src) {
      return h('img', { class: cls, src: sized(src, 'w342'), srcset: sized(src, 'w185') + ' 185w, ' + sized(src, 'w342') + ' 342w',
        sizes: cls === 'poster' ? '(max-width: 640px) 40vw, 210px' : '170px', alt: '', loading: 'lazy', decoding: 'async', width: 342, height: 513 });
    }
    const initials = String(it.title || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    const hue = it.atx ? [...String(it.key || it.title || '')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0) : (it.tmdb * 47) % 360;
    return h('div', { class: cls + ' poster-ph', 'data-hue': String(hue) }, h('span', {}, initials));
  }
  function card(it, extra) {
    const href = it.atx ? '#/atx-titulo/' + it.type + '/' + encodeURIComponent(it.key) : '#/titulo/' + it.type + '/' + it.tmdb;
    const meta = it.atx ? [it.lang, it.count > 1 ? it.count + ' episodios' : null] : [SINGULAR[it.type], it.year];
    const a = h('a', { class: 'card', href, 'aria-label': it.title },
      h('div', { class: 'card-img' }, poster(it), h('span', { class: 'card-play' }, svg(ICON.play)),
        extra ? h('span', { class: 'card-badge' }, extra) : null,
        it.rating ? h('span', { class: 'card-rate ' + rateClass(it.rating), 'aria-label': 'Rating ' + it.rating }, '★ ' + fmtRate(it.rating)) : null),
      h('div', { class: 'card-meta' },
        h('strong', {}, it.title),
        h('span', {}, meta.filter(Boolean).join(' · '))));
    const ph = a.querySelector('.poster-ph');
    if (ph) ph.style.setProperty('--h', ph.dataset.hue);
    return a;
  }
  function row(title, items, more, extra) {
    if (!items.length) return null;
    const track = h('div', { class: 'row-track' }, items.map((it) => card(it, extra && extra(it))));
    const scroll = (d) => track.scrollBy({ left: d * track.clientWidth * 0.85, behavior: 'smooth' });
    return h('section', { class: 'row' },
      h('header', { class: 'row-head' }, h('h2', {}, title),
        more ? h('a', { class: 'row-more', href: more }, 'Ver todo ', svg(ICON.right)) : null),
      h('div', { class: 'row-body' },
        h('button', { class: 'row-arrow l', type: 'button', 'aria-label': 'Anterior', onclick: () => scroll(-1) }, svg(ICON.left)),
        track,
        h('button', { class: 'row-arrow r', type: 'button', 'aria-label': 'Siguiente', onclick: () => scroll(1) }, svg(ICON.right))));
  }
  const skeletonRow = () => h('section', { class: 'row' }, h('header', { class: 'row-head' }, h('h2', { class: 'sk sk-t' }, ' ')),
    h('div', { class: 'row-track' }, Array.from({ length: 7 }, () => h('div', { class: 'card sk-card' }, h('div', { class: 'card-img sk' })))));
  const errorBox = (msg, retry) => h('div', { class: 'empty' }, h('h2', {}, 'Algo salió mal'), h('p', {}, msg),
    retry ? h('button', { class: 'btn primary', type: 'button', onclick: retry }, 'Reintentar') : null);

  /* ---------- vistas ---------- */
  const app = () => $('#app');
  let view = null;

  async function viewHome() {
    const root = app();
    if (IN_APP) {
      if (!$('.apphero', root)) {
        root.replaceChildren(h('section', { class: 'apphero sk' }, h('div', { class: 'apphero-in' }, searchPill(''), h('div', { class: 'greet', id: 'greet' }))), skeletonRow());
        paintGreeting();
      }
    } else if (!$('.sk-hero', root)) root.replaceChildren(h('div', { class: 'hero sk-hero' }), skeletonRow(), skeletonRow());
    else root.append(skeletonRow(), skeletonRow());
    const [homeRes, atxRes] = await Promise.allSettled([api('home', {}), api('atx-catalog', {})]);
    if (view !== 'home') return;
    if (homeRes.status !== 'fulfilled') { root.replaceChildren(errorBox('No pudimos cargar el catálogo. Revisa tu conexión.', () => route())); return; }
    const d = homeRes.value;
    // Catálogo de tu API de AnimetrixLat: se mezcla directamente en Películas/Series/Anime (por tipo),
    // en vez de aparecer como filas sueltas.
    const atxLists = atxRes.status === 'fulfilled' ? (atxRes.value.lists || {}) : {};
    const lists = {};
    for (const t of Object.keys(TYPES)) lists[t] = [...(d.lists?.[t] || []), ...(atxLists[t] || [])];
    const all = [...(lists.movie || []), ...(lists.anime || []), ...(lists.serie || [])];
    if (!all.length) { root.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Catálogo vacío'), h('p', {}, 'Todavía no hay títulos disponibles.'))); return; }
    const feat = d.featured || all[0];
    if (IN_APP) {
      // Inicio de la app: buscador, saludo, destacado en tarjeta grande y "Seguir viendo" con avance.
      root.replaceChildren(...[
        heroCard(feat),
        continueRow(seen.all(), all),
        row('Películas', lists.movie || [], '#/peliculas'),
        row('Series', lists.serie || [], '#/series'),
        row('Anime', lists.anime || [], '#/anime'),
        row('Mejor valorados', [...all].filter((x) => x.rating >= 7).sort((a, b) => b.rating - a.rating).slice(0, 20)),
        row('Mi lista', favs.all(), '#/mi-lista'),
      ].filter(Boolean));
      paintGreeting();
      const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1200));
      idle(() => Object.keys(TYPES).forEach((t) => api('all', { type: t }).catch(() => {})));
      return;
    }
    root.replaceChildren(...[
      hero(feat), h('div', { class: 'greet', id: 'greet' }),
      row('Seguir viendo', seen.all(), null, (it) => (it.type !== 'movie' && it.ep ? 'T' + it.se + ' · E' + it.ep : null)),
      row('Películas', lists.movie || [], '#/peliculas'),
      row('Series', lists.serie || [], '#/series'),
      row('Anime', lists.anime || [], '#/anime'),
      row('Mejor valorados', [...all].filter((x) => x.rating >= 7).sort((a, b) => b.rating - a.rating).slice(0, 20)),
      row('Mi lista', favs.all(), '#/mi-lista'),
    ].filter(Boolean));
    paintGreeting();
    // Precarga en segundo plano el catálogo completo para que Películas/Anime abran al instante.
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1200));
    idle(() => Object.keys(TYPES).forEach((t) => api('all', { type: t }).catch(() => {})));
  }

  function metaChips(d) {
    return [
      d.rating ? h('span', { class: 'rate-pill ' + rateClass(d.rating) }, '★ ' + fmtRate(d.rating), d.votes ? h('small', {}, ' (' + d.votes.toLocaleString('es') + ')') : null) : null,
      d.runtime ? h('span', {}, fmtRuntime(d.runtime)) : null,
      ...(d.genres || []).slice(0, 3).map((g) => h('span', {}, g)),
    ].filter(Boolean);
  }

  function hero(it) {
    const src = safeImg(it.backdrop) || safeImg(it.poster);
    const bg = h('div', { class: 'hero-bg' }, src ? h('img', { src: big(src), alt: '', fetchpriority: 'high', decoding: 'async' }) : null);
    const resume = seen.get(it);
    return h('section', { class: 'hero' }, bg, h('div', { class: 'hero-shade' }),
      h('div', { class: 'hero-content' },
        h('p', { class: 'eyebrow' }, 'Destacado · ' + SINGULAR[it.type] + (it.year ? ' · ' + it.year : '')),
        h('h1', {}, it.title),
        h('div', { class: 'hero-meta meta' }, ...metaChips(it)),
        h('p', { class: 'hero-overview' }, it.overview || ''),
        h('div', { class: 'actions' },
          h('a', { class: 'btn primary lg', href: watchUrl(it, resume?.se, resume?.ep) }, svg(ICON.play), resume ? 'Continuar' : 'Ver ahora'),
          h('a', { class: 'btn glass lg', href: '#/titulo/' + it.type + '/' + it.tmdb }, 'Más info'))));
  }

  /* ---------- inicio de la app ---------- */
  /**
   * Primera pantalla de la app: la imagen del destacado ocupa toda la pantalla, desde arriba
   * (detrás de la barra ANIMETRIX, que es transparente) hasta los botones. Encima van el buscador,
   * el saludo, el título y los botones Ver ahora / Más info, siempre a la vista sobre la barra de abajo.
   */
  function heroCard(it) {
    const src = safeImg(it.backdrop) || safeImg(it.poster);
    const resume = seen.get(it);
    const extra = it.type === 'movie' ? (it.runtime ? fmtRuntime(it.runtime) : null) : (it.episodes ? it.episodes + ' eps' : null);
    const chip = [it.year, (it.genres || [])[0], extra].filter(Boolean).join(' • ');
    const info = '#/titulo/' + it.type + '/' + it.tmdb;
    return h('section', { class: 'apphero' },
      h('div', { class: 'apphero-bg' }, src ? h('img', { src: big(src), alt: '', fetchpriority: 'high', decoding: 'async' }) : null),
      h('div', { class: 'apphero-in' },
        searchPill(''), h('div', { class: 'greet', id: 'greet' }),
        h('a', { class: 'apphero-cap', href: info, 'aria-label': 'Más info de ' + it.title },
          h('h1', {}, it.title), chip ? h('span', { class: 'hcard-chip' }, chip) : null),
        h('div', { class: 'hcard-actions' },
          h('a', { class: 'btn primary', href: watchUrl(it, resume?.se, resume?.ep) }, playCircle(), resume ? 'Continuar' : 'Ver ahora'),
          h('a', { class: 'btn outline', href: info }, svg(ICON.info), 'Más info'))));
  }

  /** "Seguir viendo": tarjetas horizontales que abren directo el reproductor, con barra de avance por episodios. */
  function continueRow(items, catalog) {
    if (!items.length) return null;
    const byKey = new Map(catalog.map((x) => [keyOf(x), x]));
    const cards = items.slice(0, 12).map((it) => {
      const full = byKey.get(keyOf(it)) || {};
      const img = safeImg(it.backdrop) || safeImg(full.backdrop) || safeImg(it.poster) || safeImg(full.poster);
      const total = it.episodes || full.episodes || null;
      let sub; let pct = null;
      if (it.type !== 'movie' && it.ep) {
        sub = 'T' + (it.se || 1) + ':E' + it.ep;
        if (total && (it.se || 1) === 1 && it.ep <= total) {
          pct = Math.max(4, Math.round((it.ep / total) * 100));
          const left = total - it.ep;
          sub += left > 0 ? ' • ' + (left === 1 ? 'falta 1' : 'faltan ' + left) : ' • último';
        }
      } else sub = [SINGULAR[it.type], it.year].filter(Boolean).join(' • ');
      return h('a', { class: 'ccard', href: watchUrl(it, it.se, it.ep), 'aria-label': 'Seguir viendo ' + it.title },
        h('div', { class: 'ccard-img' + (img && !(it.backdrop || full.backdrop) ? ' is-poster' : '') },
          img ? h('img', { src: sized(img, img === safeImg(it.poster) || img === safeImg(full.poster) ? 'w342' : 'w300'), alt: '', loading: 'lazy', decoding: 'async' }) : poster(it),
          h('span', { class: 'card-play' }, svg(ICON.play))),
        h('div', { class: 'ccard-body' },
          h('strong', {}, it.title),
          pct != null ? h('div', { class: 'ccard-bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: 'width:' + pct + '%' })) : null,
          h('span', {}, sub)));
    });
    return h('section', { class: 'row crow' },
      h('header', { class: 'row-head' }, h('h2', {}, 'Seguir viendo'),
        h('a', { class: 'row-more', href: '#/mi-lista' }, 'Ver todo ', svg(ICON.right))),
      h('div', { class: 'row-track' }, cards));
  }

  /** Buscador grande del inicio de la app (la barra superior de la app no lleva buscador). */
  function searchPill(value) {
    const input = h('input', { type: 'search', name: 'q', placeholder: 'Buscar anime, películas, series…', maxlength: 60, autocomplete: 'off', 'aria-label': 'Buscar', value: value || '' });
    return h('form', { class: 'home-search', role: 'search', onsubmit: (e) => {
      e.preventDefault();
      const q = input.value.trim().replace(/[<>]/g, '').slice(0, 60);
      if (q.length >= 2) location.hash = '#/buscar/' + encodeURIComponent(q);
    } }, svg(ICON.search), input);
  }

  const filters = { movie: {}, serie: {}, anime: {} };
  async function viewGrid(type) {
    const root = app();
    const f = filters[type];
    const tabs = h('div', { class: 'chips', role: 'tablist' }, Object.entries(TYPES).map(([t, n]) =>
      h('a', { class: 'chip', href: '#/' + SLUG_OF[t], role: 'tab', 'aria-selected': String(t === type) }, n)));
    const count = h('p', { class: 'page-count' }, ' ');
    const grid = h('div', { class: 'grid' }, Array.from({ length: 12 }, () => h('div', { class: 'card sk-card' }, h('div', { class: 'card-img sk' }))));
    const bar = h('form', { class: 'filters', role: 'search', onsubmit: (e) => e.preventDefault() });
    const more = h('button', { class: 'btn ghost more', type: 'button', hidden: true }, 'Cargar más');
    root.replaceChildren(h('section', { class: 'page' }, h('h1', { class: 'page-title' }, TYPES[type]), count, tabs, bar, grid, more));

    let data;
    const [mainRes, atxRes] = await Promise.allSettled([api('all', { type }), api('atx-catalog', {})]);
    if (view !== 'grid:' + type) return;
    if (mainRes.status !== 'fulfilled') { grid.replaceChildren(errorBox(mainRes.reason?.message || 'Error', () => viewGrid(type))); return; }
    // Suma el catálogo de tu API de AnimetrixLat (ya agrupado por serie) a la grilla de este tipo.
    const atxItems = atxRes.status === 'fulfilled' ? (atxRes.value.lists?.[type] || []) : [];
    data = { ...mainRes.value, items: [...(mainRes.value.items || []), ...atxItems] };
    const items = data.items || [];
    if (!items.length) { count.textContent = ''; bar.remove(); grid.replaceWith(h('div', { class: 'empty' }, h('p', {}, 'Aún no hay ' + TYPES[type].toLowerCase() + ' en el catálogo.'))); return; }

    const years = [...new Set(items.map((x) => x.year).filter(Boolean))].sort((a, b) => b - a);
    const genres = [...new Set(items.flatMap((x) => x.genres || []))].sort((a, b) => a.localeCompare(b, 'es'));
    const sel = (name, label, opts, val) => h('label', { class: 'fld' }, h('span', {}, label),
      h('select', { name }, opts.map(([v, t]) => h('option', { value: v, selected: String(val ?? '') === String(v) }, t))));
    bar.append(...[
      h('label', { class: 'fld grow' }, h('span', {}, 'Buscar'), h('input', { name: 'q', type: 'search', placeholder: 'Título…', maxlength: 60, value: f.q || '' })),
      sel('y', 'Año', [['', 'Todos'], ...years.map((y) => [y, y])], f.y),
      genres.length ? sel('g', 'Género', [['', 'Todos'], ...genres.map((g) => [g, g])], f.g) : null,
      data.tmdb ? sel('r', 'Rating', [['', 'Cualquiera'], ['8', '8+ ★'], ['7', '7+ ★'], ['6', '6+ ★'], ['5', '5+ ★']], f.r) : null,
      sel('o', 'Ordenar', [['new', 'Más recientes'], ...(data.tmdb ? [['top', 'Mejor valoradas']] : []), ['az', 'A – Z'], ['old', 'Más antiguas']], f.o || 'new'),
      h('button', { class: 'btn ghost reset', type: 'reset' }, 'Limpiar'),
    ].filter(Boolean));

    const toggle = h('button', { class: 'btn ghost filters-toggle', type: 'button', 'aria-expanded': 'false' });
    toggle.addEventListener('click', () => { const open = !bar.classList.contains('open'); bar.classList.toggle('open', open); toggle.setAttribute('aria-expanded', String(open)); });
    bar.querySelector('.fld.grow').after(toggle);
    const paintToggle = () => {
      const n = ['y', 'g', 'r'].filter((k) => f[k]).length + (f.o && f.o !== 'new' ? 1 : 0);
      toggle.replaceChildren(svg('M4 6h16M7 12h10M10 18h4'), n ? 'Filtros (' + n + ')' : 'Filtros');
    };
    let shown = 0; let list = [];
    const PAGE = 30;
    const paint = (reset) => {
      if (reset) { grid.replaceChildren(); shown = 0; }
      const next = list.slice(shown, shown + PAGE);
      grid.append(...next.map((it) => card(it)));
      shown += next.length;
      more.hidden = shown >= list.length;
    };
    const apply = () => {
      const fd = new FormData(bar);
      Object.assign(f, { q: String(fd.get('q') || '').trim(), y: fd.get('y') || '', g: fd.get('g') || '', r: fd.get('r') || '', o: fd.get('o') || 'new' });
      paintToggle();
      const q = fold(f.q);
      list = items.filter((it) => (!q || fold(it.title).includes(q))
        && (!f.y || String(it.year) === String(f.y))
        && (!f.g || (it.genres || []).includes(f.g))
        && (!f.r || (it.rating || 0) >= Number(f.r)));
      const by = {
        new: (a, b) => (b.year || 0) - (a.year || 0),
        old: (a, b) => (a.year || 9999) - (b.year || 9999),
        az: (a, b) => a.title.localeCompare(b.title, 'es'),
        top: (a, b) => (b.rating || 0) - (a.rating || 0),
      }[f.o] || (() => 0);
      list = [...list].sort(by);
      count.replaceChildren(h('strong', {}, String(list.length)), list.length === items.length
        ? ' ' + (list.length === 1 ? 'título' : 'títulos') + ' disponibles'
        : ' de ' + items.length + ' títulos');
      if (!list.length) { grid.replaceChildren(h('div', { class: 'empty inline' }, h('p', {}, 'Nada coincide con esos filtros.'))); more.hidden = true; return; }
      paint(true);
    };
    let t;
    bar.addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(apply, e.target.name === 'q' ? 250 : 0); });
    bar.addEventListener('change', apply);
    bar.addEventListener('reset', () => setTimeout(() => { for (const k of Object.keys(f)) delete f[k]; apply(); }, 0));
    more.addEventListener('click', () => paint(false));
    apply();
  }

  async function viewSearch(q) {
    const root = app();
    const title = () => h('h1', { class: 'page-title' }, 'Resultados para “', q, '”');
    root.replaceChildren(h('section', { class: 'page' }, title(), h('div', { class: 'grid' },
      Array.from({ length: 8 }, () => h('div', { class: 'card sk-card' }, h('div', { class: 'card-img sk' }))))));
    const [res, atxRes] = await Promise.allSettled([
      Promise.allSettled(Object.keys(TYPES).map((t) => api('all', { type: t }))),
      api('atx-catalog', {}),
    ]);
    if (view !== 'search:' + q) return;
    const fq = fold(q);
    const atxItems = atxRes.status === 'fulfilled' ? Object.values(atxRes.value.lists || {}).flat() : [];
    const items = [...(res.status === 'fulfilled' ? res.value.flatMap((r) => (r.status === 'fulfilled' ? r.value.items || [] : [])) : []), ...atxItems]
      .filter((it) => fold(it.title).includes(fq) || (it.genres || []).some((g) => fold(g) === fq) || String(it.year) === q.trim());
    const sec = h('section', { class: 'page' }, IN_APP ? searchPill(q) : null, title(),
      h('p', { class: 'page-count' }, h('strong', {}, String(items.length)), items.length === 1 ? ' resultado' : ' resultados'));
    sec.append(items.length ? h('div', { class: 'grid' }, items.map((it) => card(it)))
      : h('div', { class: 'empty' }, h('p', {}, 'No encontramos nada con ese nombre. Prueba con otra palabra, un año o un género.'), requestCard(q)));
    root.replaceChildren(sec);
  }

  /**
   * Mi lista y Vistos recientemente. Cada sección tiene su botón "Borrar" arriba, al lado del título
   * (antes estaba al final de la página), y cada tarjeta una ✕ para quitar solo ese título.
   * Todo se puede deshacer desde el aviso de abajo durante unos segundos.
   */
  function viewList() {
    const l = favs.all();
    const hist = seen.all();
    const head = (tag, cls, title, label, onclick) => h('div', { class: 'list-head' }, h(tag, { class: cls }, title),
      onclick ? h('button', { class: 'btn ghost list-clear', type: 'button', onclick }, svg(ICON.trash), label) : null);
    const tile = (it, extra, onRemove) => h('div', { class: 'ltile' }, card(it, extra),
      h('button', { class: 'ltile-x', type: 'button', 'aria-label': 'Quitar ' + it.title, onclick: onRemove }, svg(ICON.close)));
    const setAll = (k, v) => { store.set(k, v); viewList(); };
    const clearFavs = () => { const prev = favs.all(); setAll('list', []); undoToast('Mi lista vacía', () => setAll('list', prev)); };
    const clearHist = () => { const prev = seen.all(); setAll('history', []); undoToast('Historial borrado', () => setAll('history', prev)); };
    const dropFav = (it) => { const prev = favs.all(); favs.toggle(it); viewList(); undoToast('Quitado de Mi lista', () => setAll('list', prev)); };
    const dropSeen = (it) => { const prev = seen.all(); seen.remove(it); viewList(); undoToast('Quitado del historial', () => setAll('history', prev)); };
    app().replaceChildren(h('section', { class: 'page' },
      head('h1', 'page-title', 'Mi lista', 'Borrar todo', l.length ? clearFavs : null),
      l.length ? h('div', { class: 'grid' }, l.map((it) => tile(it, null, () => dropFav(it))))
        : h('div', { class: 'empty' }, h('p', {}, 'Guarda títulos con el botón “Mi lista” y aparecerán aquí.')),
      hist.length ? head('h2', 'sub-title', 'Vistos recientemente', 'Borrar', clearHist) : null,
      hist.length ? h('div', { class: 'grid' }, hist.map((it) => tile(it, it.type !== 'movie' && it.ep ? 'T' + it.se + ' · E' + it.ep : null, () => dropSeen(it)))) : null));
  }

  /** Aviso con botón "Deshacer" (5 s). */
  function undoToast(msg, undo) {
    $('.toast')?.remove();
    let done = false;
    const el = h('div', { class: 'toast toast-undo', role: 'status' }, h('span', {}, msg),
      h('button', { type: 'button', onclick: () => { if (done) return; done = true; el.remove(); undo(); } }, 'Deshacer'));
    document.body.append(el);
    setTimeout(() => el.classList.add('out'), 5000);
    setTimeout(() => el.remove(), 5400);
  }

  /* ---------- menú lateral ---------- */
  function initDrawer() {
    const d = $('#drawer'); const btn = $('#menuBtn'); if (!d || !btn) return;
    const panel = $('.drawer-panel', d);
    const close = () => {
      if (d.hidden) return;
      d.classList.remove('open'); btn.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('no-scroll');
      setTimeout(() => { d.hidden = true; }, 220);
    };
    const open = () => {
      d.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.body.classList.add('no-scroll');
      requestAnimationFrame(() => { d.classList.add('open'); panel.focus(); });
    };
    btn.addEventListener('click', () => (d.hidden ? open() : close()));
    const ver = /AnimetrixApp\/([\d.]+)/.exec(navigator.userAgent);
    if (ver) $('#appVer').textContent = 'App v' + ver[1];
    // En la web, "Compartir" usa el menú del navegador (en la app lo resuelve Android).
    $('[data-act="share-app"]', d)?.addEventListener('click', async (e) => {
      if (IN_APP) return;
      e.preventDefault();
      const data = { title: 'Animetrix', text: 'Películas, series y anime en Animetrix 🍿', url: 'https://www.animetrix.lat/' };
      try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(data.url); toast('Enlace copiado ✅'); } } catch { /* cancelado */ }
    });
    d.addEventListener('click', (e) => { if (e.target.closest('[data-dclose], a')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    window.addEventListener('hashchange', close);
  }

  /* ---------- formulario de /contacto ---------- */
  function initContact() {
    const box = $('#contactForm'); if (!box) return;
    const sel = h('select', { name: 'reason', required: true, 'aria-label': 'Motivo' },
      h('option', { value: '' }, 'Elige un motivo…'),
      [['consulta', 'Consulta'], ['problema', 'Problema técnico'], ['privacidad', 'Privacidad o datos'], ['derechos', 'Derechos de autor'], ['otro', 'Otro']].map(([v, t]) => h('option', { value: v }, t)));
    if (location.hash === '#derechos') sel.value = 'derechos';
    const name = h('input', { name: 'name', maxlength: 40, placeholder: 'Nombre o empresa (opcional)', autocomplete: 'name' });
    const email = h('input', { name: 'email', type: 'email', maxlength: 100, placeholder: 'Tu correo', autocomplete: 'email' });
    const tg = h('input', { name: 'tg', maxlength: 40, placeholder: '@usuario de Telegram', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    tg.value = store.get('tg_user', '') || '';
    const msg = h('textarea', { name: 'message', maxlength: 1500, rows: 6, required: true, placeholder: 'Escribe tu mensaje (si es un aviso de derechos de autor, incluye el enlace exacto)' });
    const trap = h('input', { name: 'website', tabindex: '-1', autocomplete: 'off', class: 'hp', 'aria-hidden': 'true' });
    const err = h('p', { class: 'req-msg', role: 'alert' });
    const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Enviar mensaje');
    const f = h('form', { class: 'contact-form', novalidate: true },
      h('label', {}, 'Motivo', sel), h('label', {}, 'Nombre', name),
      h('div', { class: 'contact-row' }, h('label', {}, 'Correo', email), h('label', {}, 'Telegram', tg)),
      h('p', { class: 'muted small' }, 'Deja al menos uno de los dos para poder responderte.'),
      h('label', {}, 'Mensaje', msg), trap, err, btn);
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); err.textContent = '';
      btn.disabled = true; btn.textContent = 'Enviando…';
      try {
        const r = await fetch('/api/pedido', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'contacto', reason: sel.value, name: name.value, email: email.value, tg: tg.value, message: msg.value, website: trap.value }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || 'No se pudo enviar');
        if (tg.value.trim()) store.set('tg_user', tg.value.trim());
        box.replaceChildren(h('div', { class: 'contact-ok' }, h('h2', {}, '¡Mensaje enviado! ✅'), h('p', {}, 'Gracias por escribirnos. Te responderemos por el medio que nos dejaste.')));
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = 'Enviar mensaje'; }
    });
    box.replaceChildren(f);
  }

  /* ---------- ficha (modal) ---------- */
  let lastFocus = null;
  async function openTitle(type, tmdb) {
    const modal = $('#modal'); if (!modal) return;
    const cardEl = $('.modal-card', modal);
    lastFocus = document.activeElement;
    cardEl.replaceChildren(h('div', { class: 'modal-loading' }, h('span', { class: 'spinner' })));
    modal.hidden = false; document.body.classList.add('no-scroll'); cardEl.focus();
    let d;
    try { d = await api('title', { type, tmdb }); } catch (e) {
      cardEl.replaceChildren(closeBtn(), errorBox(e.message, () => openTitle(type, tmdb))); return;
    }
    if (modal.hidden) return;
    const resume = seen.get(d);
    if (d.seasons?.length) d.episodes = d.seasons.reduce((n, x) => n + x.episodes.length, 0);
    const fav = h('button', { class: 'btn glass', type: 'button', 'aria-pressed': String(favs.has(d)) });
    const paintFav = () => { const on = favs.has(d); fav.setAttribute('aria-pressed', String(on)); fav.replaceChildren(svg(on ? ICON.check : ICON.plus), on ? 'En mi lista' : 'Mi lista'); };
    fav.addEventListener('click', () => { favs.toggle(d); paintFav(); }); paintFav();

    const firstEp = d.seasons?.[0]?.episodes?.[0];
    const playHref = d.type === 'movie' ? watchUrl(d)
      : resume?.ep ? watchUrl(d, resume.se, resume.ep) : watchUrl(d, d.seasons?.[0]?.n ?? 1, firstEp?.n ?? 1);
    const playLabel = d.type === 'movie' ? 'Ver película' : resume?.ep ? 'Continuar T' + resume.se + ' · E' + resume.ep : 'Ver episodio 1';

    const cover = h('div', { class: 'm-cover' });
    const bimg = safeImg(d.backdrop) || safeImg(d.poster); if (bimg) cover.style.backgroundImage = 'url("' + big(bimg) + '")';

    cardEl.replaceChildren(...[closeBtn(), cover,
      h('div', { class: 'm-body' },
        h('div', { class: 'm-poster' }, poster(d)),
        h('div', { class: 'm-info' },
          h('p', { class: 'eyebrow' }, [SINGULAR[d.type], d.year, d.type !== 'movie' && d.episodes ? d.episodes + ' episodios' : null].filter(Boolean).join(' · ')),
          h('h2', { id: 'mTitle' }, d.title),
          d.tagline ? h('p', { class: 'tagline' }, d.tagline) : null,
          h('div', { class: 'meta' }, ...metaChips({ ...d, genres: [] })),
          d.genres?.length ? h('div', { class: 'tags' }, d.genres.map((g) => h('a', { href: '#/buscar/' + encodeURIComponent(g) }, g))) : null,
          d.overview ? h('p', { class: 'overview' }, d.overview) : null,
          h('div', { class: 'actions' }, h('a', { class: 'btn primary lg', href: playHref }, svg(ICON.play), playLabel), fav, shareBtn(d)))),
      d.type !== 'movie' ? seasonsBlock(d, resume) : null].filter(Boolean));
    const ph = cardEl.querySelector('.poster-ph'); if (ph) ph.style.setProperty('--h', ph.dataset.hue);
    document.title = d.title + ' · Animetrix';
  }

  function seasonsBlock(d, resume) {
    if (!d.seasons?.length) {
      return h('form', { class: 'ep-picker', method: 'get', action: '/ver' },
        h('input', { type: 'hidden', name: 't', value: d.type }), h('input', { type: 'hidden', name: 'id', value: d.tmdb }),
        h('label', {}, 'Temporada ', h('input', { type: 'number', name: 'se', min: 0, max: 500, value: resume?.se || 1 })),
        h('label', {}, 'Episodio ', h('input', { type: 'number', name: 'ep', min: 0, max: 100000, value: resume?.ep || 1 })),
        h('button', { class: 'btn primary' }, 'Ver'));
    }
    const active = resume?.se ?? d.seasons[0].n;
    const lists = d.seasons.map((s) => h('ol', { class: 'ep-list', 'data-season-list': s.n, hidden: s.n !== active },
      s.episodes.map((e) => h('li', {}, h('a', { href: watchUrl(d, s.n, e.n), 'aria-current': resume && resume.se === s.n && resume.ep === e.n ? 'true' : null },
        h('span', { class: 'ep-n' }, e.n), h('span', { class: 'ep-t' }, e.title || 'Episodio ' + e.n))))));
    const tabs = h('div', { class: 'season-tabs', role: 'tablist' }, d.seasons.map((s) =>
      h('button', { type: 'button', role: 'tab', 'data-season': s.n, 'aria-selected': String(s.n === active) }, 'Temporada ' + s.n)));
    const wrap = h('div', { class: 'episodes' }, tabs, lists);
    bindSeasonTabs(wrap);
    return wrap;
  }
  function bindSeasonTabs(wrap) {
    wrap.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-season]'); if (!b) return;
      $$('[data-season]', wrap).forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      $$('[data-season-list]', wrap).forEach((l) => { l.hidden = l.dataset.seasonList !== b.dataset.season; });
    });
  }

  /* ---- Ficha de una serie/ítem de AnimetrixLat: misma modal, lista de episodios como InkaCat ---- */
  async function openAtxTitle(type, key) {
    const modal = $('#modal'); if (!modal) return;
    const cardEl = $('.modal-card', modal);
    lastFocus = document.activeElement;
    cardEl.replaceChildren(h('div', { class: 'modal-loading' }, h('span', { class: 'spinner' })));
    modal.hidden = false; document.body.classList.add('no-scroll'); cardEl.focus();
    let d;
    try { d = await api('atx-serie', { type, key }); } catch (e) {
      cardEl.replaceChildren(closeBtn(), errorBox(e.message, () => openAtxTitle(type, key))); return;
    }
    if (modal.hidden) return;
    const firstEp = d.episodes[0];
    const multi = d.episodes.length > 1;
    const playHref = '/ver?atx=' + encodeURIComponent(firstEp.id);
    const cover = h('div', { class: 'm-cover' });
    const bimg = typeof d.poster === 'string' && /^https:\/\//.test(d.poster) ? d.poster : null;
    if (bimg) cover.style.backgroundImage = 'url("' + bimg + '")';
    cardEl.replaceChildren(...[closeBtn(), cover,
      h('div', { class: 'm-body' },
        h('div', { class: 'm-poster' }, poster({ atx: true, key: d.key, title: d.title, poster: d.poster })),
        h('div', { class: 'm-info' },
          h('p', { class: 'eyebrow' }, [SINGULAR[d.type], d.lang, multi ? d.episodes.length + ' episodios' : null].filter(Boolean).join(' · ')),
          h('h2', { id: 'mTitle' }, d.title),
          d.description ? h('p', { class: 'overview' }, d.description) : null,
          h('div', { class: 'actions' }, h('a', { class: 'btn primary lg', href: playHref }, svg(ICON.play), multi ? 'Ver episodio 1' : 'Ver ahora')))),
      multi ? atxEpisodesBlock(d) : null].filter(Boolean));
    const ph = cardEl.querySelector('.poster-ph'); if (ph) ph.style.setProperty('--h', ph.dataset.hue);
    document.title = d.title + ' · Animetrix';
  }
  function atxEpisodesBlock(d) {
    const epLink = (e) => h('li', {}, h('a', { href: '/ver?atx=' + encodeURIComponent(e.id) },
      h('span', { class: 'ep-n' }, e.episodio ?? ''), h('span', { class: 'ep-t' }, e.title || 'Episodio ' + (e.episodio ?? ''))));
    const seasons = [...new Set(d.episodes.map((e) => e.temporada ?? 1))].sort((a, b) => a - b);
    if (seasons.length <= 1) return h('div', { class: 'episodes' }, h('ol', { class: 'ep-list' }, d.episodes.map(epLink)));
    const lists = seasons.map((s) => h('ol', { class: 'ep-list', 'data-season-list': s, hidden: s !== seasons[0] },
      d.episodes.filter((e) => (e.temporada ?? 1) === s).map(epLink)));
    const tabs = h('div', { class: 'season-tabs', role: 'tablist' }, seasons.map((s) =>
      h('button', { type: 'button', role: 'tab', 'data-season': s, 'aria-selected': String(s === seasons[0]) }, 'Temporada ' + s)));
    const wrap = h('div', { class: 'episodes' }, tabs, lists);
    bindSeasonTabs(wrap);
    return wrap;
  }
  const closeBtn = () => h('button', { class: 'm-close', type: 'button', 'aria-label': 'Cerrar', 'data-close': true }, svg(ICON.close));
  function closeModal() {
    const modal = $('#modal'); if (!modal || modal.hidden) return;
    modal.hidden = true; document.body.classList.remove('no-scroll');
    $('.modal-card', modal).replaceChildren();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  /* ---------- router ---------- */
  let baseRoute = null;
  async function route() {
    let hash;
    try { hash = decodeURIComponent(location.hash.replace(/^#/, '')) || '/'; } catch { hash = '/'; }
    const parts = hash.split('/').filter(Boolean);
    if (parts[0] === 'titulo' && TYPES[parts[1]] && /^\d{1,9}$/.test(parts[2] || '')) {
      if (!baseRoute) { baseRoute = '/'; await render('/'); }
      openTitle(parts[1], parts[2]);
      return;
    }
    if (parts[0] === 'atx-titulo' && TYPES[parts[1]] && parts[2]) {
      if (!baseRoute) { baseRoute = '/'; await render('/'); }
      openAtxTitle(parts[1], parts.slice(2).join('/'));
      return;
    }
    closeModal();
    if (baseRoute === hash && app().childElementCount && !$('.boot')) { document.title = 'Animetrix'; return; }
    baseRoute = hash;
    await render(hash);
  }
  async function render(hash) {
    const parts = hash.split('/').filter(Boolean);
    document.title = 'Animetrix — Películas, series y anime online';
    let nav = 'home';
    window.scrollTo({ top: 0 });
    try {
      if (!parts.length) { view = 'home'; await viewHome(); }
      else if (SLUG[parts[0]]) { nav = SLUG[parts[0]]; view = 'grid:' + nav; await viewGrid(nav); }
      else if (parts[0] === 'buscar' && parts[1]) { nav = ''; const q = parts.slice(1).join('/').slice(0, 60); view = 'search:' + q; $('#q').value = q; await viewSearch(q); }
      else if (parts[0] === 'mi-lista') { nav = 'list'; view = 'list'; viewList(); }
      else if (parts[0] === 'seguir') {
        const lw = store.get('last_watch', null);
        const last = seen.all()[0];
        if (lw && /^\/ver\?[\w=&%.-]+$/.test(lw.url || '')) { location.replace(lw.url); return; }
        if (last) { location.replace(watchUrl(last, last.se, last.ep)); return; }
        view = 'home'; await viewHome(); toast('Todavía no empezaste nada. ¡Elige algo para ver!');
      }
      else if (parts[0] === 'buscar' && !parts[1]) { nav = ''; view = 'home'; await viewHome(); setTimeout(() => (IN_APP ? $('.home-search input') : $('#q'))?.focus(), 200); }
      else if (parts[0] === 'azar') {
        const d = await api('home');
        const all = Object.values(d.lists || {}).flat().filter((x) => x && TYPES[x.type] && x.tmdb);
        if (!all.length) { view = 'home'; await viewHome(); return; }
        const it = all[Math.floor(Math.random() * all.length)];
        baseRoute = '/'; history.replaceState(null, '', '#/');
        view = 'home'; await viewHome();
        location.hash = '#/titulo/' + it.type + '/' + it.tmdb;
        toast('🎲 Te sugerimos: ' + String(it.title || '').slice(0, 60));
        return;
      }
      else if (parts[0] === 'pedir') { nav = 'pedir'; view = 'home'; await viewHome(); openRequest(); }
      else { view = 'home'; await viewHome(); }
    } catch (e) { app().replaceChildren(errorBox(e.message, () => render(hash))); }
    $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === nav));
  }

  /* ---------- página del reproductor ---------- */
  function initWatch() {
    const el = $('[data-watch]'); if (!el) return false;
    let w; try { w = JSON.parse(el.dataset.watch); } catch { return true; }
    // Ítem de la API de AnimetrixLat (en paralelo a InkaCat): no tiene type/tmdb,
    // así que solo arranca el reproductor y el escudo anti-anuncios; sin Mi lista/Seguir viendo.
    if (w.atx) {
      if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
      window.scrollTo(0, 0);
      window.addEventListener('pageshow', () => window.scrollTo(0, 0));
      initPlayer();
      initPlayerUi();
      prerollAd();
      return true;
    }
    if (!TYPES[w.type]) return true;
    seen.push(w, w.se, w.ep);
    // Recordar el video abierto: si un anuncio saca al usuario, se le ofrece volver con un toque.
    store.set('last_watch', { url: location.pathname + location.search, title: String(w.title || '').slice(0, 100), type: w.type, se: w.se, ep: w.ep, t: Date.now() });
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    window.scrollTo(0, 0);
    window.addEventListener('pageshow', () => window.scrollTo(0, 0));
    const b = $('#favBtn');
    if (b) {
      const paint = () => { const on = favs.has(w); b.setAttribute('aria-pressed', String(on)); $('span', b).textContent = on ? 'En mi lista' : 'Mi lista'; };
      b.addEventListener('click', () => { favs.toggle(w); paint(); }); paint();
    }
    const eps = $('.episodes'); if (eps) bindSeasonTabs(eps);
    $('#shareBtn')?.addEventListener('click', () => share(w));
    initPlayer();
    initPlayerUi();
    prerollAd();
    const cur = $('.ep-list a[aria-current]');
    const list = cur?.closest('.ep-list');
    if (cur && list && list.scrollHeight > list.clientHeight) list.scrollTop = cur.offsetTop - list.offsetTop - 8;
    $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === w.type));
    return true;
  }

  /* ---------- reproductor: bloqueo de anuncios y modo compatible ---------- */
  /* Escudo anti-redirección: en "modo compatible", si un anuncio del reproductor intenta sacar al usuario
     de la página, el navegador pregunta "¿Salir?" y con "Quedarme" el anuncio se cancela sin recargar el video.
     Los enlaces y botones propios del sitio, y el botón Atrás, salen sin preguntar. */
  function adShield() {
    if (!$('#player')) return;
    let leaving = false;
    const leave = () => { leaving = true; };
    document.addEventListener('click', (e) => { if (e.target.closest('a[href], button[type=submit], form button')) leave(); }, true);
    document.addEventListener('submit', leave, true);
    window.addEventListener('beforeunload', (e) => {
      // Con la protección activada el reproductor ya no puede sacarte de la página (sandbox):
      // no hace falta preguntar nada. Solo se pregunta en "modo compatible".
      if (leaving || $('#player')?.hasAttribute('sandbox')) return;
      e.preventDefault(); e.returnValue = '';
    });
    window.addEventListener('pageshow', () => { leaving = false; });
    // Botón Atrás del celular: se intercepta para salir sin la pregunta.
    try {
      history.pushState({ axGuard: 1 }, '', location.href);
      window.addEventListener('popstate', () => { leave(); history.back(); }, { once: true });
    } catch { /* sin history API */ }
  }

  const IN_APP = /AnimetrixApp\//.test(navigator.userAgent);
  if (IN_APP) document.documentElement.classList.add('in-app');
  if (/AnimetrixCine\//.test(navigator.userAgent)) document.documentElement.classList.add('has-cine');
  // App con reproductor nativo (ExoPlayer): los videos de AnimetrixLat se abren en la app al tocar play.
  const NATIVE = IN_APP && /AnimetrixExo\//.test(navigator.userAgent);
  // Siguiente episodio pedido desde el reproductor nativo: se abre solo, sin volver a tocar play.
  const NATIVE_NEXT = NATIVE && new URLSearchParams(location.search).get('nativo') === '1';
  const isAtx = (u) => /^https:\/\/animetrixlat\.vercel\.app\//.test(String(u || ''));
  const withAuto = (u) => (NATIVE_NEXT && isAtx(u) && !/[?&]autoplay=1/.test(u) ? u + (u.includes('?') ? '&' : '?') + 'autoplay=1' : u);

  /** El reproductor de AnimetrixLat pide abrir el video en el reproductor nativo de la app. */
  function openNative(frame, d) {
    const src = String(d.src || '');
    if (!/^https:\/\/[^\s]+$/.test(src)) return;
    let w = {}; try { w = JSON.parse($('[data-watch]')?.dataset.watch || '{}'); } catch { w = {}; }
    const title = String(w.title || d.title || 'Animetrix') + (w.type !== 'movie' && w.ep ? ' · T' + w.se + ' E' + w.ep : '');
    const next = $('.ep-nav a.btn.primary')?.getAttribute('href') || '';
    const q = new URLSearchParams({ a: 'ver-nativo', u: src, t: title.slice(0, 160), n: /^\/ver\?[\w=&%.-]+$/.test(next) ? next : '' });
    location.href = '/app-accion?' + q.toString();
  }

  /* Pantalla "Cargando video…" sobre el reproductor + barra del modo cine (se esconde sola). */
  function initPlayerUi() {
    const frame = $('#player'); const load = $('#pLoad');
    if (frame && load) {
      // El reproductor de AnimetrixLat avisa apenas arranca su intro: se quita "Cargando video…" al instante
      // (antes se esperaba a que el reproductor terminara de cargar todo y la intro pasaba tapada).
      window.addEventListener('message', (e) => {
        if (e.source !== frame.contentWindow || !e.data || e.data.source !== 'animetrixlat') return;
        load.classList.add('done');
        if (NATIVE && e.data.event === 'native') openNative(frame, e.data);
      });
      if (!frame.dataset.src && frame.src !== withAuto(frame.src)) frame.src = withAuto(frame.src);
      let done = false;
      const hide = () => { if (done) return; done = true; setTimeout(() => load.classList.add('done'), 500); };
      if (document.readyState === 'complete') hide(); else frame.addEventListener('load', hide);
      window.addEventListener('load', hide);
      setTimeout(hide, 15000);   // por si el reproductor nunca avisa
    }
    const bar = $('#cineBar'); const handle = $('#cineHandle');
    if (bar && handle) {
      let t;
      const show = () => { bar.classList.remove('hide'); clearTimeout(t); t = setTimeout(() => bar.classList.add('hide'), 4000); };
      handle.addEventListener('click', show);
      show();
    }
  }

  function initPlayer() {
    if (!IN_APP) adShield();
    const frame = $('#player'); if (!frame) return;
    const btn = $('#compatBtn'); const txt = $('#shieldText'); const bar = $('#playerBar');
    const sandboxValue = frame.getAttribute('sandbox');
    if (!sandboxValue) return;
    const KEY = 'player_mode_v2'; // nueva clave: todos vuelven a empezar con la protección activada
    const reload = () => {
      if (frame.dataset.src) return;   // todavía pasa el anuncio: el episodio se carga después, ya con el modo elegido
      const src = frame.src; frame.src = 'about:blank'; setTimeout(() => { frame.src = src; }, 30);
    };
    const paint = (compat) => {
      bar.classList.toggle('compat', compat);
      txt.textContent = compat ? 'Modo compatible: un anuncio podría sacarte de la página' : 'Protección activada: los anuncios no te sacarán del video';
      btn.textContent = compat ? 'Activar protección' : '¿No carga? Usar modo compatible';
    };
    const setCompat = (compat, doReload) => {
      if (compat) frame.removeAttribute('sandbox'); else frame.setAttribute('sandbox', sandboxValue);
      store.set(KEY, compat ? 'compat' : 'safe');
      paint(compat);
      if (doReload) reload();
    };
    if (store.get(KEY, 'safe') === 'compat') setCompat(true, true); else paint(false);
    btn?.addEventListener('click', () => setCompat(frame.hasAttribute('sandbox'), true));
  }

  /* ---------- intro animada al abrir la app ----------
     La animación es CSS (ver .intro en app.css) y la activa /assets/inapp-3.js antes de pintar.
     Acá: tocar para saltarla, sacarla del DOM al terminar y un sonido corto hecho con Web Audio. */
  function initIntro() {
    const el = $('#intro');
    if (!el || !document.documentElement.classList.contains('intro-on')) { el?.remove(); return; }
    let gone = false;
    const done = () => {
      if (gone) return; gone = true;
      document.documentElement.classList.remove('intro-on');
      el.remove();
    };
    el.addEventListener('animationend', (e) => { if (e.target === el) done(); });
    el.addEventListener('pointerdown', () => { el.classList.add('skip'); setTimeout(done, 320); }, { once: true });
    setTimeout(done, 3400);   // por si el WebView no avisa el final de la animación
    // Cuánto lleva la animación (la CSS empezó antes de que cargara este script).
    const anim = el.getAnimations?.()[0];
    const elapsed = anim && typeof anim.currentTime === 'number' ? anim.currentTime / 1000 : 0.25;
    if (store.get('intro_sound', true)) introSound(elapsed);
  }

  /** "Tudum" de Animetrix: soplido que sube, golpe grave con acorde brillante y salida. Sin archivos de audio. */
  function introSound(elapsed) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ctx = new AC();
      const go = () => {
        if (ctx.state !== 'running') { ctx.close?.(); return; }   // el sistema no deja sonar sin un toque: intro muda
        const t0 = ctx.currentTime - elapsed;
        const master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
        const at = (sec) => Math.max(ctx.currentTime + 0.01, t0 + sec);
        const noise = (dur) => {
          const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate); const d = b.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
          const n = ctx.createBufferSource(); n.buffer = b; return n;
        };
        const whoosh = (start, dur, f1, f2, peak) => {
          if (t0 + start + dur < ctx.currentTime) return;
          const n = noise(dur); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4;
          const g = ctx.createGain(); const s0 = at(start);
          bp.frequency.setValueAtTime(f1, s0); bp.frequency.exponentialRampToValueAtTime(f2, s0 + dur);
          g.gain.setValueAtTime(0.0001, s0); g.gain.exponentialRampToValueAtTime(peak, s0 + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, s0 + dur);
          n.connect(bp).connect(g).connect(master); n.start(s0); n.stop(s0 + dur + 0.05);
        };
        whoosh(0.12, 0.75, 260, 2600, 0.16);                 // el logo se dibuja
        const hit = at(0.84);                                  // destello
        if (t0 + 0.84 > ctx.currentTime - 0.05) {
          const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = 'sine';
          o.frequency.setValueAtTime(120, hit); o.frequency.exponentialRampToValueAtTime(42, hit + 0.7);
          g.gain.setValueAtTime(0.0001, hit); g.gain.exponentialRampToValueAtTime(0.9, hit + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, hit + 1.3);
          o.connect(g).connect(master); o.start(hit); o.stop(hit + 1.4);
          const c = noise(0.08); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800; const cg = ctx.createGain();
          cg.gain.setValueAtTime(0.25, hit); cg.gain.exponentialRampToValueAtTime(0.0001, hit + 0.08);
          c.connect(hp).connect(cg).connect(master); c.start(hit);
          [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) => {   // La mayor con novena, brillante
            const v = ctx.createOscillator(); const vg = ctx.createGain(); v.type = i < 3 ? 'triangle' : 'sine';
            v.frequency.value = f; v.detune.value = (i % 2 ? 4 : -4);
            const st = hit + 0.04 + i * 0.035;
            vg.gain.setValueAtTime(0.0001, st); vg.gain.exponentialRampToValueAtTime(0.06, st + 0.05); vg.gain.exponentialRampToValueAtTime(0.0001, st + 1.6);
            v.connect(vg).connect(master); v.start(st); v.stop(st + 1.7);
          });
        }
        whoosh(2.15, 0.6, 2200, 300, 0.08);                  // zoom hacia el inicio
        setTimeout(() => ctx.close?.(), 3500);
      };
      if (ctx.state === 'suspended') {
        ctx.resume().then(go, () => ctx.close?.());
        setTimeout(() => { if (ctx.state !== 'running') ctx.close?.(); }, 600);   // sin permiso para sonar: no queda colgado
      } else go();
    } catch { /* sin sonido */ }
  }

  /* ---------- video publicitario (VAST) antes del episodio ----------
     La página /ver trae data-vast en .player y el iframe del reproductor con data-src.
     Se pide el anuncio (siguiendo redirecciones VAST Wrapper), se pasa en un <video> propio y,
     al terminar o saltarlo, recién se carga el episodio. Nunca se hace esperar al usuario:
     si el anuncio no llega o falla, el episodio arranca enseguida. */
  const VAST_KEY = 'vast_last';
  const vText = (el) => (el && el.textContent ? el.textContent.trim() : '');
  const vTags = (root, name) => Array.from(root.getElementsByTagName(name));
  function vTime(v) {   // "00:00:15.000" → 15
    const m = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(String(v || '').trim());
    return m ? (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]) : null;
  }
  function vPing(url, code) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    const u = url.replace(/\[ERRORCODE\]/g, String(code || 900))
      .replace(/\[(CACHEBUSTING|TIMESTAMP)\]/g, String(Date.now()));
    try { const img = new Image(); img.referrerPolicy = 'origin'; img.src = u; } catch { /* sin efecto */ }
  }
  async function vFetch(url, signal) {
    try { return await fetch(url, { credentials: 'include', signal }); }
    catch (e) { if (signal.aborted) throw e; return fetch(url, { signal }); }   // servidores sin CORS con cookies
  }
  /** Descarga y resuelve el VAST (hasta 5 redirecciones). Devuelve el anuncio listo para reproducir. */
  async function vLoad(url, signal) {
    const acc = { imp: [], err: [], track: {}, clicks: [] };
    for (let depth = 0; depth < 6; depth++) {
      const r = await vFetch(url, signal);
      if (!r.ok) throw Object.assign(new Error('http'), { acc, code: 301 });
      const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
      if (xml.getElementsByTagName('parsererror').length) throw Object.assign(new Error('xml'), { acc, code: 100 });
      const ad = xml.getElementsByTagName('Ad')[0];
      if (!ad) {
        vTags(xml, 'Error').forEach((e) => acc.err.push(vText(e)));
        throw Object.assign(new Error('sin anuncio'), { acc, code: 303 });
      }
      vTags(ad, 'Impression').forEach((e) => acc.imp.push(vText(e)));
      vTags(ad, 'Error').forEach((e) => acc.err.push(vText(e)));
      vTags(ad, 'ClickTracking').forEach((e) => acc.clicks.push(vText(e)));
      vTags(ad, 'Tracking').forEach((e) => {
        const ev = e.getAttribute('event'); if (!ev) return;
        (acc.track[ev] = acc.track[ev] || []).push({ url: vText(e), offset: e.getAttribute('offset') });
      });
      const wrap = ad.getElementsByTagName('Wrapper')[0];
      if (wrap) {
        url = vText(wrap.getElementsByTagName('VASTAdTagURI')[0]);
        if (!url) throw Object.assign(new Error('wrapper'), { acc, code: 302 });
        continue;
      }
      const linear = ad.getElementsByTagName('Linear')[0];
      if (!linear) throw Object.assign(new Error('sin video'), { acc, code: 201 });
      const probe = document.createElement('video');
      const files = vTags(linear, 'MediaFile').map((m) => ({
        url: vText(m), type: (m.getAttribute('type') || '').toLowerCase(),
        h: +m.getAttribute('height') || 0, api: (m.getAttribute('apiFramework') || '').toUpperCase(),
        delivery: (m.getAttribute('delivery') || 'progressive').toLowerCase(),
      })).filter((f) => /^https?:\/\//i.test(f.url) && f.api !== 'VPAID' && f.delivery === 'progressive'
        && /^video\//.test(f.type) && probe.canPlayType(f.type));
      if (!files.length) throw Object.assign(new Error('sin formato'), { acc, code: 403 });
      // La más cercana a 720p, prefiriendo mp4.
      files.sort((a, b) => (a.type === 'video/mp4' ? 0 : 1) - (b.type === 'video/mp4' ? 0 : 1) || Math.abs(a.h - 720) - Math.abs(b.h - 720));
      const so = linear.getAttribute('skipoffset');
      return {
        acc, media: files[0].url,
        duration: vTime(vText(linear.getElementsByTagName('Duration')[0])),
        skipOffset: so ? (/%$/.test(so) ? { pct: parseFloat(so) } : { s: vTime(so) }) : null,
        clickThrough: vText(linear.getElementsByTagName('ClickThrough')[0]),
      };
    }
    throw Object.assign(new Error('demasiadas redirecciones'), { acc, code: 302 });
  }

  function prerollAd() {
    const box = $('.player[data-vast]'); const frame = $('#player');
    if (!frame || !frame.dataset.src) return;
    const load = $('#pLoad');
    let started = false;
    const startContent = () => {
      if (started) return; started = true;
      const src = frame.dataset.src; frame.removeAttribute('data-src');
      if (load) {
        load.classList.remove('done');
        const hide = () => setTimeout(() => load.classList.add('done'), 500);
        frame.addEventListener('load', hide, { once: true });
        setTimeout(hide, 15000);
      }
      frame.src = withAuto(src);
    };
    let cfg = null; try { cfg = JSON.parse(box?.dataset.vast || 'null'); } catch { cfg = null; }
    // La app ya mostró un anuncio de pantalla completa (Start.io) justo antes: no se pasa otro.
    if (location.hash === '#anuncio-visto') {
      try { history.replaceState(null, '', location.pathname + location.search); } catch { /* sin efecto */ }
      return startContent();
    }
    if (!cfg || !cfg.url) return startContent();
    if (cfg.every > 0 && Date.now() - Number(store.get(VAST_KEY, 0) || 0) < cfg.every * 60000) return startContent();

    const ctl = new AbortController();
    let shown = false;
    const giveUp = setTimeout(() => { if (!shown) { ctl.abort(); startContent(); } }, 6000);
    vLoad(cfg.url, ctl.signal).then((ad) => {
      if (started) return;
      play(ad);
    }).catch((e) => {
      if (e && e.acc) e.acc.err.forEach((u) => vPing(u, e.code));
      clearTimeout(giveUp); startContent();
    });

    function play(ad) {
      clearTimeout(giveUp);   // desde acá manda el límite propio del video (stall)
      const fired = new Set();
      const fire = (ev) => { if (fired.has(ev)) return; fired.add(ev); (ad.acc.track[ev] || []).forEach((t) => vPing(t.url)); };
      const video = h('video', { class: 'vast-video', playsinline: true, 'webkit-playsinline': true, preload: 'auto', disablepictureinpicture: true });
      const timeEl = h('b', {}, '');
      const skipBtn = h('button', { type: 'button', class: 'vast-skip', disabled: true }, 'Saltar anuncio');
      const soundBtn = h('button', { type: 'button', class: 'vast-sound', hidden: true }, '🔇 Activar sonido');
      const moreBtn = ad.clickThrough ? h('button', { type: 'button', class: 'vast-more' }, 'Más información ↗') : null;
      const ov = h('div', { class: 'vast', role: 'region', 'aria-label': 'Anuncio' }, video,
        h('div', { class: 'vast-top' }, h('span', { class: 'vast-tag' }, 'Anuncio ', timeEl), moreBtn),
        soundBtn, skipBtn);
      (box || frame.parentElement).append(ov);

      let ended = false;
      const stall = setTimeout(() => { if (!shown) finish('error', 402); }, 8000);
      function finish(why, code) {
        if (ended) return; ended = true;
        clearTimeout(stall); clearTimeout(giveUp);
        if (why === 'error') ad.acc.err.forEach((u) => vPing(u, code));
        if (why === 'skip') fire('skip');
        if (shown) store.set(VAST_KEY, Date.now());
        try { video.pause(); video.removeAttribute('src'); video.load(); } catch { /* ya liberado */ }
        ov.classList.add('out');
        setTimeout(() => ov.remove(), 250);
        startContent();
      }

      let skipAt = null;
      const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
      video.addEventListener('loadedmetadata', () => {
        const dur = isFinite(video.duration) ? video.duration : (ad.duration || 0);
        if (ad.skipOffset) skipAt = ad.skipOffset.s != null ? ad.skipOffset.s : dur * (ad.skipOffset.pct || 0) / 100;
        else if (cfg.skip > 0) skipAt = cfg.skip;
        if (skipAt == null || (dur && skipAt >= dur)) skipBtn.hidden = true;
      });
      video.addEventListener('playing', () => {
        if (shown) return;
        shown = true; clearTimeout(stall); clearTimeout(giveUp);
        ad.acc.imp.forEach((u) => vPing(u));
        fire('creativeView'); fire('start');
      });
      video.addEventListener('timeupdate', () => {
        const t = video.currentTime; const d = isFinite(video.duration) ? video.duration : (ad.duration || 0);
        if (d) {
          timeEl.textContent = fmt(Math.max(0, d - t));
          if (t >= d * 0.25) fire('firstQuartile');
          if (t >= d * 0.5) fire('midpoint');
          if (t >= d * 0.75) fire('thirdQuartile');
        }
        (ad.acc.track.progress || []).forEach((p) => {
          const o = vTime(p.offset); if (o != null && t >= o && !fired.has('p' + p.url)) { fired.add('p' + p.url); vPing(p.url); }
        });
        if (skipAt != null) {
          const left = Math.ceil(skipAt - t);
          if (left > 0) { skipBtn.disabled = true; skipBtn.textContent = 'Saltar en ' + left; }
          else if (skipBtn.disabled) { skipBtn.disabled = false; skipBtn.textContent = 'Saltar anuncio ›'; }
        }
      });
      video.addEventListener('ended', () => { fire('complete'); finish('ended'); });
      video.addEventListener('error', () => finish('error', 405));
      skipBtn.addEventListener('click', () => { if (!skipBtn.disabled) finish('skip'); });
      soundBtn.addEventListener('click', () => { video.muted = false; soundBtn.hidden = true; fire('unmute'); });
      moreBtn?.addEventListener('click', () => {
        ad.acc.clicks.forEach((u) => vPing(u));
        video.pause(); fire('pause');
        if (IN_APP) location.href = '/app-accion?a=anuncio&u=' + encodeURIComponent(ad.clickThrough);
        else window.open(ad.clickThrough, '_blank', 'noopener');
      });
      // Al volver del anunciante, el anuncio sigue donde estaba.
      document.addEventListener('visibilitychange', () => {
        if (!ended && document.visibilityState === 'visible' && video.paused && shown) video.play().then(() => fire('resume')).catch(() => {});
      });

      video.src = ad.media;
      video.play().catch(() => {
        // El navegador no deja sonar sin un toque: se reproduce en silencio con el botón de sonido.
        video.muted = true; soundBtn.hidden = false;
        video.play().catch(() => finish('error', 400));
      });
    }
  }

  /* ---------- bienvenida para cada usuario ---------- */
  const cleanName = (v) => String(v || '').normalize('NFC').replace(/[^\p{L}\p{N} '._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  const userName = () => cleanName(store.get('user_name', ''));
  function greeting() {
    const now = new Date();
    const hr = now.getHours();
    const part = hr < 6 ? 'Buenas noches' : hr < 13 ? 'Buenos días' : hr < 20 ? 'Buenas tardes' : 'Buenas noches';
    const n = userName();
    const visits = Number(store.get('visits', 0)) || 0;
    const fest = festiveGreeting(now);
    if (fest) return { title: n ? `${fest.title}, ${n}` : fest.title, sub: fest.sub, emoji: fest.emoji };
    return { title: n ? `${part}, ${n}` : part, sub: visits > 1 ? '¡Qué bueno verte de nuevo! ¿Qué vemos hoy?' : '¿Qué vemos hoy?' };
  }
  /** Saludo de las fiestas (solo con el diseño navideño activo: 1 de diciembre al 1 de enero). */
  function festiveGreeting(now) {
    const root = document.documentElement.classList;
    if (!root.contains('navidad')) return null;
    const m = now.getMonth(); const d = now.getDate();
    if (m === 0) return { title: `¡Feliz ${now.getFullYear()}`, sub: 'Arrancamos el año con lo mejor. ¿Qué vemos hoy?', emoji: '🎆' };
    if (m === 11 && d === 31) return { title: '¡Feliz fin de año', sub: 'Una peli para esperar las doce. ¿Qué vemos?', emoji: '🥂' };
    if (m === 11 && (d === 24 || d === 25)) return { title: '¡Feliz Navidad', sub: 'Lo mejor para ver en familia. ¿Qué vemos hoy?', emoji: '🎄' };
    return { title: '¡Felices fiestas', sub: 'Maratones navideños y estrenos. ¿Qué vemos hoy?', emoji: '🎄' };
  }
  function welcome() {
    if (store.get('welcomed', false)) { store.set('visits', (Number(store.get('visits', 0)) || 0) + 1); return; }
    const input = h('input', { type: 'text', name: 'name', maxlength: 24, autocomplete: 'given-name', placeholder: 'Tu nombre (opcional)', 'aria-label': 'Tu nombre' });
    const feat = (icon, title, text) => h('li', {}, h('span', { class: 'wf-ic' }, svg(icon)), h('div', {}, h('strong', {}, title), h('span', {}, text)));
    const done = (e) => {
      e?.preventDefault();
      store.set('user_name', cleanName(input.value)); store.set('welcomed', true); store.set('visits', 1);
      ov.classList.add('out'); setTimeout(() => { ov.remove(); document.body.classList.remove('no-scroll'); paintGreeting(); }, 250);
    };
    const ov = h('div', { class: 'welcome', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'wTitle' },
      h('form', { class: 'welcome-card', onsubmit: done },
        h('img', { src: '/assets/logo.svg', alt: '', width: 64, height: 64, class: 'welcome-logo' }),
        h('p', { class: 'eyebrow' }, 'Te damos la bienvenida'),
        h('h2', { id: 'wTitle' }, '¡Hola! Esto es Animetrix'),
        h('p', { class: 'welcome-sub' }, 'Películas, series y anime en un solo lugar. ¿Cómo te llamamos?'),
        input,
        h('ul', { class: 'welcome-feat' },
          feat('M6 3h12v18l-6-4-6 4z', 'Mi lista', 'Guarda lo que quieras ver después.'),
          feat('M7 4.5v15l13-7.5z', 'Seguir viendo', 'Retoma tus series en el episodio exacto.'),
          feat('M12 3l2.6 5.6L20 9.5l-4 4.1.9 5.9L12 16.8 7.1 19.5l.9-5.9-4-4.1 5.4-.9z', 'Lo mejor valorado', 'Rating, géneros y filtros para elegir rápido.'),
          feat('M21.5 4.3 2.9 11.4c-1 .4-1 1.8.1 2.1l4.6 1.5 1.8 5.5c.3.8 1.3 1 1.9.4l2.6-2.5 4.8 3.5c.7.5 1.7.1 1.9-.7l3.2-15c.2-1-.8-1.8-1.7-1.4Z', 'Canal de Telegram', '@animetrixlat: estrenos al instante.')),
        h('button', { class: 'btn primary lg', type: 'submit' }, 'Empezar a ver'),
        h('p', { class: 'welcome-legal' }, 'Al continuar aceptas los ', h('a', { href: '/terminos' }, 'Términos'), ' y la ', h('a', { href: '/privacidad' }, 'Política de privacidad'), '.')));
    document.body.append(ov); document.body.classList.add('no-scroll');
    setTimeout(() => input.focus(), 300);
  }
  function paintGreeting() {
    const el = $('#greet'); if (!el) return;
    const g = greeting();
    const title = g.emoji ? g.title + '! ' + g.emoji : (IN_APP ? g.title : g.title + ' 👋');
    el.replaceChildren(h('strong', {}, title), h('span', {}, IN_APP && !g.emoji ? '¿Qué quieres ver hoy?' : g.sub));
    paintAvatar();
  }
  /** Inicial del nombre en el botón redondo de la barra de la app (abre el menú). */
  function paintAvatar() {
    const tx = $('#avatarTx'); if (!tx) return;
    const n = userName();
    tx.textContent = n ? n.charAt(0).toUpperCase() : '';
    $('#avatarBtn')?.classList.toggle('no-name', !n);
  }

  /* ---------- aviso breve (toast) ---------- */
  function toast(msg) {
    $('.toast')?.remove();
    const el = h('div', { class: 'toast', role: 'status' }, msg);
    document.body.append(el);
    setTimeout(() => el.classList.add('out'), 2400);
    setTimeout(() => el.remove(), 2800);
  }

  /* ---------- compartir ---------- */
  async function share(it) {
    const link = 'https://www.animetrix.lat/abrir?t=' + it.type + '&id=' + it.tmdb;
    if (IN_APP) {   // la app intercepta /compartir y abre el menú nativo de Android
      location.href = '/compartir?' + new URLSearchParams({ t: it.type, id: it.tmdb, title: String(it.title || '').slice(0, 100) });
      return;
    }
    const text = 'Mira ' + it.title + ' en Animetrix 🎬';
    try {
      if (navigator.share) { await navigator.share({ title: it.title, text, url: link }); return; }
      await navigator.clipboard.writeText(text + ' ' + link);
      toast('Enlace copiado. ¡Pégalo donde quieras!');
    } catch { /* el usuario canceló */ }
  }
  const shareBtn = (it) => h('button', { class: 'btn glass', type: 'button', 'aria-label': 'Compartir', onclick: () => share(it) },
    svg('M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13'), 'Compartir');

  /* ---------- pedidos ---------- */
  // Los pedidos de este dispositivo (solo su id aleatorio, título y estado). Los ids también van en la cookie
  // "ax_ped" para que la app de Android pueda avisar con una notificación aunque esté cerrada.
  const peds = {
    all: () => store.get('peds', []).filter((p) => p && /^[A-Za-z0-9_-]{12}$/.test(p.id)),
    save(l) {
      l = l.slice(0, 20); store.set('peds', l);
      const ids = l.filter((p) => p.status === 'pendiente' || (p.status === 'subido' && !p.seen)).map((p) => p.id).join('.');
      document.cookie = 'ax_ped=' + ids + '; path=/; max-age=' + (ids ? 31536000 : 0) + '; samesite=lax' + (location.protocol === 'https:' ? '; secure' : '');
    },
    add(p) { peds.save([{ ...p, status: 'pendiente', at: Date.now() }, ...peds.all().filter((x) => x.id !== p.id)]); },
  };
  const PED_ST = { pendiente: '⏳ Pendiente', subido: '✅ Subido', descartado: '❌ No disponible' };

  /** Pregunta por el estado de los pedidos de este dispositivo y muestra el aviso de los que ya se subieron. */
  async function checkRequests(force = false) {
    const l = peds.all();
    const ask = l.filter((p) => p.status === 'pendiente' || (p.status === 'subido' && !p.seen));
    if (!ask.length) return l;
    if (!force && Date.now() - store.get('peds_at', 0) < 10 * 60e3) return l;
    store.set('peds_at', Date.now());
    let r;
    try { r = await fetch('/api/pedido?ids=' + ask.map((p) => p.id).join(','), { credentials: 'same-origin' }).then((x) => (x.ok ? x.json() : null)); } catch { return l; }
    if (!r || !Array.isArray(r.items)) return l;
    const by = new Map(r.items.map((x) => [x.id, x]));
    const now = peds.all().map((p) => (by.has(p.id) ? { ...p, status: by.get(p.id).status, url: by.get(p.id).url || p.url || null, tg: by.get(p.id).tg } : p));
    peds.save(now);
    const fresh = now.find((p) => p.status === 'subido' && !p.seen);
    if (fresh) requestBanner(fresh);
    return now;
  }
  function requestBanner(p) {
    if ($('.resume')) return;
    const href = p.url && /^https:\/\/www\.animetrix\.lat\/abrir\?t=\w+&id=\d+$/.test(p.url) ? p.url.replace('https://www.animetrix.lat', '') : '/#/buscar/' + encodeURIComponent(p.title);
    const markSeen = () => peds.save(peds.all().map((x) => (x.id === p.id ? { ...x, seen: true } : x)));
    const close = h('button', { class: 'resume-x', type: 'button', 'aria-label': 'Cerrar' }, svg(ICON.close));
    const el = h('div', { class: 'resume ped-ready', role: 'status' },
      h('a', { class: 'resume-go', href, onclick: markSeen }, h('span', { class: 'resume-ic' }, '🎉'),
        h('span', { class: 'resume-tx' }, h('small', {}, '¡Ya subimos tu pedido!'), h('strong', {}, p.title))),
      close);
    close.addEventListener('click', () => { markSeen(); el.remove(); });
    document.body.append(el);
  }
  /** "Tus pedidos" dentro del formulario. */
  function myRequests() {
    const box = h('div', { class: 'my-req' });
    const paint = (l) => {
      if (!l.length) { box.replaceChildren(); return; }
      box.replaceChildren(h('p', { class: 'eyebrow' }, 'Tus pedidos'),
        h('ul', {}, l.slice(0, 6).map((p) => h('li', {}, h('span', { class: 'my-req-t' }, p.title), h('span', { class: 'my-req-s ' + p.status }, PED_ST[p.status] || p.status)))));
    };
    paint(peds.all());
    checkRequests(true).then(paint);
    return box;
  }

  function openRequest(prefill = '') {
    if ($('.req')) return;
    const f = h('form', { class: 'welcome-card req-card', novalidate: true });
    const title = h('input', { name: 'title', maxlength: 80, required: true, placeholder: 'Ej: Jujutsu Kaisen', value: prefill, autocomplete: 'off' });
    const type = h('div', { class: 'req-types', role: 'radiogroup' }, [['movie', '🎬 Película'], ['serie', '📺 Serie'], ['anime', '⭐ Anime']].map(([v, t], i) =>
      h('label', {}, h('input', { type: 'radio', name: 'type', value: v, checked: i === 2 }), h('span', {}, t))));
    const year = h('input', { name: 'year', inputmode: 'numeric', maxlength: 4, placeholder: 'Año (opcional)' });
    const note = h('textarea', { name: 'note', maxlength: 200, rows: 2, placeholder: 'Comentario (opcional): temporada, idioma…' });
    const tg = h('input', { name: 'tg', maxlength: 40, required: true, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Tu @ de Telegram (ej: @tuusuario)', value: store.get('tg_user', '') || '' });
    const trap = h('input', { name: 'website', tabindex: -1, autocomplete: 'off', class: 'hp', 'aria-hidden': 'true' });
    const msg = h('p', { class: 'req-msg', role: 'alert' });
    const send = h('button', { class: 'btn primary lg', type: 'submit' }, 'Enviar pedido');
    const close = () => { ov.remove(); document.body.classList.remove('no-scroll'); if (location.hash === '#/pedir') history.replaceState(null, '', '#/'); };
    f.append(
      h('button', { class: 'm-close', type: 'button', 'aria-label': 'Cerrar', onclick: close }, svg(ICON.close)),
      h('p', { class: 'eyebrow' }, 'Pedidos'),
      h('h2', {}, '¿Qué quieres ver?'),
      h('p', { class: 'welcome-sub' }, 'Cuéntanos qué película, serie o anime te gustaría encontrar en Animetrix.'),
      title, type, year, note, tg,
      h('p', { class: 'req-help' }, 'Obligatorio: con tu @ el bot @Animetrixlat_bot te avisa por Telegram cuando lo subamos (y la app también).'),
      trap, msg, send, myRequests());
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const tgv = String(fd.get('tg') || '').trim().replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '');
      const body = { title: String(fd.get('title') || '').trim(), type: fd.get('type'), year: String(fd.get('year') || '').trim(), note: String(fd.get('note') || '').trim(), name: userName(), tg: tgv, website: fd.get('website') || '' };
      if (body.title.length < 2) { msg.textContent = 'Escribe el nombre del título.'; title.focus(); return; }
      if (body.year && !/^\d{4}$/.test(body.year)) { msg.textContent = 'El año debe tener 4 números.'; year.focus(); return; }
      if (!tgv) { msg.textContent = 'Escribe tu @ de Telegram para avisarte cuando lo subamos.'; tg.focus(); return; }
      if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(tgv)) { msg.textContent = 'Revisa tu usuario de Telegram (ej: @animetrixlat).'; tg.focus(); return; }
      send.disabled = true; send.textContent = 'Enviando…'; msg.textContent = '';
      try {
        const r = await fetch('/api/pedido', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'No se pudo enviar');
        store.set('tg_user', '@' + tgv);
        if (j.id) peds.add({ id: j.id, title: body.title, type: body.type });
        const tgLine = j.linked
          ? h('p', { class: 'req-tg on' }, '✈️ Aviso por Telegram activo para @' + tgv + '. Te escribiremos apenas lo subamos.')
          : j.start
            ? h('div', { class: 'req-tg' },
              h('p', {}, 'Último paso (una sola vez): abre el bot y toca ', h('b', {}, 'Iniciar'), ' para que pueda escribirte.'),
              h('a', { class: 'btn primary lg tg-go', href: j.start, target: '_blank', rel: 'noopener' }, '✈️ Activar aviso en Telegram'))
            : null;
        f.replaceChildren(h('div', { class: 'req-ok' }, h('span', {}, '✅'), h('h2', {}, '¡Pedido enviado!'),
          h('p', { class: 'welcome-sub' }, IN_APP ? 'Cuando lo subamos, la app te mandará una notificación.' : 'Cuando lo subamos te avisamos aquí en Animetrix.'),
          tgLine,
          h('button', { class: 'btn ' + (tgLine && !j.linked ? 'ghost' : 'primary') + ' lg', type: 'button', onclick: close }, 'Listo')));
      } catch (err) {
        msg.textContent = err.message; send.disabled = false; send.textContent = 'Enviar pedido';
      }
    });
    const ov = h('div', { class: 'welcome req', role: 'dialog', 'aria-modal': 'true' }, f);
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
    document.body.append(ov); document.body.classList.add('no-scroll');
    setTimeout(() => title.focus(), 250);
  }
  const requestCard = (q = '') => h('button', { class: 'req-cta', type: 'button', onclick: () => openRequest(q) },
    h('span', { class: 'req-ic' }, '📥'),
    h('span', { class: 'tg-tx' }, h('strong', {}, q ? 'Pedir “' + q + '”' : '¿No encuentras lo que buscas?'), h('span', {}, 'Pídelo y lo buscamos para agregarlo')),
    h('span', { class: 'btn ghost' }, 'Pedir'));

  /* ---------- invitación a la app (solo en la web) ---------- */
  function appBanner() {
    if (IN_APP || !/Android/i.test(navigator.userAgent)) return;
    const until = Number(store.get('app_banner_until', 0)) || 0;
    if (Date.now() < until) return;
    const close = h('button', { class: 'resume-x', type: 'button', 'aria-label': 'Cerrar' }, svg(ICON.close));
    const el = h('div', { class: 'app-banner', role: 'complementary' },
      h('img', { src: '/assets/logo.svg', alt: '', width: 40, height: 40 }),
      h('div', { class: 'app-banner-tx' }, h('strong', {}, 'Descarga la app de Animetrix'), h('span', {}, 'Sin anuncios y con avisos de estrenos')),
      h('a', { class: 'btn primary', href: '/app' }, 'Instalar'), close);
    close.addEventListener('click', () => { store.set('app_banner_until', Date.now() + 3 * 864e5); el.remove(); });
    document.body.append(el);
  }

  /* ---------- botón flotante "Volver al video" ---------- */
  function resumeBanner() {
    const lw = store.get('last_watch', null);
    if (!lw || typeof lw.url !== 'string' || !/^\/ver\?[\w=&%.-]+$/.test(lw.url) || Date.now() - lw.t > 45 * 60e3) return;
    const label = lw.title + (lw.type !== 'movie' && lw.ep ? ' · T' + lw.se + ' E' + lw.ep : '');
    const close = h('button', { class: 'resume-x', type: 'button', 'aria-label': 'Cerrar' }, svg(ICON.close));
    const el = h('div', { class: 'resume', role: 'status' },
      h('a', { class: 'resume-go', href: lw.url }, h('span', { class: 'resume-ic' }, svg(ICON.play)),
        h('span', { class: 'resume-tx' }, h('small', {}, 'Volver al video'), h('strong', {}, label))),
      close);
    close.addEventListener('click', () => { store.set('last_watch', null); el.remove(); });
    document.body.append(el);
  }

  /* ---------- arranque ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    const top = $('#topbar');
    const onScroll = () => top && top.classList.toggle('solid', window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

    const form = $('#searchForm'); const input = $('#q');
    let t;
    const go = () => { const q = input.value.trim().replace(/[<>]/g, '').slice(0, 60); if (q.length >= 2) location.href = '/#/buscar/' + encodeURIComponent(q); };
    form?.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(t); go(); });
    input?.addEventListener('input', () => { clearTimeout(t); if ($('#modal')) t = setTimeout(go, 450); });

    initIntro();
    initDrawer();
    $('#avatarBtn')?.addEventListener('click', () => $('#menuBtn')?.click());
    paintAvatar();
    if (initWatch()) return;
    if (document.body.classList.contains('legal-body')) { initContact(); resumeBanner(); return; }

    // Precarga la ficha cuando el usuario apunta o toca una tarjeta.
    const intent = (e) => {
      const a = e.target.closest && e.target.closest('a.card'); if (!a) return;
      const m = /#\/titulo\/(\w+)\/(\d+)/.exec(a.getAttribute('href') || ''); if (m) api('title', { type: m[1], tmdb: m[2] }).catch(() => {});
    };
    document.addEventListener('pointerover', intent, { passive: true });
    document.addEventListener('touchstart', intent, { passive: true });
    document.addEventListener('focusin', intent);

    const modal = $('#modal');
    modal?.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) {
        location.hash = '#' + (baseRoute || '/');
      }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal && !modal.hidden) $('[data-close]', modal)?.click(); });
    window.addEventListener('hashchange', route);
    route();
    resumeBanner();
    welcome();
    setTimeout(() => checkRequests(), 2500);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkRequests(); });
    appBanner();
  });
})();
