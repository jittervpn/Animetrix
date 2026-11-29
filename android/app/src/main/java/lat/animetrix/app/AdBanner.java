package lat.animetrix.app;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

import com.startapp.sdk.ads.banner.BannerFormat;
import com.startapp.sdk.ads.banner.BannerListener;
import com.startapp.sdk.ads.banner.BannerRequest;
import com.startapp.sdk.adsbase.StartAppSDK;
import com.startapp.sdk.adsbase.model.AdPreferences;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;

/**
 * Anuncios de Start.io en la app (banner + pantalla completa antes del video), controlados
 * desde el panel /admin del sitio. AdMob ya no muestra anuncios.
 *
 * La configuración (encendido, App ID, posición, ocultar en el reproductor, modo prueba,
 * frecuencia del intersticial) llega de https://www.animetrix.lat/api/app-config en el bloque
 * "startio", así que se cambia sin publicar un APK nuevo. La última configuración se guarda
 * en el teléfono para que los anuncios estén listos en la próxima apertura.
 *
 * El banner es una vista nativa aparte del WebView: el bloqueador de anuncios del
 * reproductor no lo toca, y nunca tapa la web (va arriba o abajo de ella).
 */
final class AdBanner {

    private static final String ENDPOINT = "https://www.animetrix.lat/api/app-config";
    private static final int MAX_BYTES = 16 * 1024;
    private static final long REFRESH_MS = 10 * 60_000L;   // vuelve a leer la config cada 10 min (al volver a la app)
    private static final long BANNER_REFRESH_MS = 60_000L; // banner nuevo cada minuto mientras está a la vista
    private static String sdkAppId;                         // el SDK se inicia una sola vez por proceso
    private static boolean sdkReady;

    private final Activity act;
    private final LinearLayout content;
    private final FrameLayout slot;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final SharedPreferences prefs;
    private final AdInterstitial inter;

    private View adView;
    private boolean loading;
    private int failures;
    private long fetchedAt;

    // Configuración vigente
    private boolean enabled;
    private boolean top;
    private boolean hideOnPlayer = true;

    // Estado de la pantalla
    private boolean onPlayer;
    private boolean fullscreen;
    private boolean destroyed;
    private boolean activityPaused;

    AdBanner(Activity act, LinearLayout content, FrameLayout slot) {
        this.act = act;
        this.content = content;
        this.slot = slot;
        this.prefs = act.getSharedPreferences("ads", Activity.MODE_PRIVATE);
        this.inter = new AdInterstitial(act, prefs);
    }

    /**
     * Antes de abrir el reproductor: muestra el anuncio de pantalla completa si toca.
     * {@code then} recibe true si el anuncio se vio (la web entonces no pasa otro).
     */
    boolean showBeforePlayer(Consumer<Boolean> then) {
        return inter.showBefore(then);
    }

    /** Arranca con la última config conocida y pide la actual al servidor. */
    void start() {
        String saved = prefs.getString("cfg", null);
        if (saved != null) {
            try { apply(new JSONObject(saved)); } catch (Exception ignored) { }
        }
        refresh();
    }

    /** Vuelve a pedir la configuración (en segundo plano). */
    void refresh() {
        fetchedAt = System.currentTimeMillis();
        new Thread(() -> {
            try {
                JSONObject root = new JSONObject(fetch());
                // Modo del bloqueador del reproductor ("on" / "soft" / "off"), se cambia desde Vercel sin APK nuevo.
                AdBlocker.setRemote(root.optString("adblock", AdBlocker.STRICT));
                JSONObject ads = root.optJSONObject("ads");
                if (ads == null) return;
                prefs.edit().putString("cfg", ads.toString()).apply();
                ui.post(() -> apply(ads));
            } catch (Exception ignored) { /* sin red: se queda con la última config */ }
        }, "animetrix-ads-config").start();
    }

    void onResume() {
        activityPaused = false;
        updateVisibility();
        if (System.currentTimeMillis() - fetchedAt > REFRESH_MS) refresh();
    }

    void onPause() {
        activityPaused = true;
        updateVisibility();
    }

    void onDestroy() {
        destroyed = true;
        ui.removeCallbacksAndMessages(null);
        inter.onDestroy();
        dropAd();
    }

    /** Cambió la página: en /ver (reproductor) se puede ocultar. */
    void setOnPlayer(boolean player) {
        if (onPlayer == player) return;
        onPlayer = player;
        inter.setOnPlayer(player);
        updateVisibility();
    }

    /** Video en pantalla completa: el banner nunca se muestra. */
    void setFullscreen(boolean on) {
        fullscreen = on;
        updateVisibility();
    }

    /** Giro de pantalla: el banner de Start.io es de tamaño fijo (320×50), no hace falta recalcular. */
    void onSizeChanged() { }

    /* ------------------------------------------------------------ interno */

