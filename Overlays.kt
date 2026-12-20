package com.example.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.TabRowDefaults
import androidx.compose.material3.TabRowDefaults.tabIndicatorOffset
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.game.AttributeKey
import com.example.game.GameConfig
import com.example.game.GamePhase
import com.example.game.GearKey
import com.example.game.ProgressionCatalog
import com.example.game.WormAIState
import com.example.game.WormVariant
import com.example.ui.theme.CinzelFontFamily
import com.example.ui.theme.WormColors

@Composable
fun BreachVignetteOverlay(active: Boolean) {
    if (!active) return
    val pulse by rememberInfiniteTransition(label = "breach").animateFloat(
        initialValue = 0.25f,
        targetValue = 0.55f,
        animationSpec = infiniteRepeatable(tween(450), RepeatMode.Reverse),
        label = "breachAlpha"
    )
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.radialGradient(
                    colors = listOf(
                        Color.Transparent,
                        Color.Transparent,
                        WormColors.MagmaCore.copy(alpha = pulse)
                    )
                )
            )
    )
}

@Composable
fun HudBar(
    uiState: WormTowerUiState,
    onOpenMenu: () -> Unit,
    modifier: Modifier = Modifier
) {
    val telemetry = uiState.telemetry
    val wormDanger = telemetry.wormState == WormAIState.TELEGRAPH || telemetry.wormState == WormAIState.LUNGE

    Box(
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = 12.dp, vertical = 8.dp)
    ) {
        Surface(
            color = WormColors.BgObsidian.copy(alpha = 0.82f),
            shape = RoundedCornerShape(14.dp),
            border = BorderStroke(1.dp, WormColors.BorderBronze),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 6.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = "T${uiState.gameState.level}/${GameConfig.TOTAL_TIERS}",
                            style = MaterialTheme.typography.labelLarge,
                            color = WormColors.GoldAmber
                        )
                        Text(
                            text = "${uiState.gameState.score} pts",
                            style = MaterialTheme.typography.labelLarge,
                            color = WormColors.ParchmentLight
                        )
                        Text(
                            text = "${uiState.progression.coins}g",
                            style = MaterialTheme.typography.labelLarge,
                            color = WormColors.BrassGold
                        )
                    }

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        // Hearts
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            for (i in 0 until telemetry.maxHearts) {
                                val filled = i < telemetry.hearts
                                Icon(
                                    imageVector = Icons.Filled.Favorite,
                                    contentDescription = if (filled) stringResource(R.string.cd_heart_full) else stringResource(R.string.cd_heart_empty),
                                    tint = if (filled) WormColors.CrimsonHeart else WormColors.SandstoneDim.copy(alpha = 0.4f),
                                    modifier = Modifier.size(15.dp)
                                )
                            }
                        }

                        // Grip & Altitude
                        Text(
                            text = stringResource(R.string.hud_grip_alt, telemetry.staminaPct, telemetry.altitudePct),
                            style = MaterialTheme.typography.labelSmall,
                            color = if (telemetry.staminaPct < 25) WormColors.MagmaCore else WormColors.SteamCyan
                        )

                        if (telemetry.wormVariant != WormVariant.STONE) {
                            Surface(
                                color = WormColors.MagmaCore.copy(alpha = 0.25f),
                                shape = RoundedCornerShape(6.dp)
                            ) {
                                Text(
                                    text = if (telemetry.wormVariant == WormVariant.TWIN) {
                                        stringResource(R.string.badge_twin_hydra)
                                    } else {
                                        stringResource(R.string.badge_armored)
                                    },
                                    style = MaterialTheme.typography.labelSmall,
                                    color = WormColors.GoldAmber,
                                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp)
                                )
                            }
                        }

                        if (telemetry.inAlcove) {
                            Surface(
                                color = WormColors.EmeraldDark,
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, WormColors.EmeraldRune)
                            ) {
                                Text(
                                    text = stringResource(R.string.badge_safe),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = WormColors.EmeraldRune,
                                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp)
                                )
                            }
                        }

                        if (wormDanger) {
                            Surface(
                                color = WormColors.MagmaCore,
                                shape = RoundedCornerShape(6.dp)
                            ) {
                                Text(
                                    text = stringResource(R.string.badge_breach),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color.White,
                                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }

                IconButton(
                    onClick = onOpenMenu,
                    modifier = Modifier.testTag("hud_menu_button")
                ) {
                    Icon(
                        imageVector = Icons.Filled.Menu,
                        contentDescription = stringResource(R.string.btn_menu),
                        tint = WormColors.GoldAmber
                    )
                }
            }
        }
    }
}

