package lat.animetrix.app;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import com.startapp.sdk.adsbase.Ad;
import com.startapp.sdk.adsbase.StartAppAd;
import com.startapp.sdk.adsbase.adlisteners.AdDisplayListener;
import com.startapp.sdk.adsbase.adlisteners.AdEventListener;

import org.json.JSONObject;

import java.util.function.Consumer;

/**
 * Anuncio de pantalla completa de Start.io antes de reproducir un video.
 *
 * Se carga de antemano; al abrir el reproductor (/ver), si hay uno listo y ya pasó el
 * tiempo mínimo configurado en /admin, se muestra y al cerrarlo empieza el video.
 * Si no hay anuncio listo, el video abre directo: nunca se hace esperar al usuario.
 * Cuando sí se mostró, la página /ver no pasa además el video de HilltopAds.
 */
final class AdInterstitial {

    private static final long MAX_AGE_MS = 30 * 60_000L;   // un anuncio cargado hace mucho se descarta y se pide otro

    private final Activity act;
    private final SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private boolean enabled;
    private boolean sdkReady;
    private long everyMs = 5 * 60_000L;
    private StartAppAd ad;
    private long loadedAt;
    private boolean loading;
    private boolean showing;
    private int failures;
    private boolean destroyed;
    private boolean onPlayer;

    AdInterstitial(Activity act, SharedPreferences prefs) {
        this.act = act;
        this.prefs = prefs;
    }

    /** Aplica la config de /api/app-config (startio.inter, o null si está apagado). */
    void configure(JSONObject c) {
        if (c == null) { enabled = false; ad = null; return; }
        enabled = true;
        everyMs = Math.max(1, Math.min(120, c.optInt("every", 5))) * 60_000L;
        preload();
    }

    /** El SDK de Start.io terminó de iniciar: ya se puede pedir el primer anuncio. */
    void onSdkReady() {
        sdkReady = true;
        preload();
    }

    /**
     * Llamar antes de abrir el reproductor. Si muestra el anuncio devuelve true y, al cerrarlo,
     * ejecuta {@code then} con true (se vio) o false (no se pudo mostrar). Si devuelve false,
     * la navegación sigue normal.
     */
    boolean showBefore(Consumer<Boolean> then) {
        if (!enabled || !sdkReady || showing || destroyed) return false;
        if (System.currentTimeMillis() - prefs.getLong("inter_last", 0) < everyMs) return false;
        if (ad == null || System.currentTimeMillis() - loadedAt > MAX_AGE_MS) { ad = null; preload(); return false; }

        StartAppAd a = ad;
        ad = null;
        showing = true;
        final boolean[] seen = { false };
        final boolean[] finished = { false };
        Runnable finish = () -> {
            if (finished[0]) return;
            finished[0] = true;
            showing = false;
            if (!destroyed) then.accept(seen[0]);
            // El siguiente se precarga al salir del reproductor (setOnPlayer(false)), no durante el video.
        };
        try {
            a.showAd(new AdDisplayListener() {
                @Override public void adHidden(Ad x) { ui.post(finish); }
                @Override public void adDisplayed(Ad x) {
                    seen[0] = true;
                    prefs.edit().putLong("inter_last", System.currentTimeMillis()).apply();
                }
                @Override public void adClicked(Ad x) { }
                @Override public void adNotDisplayed(Ad x) { ui.post(finish); }
            });
        } catch (Throwable t) {
            finish.run();
        }
        // Red de seguridad: si el anuncio no aparece en 8 s, o el SDK nunca avisa que se cerró
        // (2 min), el video se abre igual.
        ui.postDelayed(() -> { if (!seen[0]) finish.run(); }, 8_000L);
        ui.postDelayed(finish, 120_000L);
        return true;
    }

    /** En el reproductor no se precarga (ahorra memoria mientras se ve el video); al salir, sí. */
    void setOnPlayer(boolean player) {
        onPlayer = player;
        if (!player) preload();
    }

    void onDestroy() {
        destroyed = true;
        ui.removeCallbacksAndMessages(null);
        ad = null;
    }

    private void preload() {
        if (!enabled || !sdkReady || ad != null || loading || destroyed || onPlayer) return;
        loading = true;
        final StartAppAd a = new StartAppAd(act);
        try {
            a.loadAd(new AdEventListener() {
                @Override public void onReceiveAd(Ad x) {
                    ui.post(() -> {
                        loading = false;
                        if (destroyed || !enabled) return;
                        ad = a; loadedAt = System.currentTimeMillis(); failures = 0;
                    });
                }
                @Override public void onFailedToReceiveAd(Ad x) {
                    // No se vuelve a pedir desde acá (Start.io lo pide así): se reintenta más tarde,
                    // con espera creciente (1, 2, 4… hasta 15 min).
                    ui.post(() -> {
                        loading = false;
                        if (failures < 6 && !destroyed) {
                            long wait = Math.min(900_000L, 60_000L << failures++);
                            ui.postDelayed(AdInterstitial.this::preload, wait);
                        }
                    });
                }
            });
        } catch (Throwable t) {
            loading = false;
        }
    }
}
