// v3 (nombre nuevo: /assets se guarda en caché un año). Si se cambia, publicarlo con otro nombre.
// Marca la página como "dentro de la app" antes de pintarse (evita parpadeos de elementos web).
if (/AnimetrixApp\//.test(navigator.userAgent)) document.documentElement.classList.add('in-app');
if (/AnimetrixCine\//.test(navigator.userAgent)) document.documentElement.classList.add('has-cine');
// Intro animada al abrir la app: solo en el inicio y una vez por apertura (sessionStorage se borra al cerrar la app).
try {
  if (/AnimetrixApp\//.test(navigator.userAgent) && location.pathname === '/' && /^(#\/?)?$/.test(location.hash) && !sessionStorage.getItem('ax_intro')) {
    document.documentElement.classList.add('intro-on');
    sessionStorage.setItem('ax_intro', '1');
  }
} catch (e) { /* sin almacenamiento: sin intro */ }
// Diseño navideño: del 1 de diciembre al 1 de enero (fecha del celular). Del 31 al 1, además, Año Nuevo.
// Para verlo fuera de fecha: ?navidad=1 (se recuerda hasta cerrar) y ?navidad=0 para quitarlo.
(function () {
  var force = null;
  try {
    var q = /[?&]navidad=([01])/.exec(location.search);
    if (q) sessionStorage.setItem('ax_navidad', q[1]);
    force = sessionStorage.getItem('ax_navidad');
  } catch (e) { /* sin almacenamiento */ }
  var d = new Date(), m = d.getMonth(), day = d.getDate();
  var on = force ? force === '1' : (m === 11 || (m === 0 && day === 1));
  if (!on) return;
  var c = document.documentElement.classList;
  c.add('navidad');
  if ((m === 11 && day === 31) || (m === 0 && day === 1)) c.add('anio-nuevo');
})();
