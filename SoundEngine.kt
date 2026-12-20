package com.example.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaPlayer
import com.example.game.GameConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.random.Random

/**
 * Procedural Web-Audio-style SFX synthesizer + streaming MediaPlayer background music,
 * matching every synthesized sound effect from helper.tsx & BackgroundMusic.tsx.
 */
class SoundEngine {
    private val sampleRate = 22050
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    @Volatile var sfxMuted: Boolean = false
    @Volatile var musicMuted: Boolean = false
        private set

    private var sfxVolume: Float = GameConfig.DEFAULT_SFX_VOLUME
    private var musicVolume: Float = GameConfig.DEFAULT_MUSIC_VOLUME

    private var mediaPlayer: MediaPlayer? = null
    private var musicPrepared = false
    private var wantsMusicPlaying = false

    private enum class Wave { SINE, SQUARE, TRIANGLE, SAWTOOTH }

    private fun vary(amount: Float = 0.05f): Float =
        1f + (Random.nextFloat() * 2f - 1f) * amount

    fun playCrispClick() {
        if (sfxMuted) return
        val v = vary()
        playMixed(0.03f) { buf ->
            addOsc(buf, 0f, 0.015f, 1200f * v, 1200f * v, Wave.SINE, 0.1f)
        }
    }

    fun playRetroJump() {
        if (sfxMuted) return
        val v = vary()
        playMixed(0.16f) { buf ->
            addOsc(buf, 0f, 0.15f, 150f * v, 600f * v, Wave.SQUARE, 0.1f)
        }
    }

    fun playJumpLandingThud() {
        if (sfxMuted) return
        val v = vary()
        playMixed(0.18f) { buf ->
            addOsc(buf, 0f, 0.16f, 140f * v, 35f * v, Wave.SINE, 0.15f)
            addNoise(buf, 0f, 0.12f, 300f, 60f, 0.08f)
        }
    }

    fun playFootstepStone() {
        if (sfxMuted) return
        val v = vary()
        playMixed(0.06f) { buf ->
            addNoise(buf, 0f, 0.05f, 1000f * v, 600f * v, 0.08f)
            addOsc(buf, 0f, 0.03f, 300f * v, 300f * v, Wave.TRIANGLE, 0.04f)
        }
    }

    fun playCoinPickup() {
        if (sfxMuted) return
        val v = vary()
        playMixed(0.30f) { buf ->
            addOsc(buf, 0f, 0.1f, 987.77f * v, 987.77f * v, Wave.SQUARE, 0.08f)
            addOsc(buf, 0.08f, 0.2f, 1318.51f * v, 1318.51f * v, Wave.SQUARE, 0.08f)
        }
    }

    fun playSwordClash() {
        if (sfxMuted) return
        val v = vary()
        playMixed(0.27f) { buf ->
            addOsc(buf, 0f, 0.25f, 2800f * v, 2800f * v, Wave.SINE, 0.05f)
            addOsc(buf, 0f, 0.20f, 3420f * v, 3420f * v, Wave.SINE, 0.04f)
            addOsc(buf, 0f, 0.15f, 4150f * v, 4150f * v, Wave.SINE, 0.03f)
            addOsc(buf, 0f, 0.10f, 4980f * v, 4980f * v, Wave.SINE, 0.02f)
            addNoise(buf, 0f, 0.08f, 3000f, 800f, 0.08f)
        }
    }

    fun playPowerupChime() {
        if (sfxMuted) return
        val v = vary()
        val notes = floatArrayOf(523.25f, 659.25f, 783.99f, 1046.5f, 1318.51f)
        playMixed(0.42f) { buf ->
            notes.forEachIndexed { i, f ->
                addOsc(buf, i * 0.06f, 0.15f, f * v, f * v, Wave.SINE, 0.06f)
            }
        }
    }

    fun playChiptuneExplosion() {
        if (sfxMuted) return
        val v = vary()
        playMixed(0.42f) { buf ->
            addNoise(buf, 0f, 0.4f, 1000f, 100f, 0.2f)
            addOsc(buf, 0f, 0.35f, 160f * v, 30f * v, Wave.TRIANGLE, 0.25f)
        }
    }