    private void apply(JSONObject c) {
        if (destroyed) return;
        JSONObject s = c.optJSONObject("startio");
        String appId = s == null ? "" : s.optString("appId", "");
        if (s == null || !appId.matches("\\d{6,12}")) {
            enabled = false;
            inter.configure(null);
            dropAd();
            updateVisibility();
            return;
        }
        startSdk(appId, s.optBoolean("test", false));
        inter.configure(s.optJSONObject("inter"));

        enabled = s.optBoolean("banner", false);
        top = "top".equals(s.optString("position", "bottom"));
        hideOnPlayer = s.optBoolean("hideOnPlayer", true);
        placeSlot();
        if (!enabled) dropAd(); else ensureAd();
        updateVisibility();
    }

    private void startSdk(String appId, boolean test) {
        try { StartAppSDK.setTestAdsEnabled(test); } catch (Throwable ignored) { }
        if (sdkAppId != null) {
            if (sdkReady) inter.onSdkReady();
            return;   // un App ID nuevo se usa desde la próxima apertura de la app
        }
        sdkAppId = appId;
        try {
            StartAppSDK.initParams(act.getApplicationContext(), appId)
                .setReturnAdsEnabled(false)   // sin anuncios al volver a la app
                .setCallback(() -> ui.post(() -> {
                    sdkReady = true;
                    if (destroyed) return;
                    inter.onSdkReady();
                    ensureAd();
                }))
                .init();
        } catch (Throwable t) {
            sdkAppId = null;   // se reintenta con la próxima config
        }
    }

    private void placeSlot() {
        int want = top ? 0 : content.getChildCount() - 1;
        if (content.indexOfChild(slot) != want) {
            content.removeView(slot);
            content.addView(slot, top ? 0 : content.getChildCount());
        }
    }

    private void ensureAd() {
        if (!enabled || !sdkReady || adView != null || loading || destroyed) return;
        loading = true;
        try {
            new BannerRequest(act.getApplicationContext())
                .setAdFormat(BannerFormat.BANNER)
                .setAdPreferences(new AdPreferences())
                .load((creator, error) -> {
                    loading = false;
                    if (destroyed || !enabled) return;
                    if (creator == null) { retryLater(); return; }
                    View v = creator.create(act.getApplicationContext(), new BannerListener() {
                        @Override public void onReceiveAd(View banner) { }
                        @Override public void onFailedToReceiveAd(View banner) { }
                        @Override public void onImpression(View banner) { }
                        @Override public void onClick(View banner) { }
                    });
                    DisplayMetrics dm = act.getResources().getDisplayMetrics();
                    slot.removeAllViews();
                    slot.addView(v, new FrameLayout.LayoutParams(
                        (int) (320 * dm.density), (int) (50 * dm.density), Gravity.CENTER_HORIZONTAL));
                    adView = v;
                    failures = 0;
                    updateVisibility();
                    scheduleRefresh();
                });
        } catch (Throwable t) {
            loading = false;
            retryLater();
        }
    }

    /** Sin anuncio: reintento con espera creciente (1, 2, 4… hasta 10 min). */
    private void retryLater() {
        if (failures >= 6 || destroyed) return;
        long wait = Math.min(600_000L, 60_000L << failures++);
        ui.postDelayed(this::ensureAd, wait);
    }

    /** Cada minuto, si el banner está a la vista, se cambia por uno nuevo. */
    private void scheduleRefresh() {
        ui.postDelayed(() -> {
            if (destroyed || adView == null) return;
            if (isShowing()) { dropAd(); ensureAd(); }
            else scheduleRefresh();
        }, BANNER_REFRESH_MS);
    }

    private void dropAd() {
        if (adView == null) return;
        slot.removeAllViews();
        adView = null;
        slot.setVisibility(View.GONE);
    }

    private boolean isShowing() {
        return enabled && adView != null && !fullscreen && !activityPaused && !(hideOnPlayer && onPlayer);
    }

    private void updateVisibility() {
        boolean show = enabled && adView != null && !fullscreen && !(hideOnPlayer && onPlayer);
        slot.setVisibility(show ? View.VISIBLE : View.GONE);
    }

    private static String fetch() throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(ENDPOINT).openConnection();
        try {
            con.setConnectTimeout(8000);
            con.setReadTimeout(10000);
            con.setInstanceFollowRedirects(false);
            con.setRequestProperty("Accept", "application/json");
            con.setRequestProperty("User-Agent", "AnimetrixApp/" + BuildConfig.VERSION_NAME + " (ads)");
            if (con.getResponseCode() != 200) throw new Exception("HTTP " + con.getResponseCode());
            try (InputStream in = con.getInputStream(); ByteArrayOutputStream bo = new ByteArrayOutputStream()) {
                byte[] buf = new byte[4096]; int n, total = 0;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > MAX_BYTES) throw new Exception("respuesta demasiado grande");
                    bo.write(buf, 0, n);
                }
                return bo.toString(StandardCharsets.UTF_8.name());
            }
        } finally {
            con.disconnect();
        }
    }
}
