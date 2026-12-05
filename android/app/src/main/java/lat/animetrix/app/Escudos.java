package lat.animetrix.app;

import android.content.Context;
import android.net.Uri;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * "Escudos": bloqueador de anuncios al estilo Brave, con las mismas listas de filtros
 * (EasyList, EasyPrivacy, EasyList Spanish, uBlock Origin, uBO Badware, URLhaus y Peter Lowe).
 * tools/escudos/compilar.py las convierte en assets/escudos/*.txt al compilar la app.
 *
 * Para no gastar memoria (hay celulares que ya andan justos), las listas se guardan como bloques
 * de texto ordenados y se buscan con búsqueda binaria; las reglas con ruta se compilan recién la
 * primera vez que una dirección las necesita. En total ocupan unos 3 MB.
 *
 * Qué NO se bloquea nunca (lo decide MainActivity): Animetrix y lo que pide su propia página
 * (el video VAST), los datos del video que se está viendo y las páginas de los reproductores.
 */
final class Escudos {
    private Escudos() {}

    private static volatile boolean listo;
    private static byte[] hosts, malware, excepciones, cosmeticos, patronesBlob, scriptlets;
    private static int[] hostsIdx, malwareIdx, excepcionesIdx, cosmeticosIdx, scriptletsIdx;
    private static String libreria = "";
    /** token → posiciones (en patronesBlob) de las reglas con ese token; negativas = excepción. */
    private static Map<String, int[]> patrones;
    private static final ConcurrentHashMap<Integer, Pattern> compiladas = new ConcurrentHashMap<>();
    private static final Pattern TOKEN = Pattern.compile("[a-z0-9%]{3,}");
    private static String version = "";