    fun playMeleePunch() {
        if (sfxMuted) return
        val v = vary()
        playMixed(0.17f) { buf ->
            addOsc(buf, 0f, 0.15f, 140f * v, 30f * v, Wave.TRIANGLE, 0.18f)
            addNoise(buf, 0f, 0.08f, 600f, 80f, 0.1f)
        }
    }

    fun playLevelUpStinger() {
        if (sfxMuted) return
        val v = vary()
        val notes = floatArrayOf(261.63f, 329.63f, 392.0f, 523.25f, 659.25f, 783.99f, 1046.5f)
        playMixed(1.35f) { buf ->
            notes.forEachIndexed { i, f ->
                addOsc(buf, i * 0.07f, 0.25f, f * v, f * v, Wave.SINE, 0.06f)
            }
            val tailTime = notes.size * 0.07f
            addNoise(buf, tailTime, 0.8f, 3000f, 6000f, 0.05f)
            for (i in 0 until 5) {
                addOsc(buf, tailTime + i * 0.1f, 0.2f, (2000f + i * 500f) * vary(0.1f), (2000f + i * 500f), Wave.SINE, 0.03f)
            }
        }
    }

    fun playVictoryFanfare() {
        if (sfxMuted) return
        val v = vary()
        val notes = floatArrayOf(261.63f, 329.63f, 392.0f, 523.25f)
        playMixed(1.25f) { buf ->
            notes.forEachIndexed { i, f ->
                addOsc(buf, i * 0.1f, 0.4f, f * v, f * v, Wave.SAWTOOTH, 0.06f)
                addOsc(buf, i * 0.1f, 0.4f, f * v, f * v, Wave.SINE, 0.04f)
            }
            val chordTime = notes.size * 0.1f
            notes.forEach { f ->
                addOsc(buf, chordTime, 0.8f, f * v, f * v, Wave.TRIANGLE, 0.06f)
            }
        }
    }

    fun playDefeatMotif() {
        if (sfxMuted) return
        val v = vary()
        val notes = floatArrayOf(311.13f, 261.63f, 246.94f, 196.0f)
        playMixed(0.85f) { buf ->
            notes.forEachIndexed { i, f ->
                addOsc(buf, i * 0.15f, 0.3f, f * v, f * v, Wave.SAWTOOTH, 0.08f)
                addOsc(buf, i * 0.15f, 0.35f, f * 0.5f * v, f * 0.5f * v, Wave.SINE, 0.06f)
            }
        }
    }

    private class SynthBuffer(val samples: FloatArray)

    private fun playMixed(durationSec: Float, builder: (SynthBuffer) -> Unit) {
        scope.launch {
            try {
                val sampleCount = (sampleRate * durationSec).toInt().coerceIn(64, (sampleRate * 1.5f).toInt())
                val buf = SynthBuffer(FloatArray(sampleCount))
                builder(buf)
                var lastNonZero = 0
                for (i in buf.samples.indices.reversed()) {
                    if (kotlin.math.abs(buf.samples[i]) > 0.0005f) {
                        lastNonZero = i + 1
                        break
                    }
                }
                if (lastNonZero <= 64) return@launch
                val pcm = ShortArray(lastNonZero)
                for (i in 0 until lastNonZero) {
                    val v = (buf.samples[i] * sfxVolume).coerceIn(-0.98f, 0.98f)
                    pcm[i] = (v * 32767f).toInt().toShort()
                }
                val track = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_GAME)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(pcm.size * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build()
                track.write(pcm, 0, pcm.size)
                track.setNotificationMarkerPosition(pcm.size)
                track.setPlaybackPositionUpdateListener(object : AudioTrack.OnPlaybackPositionUpdateListener {
                    override fun onMarkerReached(t: AudioTrack) {
                        try { t.release() } catch (_: Throwable) {}
                    }
                    override fun onPeriodicNotification(t: AudioTrack) {}
                })
                track.play()
            } catch (_: Throwable) {
                // Ignore audio device errors on headless/busy audio streams
            }
        }
    }

