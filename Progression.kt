package com.example.game

import kotlin.math.max

enum class AttributeKey {
    CLIMB_SPEED,
    STAMINA,
    JUMP_IMPULSE
}

enum class GearKey {
    GRAPPLE_TIER,
    AXES_TIER,
    BOOTS_TIER
}

data class PlayerProgression(
    val coins: Int = 0,
    val highestTier: Int = 1,
    val climbSpeedLevel: Int = 0,
    val staminaLevel: Int = 0,
    val jumpImpulseLevel: Int = 0,
    val grappleTier: Int = 1,
    val axesTier: Int = 1,
    val bootsTier: Int = 1
) {
    fun attributeLevel(key: AttributeKey): Int = when (key) {
        AttributeKey.CLIMB_SPEED -> climbSpeedLevel
        AttributeKey.STAMINA -> staminaLevel
        AttributeKey.JUMP_IMPULSE -> jumpImpulseLevel
    }

    fun withAttributeIncremented(key: AttributeKey, cost: Int): PlayerProgression = when (key) {
        AttributeKey.CLIMB_SPEED -> copy(coins = coins - cost, climbSpeedLevel = climbSpeedLevel + 1)
        AttributeKey.STAMINA -> copy(coins = coins - cost, staminaLevel = staminaLevel + 1)
        AttributeKey.JUMP_IMPULSE -> copy(coins = coins - cost, jumpImpulseLevel = jumpImpulseLevel + 1)
    }

    fun gearTier(key: GearKey): Int = when (key) {
        GearKey.GRAPPLE_TIER -> grappleTier
        GearKey.AXES_TIER -> axesTier
        GearKey.BOOTS_TIER -> bootsTier
    }

    fun withGearUpgraded(key: GearKey, cost: Int): PlayerProgression = when (key) {
        GearKey.GRAPPLE_TIER -> copy(coins = coins - cost, grappleTier = grappleTier + 1)
        GearKey.AXES_TIER -> copy(coins = coins - cost, axesTier = axesTier + 1)
        GearKey.BOOTS_TIER -> copy(coins = coins - cost, bootsTier = bootsTier + 1)
    }
}

data class AttributeCatalogItem(
    val key: AttributeKey,
    val label: String,
    val shortDesc: String,
    val baseCost: Int,
    val costStep: Int
)

data class GearCatalogItem(
    val key: GearKey,
    val label: String,
    val tierNames: List<String>,
    val tierDescs: List<String>,
    val tierCosts: List<Int>
)

object ProgressionCatalog {
    const val MAX_ATTR_LEVEL = 5
    const val MAX_GEAR_TIER = 3

    val ATTRIBUTES = listOf(
        AttributeCatalogItem(
            key = AttributeKey.CLIMB_SPEED,
            label = "Climb Speed",
            shortDesc = "+8% run & dash speed per rank",
            baseCost = 25,
            costStep = 20
        ),
        AttributeCatalogItem(
            key = AttributeKey.STAMINA,
            label = "Grip Endurance",
            shortDesc = "+20% stamina pool & faster recovery",
            baseCost = 25,
            costStep = 20
        ),
        AttributeCatalogItem(
            key = AttributeKey.JUMP_IMPULSE,
            label = "Jump Impulse",
            shortDesc = "+6% vertical leap height per rank",
            baseCost = 30,
            costStep = 25
        )
    )

    val GEAR = listOf(
        GearCatalogItem(
            key = GearKey.GRAPPLE_TIER,
            label = "Grappling Hook",
            tierNames = listOf("Brass Hook", "Runed Bronze Hook", "Sunforged Winch"),
            tierDescs = listOf(
                "Standard brass tether anchor.",
                "+22% grapple range & faster zip.",
                "+42% range, turbo zip & air lift."
            ),
            tierCosts = listOf(0, 60, 140)
        ),
        GearCatalogItem(
            key = GearKey.AXES_TIER,
            label = "Climbing Axes",
            tierNames = listOf("Iron Piton", "Twin Steel Axes", "Obsidian Claw Axes"),
            tierDescs = listOf(
                "Reliable basic ledge grip.",
                "Wider magnetic mantle & -25% grip drain.",
                "Max mantle reach & -45% grip drain."
            ),
            tierCosts = listOf(0, 55, 130)
        ),
        GearCatalogItem(
            key = GearKey.BOOTS_TIER,
            label = "Winged Boots",
            tierNames = listOf("Leather Boots", "Gilded Winged Boots", "Seraphic Greaves"),
            tierDescs = listOf(
                "Sturdy ruin-runner soles.",
                "+8% jump lift & faster dash cooldown.",
                "+14% jump lift, swift dash & feather glide."
            ),
            tierCosts = listOf(0, 70, 160)
        )
    )

    fun getAttributeCost(item: AttributeCatalogItem, currentLevel: Int): Int =
        item.baseCost + currentLevel * item.costStep

    fun getGearNextCost(item: GearCatalogItem, currentTier: Int): Int {
        if (currentTier >= MAX_GEAR_TIER) return 0
        return item.tierCosts.getOrElse(currentTier) { 999 }
    }
}

data class EffectiveClimberStats(
    val climbSpeed: Float,
    val dashSpeed: Float,
    val dashCooldown: Float,
    val jumpVelocity: Float,
    val grappleRange: Float,
    val grappleZipRate: Float,
    val mantleReach: Float,
    val maxStamina: Float,
    val staminaRegen: Float,
    val staminaDrainScale: Float,
    val gravityScale: Float
)

fun getEffectiveStats(prog: PlayerProgression): EffectiveClimberStats {
    val speedLv = prog.climbSpeedLevel
    val stamLv = prog.staminaLevel
    val jumpLv = prog.jumpImpulseLevel
    val gTier = prog.grappleTier
    val aTier = prog.axesTier
    val bTier = prog.bootsTier

    return EffectiveClimberStats(
        climbSpeed = GameConfig.CLIMB_SPEED * (1f + speedLv * 0.075f),
        dashSpeed = GameConfig.DASH_SPEED * (1f + speedLv * 0.06f + (bTier - 1) * 0.06f),
        dashCooldown = max(0.38f, 0.74f - (bTier - 1) * 0.13f),
        jumpVelocity = GameConfig.JUMP_VELOCITY * (1f + jumpLv * 0.055f + (bTier - 1) * 0.05f),
        grappleRange = GameConfig.GRAPPLE_RANGE * (1f + (gTier - 1) * 0.21f),
        grappleZipRate = 11.5f + (gTier - 1) * 2.5f,
        mantleReach = 1.38f + (aTier - 1) * 0.28f,
        maxStamina = 100f + stamLv * 22f,
        staminaRegen = 34f + stamLv * 7f,
        staminaDrainScale = max(0.52f, 1f - (aTier - 1) * 0.22f),
        gravityScale = if (bTier >= 3) 0.91f else 1.0f
    )
}
