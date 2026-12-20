package com.example.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.example.game.GameConfig
import com.example.game.PlayerProgression
import com.example.game.ProgressionCatalog
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.progressionDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "worm_tower_outpost_v1"
)

data class PersistedAppState(
    val progression: PlayerProgression = PlayerProgression(),
    val sfxMuted: Boolean = false,
    val musicMuted: Boolean = false,
    val assistOn: Boolean = false
)

class ProgressionRepository(private val context: Context) {
    private object Keys {
        val COINS = intPreferencesKey("coins")
        val HIGHEST_TIER = intPreferencesKey("highest_tier")
        val ATTR_CLIMB_SPEED = intPreferencesKey("attr_climb_speed")
        val ATTR_STAMINA = intPreferencesKey("attr_stamina")
        val ATTR_JUMP_IMPULSE = intPreferencesKey("attr_jump_impulse")
        val GEAR_GRAPPLE = intPreferencesKey("gear_grapple")
        val GEAR_AXES = intPreferencesKey("gear_axes")
        val GEAR_BOOTS = intPreferencesKey("gear_boots")
        val SFX_MUTED = booleanPreferencesKey("sfx_muted")
        val MUSIC_MUTED = booleanPreferencesKey("music_muted")
        val ASSIST_ON = booleanPreferencesKey("assist_on")
    }

    val stateFlow: Flow<PersistedAppState> = context.progressionDataStore.data.map { prefs ->
        PersistedAppState(
            progression = PlayerProgression(
                coins = (prefs[Keys.COINS] ?: 0).coerceIn(0, 999_999),
                highestTier = (prefs[Keys.HIGHEST_TIER] ?: 1).coerceIn(1, GameConfig.TOTAL_TIERS),
                climbSpeedLevel = (prefs[Keys.ATTR_CLIMB_SPEED] ?: 0).coerceIn(0, ProgressionCatalog.MAX_ATTR_LEVEL),
                staminaLevel = (prefs[Keys.ATTR_STAMINA] ?: 0).coerceIn(0, ProgressionCatalog.MAX_ATTR_LEVEL),
                jumpImpulseLevel = (prefs[Keys.ATTR_JUMP_IMPULSE] ?: 0).coerceIn(0, ProgressionCatalog.MAX_ATTR_LEVEL),
                grappleTier = (prefs[Keys.GEAR_GRAPPLE] ?: 1).coerceIn(1, ProgressionCatalog.MAX_GEAR_TIER),
                axesTier = (prefs[Keys.GEAR_AXES] ?: 1).coerceIn(1, ProgressionCatalog.MAX_GEAR_TIER),
                bootsTier = (prefs[Keys.GEAR_BOOTS] ?: 1).coerceIn(1, ProgressionCatalog.MAX_GEAR_TIER)
            ),
            sfxMuted = prefs[Keys.SFX_MUTED] ?: false,
            musicMuted = prefs[Keys.MUSIC_MUTED] ?: false,
            assistOn = prefs[Keys.ASSIST_ON] ?: false
        )
    }

    suspend fun saveProgression(prog: PlayerProgression) {
        context.progressionDataStore.edit { prefs ->
            prefs[Keys.COINS] = prog.coins.coerceIn(0, 999_999)
            prefs[Keys.HIGHEST_TIER] = prog.highestTier.coerceIn(1, GameConfig.TOTAL_TIERS)
            prefs[Keys.ATTR_CLIMB_SPEED] = prog.climbSpeedLevel.coerceIn(0, ProgressionCatalog.MAX_ATTR_LEVEL)
            prefs[Keys.ATTR_STAMINA] = prog.staminaLevel.coerceIn(0, ProgressionCatalog.MAX_ATTR_LEVEL)
            prefs[Keys.ATTR_JUMP_IMPULSE] = prog.jumpImpulseLevel.coerceIn(0, ProgressionCatalog.MAX_ATTR_LEVEL)
            prefs[Keys.GEAR_GRAPPLE] = prog.grappleTier.coerceIn(1, ProgressionCatalog.MAX_GEAR_TIER)
            prefs[Keys.GEAR_AXES] = prog.axesTier.coerceIn(1, ProgressionCatalog.MAX_GEAR_TIER)
            prefs[Keys.GEAR_BOOTS] = prog.bootsTier.coerceIn(1, ProgressionCatalog.MAX_GEAR_TIER)
        }
    }

    suspend fun saveSettings(sfxMuted: Boolean, musicMuted: Boolean, assistOn: Boolean) {
        context.progressionDataStore.edit { prefs ->
            prefs[Keys.SFX_MUTED] = sfxMuted
            prefs[Keys.MUSIC_MUTED] = musicMuted
            prefs[Keys.ASSIST_ON] = assistOn
        }
    }
}
