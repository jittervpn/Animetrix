package lat.animetrix.app.studio.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable

private val AnimetrixDarkColorScheme = darkColorScheme(
  primary = ElectricCrimson,
  onPrimary = TextPrimary,
  primaryContainer = SlateCard,
  onPrimaryContainer = SoftCrimson,
  secondary = NeonCyan,
  onSecondary = ObsidianBg,
  secondaryContainer = SlateCard,
  onSecondaryContainer = NeonCyan,
  tertiary = EmeraldShield,
  background = ObsidianBg,
  onBackground = TextPrimary,
  surface = MidnightSurface,
  onSurface = TextPrimary,
  surfaceVariant = SlateCard,
  onSurfaceVariant = TextSecondary,
  outline = SlateBorder,
  error = ElectricCrimson,
  onError = TextPrimary,
)

@Composable
fun AnimetrixTheme(content: @Composable () -> Unit) {
  MaterialTheme(
    colorScheme = AnimetrixDarkColorScheme,
    typography = Typography,
    content = content,
  )
}
