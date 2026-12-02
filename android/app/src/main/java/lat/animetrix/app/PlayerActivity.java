package lat.animetrix.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.DisplayCutout;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

/**
 * Reproductor nativo (ExoPlayer / Media3) para los videos de AnimetrixLat (.mp4 y .m3u8).
 * Lo abre MainActivity cuando el reproductor web pide "ver-nativo". Al terminar devuelve:
 *   ACTION_NEXT  → el usuario quiere el siguiente episodio (o terminó y hay siguiente)
 *   ACTION_WEB   → no se pudo reproducir aquí: usar el reproductor web
 */
public class PlayerActivity extends Activity {

    static final String EXTRA_URL = "url", EXTRA_TITLE = "title", EXTRA_HAS_NEXT = "hasNext", EXTRA_START = "start";
    static final String RESULT_ACTION = "action", ACTION_NEXT = "next", ACTION_WEB = "web";
    private static final String KEY_POS = "pos";

    private ExoPlayer player;
    private PlayerView view;
    private TextView status;
    private LinearLayout errorBox;
    private String url;
    private boolean hasNext;
    private long resumeAt = 0;
    private Button fitBtn;
    private LinearLayout topBar;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Intent in = getIntent();
        url = in.getStringExtra(EXTRA_URL);
        if (url == null || !url.startsWith("https://")) { finish(); return; }
        hasNext = in.getBooleanExtra(EXTRA_HAS_NEXT, false);
        resumeAt = Math.max(0, in.getLongExtra(EXTRA_START, 0));
        if (saved != null) resumeAt = saved.getLong(KEY_POS, resumeAt);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        // Pantalla completa de verdad: el video ocupa también la zona del notch / cámara y detrás de las barras.
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        buildUi(in.getStringExtra(EXTRA_TITLE));
        hideBars();
    }

    /* ---------------- ajuste del video (mismo ajuste que el reproductor web: "video_fit") */

    private boolean fillScreen() {
        return !VideoFit.CONTAIN.equals(getSharedPreferences("app", MODE_PRIVATE).getString("video_fit", VideoFit.COVER));
    }

    @OptIn(markerClass = UnstableApi.class)
    private void applyFit() {
        boolean fill = fillScreen();
        // Ampliar: llena toda la pantalla (recorta un poco los bordes). Ajustar: se ve el cuadro entero.
        view.setResizeMode(fill ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM : AspectRatioFrameLayout.RESIZE_MODE_FIT);
        if (fitBtn != null) fitBtn.setText(fill ? "⤡ Ajustar" : "⤢ Ampliar");
    }

    private void toggleFit() {
        boolean fill = !fillScreen();
        getSharedPreferences("app", MODE_PRIVATE).edit().putString("video_fit", fill ? VideoFit.COVER : VideoFit.CONTAIN).apply();
        applyFit();
        Toast.makeText(this, fill ? R.string.fit_cover : R.string.fit_contain, Toast.LENGTH_SHORT).show();
    }

    /* ---------------- barras del sistema ocultas (se ven deslizando desde el borde) */

    @SuppressWarnings("deprecation")
    private void hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private Button pill(String text, boolean primary) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(14);
        b.setTextColor(primary ? 0xFF07080C : Color.WHITE);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(primary ? 0xFFC8FF2E : 0x66000000);
        bg.setCornerRadius(dp(20));
        if (!primary) bg.setStroke(dp(1), 0x55FFFFFF);
        b.setBackground(bg);
        b.setPadding(dp(16), 0, dp(16), 0);
        b.setMinHeight(dp(40));
        b.setMinimumHeight(dp(40));
        return b;
    }

    private void buildUi(String title) {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        view = new PlayerView(this);
        view.setKeepScreenOn(true);
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS);
        root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Barra de arriba: volver, título y "Siguiente".
        LinearLayout bar = topBar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(8), dp(10), dp(16), dp(10));
        GradientDrawable shade = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { 0xCC000000, 0x00000000 });
        bar.setBackground(shade);

        Button back = new Button(this);
        back.setText("‹");
        back.setTextSize(28);
        back.setTextColor(Color.WHITE);
        back.setBackgroundColor(Color.TRANSPARENT);
        back.setContentDescription("Volver");
        back.setOnClickListener(v -> finish());
        bar.addView(back, new LinearLayout.LayoutParams(dp(48), dp(48)));

        TextView name = new TextView(this);
        name.setText(TextUtils.isEmpty(title) ? "Animetrix" : title);
        name.setTextColor(Color.WHITE);
        name.setTextSize(16);
        name.setSingleLine(true);
        name.setEllipsize(TextUtils.TruncateAt.END);
        bar.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        fitBtn = pill("⤡ Ajustar", false);
        fitBtn.setOnClickListener(v -> toggleFit());
        LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40));
        fp.rightMargin = dp(8);
        bar.addView(fitBtn, fp);

        if (hasNext) {
            Button next = pill("Siguiente ›", true);
            next.setOnClickListener(v -> done(ACTION_NEXT));
            bar.addView(next, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)));
        }
        root.addView(bar, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        // Error: reintentar o pasar al reproductor web.
        errorBox = new LinearLayout(this);
        errorBox.setOrientation(LinearLayout.VERTICAL);
        errorBox.setGravity(Gravity.CENTER);
        errorBox.setBackgroundColor(0xE6000000);
        errorBox.setPadding(dp(24), dp(24), dp(24), dp(24));
        errorBox.setVisibility(View.GONE);
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(15);
        status.setGravity(Gravity.CENTER);
        errorBox.addView(status);
        LinearLayout btns = new LinearLayout(this);
        btns.setOrientation(LinearLayout.HORIZONTAL);
        btns.setGravity(Gravity.CENTER);
        btns.setPadding(0, dp(16), 0, 0);
        Button retry = pill("Reintentar", true);
        retry.setOnClickListener(v -> { errorBox.setVisibility(View.GONE); release(); start(); });
        Button web = pill("Usar el reproductor web", false);
        web.setOnClickListener(v -> done(ACTION_WEB));
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40));
        bp.setMargins(dp(6), 0, dp(6), 0);
        btns.addView(retry, bp);
        btns.addView(web, bp);
        errorBox.addView(btns);
        root.addView(errorBox, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // La barra de arriba aparece y se esconde junto con los controles del reproductor.
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) bar::setVisibility);
        // El video llega hasta los bordes; los botones se corren lo justo para no quedar debajo del notch.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l = 0, t = 0, r = 0;
            if (Build.VERSION.SDK_INT >= 28) {
                DisplayCutout dc = insets.getDisplayCutout();
                if (dc != null) { l = dc.getSafeInsetLeft(); t = dc.getSafeInsetTop(); r = dc.getSafeInsetRight(); }
            }
            topBar.setPadding(dp(8) + l, dp(10) + t, dp(16) + r, dp(10));
            return insets;
        });
        setContentView(root);
        applyFit();
    }

    @OptIn(markerClass = UnstableApi.class)
    private void start() {
        if (player != null) return;
        // Sigue redirecciones (el enlace de MediaFire de AnimetrixLat redirige al archivo).
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setUserAgent("AnimetrixApp/" + BuildConfig.VERSION_NAME + " (Android) ExoPlayer");
        player = new ExoPlayer.Builder(this)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this, http)))
            .setSeekBackIncrementMs(10_000)
            .setSeekForwardIncrementMs(10_000)
            .build();
        view.setPlayer(player);
        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int s) {
                if (s == Player.STATE_ENDED && hasNext) done(ACTION_NEXT);
            }
            @Override public void onPlayerError(@NonNull PlaybackException e) {
                boolean net = e.errorCode >= PlaybackException.ERROR_CODE_IO_UNSPECIFIED && e.errorCode < 3000;
                status.setText(net ? "No se pudo cargar el video. Revisa tu conexión." : "Este video no se puede reproducir aquí.");
                errorBox.setVisibility(View.VISIBLE);
            }
        });
        player.setMediaItem(MediaItem.fromUri(Uri.parse(url)));
        if (resumeAt > 0) player.seekTo(resumeAt);
        player.prepare();
        player.play();
    }

    private void release() {
        if (player == null) return;
        resumeAt = Math.max(0, player.getCurrentPosition());
        view.setPlayer(null);
        player.release();
        player = null;
    }

    private void done(String action) {
        setResult(RESULT_OK, new Intent().putExtra(RESULT_ACTION, action));
        finish();
    }

    @Override protected void onStart() { super.onStart(); start(); }
    @Override protected void onStop() { release(); super.onStop(); }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle out) {
        super.onSaveInstanceState(out);
        out.putLong(KEY_POS, player != null ? player.getCurrentPosition() : resumeAt);
    }

    @Override protected void onResume() { super.onResume(); hideBars(); }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }
}
