package com.example

import android.app.Activity
import android.graphics.Color as AndroidColor
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.example.adblock.AdBlockerEngine
import com.example.ui.AnimetrixViewModel
import com.example.ui.AnimetrixWebView
import com.example.ui.theme.AnimetrixTheme
import com.example.ui.theme.ElectricCrimson
import com.example.ui.theme.MidnightSurface
import com.example.ui.theme.NeonCyan
import com.example.ui.theme.ObsidianBg
import com.example.ui.theme.SlateCard
import com.example.ui.theme.TextPrimary
import com.example.ui.theme.TextSecondary

class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
    )
    setContent {
      AnimetrixTheme {
        AnimetrixAppScreen()
      }
    }
  }
}

@Composable
fun AnimetrixAppScreen(viewModel: AnimetrixViewModel = viewModel()) {
  val uiState by viewModel.uiState.collectAsStateWithLifecycle()
  val context = LocalContext.current

  var webViewRef by remember { mutableStateOf<WebView?>(null) }
  var fullscreenView by remember { mutableStateOf<View?>(null) }
  var fullscreenCallback by remember { mutableStateOf<WebChromeClient.CustomViewCallback?>(null) }

  // Toggle system bars when entering/exiting fullscreen video playback
  DisposableEffect(fullscreenView) {
    val window = (context as? Activity)?.window
    if (window != null) {
      val controller = WindowCompat.getInsetsController(window, window.decorView)
      if (fullscreenView != null) {
        controller.systemBarsBehavior =
          WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
      } else {
        controller.show(WindowInsetsCompat.Type.systemBars())
      }
    }
    onDispose { }
  }

  BackHandler(enabled = fullscreenView != null || uiState.canGoBack) {
    when {
      fullscreenView != null -> {
        fullscreenCallback?.onCustomViewHidden()
        fullscreenView = null
        fullscreenCallback = null
      }
      webViewRef?.canGoBack() == true -> webViewRef?.goBack()
    }
  }

  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(ObsidianBg),
  ) {
    Box(
      modifier = Modifier
        .fillMaxSize()
        .statusBarsPadding()
        .navigationBarsPadding()
        .imePadding(),
    ) {
      AnimetrixWebView(
        modifier = Modifier.fillMaxSize(),
        isAdBlockEnabled = { true },
        isStrictThirdPartyBlock = { true },
        onWebViewCreated = { webViewRef = it },
        onPageStarted = { viewModel.onPageStarted(it) },
        onProgressChanged = { viewModel.onProgressChanged(it) },
        onPageFinished = { url, _, canBack, _ ->
          viewModel.onPageFinished(url, canBack)
        },
        onNavigationUpdated = { canBack, _ ->
          viewModel.onNavigationStateUpdated(canBack)
        },
        onMainFrameError = { viewModel.onPageError() },
        onBlocked = { _, _ -> },
        onEnterFullscreen = { view, callback ->
          fullscreenView = view
          fullscreenCallback = callback
        },
        onExitFullscreen = {
          fullscreenView = null
          fullscreenCallback = null
        },
      )

      // Initial branded splash overlay until animetrix.lat renders
      AnimatedVisibility(
        visible = !uiState.hasInitialPageLoaded && !uiState.hasError,
        enter = fadeIn(),
        exit = fadeOut(),
      ) {
        AnimetrixLoadingSplash()
      }

      // Offline / connection error overlay
      AnimatedVisibility(
        visible = uiState.hasError,
        enter = fadeIn(),
        exit = fadeOut(),
      ) {
        AnimetrixErrorOverlay(
          onRetry = {
            viewModel.clearError()
            webViewRef?.loadUrl(AdBlockerEngine.HOME_URL)
          },
        )
      }
    }

    // Fullscreen video player overlay
    fullscreenView?.let { customView ->
      AndroidView(
        factory = { ctx ->
          FrameLayout(ctx).apply {
            setBackgroundColor(AndroidColor.BLACK)
            (customView.parent as? ViewGroup)?.removeView(customView)
            addView(
              customView,
              FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
              ),
            )
          }
        },
        modifier = Modifier.fillMaxSize(),
      )
    }
  }
}

@Composable
private fun AnimetrixLoadingSplash() {
  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(
        Brush.verticalGradient(
          colors = listOf(ObsidianBg, MidnightSurface, ObsidianBg),
        ),
      ),
    contentAlignment = Alignment.Center,
  ) {
    Column(
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(16.dp),
      modifier = Modifier.padding(24.dp),
    ) {
      Image(
        painter = painterResource(id = R.drawable.animetrix_icon_fg_1796430814495),
        contentDescription = stringResource(R.string.app_name),
        modifier = Modifier
          .size(96.dp)
          .clip(RoundedCornerShape(24.dp)),
      )
      Text(
        text = stringResource(R.string.app_name),
        style = MaterialTheme.typography.headlineMedium,
        color = TextPrimary,
      )
      Text(
        text = stringResource(R.string.studio_name),
        style = MaterialTheme.typography.labelLarge,
        color = NeonCyan,
      )
      CircularProgressIndicator(
        color = ElectricCrimson,
        trackColor = SlateCard,
        strokeWidth = 3.dp,
        modifier = Modifier.size(32.dp),
      )
      Text(
        text = stringResource(R.string.loading_animetrix),
        style = MaterialTheme.typography.bodyMedium,
        color = TextSecondary,
      )
    }
  }
}

@Composable
private fun AnimetrixErrorOverlay(onRetry: () -> Unit) {
  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(ObsidianBg)
      .padding(32.dp),
    contentAlignment = Alignment.Center,
  ) {
    Column(
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
      Box(
        modifier = Modifier
          .size(72.dp)
          .clip(CircleShape)
          .background(ElectricCrimson.copy(alpha = 0.14f)),
        contentAlignment = Alignment.Center,
      ) {
        Icon(
          imageVector = Icons.Filled.CloudOff,
          contentDescription = null,
          tint = ElectricCrimson,
          modifier = Modifier.size(36.dp),
        )
      }
      Text(
        text = stringResource(R.string.error_title),
        style = MaterialTheme.typography.titleLarge,
        color = TextPrimary,
        textAlign = TextAlign.Center,
      )
      Text(
        text = stringResource(R.string.error_subtitle),
        style = MaterialTheme.typography.bodyMedium,
        color = TextSecondary,
        textAlign = TextAlign.Center,
      )
      Spacer(modifier = Modifier.height(6.dp))
      Button(
        onClick = onRetry,
        modifier = Modifier.testTag("retry_button"),
        colors = ButtonDefaults.buttonColors(
          containerColor = ElectricCrimson,
          contentColor = TextPrimary,
        ),
        shape = RoundedCornerShape(14.dp),
      ) {
        Icon(
          imageVector = Icons.Filled.Refresh,
          contentDescription = null,
          modifier = Modifier.size(18.dp),
        )
        Spacer(modifier = Modifier.width(8.dp))
        Text(
          text = stringResource(R.string.retry_button),
          fontWeight = FontWeight.SemiBold,
        )
      }
    }
  }
}
