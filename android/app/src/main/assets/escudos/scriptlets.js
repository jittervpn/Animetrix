// Escudos: scriptlets al estilo uBlock Origin / Brave. La app lo inyecta al inicio de cada marco
// (antes que los scripts del sitio). Cada marco de otro sitio pide sus reglas a la app con una
// petición local (https://escudos.invalid/r, la responde la app sin salir a internet) y desactiva
// el código de anuncios: popunders, enlaces directos, ventanas, detectores, etc.
// Las páginas de Animetrix no se tocan (ni su video VAST).
(function () {
  'use strict';
  if (window.__axEs) return;
  window.__axEs = 1;
  var host = location.hostname;
  if (!host || /(^|\.)animetrix\.lat$/.test(host)) return;
  var r = null;
  try {
    var x = new XMLHttpRequest();
    x.open('GET', 'https://escudos.invalid/r?h=' + encodeURIComponent(host), false);
    x.send();
    if (x.status === 200) r = JSON.parse(x.responseText);
  } catch (e) { return; }
  if (!r) return;
  var W = window, D = document;

  /* ---------------------------------------------------------------- utilidades */
  function pat(s) {
    if (s == null || s === '') return null;
    var m = /^\/(.+)\/([gimsu]*)$/.exec(s);
    if (m) { try { return new RegExp(m[1], m[2]); } catch (e) { return null; } }
    return new RegExp(String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  }
  function needle(s) {          // "!texto" = todo lo que NO coincide
    var not = false;
    s = s == null ? '' : String(s);
    if (s.charAt(0) === '!') { not = true; s = s.slice(1); }
    var p = pat(s);
    return function (t) { var ok = p ? p.test(String(t)) : true; return not ? !ok : ok; };
  }
  var NADA = {};
  function val(v) {
    switch (v) {
      case 'undefined': return undefined;
      case 'null': return null;
      case 'true': return true;
      case 'false': return false;
      case 'noopFunc': return function () {};
      case 'trueFunc': return function () { return true; };
      case 'falseFunc': return function () { return false; };
      case 'emptyObj': case '{}': return {};
      case 'emptyArr': case '[]': return [];
      case "''": case '""': case 'emptyStr': return '';
      case 'yes': case 'no': return v;
    }
    if (/^-?\d+(\.\d+)?$/.test(v)) { var n = Number(v); if (Math.abs(n) <= 0x7FFF) return n; }
    return NADA;
  }
  function stop() { return new ReferenceError('Escudos'); }
  // Define una propiedad al final de una cadena "a.b.c", aunque a o b todavía no existan.
  function enCadena(cadena, descriptor) {
    var partes = String(cadena).split('.');
    (function trampa(obj, i) {
      var prop = partes[i];
      if (i === partes.length - 1) {
        try { Object.defineProperty(obj, prop, descriptor(obj, prop)); } catch (e) {}
        return;
      }
      var actual;
      try { actual = obj[prop]; } catch (e) { return; }
      if (actual instanceof Object) { trampa(actual, i + 1); return; }
      try {
        Object.defineProperty(obj, prop, {
          configurable: true,
          get: function () { return actual; },
          set: function (v) { actual = v; if (v instanceof Object) trampa(v, i + 1); }
        });
      } catch (e) {}
    })(W, 0);
  }
  function senuelo() {          // ventana falsa: el script de anuncios cree que se abrió y no reintenta
    var doc = { write: function () {}, writeln: function () {}, open: function () {}, close: function () {} };
    return { closed: false, opener: null, document: doc, location: { href: '', replace: function () {}, assign: function () {} },
      close: function () { this.closed = true; }, focus: function () {}, blur: function () {}, postMessage: function () {} };
  }
  function bloquearVentanas(cond) {
    var orig = W.open;
    W.open = function (u) {
      try { if (cond(u == null ? '' : String(u))) return senuelo(); } catch (e) {}
      return orig.apply(this, arguments);
    };
  }
  function temporizador(nombre, nd, demora) {
    if (!nd && !demora) return;
    var n = needle(nd || ''), neg = demora && String(demora).charAt(0) === '!';
    var ms = demora ? parseInt(String(demora).replace('!', ''), 10) : NaN;
    var orig = W[nombre];
    W[nombre] = function (fn, t) {
      try {
        var hit = n(typeof fn === 'function' ? fn.toString() : String(fn));
        if (hit && !isNaN(ms)) hit = ((t | 0) === ms) !== neg;
        if (hit) return 0;
      } catch (e) {}
      return orig.apply(this, arguments);
    };
  }

  /* ---------------------------------------------------------------- scriptlets */
  var lib = {
    'abort-on-property-read': function (c) {
      enCadena(c, function () { return { configurable: true, get: function () { throw stop(); }, set: function () {} }; });
    },
    'abort-on-property-write': function (c) {
      enCadena(c, function (o, p) {
        var v; try { v = o[p]; } catch (e) {}
        return { configurable: true, get: function () { return v; }, set: function () { throw stop(); } };
      });
    },
    'abort-current-script': function (c, nd) {
      var t = pat(nd);
      var revisar = function () {
        var s = D.currentScript;
        if (!s) return;
        var txt = s.src ? s.src : (s.textContent || '');
        if (!t || t.test(txt)) throw stop();
      };
      enCadena(c, function (o, p) {
        var v; try { v = o[p]; } catch (e) {}
        return { configurable: true, get: function () { revisar(); return v; }, set: function (n) { revisar(); v = n; } };
      });
    },
    'set-constant': function (c, v) {
      var k = val(v);
      if (k === NADA) return;
      enCadena(c, function () { return { configurable: false, get: function () { return k; }, set: function () {} }; });
    },
    'addEventListener-defuser': function (tipo, nd) {
      var tp = pat(tipo), np = pat(nd), orig = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (t, h) {
        try { if ((!tp || tp.test(t)) && (!np || np.test(String(h)))) return; } catch (e) {}
        return orig.apply(this, arguments);
      };
    },
    'no-setTimeout-if': function (nd, d) { temporizador('setTimeout', nd, d); },
    'no-setInterval-if': function (nd, d) { temporizador('setInterval', nd, d); },
    'no-window-open-if': function (nd) { var n = needle(nd || ''); bloquearVentanas(function (u) { return n(u); }); },
    'noeval': function () { W.eval = function () {}; },
    'nowebrtc': function () {
      var f = function () { throw stop(); };
      ['RTCPeerConnection', 'webkitRTCPeerConnection'].forEach(function (k) { if (W[k]) W[k] = f; });
    },
    'popads-dummy': function () {
      ['PopAds', 'popns'].forEach(function (k) { try { Object.defineProperty(W, k, { value: {}, writable: false }); } catch (e) {} });
    },
    'remove-attr': function (attrs, sel) {
      var lista = String(attrs || '').split(/\s*\|\s*/).filter(Boolean);
      if (!lista.length) return;
      var q = sel || lista.map(function (a) { return '[' + a + ']'; }).join(',');
      var pendiente = false;
      var correr = function () {
        pendiente = false;
        try { D.querySelectorAll(q).forEach(function (el) { lista.forEach(function (a) { el.removeAttribute(a); }); }); } catch (e) {}
      };
      var luego = function () { if (!pendiente) { pendiente = true; setTimeout(correr, 50); } };
      D.addEventListener('DOMContentLoaded', correr);
      try { new MutationObserver(luego).observe(D.documentElement, { childList: true, subtree: true }); } catch (e) {}
    },
    'no-fetch-if': function (nd) {
      if (!nd || !W.fetch) return;
      var n = needle(String(nd).replace(/^url:/, '')), orig = W.fetch;
      W.fetch = function (u) {
        try {
          var url = typeof u === 'string' ? u : (u && u.url) || '';
          if (n(url)) return Promise.resolve(new Response('', { status: 200 }));
        } catch (e) {}
        return orig.apply(this, arguments);
      };
    }
  };
  var alias = {
    aopr: 'abort-on-property-read', aopw: 'abort-on-property-write', acs: 'abort-current-script',
    acis: 'abort-current-script', 'abort-current-inline-script': 'abort-current-script',
    set: 'set-constant', aeld: 'addEventListener-defuser', nostif: 'no-setTimeout-if',
    'setTimeout-defuser': 'no-setTimeout-if', nosiif: 'no-setInterval-if', 'setInterval-defuser': 'no-setInterval-if',
    nowoif: 'no-window-open-if', 'window.open-defuser': 'no-window-open-if', 'noeval-silent': 'noeval',
    ra: 'remove-attr'
  };
  function partir(cuerpo) {          // "nombre, a, b\, c" → ['nombre', 'a', 'b, c']
    var out = [], cur = '';
    for (var i = 0; i < cuerpo.length; i++) {
      var ch = cuerpo.charAt(i);
      if (ch === '\\' && cuerpo.charAt(i + 1) === ',') { cur += ','; i++; continue; }
      if (ch === ',') { out.push(cur); cur = ''; continue; }
      cur += ch;
    }
    out.push(cur);
    return out.map(function (s) {
      s = s.trim();
      var q = s.charAt(0);
      if ((q === '"' || q === "'" || q === '`') && s.length > 1 && s.charAt(s.length - 1) === q) s = s.slice(1, -1);
      return s;
    });
  }

  /* ---------------------------------------------------------------- aplicar */
  if (r.css) {
    try {
      var st = D.createElement('style');
      st.textContent = r.css;
      var poner = function () {
        var padre = D.head || D.documentElement;
        if (!padre) return false;
        padre.appendChild(st);
        return true;
      };
      // Al inicio puede que todavía no exista <html>: se espera a que aparezca.
      if (!poner()) {
        var mo = new MutationObserver(function () { if (poner()) mo.disconnect(); });
        mo.observe(D, { childList: true, subtree: true });
      }
    } catch (e) {}
  }
  (r.sl || []).forEach(function (cuerpo) {
    try {
      var a = partir(cuerpo), nombre = a.shift().replace(/\.js$/, '');
      var fn = lib[alias[nombre] || nombre];
      if (fn) fn.apply(null, a);
    } catch (e) {}
  });
  // En el reproductor, ningún sitio de terceros abre ventanas (popunders / enlaces directos):
  // reciben una ventana falsa y no insisten.
  if (r.p) bloquearVentanas(function () { return true; });
})();