@Composable
fun FreefallBanner(visible: Boolean, modifier: Modifier = Modifier) {
    AnimatedVisibility(
        visible = visible,
        enter = fadeIn(),
        exit = fadeOut(),
        modifier = modifier
    ) {
        Surface(
            color = WormColors.BgObsidian.copy(alpha = 0.85f),
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.5.dp, WormColors.MagmaCore)
        ) {
            Text(
                text = stringResource(R.string.banner_freefall),
                fontFamily = CinzelFontFamily,
                fontWeight = FontWeight.Bold,
                fontSize = 22.sp,
                color = WormColors.GoldAmber,
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 12.dp)
            )
        }
    }
}

@Composable
fun StartOverlay(
    uiState: WormTowerUiState,
    onStart: () -> Unit,
    onAdjustTier: (Int) -> Unit,
    onOpenOutpost: () -> Unit,
    onOpenHowToPlay: () -> Unit
) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .background(WormColors.BgObsidian.copy(alpha = 0.48f))
            .padding(20.dp)
    ) {
        DioramaModalCard(
            modifier = Modifier
                .widthIn(max = 460.dp)
                .fillMaxWidth()
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(24.dp)
            ) {
                Surface(
                    color = WormColors.GoldAmber.copy(alpha = 0.16f),
                    shape = RoundedCornerShape(50),
                    border = BorderStroke(1.dp, WormColors.BorderBronze)
                ) {
                    Text(
                        text = stringResource(R.string.badge_diorama_ascent, uiState.progression.coins),
                        style = MaterialTheme.typography.labelSmall,
                        color = WormColors.GoldAmber,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp)
                    )
                }

                Text(
                    text = stringResource(R.string.app_name),
                    style = MaterialTheme.typography.displaySmall,
                    color = WormColors.ParchmentLight,
                    textAlign = TextAlign.Center
                )

                Text(
                    text = stringResource(R.string.game_subtitle),
                    style = MaterialTheme.typography.bodyMedium,
                    color = WormColors.SandstoneMuted,
                    textAlign = TextAlign.Center
                )

                if (uiState.progression.highestTier > 1) {
                    Surface(
                        color = WormColors.SurfaceElevated,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, WormColors.BorderBronze),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)
                        ) {
                            Text(
                                text = stringResource(R.string.label_start_tier),
                                style = MaterialTheme.typography.labelLarge,
                                color = WormColors.SandstoneMuted
                            )
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(
                                    onClick = { onAdjustTier(-1) },
                                    enabled = uiState.selectedStartTier > 1,
                                    modifier = Modifier.testTag("start_tier_minus_button")
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.Remove,
                                        contentDescription = stringResource(R.string.cd_decrease_tier),
                                        tint = if (uiState.selectedStartTier > 1) WormColors.GoldAmber else WormColors.SandstoneDim
                                    )
                                }
                                Text(
                                    text = "${uiState.selectedStartTier} / ${uiState.progression.highestTier}",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = WormColors.GoldAmber,
                                    modifier = Modifier.padding(horizontal = 6.dp)
                                )
                                IconButton(
                                    onClick = { onAdjustTier(1) },
                                    enabled = uiState.selectedStartTier < uiState.progression.highestTier,
                                    modifier = Modifier.testTag("start_tier_plus_button")
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.Add,
                                        contentDescription = stringResource(R.string.cd_increase_tier),
                                        tint = if (uiState.selectedStartTier < uiState.progression.highestTier) WormColors.GoldAmber else WormColors.SandstoneDim
                                    )
                                }
                            }
                        }
                    }
                }

                Button(
                    onClick = onStart,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = WormColors.GoldAmber,
                        contentColor = WormColors.BgObsidian
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp)
                        .testTag("start_climb_button")
                ) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = if (uiState.selectedStartTier > 1) {
                            stringResource(R.string.btn_climb_tier, uiState.selectedStartTier)
                        } else {
                            stringResource(R.string.btn_start_climb)
                        },
                        fontWeight = FontWeight.ExtraBold
                    )
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    OutlinedButton(
                        onClick = onOpenOutpost,
                        border = BorderStroke(1.dp, WormColors.BorderBronze),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("outpost_store_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Storefront,
                            contentDescription = null,
                            tint = WormColors.GoldAmber,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = stringResource(R.string.btn_outpost_store),
                            color = WormColors.ParchmentLight,
                            fontSize = 12.sp
                        )
                    }

                    OutlinedButton(
                        onClick = onOpenHowToPlay,
                        border = BorderStroke(1.dp, WormColors.BorderBronze),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("how_to_play_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Info,
                            contentDescription = null,
                            tint = WormColors.SteamCyan,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = stringResource(R.string.btn_how_to_play),
                            color = WormColors.ParchmentLight,
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun GameMenuModal(
    uiState: WormTowerUiState,
    onResume: () -> Unit,
    onOpenOutpost: () -> Unit,
    onToggleSfx: () -> Unit,
    onToggleMusic: () -> Unit,
    onToggleAssist: () -> Unit,
    onRetryLevel: () -> Unit,
    onOpenHowToPlay: () -> Unit,
    onQuitToMenu: () -> Unit
) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .background(WormColors.BgObsidian.copy(alpha = 0.65f))
            .padding(20.dp)
    ) {
        DioramaModalCard(
            modifier = Modifier
                .widthIn(max = 420.dp)
                .fillMaxWidth()
        ) {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(20.dp)
            ) {
                Text(
                    text = stringResource(R.string.title_game_menu),
                    style = MaterialTheme.typography.headlineMedium,
                    color = WormColors.GoldAmber,
                    modifier = Modifier.align(Alignment.CenterHorizontally)
                )

                Button(
                    onClick = onResume,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = WormColors.GoldAmber,
                        contentColor = WormColors.BgObsidian
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("resume_button")
                ) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.btn_resume), fontWeight = FontWeight.Bold)
                }

                OutlinedButton(
                    onClick = onOpenOutpost,
                    border = BorderStroke(1.dp, WormColors.BorderBronze),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("menu_outpost_button")
                ) {
                    Icon(Icons.Filled.Storefront, contentDescription = null, tint = WormColors.GoldAmber)
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "${stringResource(R.string.btn_outpost_store)} (${uiState.progression.coins}g)",
                        color = WormColors.ParchmentLight
                    )
                }

                // Toggles: SFX, Music, Assist
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    ToggleChipButton(
                        label = stringResource(R.string.toggle_sfx),
                        active = !uiState.isSfxMuted,
                        icon = if (uiState.isSfxMuted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
                        onClick = onToggleSfx,
                        tag = "toggle_sfx_button",
                        modifier = Modifier.weight(1f)
                    )
                    ToggleChipButton(
                        label = stringResource(R.string.toggle_music),
                        active = !uiState.isMusicMuted,
                        icon = Icons.Filled.MusicNote,
                        onClick = onToggleMusic,
                        tag = "toggle_music_button",
                        modifier = Modifier.weight(1f)
                    )
                    ToggleChipButton(
                        label = stringResource(R.string.toggle_assist),
                        active = uiState.assistOn,
                        icon = Icons.Filled.Shield,
                        onClick = onToggleAssist,
                        tag = "toggle_assist_button",
                        modifier = Modifier.weight(1f)
                    )
                }

                OutlinedButton(
                    onClick = onRetryLevel,
                    border = BorderStroke(1.dp, WormColors.BorderBronze),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("menu_retry_button")
                ) {
                    Icon(Icons.Filled.Refresh, contentDescription = null, tint = WormColors.SteamCyan)
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.btn_try_again_level), color = WormColors.ParchmentLight)
                }

                OutlinedButton(
                    onClick = onOpenHowToPlay,
                    border = BorderStroke(1.dp, WormColors.BorderBronze),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("menu_how_to_button")
                ) {
                    Icon(Icons.Filled.Info, contentDescription = null, tint = WormColors.SteamCyan)
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.btn_how_to_play), color = WormColors.ParchmentLight)
                }

                OutlinedButton(
                    onClick = onQuitToMenu,
                    border = BorderStroke(1.dp, WormColors.MagmaCore.copy(alpha = 0.7f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("menu_quit_button")
                ) {
                    Text(stringResource(R.string.btn_quit_to_menu), color = WormColors.MagmaCore)
                }
            }
        }
    }
}

