// v2 (nombre nuevo: /assets se guarda en caché un año). Si se cambia, publicarlo con otro nombre.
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
