import {getConfig, TOTAL_TIERS} from './constants';

export type AttributeKey = 'climbSpeed' | 'stamina' | 'jumpImpulse';
export type GearKey = 'grappleTier' | 'axesTier' | 'bootsTier';

export interface PlayerProgression {
  coins: number;
  highestTier: number;
  upgrades: Record<AttributeKey, number>; // 0..5
  gear: Record<GearKey, number>; // 1..3
}

export const STORAGE_KEY = 'worm_tower_outpost_v1';
export const MAX_ATTR_LEVEL = 5;
export const MAX_GEAR_TIER = 3;

export const DEFAULT_PROGRESSION: PlayerProgression = {
  coins: 0,
  highestTier: 1,
  upgrades: {
    climbSpeed: 0,
    stamina: 0,
    jumpImpulse: 0,
  },
  gear: {
    grappleTier: 1,
    axesTier: 1,
    bootsTier: 1,
  },
};

export interface AttributeCatalogItem {
  key: AttributeKey;
  label: string;
  shortDesc: string;
  baseCost: number;
  costStep: number;
}

export interface GearCatalogItem {
  key: GearKey;
  label: string;
  tierNames: [string, string, string];
  tierDescs: [string, string, string];
  tierCosts: [number, number, number]; // index 1 -> unlock Tier 2, index 2 -> unlock Tier 3
}

export const ATTRIBUTE_CATALOG: readonly AttributeCatalogItem[] = [
  {
    key: 'climbSpeed',
    label: 'Climb Speed',
    shortDesc: '+8% run & dash speed per rank',
    baseCost: 25,
    costStep: 20,
  },
  {
    key: 'stamina',
    label: 'Grip Endurance',
    shortDesc: '+20% stamina pool & faster recovery',
    baseCost: 25,
    costStep: 20,
  },
  {
    key: 'jumpImpulse',
    label: 'Jump Impulse',
    shortDesc: '+6% vertical leap height per rank',
    baseCost: 30,
    costStep: 25,
  },
];

export const GEAR_CATALOG: readonly GearCatalogItem[] = [
  {
    key: 'grappleTier',
    label: 'Grappling Hook',
    tierNames: ['Brass Hook', 'Runed Bronze Hook', 'Sunforged Winch'],
    tierDescs: [
      'Standard brass tether anchor.',
      '+22% grapple range & faster zip.',
      '+42% range, turbo zip & air lift.',
    ],
    tierCosts: [0, 60, 140],
  },
  {
    key: 'axesTier',
    label: 'Climbing Axes',
    tierNames: ['Iron Piton', 'Twin Steel Axes', 'Obsidian Claw Axes'],
    tierDescs: [
      'Reliable basic ledge grip.',
      'Wider magnetic mantle & -25% grip drain.',
      'Max mantle reach & -45% grip drain.',
    ],
    tierCosts: [0, 55, 130],
  },
  {
    key: 'bootsTier',
    label: 'Winged Boots',
    tierNames: ['Leather Boots', 'Gilded Winged Boots', 'Seraphic Greaves'],
    tierDescs: [
      'Sturdy ruin-runner soles.',
      '+8% jump lift & faster dash cooldown.',
      '+14% jump lift, swift dash & feather glide.',
    ],
    tierCosts: [0, 70, 160],
  },
];

export function getAttributeCost(
  item: AttributeCatalogItem,
  currentLevel: number,
): number {
  return item.baseCost + currentLevel * item.costStep;
}

export function getGearNextCost(
  item: GearCatalogItem,
  currentTier: number,
): number {
  if (currentTier >= MAX_GEAR_TIER) return 0;
  return item.tierCosts[currentTier] ?? 999;
}

function clampInt(val: unknown, min: number, max: number, fallback: number) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(val)));
}

export function loadProgression(): PlayerProgression {
  if (typeof window === 'undefined') return structuredCloneFallback(DEFAULT_PROGRESSION);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredCloneFallback(DEFAULT_PROGRESSION);
    const parsed = JSON.parse(raw) as Partial<PlayerProgression>;
    return {
      coins: clampInt(parsed.coins, 0, 999999, 0),
      highestTier: clampInt(parsed.highestTier, 1, TOTAL_TIERS, 1),
      upgrades: {
        climbSpeed: clampInt(parsed.upgrades?.climbSpeed, 0, MAX_ATTR_LEVEL, 0),
        stamina: clampInt(parsed.upgrades?.stamina, 0, MAX_ATTR_LEVEL, 0),
        jumpImpulse: clampInt(parsed.upgrades?.jumpImpulse, 0, MAX_ATTR_LEVEL, 0),
      },
      gear: {
        grappleTier: clampInt(parsed.gear?.grappleTier, 1, MAX_GEAR_TIER, 1),
        axesTier: clampInt(parsed.gear?.axesTier, 1, MAX_GEAR_TIER, 1),
        bootsTier: clampInt(parsed.gear?.bootsTier, 1, MAX_GEAR_TIER, 1),
      },
    };
  } catch {
    return structuredCloneFallback(DEFAULT_PROGRESSION);
  }
}

export function saveProgression(prog: PlayerProgression): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
  } catch {
    // Ignore storage quota / private browsing errors
  }
}

function structuredCloneFallback(p: PlayerProgression): PlayerProgression {
  return {
    coins: p.coins,
    highestTier: p.highestTier,
    upgrades: {...p.upgrades},
    gear: {...p.gear},
  };
}

export interface EffectiveClimberStats {
  climbSpeed: number;
  dashSpeed: number;
  dashCooldown: number;
  jumpVelocity: number;
  grappleRange: number;
  grappleZipRate: number;
  mantleReach: number;
  maxStamina: number;
  staminaRegen: number;
  staminaDrainScale: number;
  gravityScale: number;
}

/** Computes live gameplay physics modifiers from persistent attributes & equipped gear. */
export function getEffectiveStats(prog: PlayerProgression): EffectiveClimberStats {
  const speedLv = prog.upgrades.climbSpeed;
  const stamLv = prog.upgrades.stamina;
  const jumpLv = prog.upgrades.jumpImpulse;
  const gTier = prog.gear.grappleTier;
  const aTier = prog.gear.axesTier;
  const bTier = prog.gear.bootsTier;

  return {
    climbSpeed: getConfig('climbSpeed') * (1 + speedLv * 0.075),
    dashSpeed: getConfig('dashSpeed') * (1 + speedLv * 0.06 + (bTier - 1) * 0.06),
    dashCooldown: Math.max(0.38, 0.74 - (bTier - 1) * 0.13),
    jumpVelocity:
      getConfig('jumpVelocity') * (1 + jumpLv * 0.055 + (bTier - 1) * 0.05),
    grappleRange: getConfig('grappleRange') * (1 + (gTier - 1) * 0.21),
    grappleZipRate: 11.5 + (gTier - 1) * 2.5,
    mantleReach: 1.38 + (aTier - 1) * 0.28,
    maxStamina: 100 + stamLv * 22,
    staminaRegen: 34 + stamLv * 7,
    staminaDrainScale: Math.max(0.52, 1 - (aTier - 1) * 0.22),
    gravityScale: bTier >= 3 ? 0.91 : 1.0,
  };
}
