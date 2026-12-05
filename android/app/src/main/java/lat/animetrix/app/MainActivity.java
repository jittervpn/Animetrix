package lat.animetrix.app;

import android.annotation.SuppressLint;
import android.Manifest;
import android.app.Activity;
import androidx.activity.ComponentActivity;
import androidx.compose.ui.platform.ComposeView;
import lat.animetrix.app.studio.StudioScreens;
import lat.animetrix.app.studio.adblock.AdBlockerEngine;
import android.app.AlertDialog;
import android.app.PictureInPictureParams;
import android.util.Rational;
import android.content.pm.PackageManager;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.util.Locale;

/**
 * Animetrix para Android.
 * Seguridad:
 *  - Solo abre https://animetrix.lat (y www). Cualquier otro sitio que intente
 *    cargarse en la app (anuncios, redirecciones) se bloquea.
 *  - Ventanas emergentes bloqueadas, enlaces intent:// / market:// bloqueados.
 *  - Bloqueo de anuncios a nivel de red (también dentro del reproductor).
 *  - Sin acceso a archivos, sin contenido mixto. Único canal JavaScript→Android: el aviso
 *    "el video arrancó" (axPlay), que solo acepta ese texto y no devuelve datos.
 *  - Sin permisos de cámara/micrófono/ubicación, solo HTTPS, Navegación Segura activa.
 */
public class MainActivity extends ComponentActivity {

    private static final String HOME = "https://www.animetrix.lat/";
    private static final String TELEGRAM = "https://t.me/animetrixlat";
    private static final int REQ_NATIVE = 7301;
    private String nativeNext = null;   // /ver del siguiente episodio, mientras el reproductor nativo está abierto

    private WebView web;
    private ProgressBar progress;
    private View offline;
    private FrameLayout root;
    private View loader;
    private boolean firstPageShown;

    private View fullscreenView;
    private VideoFit.Holder fullscreenHolder;
    private WebChromeClient.CustomViewCallback fullscreenCallback;

    private AdBanner banner;
    private String crashUrl;

    /* Guardia de memoria: algunos reproductores acumulan memoria al pausar/reanudar hasta que Android
       cierra la app (LOW_MEMORY con 1,6 GB en un moto g05). Mientras se ve un video, la app mide su
       propio consumo y, si se acerca al límite, recarga el reproductor para liberarla. */
    private final android.os.Handler memHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private long memLimitKb, memPeakKb, memQuietUntil, memBaseAvailKb;
    private boolean memRunning;
    private final Runnable memCheck = new Runnable() {
        @Override public void run() {
            memRunning = false;
            if (!onPlayer || web == null || isFinishing()) return;
            long rss = rssKb();
            if (rss > memPeakKb) memPeakKb = rss;
            long now = System.currentTimeMillis();
            // Memoria libre del celular entero: si Android está por quedarse sin memoria, también se actúa.
            android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
            android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo(); am.getMemoryInfo(mi);
            // El reproductor corre en otro proceso: lo que se llena es la memoria libre del celular
            // (en un moto g05 bajó ~13 MB/s con "Free vip" hasta que Android cerró la app con ~370 MB libres).
            long availKb = mi.availMem / 1024, minFreeKb = Math.max(mi.threshold / 1024 + 300_000L, 600_000L);
            if (availKb > memBaseAvailKb) memBaseAvailKb = availKb;
            boolean draining = memBaseAvailKb - availKb > 450_000L;   // perdió más de 450 MB desde que empezó el video
            CrashReport.sample(MainActivity.this, rss, availKb);
            if ((rss > memLimitKb || mi.lowMemory || availKb < minFreeKb || draining) && now > memQuietUntil) {
                memQuietUntil = now + 25_000;   // dar tiempo a que baje antes de volver a medir
                memBaseAvailKb = 0;             // nueva referencia después de recargar
                String url = web.getUrl();
                CrashReport.memoryNow(MainActivity.this, "guard", rss, memLimitKb, url);
                if (fullscreenView != null) exitFullscreen();
                web.reload();
            }
            memRunning = true;
            memHandler.postDelayed(this, 1000);
        }
    };

    private void memWatch(boolean on) {
        memHandler.removeCallbacks(memCheck);
        memRunning = false;
        if (on && onPlayer) {
            if (memLimitKb == 0) {
                android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
                android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo(); am.getMemoryInfo(mi);
                long total = mi.totalMem / 1024;   // KB
                memLimitKb = Math.max(600_000L, Math.min(2_000_000L, total / 3));
            }
            memRunning = true;
            memHandler.postDelayed(memCheck, 1000);
        }
    }

    /** Memoria residente de la app (KB), leída de /proc/self/statm. */
    private static long rssKb() {
        try (java.io.BufferedReader r = new java.io.BufferedReader(new java.io.FileReader("/proc/self/statm"))) {
            String[] f = r.readLine().trim().split("\\s+");
            long pages = Long.parseLong(f[1]);
            long page = android.system.Os.sysconf(android.system.OsConstants._SC_PAGESIZE);
            return pages * page / 1024;
        } catch (Throwable t) { return 0; }
    }        // página a recargar si el motor web se cierra por falta de memoria
    private long lastBackPress;
    private long lastAdToast;

