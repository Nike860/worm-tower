package com.example.game

object GameConfig {
    const val TOTAL_TIERS = 20
    const val TOWER_RADIUS = 5.2f
    const val PLAYER_ORBIT_RADIUS = 6.55f
    const val ALCOVE_DEPTH_RADIUS = 4.55f

    // Camera
    const val FOV = 44f
    const val CAMERA_Y = 4.5f
    const val CAMERA_Z = 15.8f

    // Physics & Parkour
    const val GRAVITY = -26f
    const val CLIMB_SPEED = 7.4f
    const val JUMP_VELOCITY = 12.6f
    const val GRAPPLE_RANGE = 11.5f
    const val STEAM_BOOST_VELOCITY = 16.5f
    const val DASH_SPEED = 15.5f
    const val CRUMBLE_DELAY = 0.85f

    // Rules & Leviathan
    const val STARTING_LIVES = 3
    const val WORM_AGGRESSION = 1.0f
    const val COIN_SCORE_VALUE = 50
    const val TIER_CLEAR_BONUS = 250

    // Touch & Input Controls
    const val TOUCH_DEAD_ZONE = 0.14f
    const val TOUCH_STEER_EXPO = 1.5f
    const val MOVE_APPROACH_RATE = 14f
    const val MOVE_RETURN_RATE = 18f

    // Audio
    const val DEFAULT_MUSIC_VOLUME = 0.22f
    const val DEFAULT_SFX_VOLUME = 0.65f
    const val BACKGROUND_MUSIC_URL =
        "https://storage.googleapis.com/assets-gen-playground/musiclibrary/heroes_journey.mp3"
}
