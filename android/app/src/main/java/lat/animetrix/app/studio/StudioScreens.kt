package lat.animetrix.app.studio

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import lat.animetrix.app.R
import lat.animetrix.app.studio.theme.AnimetrixTheme
import lat.animetrix.app.studio.theme.ElectricCrimson
import lat.animetrix.app.studio.theme.MidnightSurface
import lat.animetrix.app.studio.theme.NeonCyan
import lat.animetrix.app.studio.theme.ObsidianBg
import lat.animetrix.app.studio.theme.SlateCard
import lat.animetrix.app.studio.theme.TextPrimary
import lat.animetrix.app.studio.theme.TextSecondary

/**
 * Pantallas nativas hechas en Android Studio (Jetpack Compose), dentro de la app oficial:
 * la de carga (hasta que animetrix.lat se dibuja) y la de sin conexión.
 * MainActivity (Java) las muestra y oculta como cualquier otra vista.
 */
object StudioScreens {
  @JvmStatic
  fun install(loader: ComposeView, offline: ComposeView, onRetry: Runnable) {
    loader.setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
    loader.setContent { AnimetrixTheme { AnimetrixLoadingSplash() } }
    offline.setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
    offline.setContent { AnimetrixTheme { AnimetrixErrorOverlay(onRetry = { onRetry.run() }) } }
  }
}

@Composable
fun AnimetrixLoadingSplash() {
  Box(
    modifier = Modifier
      .fillMaxSize()
      .background(Brush.verticalGradient(colors = listOf(ObsidianBg, MidnightSurface, ObsidianBg))),
    contentAlignment = Alignment.Center,
  ) {
    Column(
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(16.dp),
      modifier = Modifier.padding(24.dp),
    ) {
      Image(
        painter = painterResource(id = R.drawable.logo_studio),
        contentDescription = stringResource(R.string.app_name),
        modifier = Modifier.size(96.dp).clip(RoundedCornerShape(24.dp)),
      )
      Text(text = stringResource(R.string.app_name), style = MaterialTheme.typography.headlineMedium, color = TextPrimary)
      Text(text = stringResource(R.string.studio_name), style = MaterialTheme.typography.labelLarge, color = NeonCyan)
      CircularProgressIndicator(
        color = ElectricCrimson,
        trackColor = SlateCard,
        strokeWidth = 3.dp,
        modifier = Modifier.size(32.dp),
      )
      Text(text = stringResource(R.string.loading_animetrix), style = MaterialTheme.typography.bodyMedium, color = TextSecondary)
    }
  }
}

@Composable
fun AnimetrixErrorOverlay(onRetry: () -> Unit) {
  Box(
    modifier = Modifier.fillMaxSize().background(ObsidianBg).padding(32.dp),
    contentAlignment = Alignment.Center,
  ) {
    Column(
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
      Box(
        modifier = Modifier.size(72.dp).clip(CircleShape).background(ElectricCrimson.copy(alpha = 0.14f)),
        contentAlignment = Alignment.Center,
      ) {
        Icon(imageVector = Icons.Filled.CloudOff, contentDescription = null, tint = ElectricCrimson, modifier = Modifier.size(36.dp))
      }
      Text(
        text = stringResource(R.string.offline_title),
        style = MaterialTheme.typography.titleLarge,
        color = TextPrimary,
        textAlign = TextAlign.Center,
      )
      Text(
        text = stringResource(R.string.offline_text),
        style = MaterialTheme.typography.bodyMedium,
        color = TextSecondary,
        textAlign = TextAlign.Center,
      )
      Spacer(modifier = Modifier.height(6.dp))
      Button(
        onClick = onRetry,
        modifier = Modifier.testTag("retry_button"),
        colors = ButtonDefaults.buttonColors(containerColor = ElectricCrimson, contentColor = TextPrimary),
        shape = RoundedCornerShape(14.dp),
      ) {
        Icon(imageVector = Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(modifier = Modifier.width(8.dp))
        Text(text = stringResource(R.string.retry), fontWeight = FontWeight.SemiBold)
      }
    }
  }
}