@Composable
private fun ToggleChipButton(
    label: String,
    active: Boolean,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    onClick: () -> Unit,
    tag: String,
    modifier: Modifier = Modifier
) {
    Surface(
        color = if (active) WormColors.GoldAmber.copy(alpha = 0.22f) else WormColors.SurfaceElevated,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, if (active) WormColors.GoldAmber else WormColors.BorderBronze),
        modifier = modifier
            .height(48.dp)
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .testTag(tag)
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
            modifier = Modifier.padding(horizontal = 6.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = if (active) WormColors.GoldAmber else WormColors.SandstoneDim,
                modifier = Modifier.size(16.dp)
            )
            Spacer(Modifier.width(4.dp))
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = if (active) WormColors.GoldAmber else WormColors.SandstoneDim
            )
        }
    }
}

@Composable
fun OutpostModal(
    uiState: WormTowerUiState,
    onSelectTab: (OutpostTab) -> Unit,
    onBuyAttribute: (AttributeKey) -> Unit,
    onBuyGear: (GearKey) -> Unit,
    onClose: () -> Unit
) {
    val prog = uiState.progression
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .background(WormColors.BgObsidian.copy(alpha = 0.72f))
            .padding(16.dp)
    ) {
        DioramaModalCard(
            modifier = Modifier
                .widthIn(max = 520.dp)
                .fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .padding(18.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = stringResource(R.string.title_outpost),
                            style = MaterialTheme.typography.titleLarge,
                            color = WormColors.GoldAmber
                        )
                        Text(
                            text = stringResource(R.string.subtitle_outpost),
                            style = MaterialTheme.typography.bodyMedium,
                            color = WormColors.SandstoneMuted
                        )
                    }
                    Surface(
                        color = WormColors.GoldAmber.copy(alpha = 0.16f),
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, WormColors.GoldAmber)
                    ) {
                        Text(
                            text = "${prog.coins} Gold",
                            style = MaterialTheme.typography.labelLarge,
                            color = WormColors.GoldAmber,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                }

                TabRow(
                    selectedTabIndex = uiState.outpostTab.ordinal,
                    containerColor = WormColors.SurfaceElevated,
                    contentColor = WormColors.GoldAmber,
                    indicator = { tabPositions ->
                        TabRowDefaults.SecondaryIndicator(
                            modifier = Modifier.tabIndicatorOffset(tabPositions[uiState.outpostTab.ordinal]),
                            color = WormColors.GoldAmber
                        )
                    },
                    modifier = Modifier.clip(RoundedCornerShape(10.dp))
                ) {
                    Tab(
                        selected = uiState.outpostTab == OutpostTab.ATTRIBUTES,
                        onClick = { onSelectTab(OutpostTab.ATTRIBUTES) },
                        text = { Text(stringResource(R.string.tab_attributes)) },
                        modifier = Modifier.testTag("tab_attributes")
                    )
                    Tab(
                        selected = uiState.outpostTab == OutpostTab.GEAR,
                        onClick = { onSelectTab(OutpostTab.GEAR) },
                        text = { Text(stringResource(R.string.tab_gear)) },
                        modifier = Modifier.testTag("tab_gear")
                    )
                }

                if (uiState.outpostTab == OutpostTab.ATTRIBUTES) {
                    for (item in ProgressionCatalog.ATTRIBUTES) {
                        val lv = prog.attributeLevel(item.key)
                        val maxed = lv >= ProgressionCatalog.MAX_ATTR_LEVEL
                        val cost = ProgressionCatalog.getAttributeCost(item, lv)
                        val canAfford = !maxed && prog.coins >= cost
                        OutpostItemCard(
                            title = item.label,
                            badge = "Lv $lv/${ProgressionCatalog.MAX_ATTR_LEVEL}",
                            desc = item.shortDesc,
                            maxed = maxed,
                            cost = cost,
                            canAfford = canAfford,
                            buttonTag = "buy_attr_${item.key.name.lowercase()}",
                            onBuy = { onBuyAttribute(item.key) }
                        )
                    }
                } else {
                    for (item in ProgressionCatalog.GEAR) {
                        val tier = prog.gearTier(item.key)
                        val maxed = tier >= ProgressionCatalog.MAX_GEAR_TIER
                        val cost = ProgressionCatalog.getGearNextCost(item, tier)
                        val canAfford = !maxed && prog.coins >= cost
                        val idx = (tier - 1).coerceIn(0, item.tierNames.lastIndex)
                        val nextIdx = tier.coerceIn(0, item.tierNames.lastIndex)
                        OutpostItemCard(
                            title = "${item.label}: ${item.tierNames[idx]}",
                            badge = "Tier $tier/${ProgressionCatalog.MAX_GEAR_TIER}",
                            desc = if (maxed) {
                                item.tierDescs[idx]
                            } else {
                                "${item.tierDescs[idx]} -> Next: ${item.tierNames[nextIdx]} (${item.tierDescs[nextIdx]})"
                            },
                            maxed = maxed,
                            cost = cost,
                            canAfford = canAfford,
                            buttonTag = "buy_gear_${item.key.name.lowercase()}",
                            onBuy = { onBuyGear(item.key) }
                        )
                    }
                }

                Button(
                    onClick = onClose,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = WormColors.GoldAmber,
                        contentColor = WormColors.BgObsidian
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("outpost_done_button")
                ) {
                    Text(stringResource(R.string.btn_done), fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun OutpostItemCard(
    title: String,
    badge: String,
    desc: String,
    maxed: Boolean,
    cost: Int,
    canAfford: Boolean,
    buttonTag: String,
    onBuy: () -> Unit
) {
    Surface(
        color = WormColors.SurfaceElevated,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, WormColors.BorderBronze),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.padding(12.dp)
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium,
                        color = WormColors.ParchmentLight
                    )
                    Text(
                        text = badge,
                        style = MaterialTheme.typography.labelSmall,
                        color = WormColors.EmeraldRune
                    )
                }
                Text(
                    text = desc,
                    style = MaterialTheme.typography.bodyMedium,
                    color = WormColors.SandstoneMuted
                )
            }

            Button(
                onClick = onBuy,
                enabled = canAfford,
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (maxed) WormColors.EmeraldDark else WormColors.GoldAmber,
                    contentColor = if (maxed) WormColors.EmeraldRune else WormColors.BgObsidian,
                    disabledContainerColor = WormColors.BgObsidian,
                    disabledContentColor = WormColors.SandstoneDim
                ),
                modifier = Modifier
                    .height(48.dp)
                    .testTag(buttonTag)
            ) {
                if (maxed) {
                    Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(stringResource(R.string.label_maxed))
                } else {
                    Text("${cost}g", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
fun HowToPlayModal(onClose: () -> Unit) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .background(WormColors.BgObsidian.copy(alpha = 0.72f))
            .padding(20.dp)
    ) {
        DioramaModalCard(
            modifier = Modifier
                .widthIn(max = 460.dp)
                .fillMaxWidth()
        ) {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(22.dp)
            ) {
                Text(
                    text = stringResource(R.string.title_how_to_play),
                    style = MaterialTheme.typography.headlineMedium,
                    color = WormColors.GoldAmber
                )
                GuideParagraph(stringResource(R.string.how_to_orbit_title), stringResource(R.string.how_to_orbit_body))
                GuideParagraph(stringResource(R.string.how_to_jump_title), stringResource(R.string.how_to_jump_body))
                GuideParagraph(stringResource(R.string.how_to_grapple_title), stringResource(R.string.how_to_grapple_body))
                GuideParagraph(stringResource(R.string.how_to_breach_title), stringResource(R.string.how_to_breach_body))

                Button(
                    onClick = onClose,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = WormColors.GoldAmber,
                        contentColor = WormColors.BgObsidian
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("how_to_close_button")
                ) {
                    Text(stringResource(R.string.btn_close), fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun GuideParagraph(title: String, body: String) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(text = title, style = MaterialTheme.typography.titleMedium, color = WormColors.EmeraldRune)
        Text(text = body, style = MaterialTheme.typography.bodyMedium, color = WormColors.SandstoneMuted)
    }
}

@Composable
fun EndStateOverlay(
    uiState: WormTowerUiState,
    onAdvanceNextTier: () -> Unit,
    onOpenOutpost: () -> Unit,
    onRetryTier: () -> Unit,
    onPlayAgain: () -> Unit,
    onMainMenu: () -> Unit
) {
    val status = uiState.gameState.status
    if (status != GamePhase.LEVEL_COMPLETE && status != GamePhase.GAME_OVER && status != GamePhase.VICTORY) return

    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .background(WormColors.BgObsidian.copy(alpha = 0.65f))
            .padding(20.dp)
    ) {
        DioramaModalCard(
            modifier = Modifier
                .widthIn(max = 440.dp)
                .fillMaxWidth()
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(24.dp)
            ) {
                when (status) {
                    GamePhase.LEVEL_COMPLETE -> {
                        Icon(
                            imageVector = Icons.Filled.Bolt,
                            contentDescription = null,
                            tint = WormColors.EmeraldRune,
                            modifier = Modifier.size(36.dp)
                        )
                        Text(
                            text = stringResource(R.string.title_tier_cleared, uiState.gameState.level),
                            style = MaterialTheme.typography.headlineMedium,
                            color = WormColors.EmeraldRune,
                            textAlign = TextAlign.Center
                        )
                        Text(
                            text = stringResource(
                                R.string.summary_score_coins,
                                uiState.gameState.score,
                                uiState.progression.coins
                            ),
                            style = MaterialTheme.typography.bodyLarge,
                            color = WormColors.ParchmentLight,
                            textAlign = TextAlign.Center
                        )
                        Button(
                            onClick = onAdvanceNextTier,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = WormColors.EmeraldRune,
                                contentColor = WormColors.BgObsidian
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(50.dp)
                                .testTag("next_tier_button")
                        ) {
                            Text(
                                text = stringResource(R.string.btn_ascend_next, uiState.gameState.level + 1),
                                fontWeight = FontWeight.ExtraBold
                            )
                        }
                        OutlinedButton(
                            onClick = onOpenOutpost,
                            border = BorderStroke(1.dp, WormColors.BorderBronze),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("tier_outpost_button")
                        ) {
                            Icon(Icons.Filled.Storefront, contentDescription = null, tint = WormColors.GoldAmber)
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.btn_outpost_store), color = WormColors.ParchmentLight)
                        }
                    }

                    GamePhase.GAME_OVER -> {
                        Icon(
                            imageVector = Icons.Filled.Warning,
                            contentDescription = null,
                            tint = WormColors.MagmaCore,
                            modifier = Modifier.size(36.dp)
                        )
                        Text(
                            text = stringResource(R.string.title_fallen_climber),
                            style = MaterialTheme.typography.headlineMedium,
                            color = WormColors.MagmaCore,
                            textAlign = TextAlign.Center
                        )
                        Text(
                            text = stringResource(
                                R.string.summary_tier_score,
                                uiState.gameState.level,
                                uiState.gameState.score,
                                uiState.progression.coins
                            ),
                            style = MaterialTheme.typography.bodyLarge,
                            color = WormColors.ParchmentLight,
                            textAlign = TextAlign.Center
                        )
                        Button(
                            onClick = onRetryTier,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = WormColors.GoldAmber,
                                contentColor = WormColors.BgObsidian
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(50.dp)
                                .testTag("retry_tier_button")
                        ) {
                            Icon(Icons.Filled.Refresh, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.btn_try_again), fontWeight = FontWeight.ExtraBold)
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            OutlinedButton(
                                onClick = onOpenOutpost,
                                border = BorderStroke(1.dp, WormColors.BorderBronze),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(48.dp)
                                    .testTag("gameover_outpost_button")
                            ) {
                                Text(stringResource(R.string.btn_outpost_store), color = WormColors.ParchmentLight, fontSize = 12.sp)
                            }
                            OutlinedButton(
                                onClick = onMainMenu,
                                border = BorderStroke(1.dp, WormColors.BorderBronze),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(48.dp)
                                    .testTag("gameover_menu_button")
                            ) {
                                Text(stringResource(R.string.btn_main_menu), color = WormColors.ParchmentLight, fontSize = 12.sp)
                            }
                        }
                    }

                    GamePhase.VICTORY -> {
                        Icon(
                            imageVector = Icons.Filled.EmojiEvents,
                            contentDescription = null,
                            tint = WormColors.GoldAmber,
                            modifier = Modifier.size(40.dp)
                        )
                        Text(
                            text = stringResource(R.string.title_summit_crowned),
                            style = MaterialTheme.typography.headlineMedium,
                            color = WormColors.GoldAmber,
                            textAlign = TextAlign.Center
                        )
                        Text(
                            text = stringResource(
                                R.string.summary_victory,
                                uiState.gameState.score,
                                uiState.progression.coins
                            ),
                            style = MaterialTheme.typography.bodyLarge,
                            color = WormColors.ParchmentLight,
                            textAlign = TextAlign.Center
                        )
                        Button(
                            onClick = onPlayAgain,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = WormColors.GoldAmber,
                                contentColor = WormColors.BgObsidian
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(50.dp)
                                .testTag("play_again_button")
                        ) {
                            Text(stringResource(R.string.btn_play_again), fontWeight = FontWeight.ExtraBold)
                        }
                        OutlinedButton(
                            onClick = onOpenOutpost,
                            border = BorderStroke(1.dp, WormColors.BorderBronze),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("victory_outpost_button")
                        ) {
                            Text(stringResource(R.string.btn_outpost_store), color = WormColors.ParchmentLight)
                        }
                    }

                    else -> Unit
                }
            }
        }
    }
}

@Composable
private fun DioramaModalCard(
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit
) {
    Card(
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = WormColors.SurfaceCard),
        border = BorderStroke(1.5.dp, WormColors.BorderBronze),
        elevation = CardDefaults.cardElevation(defaultElevation = 12.dp),
        modifier = modifier
    ) {
        content()
    }
}
