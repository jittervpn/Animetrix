#!/usr/bin/env python3
"""
Compila las listas de filtros (formato Adblock Plus / uBlock Origin, las mismas que usa Brave)
en archivos compactos para los "Escudos" de la app Android (android/app/src/main/assets/escudos/).

  python3 tools/escudos/compilar.py              # descarga las listas y compila
  python3 tools/escudos/compilar.py --local DIR  # usa listas ya descargadas (DIR/<nombre>.txt)

Salida (una entrada por línea, UTF-8):
  hosts.txt       dominios bloqueados (||dominio^), también sus subdominios
  malware.txt     dominios maliciosos (URLhaus, uBO badware): se bloquean incluso en modo suave
  excepciones.txt dominios permitidos (@@||dominio^ y los propios de Animetrix)
  patrones.txt    <token>\t<regex> (bloqueo) o !<token>\t<regex> (excepción) para reglas con ruta
  cosmeticos.txt  <dominio>\t<selector CSS>, ... (elementos a ocultar en ese sitio)
  scriptlets.txt  <dominio>\t<regla>\x1f<regla>... (scriptlets de uBlock/Brave: desactivan el código de los
                  anuncios —popunders, enlaces directos, ventanas— dentro de ese sitio)
  version.txt     fecha y cantidad de reglas
Si una lista no se puede descargar, se sigue con las demás (y si fallan todas, no se toca nada).
"""
import datetime, json, os, re, sys, urllib.request