    /* Bloqueador adaptable: si el reproductor no arranca con el bloqueo completo, la app ofrece
       reintentar con bloqueo suave (siguen bloqueadas las ventanas emergentes y redirecciones). */
    private volatile String blockMode = AdBlocker.STRICT;   // modo de la página /ver actual
    private final java.util.concurrent.atomic.AtomicInteger blockedOnPage = new java.util.concurrent.atomic.AtomicInteger();
    /**
     * Dominios que pidió la propia página de Animetrix (el video VAST de HilltopAds y sus redirecciones,
     * píxeles y archivos). Quedan permitidos toda la sesión: así el VAST nunca se bloquea, aunque
     * algún pedido suyo llegue sin la cabecera Referer.
     */
    private final java.util.Set<String> vastHosts = java.util.Collections.newSetFromMap(new java.util.concurrent.ConcurrentHashMap<>());
    private volatile boolean playedOnPage;
    /** El reproductor ya está bajando video (segmentos .m3u8/.ts/.mp4…): no está trabado, aunque todavía no se vea avanzar. */
    private volatile boolean mediaOnPage;
    private long firstTouchAt;          // primer toque en el reproductor (el usuario intentó dar play)
    private String softForUrl;          // página que se recargó en modo suave
    private String askedForUrl;         // página en la que ya se ofreció reintentar
    private final Runnable stallCheck = this::checkStall;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Diagnóstico de cierres: guarda los errores y envía el motivo del último cierre.
        CrashReport.installHandler(this);
        CrashReport.sendPending(this);
        setContentView(R.layout.activity_main);