    /** Carga las listas en segundo plano (al abrir la app). Hasta que termina, no bloquea nada nuevo. */
    static void cargar(Context c) {
        if (listo) return;
        final Context app = c.getApplicationContext();
        Thread t = new Thread(() -> {
            try {
                byte[] h = leer(app, "hosts.txt"), m = leer(app, "malware.txt"), e = leer(app, "excepciones.txt");
                byte[] co = leer(app, "cosmeticos.txt"), pa = leer(app, "patrones.txt"), sl = leer(app, "scriptlets.txt");
                int[] hi = indice(h), mi = indice(m), ei = indice(e), ci = indice(co), si = indice(sl);
                Map<String, int[]> pm = indicePatrones(pa);
                synchronized (Escudos.class) {
                    hosts = h; hostsIdx = hi; malware = m; malwareIdx = mi; excepciones = e; excepcionesIdx = ei;
                    cosmeticos = co; cosmeticosIdx = ci; patronesBlob = pa; patrones = pm;
                    scriptlets = sl; scriptletsIdx = si;
                    try { version = new String(leer(app, "version.txt"), StandardCharsets.UTF_8).trim(); } catch (Exception ignored) {}
                    listo = true;
                }
            } catch (Throwable ignored) { /* sin listas: queda el bloqueador básico de AdBlocker */ }
        }, "escudos");
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    static boolean listo() { return listo; }

    /** Librería de scriptlets (assets/escudos/scriptlets.js) para inyectar al inicio de cada marco. */
    static String libreria(Context c) {
        if (libreria.isEmpty()) {
            try { libreria = new String(leer(c.getApplicationContext(), "scriptlets.js"), StandardCharsets.UTF_8); } catch (Exception ignored) {}
        }
        return libreria;
    }

    /**
     * Respuesta para un marco de otro sitio: {"css": "...", "sl": ["aopr, x", ...], "p": 1}.
     * "sl" son los scriptlets de uBlock para ese sitio (y sus dominios padres, y "sitio.*");
     * "p" = estamos en el reproductor: ese sitio no puede abrir ventanas.
     */
    static String reglasJson(String host, boolean enReproductor) {
        org.json.JSONObject o = new org.json.JSONObject();
        try {
            if (listo && host != null && !host.isEmpty() && host.length() <= 253) {
                String h = host.toLowerCase(Locale.ROOT);
                String css = css(h);
                if (!css.isEmpty()) o.put("css", css);
                org.json.JSONArray sl = new org.json.JSONArray();
                java.util.LinkedHashSet<String> vistos = new java.util.LinkedHashSet<>();
                for (String d = h; d != null; d = padre(d)) {
                    agregar(vistos, valor(scriptlets, scriptletsIdx, d));
                    int punto = d.lastIndexOf('.');
                    if (punto > 0) agregar(vistos, valor(scriptlets, scriptletsIdx, d.substring(0, punto) + ".*"));
                }
                for (String r : vistos) sl.put(r);
                if (sl.length() > 0) o.put("sl", sl);
            }
            if (enReproductor) o.put("p", 1);
        } catch (Exception ignored) {}
        return o.toString();
    }

    private static void agregar(java.util.Set<String> out, String reglas) {
        if (reglas == null) return;
        for (String r : reglas.split("\u001f")) if (!r.isEmpty()) out.add(r);
    }
    static String version() { return version; }

    /**
     * ¿Se bloquea esta dirección?
     * @param soloMalware modo suave: solo dominios maliciosos (los anuncios comunes pasan).
     */
    static boolean bloquea(Uri u, boolean soloMalware) {
        if (!listo || u == null) return false;
        String host = u.getHost();
        if (host == null || host.isEmpty()) return false;
        host = host.toLowerCase(Locale.ROOT);
        if (enLista(excepciones, excepcionesIdx, host)) return false;
        if (enLista(malware, malwareIdx, host)) return true;
        if (soloMalware) return false;
        if (enLista(hosts, hostsIdx, host)) return true;
        return porPatron(u.toString().toLowerCase(Locale.ROOT));
    }

    /** ¿Es un dominio malicioso (se bloquea incluso documentos y en modo suave)? */
    static boolean esMalware(String host) {
        if (!listo || host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        return !enLista(excepciones, excepcionesIdx, h) && enLista(malware, malwareIdx, h);
    }

    /** CSS que oculta los anuncios conocidos de ese sitio (reglas "sitio##selector"), o "" si no hay. */
    static String css(String host) {
        if (!listo || host == null || host.isEmpty()) return "";
        String h = host.toLowerCase(Locale.ROOT);
        StringBuilder out = new StringBuilder();
        // El sitio y sus dominios padres (ej.: player.ejemplo.com → ejemplo.com).
        for (String d = h; d != null; d = padre(d)) {
            String sels = valor(cosmeticos, cosmeticosIdx, d);
            if (sels == null) continue;
            // Una regla por selector: si alguno no es válido en este navegador, los demás siguen funcionando.
            for (String s : partirSelectores(sels)) out.append(s).append("{display:none!important}\n");
            if (out.length() > 60_000) break;
        }
        return out.toString();
    }

    /* --------------------------------------------------------------- búsqueda */

    /** ¿El host o alguno de sus dominios padres está en la lista? */
    private static boolean enLista(byte[] blob, int[] idx, String host) {
        if (blob == null) return false;
        for (String d = host; d != null; d = padre(d)) if (buscar(blob, idx, d, false) >= 0) return true;
        return false;
    }

    private static String padre(String d) {
        int i = d.indexOf('.');
        if (i < 0) return null;
        String p = d.substring(i + 1);
        return p.indexOf('.') < 0 ? null : p;   // no se sube hasta el dominio de primer nivel (.com)
    }

    /** Valor de una línea "clave\tvalor" con esa clave, o null. */
    private static String valor(byte[] blob, int[] idx, String clave) {
        int pos = buscar(blob, idx, clave, true);
        if (pos < 0) return null;
        int ini = pos + clave.getBytes(StandardCharsets.UTF_8).length + 1;
        int fin = ini;
        while (fin < blob.length && blob[fin] != '\n') fin++;
        return new String(blob, ini, fin - ini, StandardCharsets.UTF_8);
    }

    /**
     * Búsqueda binaria en un bloque de líneas ordenadas. Devuelve dónde empieza la línea o -1.
     * @param conTab la línea es "clave\tvalor" (se compara solo la clave).
     */
    private static int buscar(byte[] blob, int[] idx, String clave, boolean conTab) {
        if (blob == null || idx == null) return -1;
        byte[] k = clave.getBytes(StandardCharsets.UTF_8);
        int lo = 0, hi = idx.length - 1;
        while (lo <= hi) {
            int mid = (lo + hi) >>> 1;
            int c = comparar(blob, idx[mid], k, conTab);
            if (c == 0) return idx[mid];
            if (c < 0) lo = mid + 1; else hi = mid - 1;
        }
        return -1;
    }

    private static int comparar(byte[] blob, int ini, byte[] k, boolean conTab) {
        int i = 0;
        while (true) {
            int p = ini + i;
            boolean finLinea = p >= blob.length || blob[p] == '\n' || (conTab && blob[p] == '\t');
            if (i >= k.length) return finLinea ? 0 : 1;
            if (finLinea) return -1;
            int a = blob[p] & 0xff, b = k[i] & 0xff;
            if (a != b) return a - b;
            i++;
        }
    }

    /* --------------------------------------------------------------- patrones */

    private static boolean porPatron(String url) {
        Map<String, int[]> pm = patrones;
        if (pm == null) return false;
        boolean bloqueo = false;
        List<Integer> excep = null;
        Matcher m = TOKEN.matcher(url);
        while (m.find()) {
            int[] reglas = pm.get(m.group());
            if (reglas == null) continue;
            for (int r : reglas) {
                if (r < 0) { if (excep == null) excep = new ArrayList<>(); excep.add(-r - 1); }
                else if (!bloqueo && coincide(r, url)) bloqueo = true;
            }
        }
        if (!bloqueo) return false;
        if (excep != null) for (int r : excep) if (coincide(r, url)) return false;
        return true;
    }

    private static boolean coincide(int pos, String url) {
        Pattern p = compiladas.get(pos);
        if (p == null) {
            int fin = pos;
            while (fin < patronesBlob.length && patronesBlob[fin] != '\n') fin++;
            try { p = Pattern.compile(new String(patronesBlob, pos, fin - pos, StandardCharsets.UTF_8)); }
            catch (Exception e) { p = Pattern.compile("(?!)"); }   // regla inválida: nunca coincide
            compiladas.put(pos, p);
        }
        return p.matcher(url).find();
    }

    /** Líneas "token\tregex" o "!token\tregex" → índice por token (excepciones con posición negativa). */
    private static Map<String, int[]> indicePatrones(byte[] blob) {
        HashMap<String, List<Integer>> tmp = new HashMap<>();
        int i = 0;
        while (i < blob.length) {
            int tab = i;
            while (tab < blob.length && blob[tab] != '\t' && blob[tab] != '\n') tab++;
            if (tab >= blob.length || blob[tab] != '\t') { i = tab + 1; continue; }
            boolean exc = blob[i] == '!';
            String tok = new String(blob, exc ? i + 1 : i, tab - (exc ? i + 1 : i), StandardCharsets.UTF_8);
            int rx = tab + 1;
            tmp.computeIfAbsent(tok, x -> new ArrayList<>()).add(exc ? -rx - 1 : rx);
            int fin = rx;
            while (fin < blob.length && blob[fin] != '\n') fin++;
            i = fin + 1;
        }
        HashMap<String, int[]> out = new HashMap<>(tmp.size() * 2);
        for (Map.Entry<String, List<Integer>> e : tmp.entrySet()) {
            List<Integer> l = e.getValue();
            int[] a = new int[l.size()];
            for (int j = 0; j < a.length; j++) a[j] = l.get(j);
            out.put(e.getKey(), a);
        }
        return out;
    }

    /* --------------------------------------------------------------- utilidades */

    private static byte[] leer(Context c, String nombre) throws Exception {
        try (InputStream in = c.getAssets().open("escudos/" + nombre)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(1024, in.available()));
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    /** Posición de inicio de cada línea no vacía. */
    private static int[] indice(byte[] blob) {
        int n = 0;
        for (int i = 0; i < blob.length; i++) if ((i == 0 || blob[i - 1] == '\n') && blob[i] != '\n') n++;
        int[] idx = new int[n];
        int j = 0;
        for (int i = 0; i < blob.length; i++) if ((i == 0 || blob[i - 1] == '\n') && blob[i] != '\n') idx[j++] = i;
        return idx;
    }

    /** Separa "a,b[x='1,2'],c" por las comas de primer nivel (no las de dentro de [] o ()). */
    private static List<String> partirSelectores(String s) {
        List<String> out = new ArrayList<>();
        int nivel = 0, ini = 0;
        char comilla = 0;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (comilla != 0) { if (ch == comilla) comilla = 0; continue; }
            if (ch == '"' || ch == '\'') comilla = ch;
            else if (ch == '[' || ch == '(') nivel++;
            else if (ch == ']' || ch == ')') nivel--;
            else if (ch == ',' && nivel == 0) { add(out, s.substring(ini, i)); ini = i + 1; }
        }
        add(out, s.substring(ini));
        return out;
    }

    private static void add(List<String> l, String sel) {
        sel = sel.trim();
        if (!sel.isEmpty() && sel.indexOf('{') < 0 && sel.indexOf('}') < 0 && sel.indexOf('<') < 0) l.add(sel);
    }
}
