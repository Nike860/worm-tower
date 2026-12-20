package com.example.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R

val CinzelFontFamily = FontFamily(
    Font(R.font.cinzel, FontWeight.Normal),
    Font(R.font.cinzel, FontWeight.Bold)
)

val JakartaFontFamily = FontFamily(
    Font(R.font.plus_jakarta_sans, FontWeight.Normal),
    Font(R.font.plus_jakarta_sans, FontWeight.SemiBold),
    Font(R.font.plus_jakarta_sans, FontWeight.Bold)
)

object WormColors {
    val BgObsidian = Color(0xFF1B1714)
    val SurfaceCard = Color(0xE61B1714)
    val SurfaceElevated = Color(0xFF28221D)
    val BorderBronze = Color(0xFF6E583B)
    val GoldAmber = Color(0xFFF2B84B)
    val BrassGold = Color(0xFFD8A648)
    val EmeraldRune = Color(0xFF2EF2A0)
    val EmeraldDark = Color(0xFF0E2920)
    val SteamCyan = Color(0xFF7CE8FF)
    val MagmaCore = Color(0xFFFF4814)
    val CrimsonHeart = Color(0xFFFF5A52)
    val ParchmentLight = Color(0xFFFAF0DC)
    val SandstoneMuted = Color(0xFFCBBBA2)
    val SandstoneDim = Color(0xFF8B7E6E)
}

private val DarkDioramaColorScheme = darkColorScheme(
    primary = WormColors.GoldAmber,
    onPrimary = WormColors.BgObsidian,
    primaryContainer = Color(0xFF3E2D16),
    onPrimaryContainer = WormColors.ParchmentLight,
    secondary = WormColors.EmeraldRune,
    onSecondary = Color(0xFF082017),
    secondaryContainer = WormColors.EmeraldDark,
    onSecondaryContainer = Color(0xFFA7F3D0),
    tertiary = WormColors.SteamCyan,
    onTertiary = Color(0xFF092229),
    background = WormColors.BgObsidian,
    onBackground = WormColors.ParchmentLight,
    surface = WormColors.SurfaceElevated,
    onSurface = WormColors.ParchmentLight,
    surfaceVariant = Color(0xFF332B24),
    onSurfaceVariant = WormColors.SandstoneMuted,
    outline = WormColors.BorderBronze,
    outlineVariant = Color(0xFF4B3D2C),
    error = WormColors.MagmaCore,
    onError = Color.White,
    errorContainer = Color(0xFF4A180B),
    onErrorContainer = Color(0xFFFFDAD1)
)

private val WormTypography = Typography(
    displaySmall = TextStyle(
        fontFamily = CinzelFontFamily,
        fontWeight = FontWeight.Bold,
        fontSize = 32.sp,
        lineHeight = 38.sp,
        letterSpacing = 1.2.sp
    ),
    headlineMedium = TextStyle(
        fontFamily = CinzelFontFamily,
        fontWeight = FontWeight.Bold,
        fontSize = 24.sp,
        lineHeight = 30.sp,
        letterSpacing = 0.8.sp
    ),
    titleLarge = TextStyle(
        fontFamily = CinzelFontFamily,
        fontWeight = FontWeight.Bold,
        fontSize = 20.sp,
        lineHeight = 26.sp,
        letterSpacing = 0.5.sp
    ),
    titleMedium = TextStyle(
        fontFamily = JakartaFontFamily,
        fontWeight = FontWeight.Bold,
        fontSize = 16.sp,
        lineHeight = 22.sp
    ),
    bodyLarge = TextStyle(
        fontFamily = JakartaFontFamily,
        fontWeight = FontWeight.Normal,
        fontSize = 15.sp,
        lineHeight = 21.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = JakartaFontFamily,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
        lineHeight = 18.sp
    ),
    labelLarge = TextStyle(
        fontFamily = JakartaFontFamily,
        fontWeight = FontWeight.Bold,
        fontSize = 14.sp,
        lineHeight = 18.sp,
        letterSpacing = 0.5.sp
    ),
    labelSmall = TextStyle(
        fontFamily = JakartaFontFamily,
        fontWeight = FontWeight.Bold,
        fontSize = 11.sp,
        lineHeight = 14.sp,
        letterSpacing = 0.6.sp
    )
)

private val WormShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(20.dp)
)

@Composable
fun WormTowerTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = DarkDioramaColorScheme,
        typography = WormTypography,
        shapes = WormShapes,
        content = content
    )
}
