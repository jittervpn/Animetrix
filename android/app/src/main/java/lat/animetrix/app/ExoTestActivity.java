package lat.animetrix.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.PlayerView;

/**
 * PRUEBA: reproductor nativo con ExoPlayer (Media3), fuera del visor web.
 * Se abre con el ícono "Probar ExoPlayer" (solo en el APK de prueba). Arriba se puede pegar otro enlace
 * (.m3u8, .mp4…) y tocar ▶. Abajo muestra el estado, la resolución y la calidad que eligió ExoPlayer.
 * No toca nada del reproductor actual de la app.
 */
public class ExoTestActivity extends Activity {

    static final String DEFAULT_URL = "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8";
    private static final String KEY_URL = "url", KEY_POS = "pos";

    private ExoPlayer player;
    private PlayerView view;
    private EditText input;
    private TextView info;
    private String url = DEFAULT_URL;
    private long resumeAt = 0;
    private String state = "", size = "", quality = "";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        Intent in = getIntent();
        String fromIntent = in != null ? in.getStringExtra(KEY_URL) : null;
        if (fromIntent == null && in != null && in.getData() != null) fromIntent = in.getData().getQueryParameter(KEY_URL);
        if (isPlayable(fromIntent)) url = fromIntent;
        if (saved != null) {
            String u = saved.getString(KEY_URL);
            if (isPlayable(u)) url = u;
            resumeAt = saved.getLong(KEY_POS, 0);
        }
        buildUi();
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private void buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        view = new PlayerView(this);
        view.setKeepScreenOn(true);
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS);
        root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Barra de arriba: enlace + botón ▶
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(10), dp(8), dp(10), dp(8));
        bar.setBackgroundColor(0xCC07080C);

        TextView tag = new TextView(this);
        tag.setText("ExoPlayer · prueba");
        tag.setTextColor(0xFFC8FF2E);
        tag.setTextSize(12);
        tag.setPadding(0, 0, dp(8), 0);
        bar.addView(tag);

        input = new EditText(this);
        input.setSingleLine(true);
        input.setText(url);
        input.setTextColor(Color.WHITE);
        input.setHintTextColor(0x88FFFFFF);
        input.setHint("Pega un enlace .m3u8 o .mp4");
        input.setTextSize(13);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        input.setImeOptions(EditorInfo.IME_ACTION_GO);
        GradientDrawable box = new GradientDrawable();
        box.setColor(0xFF161A23);
        box.setCornerRadius(dp(10));
        input.setBackground(box);
        input.setPadding(dp(10), dp(6), dp(10), dp(6));
        input.setOnEditorActionListener((v, id, ev) -> {
            if (id == EditorInfo.IME_ACTION_GO || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER)) { playTyped(); return true; }
            return false;
        });
        bar.addView(input, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        Button go = new Button(this);
        go.setText("▶");
        go.setTextColor(0xFF07080C);
        GradientDrawable btn = new GradientDrawable();
        btn.setColor(0xFFC8FF2E);
        btn.setCornerRadius(dp(10));
        go.setBackground(btn);
        go.setOnClickListener(v -> playTyped());
        LinearLayout.LayoutParams gp = new LinearLayout.LayoutParams(dp(48), dp(40));
        gp.leftMargin = dp(8);
        bar.addView(go, gp);

        root.addView(bar, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        // Línea de abajo: estado, resolución y calidad
        info = new TextView(this);
        info.setTextColor(Color.WHITE);
        info.setTextSize(12);
        info.setBackgroundColor(0x99000000);
        info.setPadding(dp(10), dp(4), dp(10), dp(4));
        FrameLayout.LayoutParams ip = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.START);
        ip.bottomMargin = dp(70);
        ip.leftMargin = dp(10);
        root.addView(info, ip);

        // La barra y la info se esconden junto con los controles del reproductor.
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) visibility -> {
            bar.setVisibility(visibility);
            info.setVisibility(visibility);
        });

        setContentView(root);
    }

    private static boolean isPlayable(String u) {
        if (u == null) return false;
        Uri p = Uri.parse(u.trim());
        return ("https".equals(p.getScheme()) || "http".equals(p.getScheme())) && p.getHost() != null;
    }

    private void playTyped() {
        String u = input.getText().toString().trim();
        if (!isPlayable(u)) { setInfo("Enlace no válido (debe empezar con https://)"); return; }
        InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(input.getWindowToken(), 0);
        input.clearFocus();
        url = u;
        resumeAt = 0;
        release();
        start();
    }

    private void start() {
        if (player != null) return;
        state = "Cargando…"; size = ""; quality = "";
        updateInfo();
        player = new ExoPlayer.Builder(this).build();
        view.setPlayer(player);
        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int s) {
                state = s == Player.STATE_BUFFERING ? "Cargando…" : s == Player.STATE_READY ? "Listo" : s == Player.STATE_ENDED ? "Terminó" : "";
                updateInfo();
            }
            @Override public void onIsPlayingChanged(boolean playing) {
                if (playing) { state = "Reproduciendo"; updateInfo(); }
            }
            @Override public void onVideoSizeChanged(@NonNull VideoSize v) {
                if (v.width > 0) { size = v.width + "×" + v.height; updateInfo(); }
            }
            @Override public void onTracksChanged(@NonNull Tracks tracks) {
                Format f = player != null ? player.getVideoFormat() : null;
                if (f != null && f.bitrate > 0) { quality = Math.round(f.bitrate / 1000f) + " kbps"; updateInfo(); }
            }
            @Override public void onPlayerError(@NonNull PlaybackException e) {
                state = "Error: " + e.getErrorCodeName();
                updateInfo();
            }
        });
        player.setMediaItem(MediaItem.fromUri(url));
        if (resumeAt > 0) player.seekTo(resumeAt);
        player.prepare();
        player.play();
    }

    private void setInfo(String s) { state = s; updateInfo(); }

    private void updateInfo() {
        if (info == null) return;
        StringBuilder b = new StringBuilder(state);
        if (!size.isEmpty()) b.append(" · ").append(size);
        if (!quality.isEmpty()) b.append(" · ").append(quality);
        info.setText(b.toString());
    }

    private void release() {
        if (player == null) return;
        resumeAt = Math.max(0, player.getCurrentPosition());
        view.setPlayer(null);
        player.release();
        player = null;
    }

    @Override protected void onStart() { super.onStart(); start(); }
    @Override protected void onStop() { release(); super.onStop(); }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle out) {
        super.onSaveInstanceState(out);
        out.putString(KEY_URL, url);
        out.putLong(KEY_POS, player != null ? player.getCurrentPosition() : resumeAt);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // Pantalla completa (se puede volver a mostrar la barra deslizando).
        if (hasFocus) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
}