    private fun addOsc(
        buf: SynthBuffer,
        startSec: Float,
        durSec: Float,
        freqStart: Float,
        freqEnd: Float,
        wave: Wave,
        gain: Float
    ) {
        val startIdx = (startSec * sampleRate).toInt().coerceAtLeast(0)
        val count = (durSec * sampleRate).toInt().coerceAtLeast(1)
        val endIdx = min(buf.samples.size, startIdx + count)
        var phase = 0.0
        val decayRate = ln(0.0001 / max(0.0001, gain.toDouble())) / durSec
        for (i in startIdx until endIdx) {
            val t = (i - startIdx).toFloat() / count.toFloat()
            val freq = if (freqStart == freqEnd) {
                freqStart.toDouble()
            } else {
                freqStart.toDouble() * (freqEnd.toDouble() / max(1.0, freqStart.toDouble())).pow(t.toDouble())
            }
            phase += freq / sampleRate.toDouble()
            val frac = phase - kotlin.math.floor(phase)
            val s = when (wave) {
                Wave.SINE -> sin(frac * 2.0 * PI)
                Wave.SQUARE -> if (frac < 0.5) 1.0 else -1.0
                Wave.TRIANGLE -> 1.0 - 4.0 * kotlin.math.abs(frac - 0.5)
                Wave.SAWTOOTH -> 2.0 * frac - 1.0
            }
            val env = gain * exp(decayRate * (t * durSec))
            buf.samples[i] += (s * env).toFloat()
        }
    }

    private fun addNoise(
        buf: SynthBuffer,
        startSec: Float,
        durSec: Float,
        freqStart: Float,
        freqEnd: Float,
        gain: Float
    ) {
        val startIdx = (startSec * sampleRate).toInt().coerceAtLeast(0)
        val count = (durSec * sampleRate).toInt().coerceAtLeast(1)
        val endIdx = min(buf.samples.size, startIdx + count)
        var lp = 0.0
        val decayRate = ln(0.0001 / max(0.0001, gain.toDouble())) / durSec
        for (i in startIdx until endIdx) {
            val t = (i - startIdx).toFloat() / count.toFloat()
            val cutoff = freqStart * (freqEnd / max(1f, freqStart)).pow(t)
            val alpha = (2.0 * PI * cutoff / sampleRate).coerceIn(0.01, 0.99)
            val raw = Random.nextDouble() * 2.0 - 1.0
            lp += alpha * (raw - lp)
            val env = gain * exp(decayRate * (t * durSec))
            buf.samples[i] += (lp * env).toFloat()
        }
    }

    // --- Streaming Background Music ---

    fun setMusicPlaying(playing: Boolean) {
        wantsMusicPlaying = playing
        syncMusicPlayback()
    }

    fun setMusicMuted(muted: Boolean) {
        musicMuted = muted
        syncMusicVolume()
        syncMusicPlayback()
    }

    private fun syncMusicVolume() {
        val v = if (musicMuted) 0f else musicVolume
        try {
            mediaPlayer?.setVolume(v, v)
        } catch (_: Throwable) {}
    }

    private fun syncMusicPlayback() {
        val shouldPlay = wantsMusicPlaying && !musicMuted
        if (shouldPlay) {
            if (mediaPlayer == null) {
                initMediaPlayer()
            } else if (musicPrepared) {
                try {
                    if (mediaPlayer?.isPlaying == false) {
                        mediaPlayer?.start()
                    }
                } catch (_: Throwable) {}
            }
        } else {
            try {
                if (musicPrepared && mediaPlayer?.isPlaying == true) {
                    mediaPlayer?.pause()
                }
            } catch (_: Throwable) {}
        }
    }

    private fun initMediaPlayer() {
        try {
            val mp = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_GAME)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                isLooping = true
                setDataSource(GameConfig.BACKGROUND_MUSIC_URL)
                setOnPreparedListener { player ->
                    musicPrepared = true
                    val v = if (musicMuted) 0f else musicVolume
                    player.setVolume(v, v)
                    if (wantsMusicPlaying && !musicMuted) {
                        player.start()
                    }
                }
                setOnErrorListener { _, _, _ ->
                    musicPrepared = false
                    true
                }
                prepareAsync()
            }
            mediaPlayer = mp
        } catch (_: Throwable) {
            musicPrepared = false
        }
    }

    fun onPause() {
        try {
            if (musicPrepared && mediaPlayer?.isPlaying == true) {
                mediaPlayer?.pause()
            }
        } catch (_: Throwable) {}
    }

    fun onResume() {
        syncMusicPlayback()
    }

    fun release() {
        try {
            mediaPlayer?.release()
        } catch (_: Throwable) {}
        mediaPlayer = null
        musicPrepared = false
    }
}