        root = findViewById(R.id.root);
        web = findViewById(R.id.web);
        progress = findViewById(R.id.progress);
        offline = findViewById(R.id.offline);
        loader = findViewById(R.id.loader);
        // Pantallas de carga y sin conexión hechas en Android Studio (Compose).
        StudioScreens.install((ComposeView) loader, (ComposeView) offline, this::retry);

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);

        // Android 15 dibuja la app debajo de la barra de estado y la de navegación (edge-to-edge).
        // Se reserva ese espacio para que nada quede tapado, en todos los Android.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l, t, r, b;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.graphics.Insets in = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                l = in.left; t = in.top; r = in.right; b = Math.max(in.bottom, ime.bottom);
            } else {
                l = insets.getSystemWindowInsetLeft(); t = insets.getSystemWindowInsetTop();
                r = insets.getSystemWindowInsetRight(); b = insets.getSystemWindowInsetBottom();
            }
            if (fullscreenView != null || cine) { l = t = r = b = 0; }   // video en pantalla completa / modo cine: sin márgenes
            v.setPadding(l, t, r, b);
            return insets;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);                       // "Mi lista" y "Seguir viendo"
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);                        // sin acceso a archivos del teléfono
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(true);                  // window.open → onCreateWindow (bloqueado)
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setGeolocationEnabled(false);
        s.setSupportZoom(false);
        // El tamaño de letra del sistema descuadraba el diseño en celulares con letra grande.
        s.setTextZoom(100);
        // AnimetrixCine/1: la web muestra la barra del modo cine y el botón "Ampliar" (solo en versiones que lo soportan).
        // Sin las marcas de "visor web" ("; wv" y "Version/4.0"): algunos servidores de video no cargan
        // dentro de apps y con ellas el reproductor se quedaba buscando servidor.
        String ua = s.getUserAgentString().replace("; wv)", ")").replace(" Version/4.0", "");
        // AnimetrixExo/1: tiene reproductor nativo (ExoPlayer); los videos de AnimetrixLat se abren en PlayerActivity.
        s.setUserAgentString(ua + " AnimetrixApp/" + BuildConfig.VERSION_NAME + " AnimetrixCine/1 AnimetrixExo/1");
        hideRequestedWith(s);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) s.setSafeBrowsingEnabled(true);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);      // el reproductor y los anuncios de Google las necesitan

        // Conecta el visor con el SDK de Google para que AdSense funcione dentro de la app
        // (requisito de Google para mostrar anuncios web en apps).
        try { com.google.android.gms.ads.MobileAds.registerWebView(web); } catch (Throwable ignored) { }

        // Que se sienta como app y no como página: sin menú al mantener presionado,
        // sin barras de desplazamiento ni efecto rebote.
        web.setOnLongClickListener(v -> true);
        web.setLongClickable(false);
        web.setHapticFeedbackEnabled(false);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        VideoFit.install(web);
        AdBlocker.init(this);
        Escudos.cargar(this);   // listas tipo Brave (EasyList, uBlock, malware…), en segundo plano
        installPlayWatch(web);   // avisa cuando un video arranca (para saber si el bloqueador lo frena)
        web.setOnTouchListener((v, ev) -> {
            if (onPlayer && firstTouchAt == 0 && ev.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) {
                firstTouchAt = System.currentTimeMillis();
                memHandler.removeCallbacks(stallCheck);
                memHandler.postDelayed(stallCheck, 15_000);
            }
            return false;   // el toque sigue normal hacia la página
        });

        PlayerBuffer.install(this, web);   // límite de búfer del servidor "Free vip"
        web.setWebViewClient(new SafeClient());
        web.setWebChromeClient(new Chrome());

        String reload = savedInstanceState == null ? null : savedInstanceState.getString("ax_reload");
        if (reload != null) {
            // El motor web se cerró por falta de memoria: se vuelve a la misma página (o al inicio si se repite).
            web.loadUrl(reload);
        } else if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(startUrl(getIntent()));
        }

        // Notificaciones: canales, permiso (Android 13+), revisión periódica y revisión al abrir.
        Notifier.createChannels(this);
        Notifier.schedule(this);
        if (Build.VERSION.SDK_INT >= 33
            && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            && !getSharedPreferences("notify", MODE_PRIVATE).getBoolean("asked", false)) {
            getSharedPreferences("notify", MODE_PRIVATE).edit().putBoolean("asked", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7);
        }
        maybeInviteTelegram();

        // Anuncios de Start.io: banner + pantalla completa antes del video (se configuran desde animetrix.lat/admin).
        banner = new AdBanner(this, findViewById(R.id.content), findViewById(R.id.ad_slot));
        banner.start();

        new Thread(() -> {
            Notifier.Result r = Notifier.check(getApplicationContext());
            if (r.latestCode > BuildConfig.VERSION_CODE && r.updateUrl != null) runOnUiThread(() -> offerUpdate(r));
        }, "animetrix-open-check").start();
    }

    /* ------------------------------------------------ reproductor nativo (ExoPlayer) */

    /** /app-accion?a=ver-nativo&u=<video>&t=<título>&n=<siguiente /ver>: lo pide la página de ver al tocar play. */
    private void openNative(Uri u) {
        String video = u.getQueryParameter("u");
        if (video == null || !video.startsWith("https://")) return;
        String next = u.getQueryParameter("n");
        nativeNext = next != null && next.matches("^/ver\\?[\\w=&%.-]+$") ? next : null;
        Intent i = new Intent(this, PlayerActivity.class)
            .putExtra(PlayerActivity.EXTRA_URL, video)
            .putExtra(PlayerActivity.EXTRA_TITLE, u.getQueryParameter("t"))
            .putExtra(PlayerActivity.EXTRA_HAS_NEXT, nativeNext != null);
        try { startActivityForResult(i, REQ_NATIVE); } catch (Exception e) { toast("No se pudo abrir el reproductor"); }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_NATIVE || web == null) return;
        String action = data != null ? data.getStringExtra(PlayerActivity.RESULT_ACTION) : null;
        if (PlayerActivity.ACTION_NEXT.equals(action) && nativeNext != null) {
            // Siguiente episodio: se abre su página con ?nativo=1 y el video arranca solo en el reproductor nativo
            // (antes, el anuncio de pantalla completa si corresponde, igual que al abrir cualquier episodio).
            Uri next = Uri.parse(HOME).buildUpon().encodedPath("/ver").encodedQuery(Uri.parse(nativeNext).getEncodedQuery())
                .appendQueryParameter("nativo", "1").build();
            if (banner == null || !banner.showBeforePlayer(seen -> {
                if (web != null) web.loadUrl(seen ? next.buildUpon().fragment("anuncio-visto").build().toString() : next.toString());
            })) web.loadUrl(next.toString());
        } else if (PlayerActivity.ACTION_WEB.equals(action)) {
            // No se pudo en el reproductor nativo: el reproductor web de la página lo reproduce él mismo.
            web.evaluateJavascript("(function(){var f=document.getElementById('player');if(f&&f.contentWindow)f.contentWindow.postMessage({target:'animetrixlat',cmd:'inline'},'*')})()", null);
        }
        nativeNext = null;
    }

    /* ------------------------------------------------ opciones del menú lateral */

    /** Acciones nativas pedidas desde el menú (enlaces /app-accion?a=…, sin puente JavaScript). */
    private void appAction(String a) {
        if (a == null) return;
        switch (a) {
            case "cine-on":  if (onPlayer) { cineWanted = true;  setCine(true); }  break;
            case "cine-off": if (onPlayer) { cineWanted = false; setCine(false); } break;
            case "ajuste":   setFit(VideoFit.COVER.equals(currentFit()) ? VideoFit.CONTAIN : VideoFit.COVER, true); break;
            case "compartir": {
                String text = "🍿 Mira películas, series y anime gratis en Animetrix\n\n📲 Descarga la app: https://www.animetrix.lat/app\n✈️ Canal: " + TELEGRAM;
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, "Animetrix").putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(send, getString(R.string.share_via)));
                break;
            }
            case "notificaciones": {
                Intent i;
                if (Build.VERSION.SDK_INT >= 26) {
                    i = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
                } else {
                    i = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                }
                try { startActivity(i); } catch (Exception e) { toast("No se pudieron abrir los ajustes"); }
                break;
            }
            case "actualizar": {
                toast("Buscando actualizaciones…");
                new Thread(() -> {
                    Notifier.Result r = Notifier.check(getApplicationContext());
                    runOnUiThread(() -> {
                        if (r.latestCode > BuildConfig.VERSION_CODE && r.updateUrl != null) showUpdate(r);
                        else if (r.latestCode > 0) toast("✅ Ya tienes la última versión (" + BuildConfig.VERSION_NAME + ")");
                        else toast("No se pudo comprobar. Revisa tu conexión.");
                    });
                }, "animetrix-manual-check").start();
                break;
            }
            case "limpiar": {
                // Solo la caché de imágenes y páginas: "Mi lista" y el historial se conservan.
                if (web == null) break;
                web.clearCache(true);
                toast("🧹 Caché borrada. Tu lista y tu historial se conservan.");
                web.loadUrl(HOME);
                break;
            }
            default: break;
        }
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }

    /** Aviso dentro de la app cuando hay una versión nueva (una vez por versión). */
    private void offerUpdate(Notifier.Result r) {
        if (isFinishing() || isDestroyed()) return;
        android.content.SharedPreferences p = getSharedPreferences("notify", MODE_PRIVATE);
        if (p.getInt("update_dialog", 0) == r.latestCode) return;
        p.edit().putInt("update_dialog", r.latestCode).apply();
        showUpdate(r);
    }

    private void showUpdate(Notifier.Result r) {
        if (isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(R.string.update_title)
            .setMessage(getString(R.string.update_dialog, r.latestName))
            .setPositiveButton(R.string.update_now, (d, w) -> {
                if (Notifier.isTrustedDownload(r.updateUrl)) {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(r.updateUrl)));
                }
            })
            .setNegativeButton(R.string.later, null)
            .show();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        Uri data = intent.getData();
        if (data != null && isOwnHttps(data) && web != null) web.loadUrl(data.toString());
    }

    private String startUrl(Intent intent) {
        Uri data = intent != null ? intent.getData() : null;
        return (data != null && isOwnHttps(data)) ? data.toString() : HOME;
    }

    private static boolean isOwnHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        return h.equals("animetrix.lat") || h.endsWith(".animetrix.lat");
    }

    private static boolean isOwnHttps(Uri u) {
        return "https".equalsIgnoreCase(u.getScheme()) && isOwnHost(u.getHost());
    }

    /** true mientras se ve la página del reproductor (/ver): solo ahí actúa el bloqueador de anuncios. */
    private volatile boolean onPlayer;

    // Modo cine: al abrir un capítulo (/ver) la app pasa sola a horizontal y pantalla completa.
    private boolean cine;           // estado aplicado
    private boolean cineWanted = true;
    private String cineUrl;         // página /ver actual (un capítulo nuevo vuelve a activar el modo cine)

    private void trackPage(String url) {
        if (url == null) return;
        Uri u = Uri.parse(url);
        boolean wasPlayer = onPlayer;
        CrashReport.page(this, url);
        onPlayer = isOwnHost(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/ver");
        if (banner != null) banner.setOnPlayer(onPlayer);
        if (onPlayer) {
            if (!url.equals(cineUrl)) { cineUrl = url; cineWanted = true; }
            if (!url.equals(playerPageUrl)) startPlayerPage(url);
            setCine(cineWanted);
            if (!memRunning) { memPeakKb = 0; memBaseAvailKb = 0; memWatch(true); }
        } else {
            if (wasPlayer) {
                memWatch(false);
                if (memPeakKb > 700_000L) CrashReport.memoryNow(this, "peak", memPeakKb, memLimitKb, cineUrl);
                memPeakKb = 0;
            }
            cineUrl = null;
            playerPageUrl = null;
            memHandler.removeCallbacks(stallCheck);
            setCine(false);
            if (wasPlayer && fullscreenView == null) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }

    /** Aplica el ajuste guardado (Ampliar/Ajustar) al video en modo cine; se repite porque el reproductor carga después. */
    private void fitCineSoon() {
        if (web == null) return;
        for (long d : new long[] { 0, 1200, 3500, 8000 }) {
            web.postDelayed(() -> { if (cine && fullscreenView == null) VideoFit.apply(web, currentFit()); }, d);
        }
    }

    private void setCine(boolean on) {
        cine = on;
        if (fullscreenView != null) return;   // el video nativo a pantalla completa manda; al salir se reaplica
        applyCine();
    }

    private void applyCine() {
        setCutoutMode(cine);   // en modo cine el video usa también la zona de la cámara
        if (cine) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            setFullscreenBars(true);
            fitCineSoon();
        } else {
            // En el reproductor fuera del modo cine: vertical, para ver la lista de episodios.
            setRequestedOrientation(onPlayer ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            setFullscreenBars(false);
            if (web != null) VideoFit.apply(web, VideoFit.CONTAIN);
        }
        if (banner != null) banner.setFullscreen(cine);
        root.requestApplyInsets();
    }

    /* ------------------------------------------------ bloqueador adaptable */

    private String playerPageUrl;

    /** Nueva página del reproductor: se elige el modo de bloqueo y se reinician los contadores. */
    private void startPlayerPage(String url) {
        playerPageUrl = url;
        blockedOnPage.set(0);
        playedOnPage = false;
        mediaOnPage = false;
        firstTouchAt = 0;
        memHandler.removeCallbacks(stallCheck);
        blockMode = url.equals(softForUrl) ? AdBlocker.SOFT : AdBlocker.startMode();
    }

    /** Quita la cabecera X-Requested-With (delata la app y algunos servidores de video la rechazan). */
    private static void hideRequestedWith(WebSettings s) {
        try {
            if (!androidx.webkit.WebViewFeature.isFeatureSupported("REQUESTED_WITH_HEADER_ALLOW_LIST")) return;
            Class.forName("androidx.webkit.WebSettingsCompat")
                .getMethod("setRequestedWithHeaderOriginAllowList", WebSettings.class, java.util.Set.class)
                .invoke(null, s, java.util.Collections.<String>emptySet());
        } catch (Throwable ignored) { /* versión del visor sin esta opción */ }
    }

    /** Script en todos los marcos: cuando un <video> empieza a reproducirse, avisa a la app. */
    private void installPlayWatch(WebView w) {
        try {
            if (!androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)
                || !androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) return;
            java.util.Set<String> all = java.util.Collections.singleton("*");
            androidx.webkit.WebViewCompat.addWebMessageListener(w, "axPlay", all,
                (view, message, sourceOrigin, isMainFrame, reply) -> {
                    if (message != null && "playing".equals(message.getData())) runOnUiThread(this::onVideoPlaying);
                });
            androidx.webkit.WebViewCompat.addDocumentStartJavaScript(w,
                // Cuenta como "arrancó" un video que avanzó más de 2 s y dura más de 90 s (o es en vivo),
                // así un anuncio corto no se confunde con la película.
                // Además se engancha play(): algunos reproductores (InkaCat) ponen el <video> dentro de un
                // shadow DOM y su timeupdate no llega al documento.
                "(function(){if(window.__axPlay)return;window.__axPlay=1;var sent=0;" +
                "function chk(t){if(sent)return;try{if(t&&t.nodeName==='VIDEO'&&t.currentTime>2&&(!isFinite(t.duration)||t.duration>90)&&window.axPlay){sent=1;axPlay.postMessage('playing');}}catch(x){}}" +
                "document.addEventListener('timeupdate',function(e){chk(e.target);},true);" +
                "try{var P=HTMLMediaElement.prototype,op=P.play;P.play=function(){var v=this;" +
                "if(!v.__axW){v.__axW=1;v.addEventListener('timeupdate',function(){chk(v);});}return op.apply(this,arguments);};}catch(x){}" +
                "})();", all);
            // Escudos (como Brave): en cada marco, antes que sus scripts, se aplican los scriptlets de uBlock y
            // el CSS que oculta anuncios de ese sitio (assets/escudos/scriptlets.js; pide sus reglas a la app).
            String escudos = Escudos.libreria(this);
            if (!escudos.isEmpty()) androidx.webkit.WebViewCompat.addDocumentStartJavaScript(w, escudos, all);
        } catch (Throwable ignored) { /* sin aviso: el bloqueador funciona igual que antes */ }
    }

    private void onVideoPlaying() {
        if (!onPlayer || playedOnPage) return;
        playedOnPage = true;
        memHandler.removeCallbacks(stallCheck);
        // Anduvo solo con bloqueo suave: se usa ese modo directamente los próximos días.
        if (AdBlocker.SOFT.equals(blockMode) && playerPageUrl != null && playerPageUrl.equals(softForUrl)) AdBlocker.rememberSoft();
    }

    /** El usuario tocó el reproductor hace 15 s y el video no arrancó: si el bloqueador cortó algo, se ofrece reintentar. */
    private void checkStall() {
        if (!onPlayer || playedOnPage || mediaOnPage || fullscreenView != null || web == null || isFinishing() || isDestroyed()) return;
        if (!AdBlocker.STRICT.equals(blockMode)) return;
        if (blockedOnPage.get() == 0) {
            // Todavía no se bloqueó nada: se vuelve a mirar en un rato (hasta 1 min después del primer toque).
            if (System.currentTimeMillis() - firstTouchAt < 60_000) memHandler.postDelayed(stallCheck, 10_000);
            return;
        }
        String url = playerPageUrl;
        if (url == null || url.equals(askedForUrl)) return;
        askedForUrl = url;
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(R.string.stall_title)
            .setMessage(R.string.stall_msg)
            .setPositiveButton(R.string.stall_retry, (d, w) -> {
                if (web == null || !url.equals(playerPageUrl)) return;
                softForUrl = url;
                playerPageUrl = null;   // al recargar se vuelve a elegir el modo (suave)
                web.reload();
            })
            .setNegativeButton(R.string.stall_wait, null)
            .show();
    }

    /** ¿Es un pedido de video (lista HLS/DASH, segmentos o archivo de video)? Sirve para saber que el reproductor anda. */
    private static boolean isVideoData(WebResourceRequest req) {
        Uri u = req.getUrl();
        String p = u == null || u.getPath() == null ? "" : u.getPath().toLowerCase(Locale.ROOT);
        if (p.endsWith(".m3u8") || p.endsWith(".mpd") || p.endsWith(".ts") || p.endsWith(".m4s")
            || p.endsWith(".mp4") || p.endsWith(".webm") || p.endsWith(".mkv")) return true;
        java.util.Map<String, String> h = req.getRequestHeaders();
        if (h == null) return false;
        for (java.util.Map.Entry<String, String> e : h.entrySet()) {
            // El navegador pide el video por partes (Range) aunque la dirección no termine en .mp4.
            if ("range".equalsIgnoreCase(e.getKey()) && e.getValue() != null && e.getValue().startsWith("bytes=")) return true;
        }
        return false;
    }

    /** ¿Se bloquea esta petición del reproductor? (y la cuenta, para saber si el bloqueador frenó el video) */
    /**
     * Escudos (como Brave): ¿se bloquea esta petición del reproductor? (y la cuenta, para saber si el
     * bloqueador frenó el video). Nunca se bloquea lo de Animetrix ni lo que pidió su propia página (VAST).
     *  - Maliciosos (URLhaus, uBO Badware, Adcash): siempre.
     *  - Modo completo: además las listas de anuncios y rastreo (EasyList, EasyPrivacy, uBlock…),
     *    salvo las páginas de los reproductores y los datos del video, que nunca se cortan por ellas.
     *  - Modo suave ("¿No arranca el video?"): solo los maliciosos y los que cuelgan la app.
     */
    private boolean blockPlayer(WebResourceRequest req) {
        if (!fromPlayer(req) || fromOwnPage(req)) return false;
        Uri u = req.getUrl();
        String host = u == null || u.getHost() == null ? null : u.getHost().toLowerCase(Locale.ROOT);
        if (host == null || isOwnHost(host) || vastHosts.contains(host)) return false;
        boolean block;
        if (Escudos.esMalware(host)) block = true;
        else if (AdBlocker.blocks(blockMode, u)) block = true;
        else if (!AdBlocker.STRICT.equals(blockMode)) block = false;
        else if (isDocument(req) || isVideoData(req)) block = false;
        else block = AdBlockerEngine.INSTANCE.isKnownAdDomain(host) || Escudos.bloquea(u, false);
        if (block && blockedOnPage.incrementAndGet() <= 40) android.util.Log.i("Escudos", "bloqueado " + host);
        return block;
    }

    /**
     * Reglas de los Escudos para el marco que las pide. Solo en el reproductor y con el bloqueo completo:
     * fuera del reproductor (anuncios propios de Animetrix, Telegram…) se responde vacío.
     */
    private WebResourceResponse escudosRespuesta(Uri u) {
        String host = u.getQueryParameter("h");
        boolean activo = onPlayer && AdBlocker.STRICT.equals(blockMode) && host != null && !isOwnHost(host);
        String json = activo ? Escudos.reglasJson(host, true) : "{}";
        java.util.Map<String, String> h = new java.util.HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", "no-store");
        return new WebResourceResponse("application/json", "utf-8", 200, "OK", h,
            new java.io.ByteArrayInputStream(json.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    }

    /** ¿Es la página de un marco (HTML)? Los reproductores son páginas: no se cortan por las listas generales. */
    private static boolean isDocument(WebResourceRequest req) {
        if (req.isForMainFrame()) return true;
        java.util.Map<String, String> h = req.getRequestHeaders();
        String acc = null;
        if (h != null) for (java.util.Map.Entry<String, String> e : h.entrySet()) if ("accept".equalsIgnoreCase(e.getKey())) acc = e.getValue();
        return acc != null && acc.startsWith("text/html");
    }

    /**
     * Pedidos hechos por la propia página /ver (no por el iframe del reproductor): son el video
     * publicitario de Animetrix (VAST de HilltopAds) y no se bloquean. Los anuncios de los
     * reproductores externos llevan como Referer el dominio del reproductor, no animetrix.lat.
     */
    private boolean fromOwnPage(WebResourceRequest req) {
        String ref = req.getRequestHeaders() == null ? null : req.getRequestHeaders().get("Referer");
        if (ref == null || ref.isEmpty()) return false;
        try { return isOwnHttps(Uri.parse(ref)); } catch (Exception e) { return false; }
    }

    /** "Más información" del video publicitario: se abre en el navegador (solo enlaces web). */
    private void openAdClick(String target) {
        if (target == null) return;
        Uri t = Uri.parse(target);
        if (!"https".equalsIgnoreCase(t.getScheme()) && !"http".equalsIgnoreCase(t.getScheme())) return;
        if (t.getHost() == null || isOwnHost(t.getHost())) return;
        openExternal(t);
    }

    /** ¿La petición viene del reproductor de video (página /ver o el iframe de InkaCat)? */
    private boolean fromPlayer(WebResourceRequest req) {
        if (onPlayer) return true;
        String ref = req.getRequestHeaders() == null ? null : req.getRequestHeaders().get("Referer");
        return ref != null && ref.contains("inkaflix.space");
    }

    /** Clic en un anuncio de Google: se abre en el navegador. */
    private static boolean isGoogleAdClick(Uri u) {
        String h = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
        return "https".equalsIgnoreCase(u.getScheme()) && (h.equals("googleadservices.com") || h.endsWith(".googleadservices.com")
            || h.endsWith(".doubleclick.net") || h.endsWith(".googlesyndication.com")
            || ((h.equals("www.google.com") || h.startsWith("www.google.")) && u.getPath() != null && u.getPath().startsWith("/aclk")));
    }

    private static boolean isTelegram(Uri u) {
        String h = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
        return "https".equalsIgnoreCase(u.getScheme()) && (h.equals("t.me") || h.equals("telegram.me") || h.equals("telegram.dog"));
    }

    /** Abre Telegram (la app si está instalada, si no el navegador). */
    private void openExternal(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception e) {
            Toast.makeText(this, "No se pudo abrir el enlace", Toast.LENGTH_SHORT).show();
        }
    }

    /** Invitación (una sola vez, a partir de la 3ª apertura) a unirse al canal de Telegram. */
    private void maybeInviteTelegram() {
        android.content.SharedPreferences p = getSharedPreferences("app", MODE_PRIVATE);
        int opens = p.getInt("opens", 0) + 1;
        p.edit().putInt("opens", opens).apply();
        if (opens < 3 || p.getBoolean("tg_invited", false) || web == null) return;
        p.edit().putBoolean("tg_invited", true).apply();
        web.postDelayed(() -> {
            if (isFinishing() || isDestroyed()) return;
            new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle(R.string.tg_title)
                .setMessage(R.string.tg_text)
                .setPositiveButton(R.string.tg_join, (d, w) -> openExternal(Uri.parse(TELEGRAM)))
                .setNegativeButton(R.string.not_now, null)
                .show();
        }, 4000);
    }

    /** Menú nativo "Compartir" de Android con el enlace que abre la app (o la web si no la tienen). */
    private void shareTitle(Uri u) {
        String t = u.getQueryParameter("t");
        String id = u.getQueryParameter("id");
        String title = u.getQueryParameter("title");
        if (t == null || !t.matches("movie|serie|anime") || id == null || !id.matches("\\d{1,9}")) return;
        if (title == null) title = "Animetrix";
        title = title.length() > 100 ? title.substring(0, 100) : title;
        String link = "https://www.animetrix.lat/abrir?t=" + t + "&id=" + id;
        String text = "🎬 Mira " + title + " en Animetrix\n" + link + "\n\n📲 Descarga la app: https://www.animetrix.lat/app";
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_SUBJECT, title)
            .putExtra(Intent.EXTRA_TEXT, text);
        startActivity(Intent.createChooser(send, getString(R.string.share_via)));
    }

    /* ---------------------------------------------- imagen en imagen (PiP) */

    private PictureInPictureParams pipParams(boolean auto) {
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9));
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(auto).setSeamlessResizeEnabled(true);
        return b.build();
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Si está viendo un video en pantalla completa y sale de la app, sigue en una ventanita flotante.
        if (fullscreenView != null && Build.VERSION.SDK_INT >= 26 && Build.VERSION.SDK_INT < 31) {
            try { enterPictureInPictureMode(pipParams(false)); } catch (Exception ignored) {}
        }
    }

    private void hideLoader() {
        if (firstPageShown) return;
        firstPageShown = true;
        loader.animate().alpha(0f).setDuration(220).withEndAction(() -> loader.setVisibility(View.GONE)).start();
    }

    private void adBlockedToast() {
        if (onPlayer) blockedOnPage.incrementAndGet();
        long now = System.currentTimeMillis();
        if (now - lastAdToast > 4000) {
            lastAdToast = now;
            Toast.makeText(this, R.string.ad_blocked, Toast.LENGTH_SHORT).show();
        }
    }

    private boolean isOnline() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        NetworkCapabilities nc = cm.getNetworkCapabilities(cm.getActiveNetwork());
        return nc != null && nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private void retry() {
        offline.setVisibility(View.GONE);
        if (web == null) return;
        String url = web.getUrl();
        if (url == null || !isOwnHttps(Uri.parse(url))) web.loadUrl(HOME); else web.reload();
    }

    /* ------------------------------------------------------------------ navegación */

    private class SafeClient extends WebViewClient {

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);

            if (!req.isForMainFrame()) {
                // Marcos internos (reproductor o anuncios de Google): navegación normal, salvo esquemas raros.
                // Los anuncios solo se bloquean dentro del reproductor de video.
                if (!scheme.equals("https") && !scheme.equals("about") && !scheme.equals("blob") && !scheme.equals("data")) return true;
                return blockPlayer(req);
            }
            // Ventana principal: solo animetrix.lat por HTTPS. Telegram se abre en su app (solo si el usuario tocó).
            // Todo lo demás es un anuncio o redirección → bloqueado.
            if (isOwnHttps(u) && "/compartir".equals(u.getPath())) { shareTitle(u); return true; }
            if (isOwnHttps(u) && "/app-accion".equals(u.getPath())) {
                if ("anuncio".equals(u.getQueryParameter("a"))) openAdClick(u.getQueryParameter("u"));
                else if ("ver-nativo".equals(u.getQueryParameter("a"))) openNative(u);
                else appAction(u.getQueryParameter("a"));
                return true;
            }
            // Antes de abrir el reproductor: pantalla completa de Start.io (si está activa y ya pasó el tiempo mínimo).
            // Si el anuncio se vio, /ver se abre con #anuncio-visto y la web no pasa además el video de HilltopAds.
            if (isOwnHttps(u) && u.getPath() != null && u.getPath().startsWith("/ver") && banner != null
                && banner.showBeforePlayer(seen -> {
                    if (web == null) return;
                    web.loadUrl(seen ? u.buildUpon().fragment("anuncio-visto").build().toString() : u.toString());
                })) return true;
            if (isOwnHttps(u)) return false;
            if (isTelegram(u) && req.hasGesture()) { openExternal(u); return true; }
            // Fuera del reproductor, un toque en un anuncio de Google se abre en el navegador.
            if (!onPlayer && req.hasGesture() && "https".equals(scheme)) { openExternal(u); return true; }
            adBlockedToast();
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            // Escudos: un marco de otro sitio pide sus reglas (CSS + scriptlets). Se responde aquí, sin salir a internet.
            if (u != null && "escudos.invalid".equals(u.getHost())) return escudosRespuesta(u);
            // Lo que pide la propia página de Animetrix (VAST) queda permitido toda la sesión.
            if (u != null && u.getHost() != null && fromOwnPage(req) && !isOwnHost(u.getHost())) vastHosts.add(u.getHost().toLowerCase(Locale.ROOT));
            if (blockPlayer(req)) return AdBlocker.empty(u);
            if (onPlayer && !mediaOnPage && !fromOwnPage(req) && isVideoData(req)) {
                mediaOnPage = true;   // el video está bajando: no se ofrece "¿No arranca el video?"
                memHandler.removeCallbacks(stallCheck);
            }
            return super.shouldInterceptRequest(view, req);
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            trackPage(url);
            offline.setVisibility(View.GONE);
        }

        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            trackPage(url);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (cine) fitCineSoon();
            hideLoader();
            Notifier.syncPedidos(MainActivity.this);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
            if (req.isForMainFrame()) { offline.setVisibility(View.VISIBLE); hideLoader(); }
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel(); // nunca aceptar certificados inválidos
            offline.setVisibility(View.VISIBLE);
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // El motor web se cerró (poca memoria): se reinicia la pantalla en vez de cerrar la app.
            // Antes, después de web = null otras partes seguían usando el visor y la app se cerraba.
            String url = view.getUrl();
            if (Build.VERSION.SDK_INT >= 26) CrashReport.rendererGone(MainActivity.this, detail.didCrash(), detail.rendererPriorityAtExit(), url);
            else CrashReport.rendererGone(MainActivity.this, false, -1, url);
            android.content.SharedPreferences ap = getSharedPreferences("app", MODE_PRIVATE);
            long now = System.currentTimeMillis();
            boolean again = now - ap.getLong("render_gone_at", 0) < 60_000;   // se repite: mejor volver al inicio
            ap.edit().putLong("render_gone_at", now).apply();
            crashUrl = (url != null && isOwnHttps(Uri.parse(url)) && !again) ? url : HOME;
            if (fullscreenView != null) {
                if (fullscreenHolder != null) { fullscreenHolder.removeAllViews(); root.removeView(fullscreenHolder); fullscreenHolder = null; }
                fullscreenView = null; fullscreenCallback = null;
            }
            if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
            view.destroy();
            if (view == web) web = null;
            recreate();
            return true;
        }
    }

    /* ------------------------------------------------------- pantalla completa y permisos */

    private class Chrome extends WebChromeClient {

        @Override
        public void onProgressChanged(WebView view, int p) {
            progress.setProgress(p);
            progress.setVisibility(p >= 100 ? View.GONE : View.VISIBLE);
        }

        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, android.os.Message resultMsg) {
            // Enlaces "abrir en otra ventana": solo se permiten Telegram (en su app) y Animetrix (en la misma pantalla).
            // Cualquier otra ventana emergente es un anuncio → bloqueada.
            if (!isUserGesture) { if (onPlayer) adBlockedToast(); return false; }
            WebView probe = new WebView(MainActivity.this);
            probe.setWebViewClient(new WebViewClient() {
                private boolean handled;
                private void handle(WebView v, Uri u) {
                    if (handled) return;
                    handled = true;
                    if (isTelegram(u)) openExternal(u);
                    else if (isOwnHttps(u)) { if (web != null) web.loadUrl(u.toString()); }
                    else if (isGoogleAdClick(u) || (!onPlayer && "https".equalsIgnoreCase(u.getScheme()))) openExternal(u); // anuncio de Google tocado
                    else adBlockedToast();
                    v.stopLoading();
                    // Se cierra un rato después: algunos reproductores revisan si la ventana "se abrió"
                    // (window.closed) y, si la ven cerrada al instante, no arrancan el video.
                    v.postDelayed(v::destroy, 20_000);
                }
                @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { handle(v, r.getUrl()); return true; }
                @Override public void onPageStarted(WebView v, String url, Bitmap f) { handle(v, Uri.parse(url)); }
            });
            WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
            transport.setWebView(probe);
            resultMsg.sendToTarget();
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            request.deny(); // sin cámara ni micrófono
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            callback.invoke(origin, false, false); // sin ubicación
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullscreenView != null) { callback.onCustomViewHidden(); return; }
            fullscreenView = view;
            fullscreenCallback = callback;
            fullscreenHolder = new VideoFit.Holder(MainActivity.this, zoomIn -> setFit(zoomIn ? VideoFit.COVER : VideoFit.CONTAIN, true));
            fullscreenHolder.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            root.addView(fullscreenHolder, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            setCutoutMode(true);
            fullscreenHolder.addPill(() -> setFit(VideoFit.COVER.equals(currentFit()) ? VideoFit.CONTAIN : VideoFit.COVER, false));
            setFit(currentFit(), false);
            fullscreenHolder.showPill();
            // El reproductor reacomoda el video al entrar en pantalla completa: se vuelve a aplicar.
            web.postDelayed(() -> { if (fullscreenView != null) VideoFit.apply(web, currentFit()); }, 500);
            web.postDelayed(() -> { if (fullscreenView != null) VideoFit.apply(web, currentFit()); }, 1500);
            android.content.SharedPreferences ap = getSharedPreferences("app", MODE_PRIVATE);
            if (!ap.getBoolean("fit_hint", false)) {
                ap.edit().putBoolean("fit_hint", true).apply();
                Toast.makeText(MainActivity.this, R.string.fit_hint, Toast.LENGTH_LONG).show();
            }
            if (web != null) web.setVisibility(View.GONE);
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (Build.VERSION.SDK_INT >= 31) setPictureInPictureParams(pipParams(true));
            setFullscreenBars(true);
            if (banner != null) banner.setFullscreen(true);
            root.requestApplyInsets();
        }

        @Override
        public void onHideCustomView() {
            exitFullscreen();
        }
    }

    private void exitFullscreen() {
        if (fullscreenView == null) return;
        if (fullscreenHolder != null) { fullscreenHolder.removeAllViews(); root.removeView(fullscreenHolder); fullscreenHolder = null; }
        else root.removeView(fullscreenView);
        fullscreenView = null;
        setCutoutMode(false);
        if (web != null) { VideoFit.apply(web, VideoFit.CONTAIN); web.setVisibility(View.VISIBLE); }
        if (Build.VERSION.SDK_INT >= 31) setPictureInPictureParams(pipParams(false));
        if (onPlayer) {
            applyCine();   // vuelve al modo cine (horizontal) o a vertical, según estaba
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            setFullscreenBars(false);
            if (banner != null) banner.setFullscreen(false);
            root.requestApplyInsets();
        }
        if (fullscreenCallback != null) { fullscreenCallback.onCustomViewHidden(); fullscreenCallback = null; }
    }

    /** Modo del video en pantalla completa: llenar (cover) o completo (contain). */
    private String currentFit() {
        return getSharedPreferences("app", MODE_PRIVATE).getString("video_fit", VideoFit.COVER);
    }

    private void setFit(String mode, boolean announce) {
        getSharedPreferences("app", MODE_PRIVATE).edit().putString("video_fit", mode).apply();
        VideoFit.apply(web, mode);
        if (fullscreenHolder != null) fullscreenHolder.setPillText(VideoFit.COVER.equals(mode) ? "⤡  Ajustar" : "⤢  Ampliar");
        if (announce) Toast.makeText(this, VideoFit.COVER.equals(mode) ? R.string.fit_cover : R.string.fit_contain, Toast.LENGTH_SHORT).show();
    }

    /** En pantalla completa el video usa también la zona del notch / cámara. */
    private void setCutoutMode(boolean fullscreen) {
        if (Build.VERSION.SDK_INT < 28) return;
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        lp.layoutInDisplayCutoutMode = fullscreen
            ? (Build.VERSION.SDK_INT >= 30 ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                                           : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES)
            : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
        getWindow().setAttributes(lp);
    }

    @SuppressWarnings("deprecation")
    private void setFullscreenBars(boolean on) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            if (on) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            } else {
                c.show(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(on
                ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                : View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    /* ------------------------------------------------------------- ciclo de vida */

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (fullscreenView != null) { exitFullscreen(); return; }
        // Atrás en modo cine: primero vuelve a la vista vertical con los episodios.
        if (onPlayer && cine) { cineWanted = false; setCine(false); return; }
        if (offline.getVisibility() == View.VISIBLE && isOnline()) { retry(); return; }
        if (web != null && web.canGoBack()) { web.goBack(); return; }
        long now = System.currentTimeMillis();
        if (now - lastBackPress < 2000) { super.onBackPressed(); return; }
        lastBackPress = now;
        Toast.makeText(this, R.string.exit_hint, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
        else if (crashUrl != null) outState.putString("ax_reload", crashUrl);
    }

    @Override protected void onPause() {
        super.onPause();
        boolean pip = Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode();
        if (!pip && web != null) web.onPause();
        if (!pip) memWatch(false);   // en imagen en imagen el video sigue reproduciéndose
        if (banner != null) banner.onPause();
        CookieManager.getInstance().flush();
        Notifier.syncPedidos(this);   // pedidos hechos en esta sesión: para avisar cuando se suban
    }
    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        memWatch(true);
        if (banner != null) banner.onResume();
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        if (banner != null) banner.onSizeChanged();   // giro de pantalla: banner al nuevo ancho
    }

    @Override
    protected void onDestroy() {
        memHandler.removeCallbacks(stallCheck);
        if (banner != null) banner.onDestroy();
        if (web != null) {
            web.stopLoading();
            web.setWebChromeClient(null);
            web.setWebViewClient(null);
            web.destroy();
        }
        super.onDestroy();
    }
}