LISTAS = {
    'easylist':        ('ads',     'https://easylist.to/easylist/easylist.txt'),
    'easyprivacy':     ('ads',     'https://easylist.to/easylist/easyprivacy.txt'),
    'easylistspanish': ('ads',     'https://easylist-downloads.adblockplus.org/easylistspanish.txt'),
    'ubo-filters':     ('ads',     'https://ublockorigin.github.io/uAssets/filters/filters.txt'),
    'ubo-badware':     ('malware', 'https://ublockorigin.github.io/uAssets/filters/badware.txt'),
    'urlhaus':         ('malware', 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-ag-online.txt'),
    'pgl':             ('ads',     'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext'),
}
# Espejos en GitHub por si el sitio principal no responde.
ESPEJOS = {
    'easylist':    'https://raw.githubusercontent.com/easylist/easylist/gh-pages/easylist.txt',
    'easyprivacy': 'https://raw.githubusercontent.com/easylist/easylist/gh-pages/easyprivacy.txt',
    'ubo-filters': 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt',
    'ubo-badware': 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/badware.txt',
}

# Nunca se bloquean: Animetrix, sus servicios y lo que los reproductores necesitan para arrancar.
PERMITIDOS = [
    'animetrix.lat', 'animetrixlat.vercel.app', 'inkaflix.space', 'jitterxcloud.dev', 'supabase.co',
    'themoviedb.org', 'tmdb.org', 'image.tmdb.org',
    # Google IMA: los reproductores que lo usan se quedan esperando su script si se bloquea.
    'imasdk.googleapis.com',
    # Bibliotecas comunes de los reproductores (no son anuncios).
    'cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'unpkg.com', 'ajax.googleapis.com', 'fonts.googleapis.com', 'fonts.gstatic.com',
    'gstatic.com', 'jwpcdn.com', 'jwplayer.com',
]

# Opciones de red que entendemos. Las reglas con otras opciones (p. ej. $domain=, $csp, $redirect,
# $removeparam, $popup) se saltan: son de un sitio concreto o necesitan un motor más complejo.
OPC_OK = {'third-party', '3p', 'script', 'image', 'xmlhttprequest', 'xhr', 'subdocument', 'frame',
          'stylesheet', 'css', 'object', 'ping', 'websocket', 'other', 'all', 'important', 'font'}
HOST_RE = re.compile(r'^[a-z0-9.-]+\.[a-z]{2,}$')
TOKEN_RE = re.compile(r'[a-z0-9%]{3,}')

def bajar(nombre, url):
    for u in (url, ESPEJOS.get(nombre)):
        if not u: continue
        try:
            req = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 AnimetrixEscudos/1'})
            with urllib.request.urlopen(req, timeout=60) as r:
                t = r.read().decode('utf-8', 'replace')
            if t.count('\n') > 50: return t
        except Exception as e:
            print(f'  {nombre}: {u} -> {e}', file=sys.stderr)
    return None

def opciones(regla):
    """Separa 'cuerpo$opc1,opc2' (el $ final que no es parte de una regex)."""
    if regla.startswith('/') and regla.endswith('/'): return regla, []
    i = regla.rfind('$')
    if i <= 0: return regla, []
    cuerpo, opc = regla[:i], regla[i+1:]
    if '/' in opc and not opc.startswith('domain='): return regla, []
    return cuerpo, [o.strip().lower() for o in opc.split(',') if o.strip()]

def a_regex(cuerpo):
    """Patrón Adblock Plus -> regex de Java (sin anclas especiales de uBO)."""
    if cuerpo.startswith('/') and cuerpo.endswith('/') and len(cuerpo) > 2:
        return None  # regex crudas: se saltan (suelen ser costosas)
    r = ''
    if cuerpo.startswith('||'):
        r = r'^[a-z][a-z0-9+.-]*://([^/?#]*\.)?'; cuerpo = cuerpo[2:]
    elif cuerpo.startswith('|'):
        r = '^'; cuerpo = cuerpo[1:]
    fin = ''
    if cuerpo.endswith('|'): fin = '$'; cuerpo = cuerpo[:-1]
    for ch in cuerpo:
        if ch == '*': r += '.*'
        elif ch == '^': r += r'(?:[^a-z0-9_.%-]|$)'
        else: r += re.escape(ch)
    return r + fin

def token_de(cuerpo):
    """Token más largo sin comodines: sirve de índice (como el motor de Brave/uBO)."""
    limpio = cuerpo.lower().lstrip('|')
    partes = re.split(r'[*^|]', limpio)
    mejor = ''
    for p in partes:
        for t in TOKEN_RE.findall(p):
            if len(t) > len(mejor) and t not in ('http', 'https', 'www', 'com'):
                mejor = t
    return mejor

def compilar(textos):
    hosts, malware, excep = set(), set(), set(PERMITIDOS)
    patrones, cosm = [], {}
    sl, sl_exc = {}, {}
    for nombre, (tipo, texto) in textos.items():
        for linea in texto.splitlines():
            l = linea.strip()
            if not l or l[0] in '![' or l.startswith('#'):
                # Formato hosts (0.0.0.0 dominio) por si alguna lista lo usa.
                continue
            # --- Scriptlets: dominio1,dominio2##+js(nombre, arg1, arg2)  /  dominio#@#+js(...) = excepción
            m = re.match(r'^([^#]*)#(@?)#\+js\((.*)\)$', l)
            if m:
                doms, ex, cuerpo = m.groups()
                if not doms: continue          # genéricos: no se usan (podrían romper reproductores)
                for d in doms.split(','):
                    d = d.strip().lower()
                    if not d or d[0] in '~!' or '/' in d: continue
                    (sl_exc if ex else sl).setdefault(d, []).append(cuerpo.strip())
                continue
            # --- Ocultar elementos: dominio1,dominio2##selector
            if '##' in l and '#@#' not in l and '##+js' not in l and '##^' not in l:
                doms, sel = l.split('##', 1)
                if not doms or not sel or ':' in sel and ':-abp' in sel: continue
                if any(x in sel for x in (':has-text', ':xpath', ':matches-', ':upward', ':remove', ':style', ':watch-attr', ':min-text', ':others', ':-abp')):
                    continue
                for d in doms.split(','):
                    d = d.strip().lower()
                    if not d or d.startswith('~') or '*' in d or '/' in d: continue
                    cosm.setdefault(d, set()).add(sel)
                continue
            if '#@#' in l or '#?#' in l or '#$#' in l or '##+js' in l or '#%#' in l: continue
            exc = l.startswith('@@')
            if exc: l = l[2:]
            cuerpo, opc = opciones(l)
            if any(o.split('=')[0].lstrip('~') not in OPC_OK for o in opc): continue
            if any(o.startswith('~') for o in opc): continue
            cuerpo = cuerpo.lower()
            m = re.fullmatch(r'\|\|([a-z0-9.-]+)\^?\|?', cuerpo)
            if m and HOST_RE.match(m.group(1)):
                h = m.group(1)
                if exc: excep.add(h)
                elif tipo == 'malware': malware.add(h)
                else: hosts.add(h)
                continue
            # De las listas de malware solo se usan los dominios: sus reglas con ruta son direcciones
            # sueltas de descargas maliciosas (URLhaus trae ~120.000) y ocuparían mucha memoria.
            if tipo == 'malware': continue
            if not cuerpo or len(cuerpo) < 4: continue
            tok = token_de(cuerpo)
            if not tok: continue          # sin token no se puede indexar (sería lento): se salta
            rx = a_regex(cuerpo)
            if not rx: continue
            try: re.compile(rx)
            except re.error: continue
            patrones.append(('!' if exc else '') + tok + '\t' + rx)
    # Un dominio permitido gana; un malicioso no hace falta repetirlo en la lista normal.
    hosts -= malware
    for p in PERMITIDOS:
        hosts = {h for h in hosts if h != p and not h.endswith('.' + p)}
        malware = {h for h in malware if h != p and not h.endswith('.' + p)}
    for d, ex in sl_exc.items():
        if d not in sl: continue
        if '' in ex: del sl[d]; continue    # #@#+js() desactiva todos los scriptlets del sitio
        sl[d] = [c for c in sl[d] if c not in ex]
    sl = {d: list(dict.fromkeys(v)) for d, v in sl.items() if v}
    return hosts, malware, excep, sorted(set(patrones)), cosm, sl

def main():
    args = sys.argv[1:]
    raiz = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    salida = os.path.join(raiz, 'android', 'app', 'src', 'main', 'assets', 'escudos')
    textos = {}
    for nombre, (tipo, url) in LISTAS.items():
        if args[:1] == ['--local']:
            p = os.path.join(args[1], nombre + '.txt')
            t = open(p, encoding='utf-8', errors='replace').read() if os.path.exists(p) else None
            if t is not None and t.count('\n') <= 50: t = None
        else:
            t = bajar(nombre, url)
        print(f'{nombre}: {"ok, " + str(t.count(chr(10))) + " líneas" if t else "no disponible"}')
        if t: textos[nombre] = (tipo, t)
    if not textos:
        print('Ninguna lista disponible: se dejan los filtros que ya estaban.'); return
    hosts, malware, excep, patrones, cosm, sl = compilar(textos)
    os.makedirs(salida, exist_ok=True)
    def escribir(n, lineas):
        with open(os.path.join(salida, n), 'w', encoding='utf-8') as f:
            f.write('\n'.join(lineas) + '\n')
    escribir('hosts.txt', sorted(hosts))
    escribir('malware.txt', sorted(malware))
    escribir('excepciones.txt', sorted(excep))
    escribir('patrones.txt', patrones)
    escribir('cosmeticos.txt', [d + '\t' + ','.join(sorted(s)) for d, s in sorted(cosm.items())])
    escribir('scriptlets.txt', [d + '\t' + '\x1f'.join(v) for d, v in sorted(sl.items()) if '\n' not in ''.join(v)])
    info = {'fecha': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d'), 'listas': sorted(textos),
            'hosts': len(hosts), 'malware': len(malware), 'excepciones': len(excep),
            'patrones': len(patrones), 'sitios_cosmeticos': len(cosm),
            'sitios_scriptlets': len(sl), 'scriptlets': sum(len(v) for v in sl.values())}
    escribir('version.txt', [json.dumps(info, ensure_ascii=False)])
    print(json.dumps(info, ensure_ascii=False))

if __name__ == '__main__':
    main()
