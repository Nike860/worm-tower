import {MusicTrack} from './utils/helper';

export const TOTAL_TIERS = 20;
export const TOWER_RADIUS = 5.2;
export const PLAYER_ORBIT_RADIUS = 6.55;
export const ALCOVE_DEPTH_RADIUS = 4.55;

/** Stylized golden-hour miniature-diorama color palette & typography. */
export const THEME = {
  fontDisplay: "'Cinzel', Georgia, serif",
  fontBody: "'Plus Jakarta Sans', system-ui, sans-serif",
  sandstoneLight: '#c8b08a',
  sandstoneMid: '#9f8b6d',
  sandstoneDark: '#5b4d3e',
  mossAccent: '#5f7348',
  emeraldRune: '#2ef2a0',
  steamCyan: '#7ce8ff',
  brassGold: '#d8a648',
  magmaCore: '#ff4814',
  magmaHot: '#ffaa22',
  wormArmor: '#585c61',
  wormCrevice: '#2c2926',
  skyGolden: '#d6ae74',
  skyHorizon: '#e9c88b',
  uiBg: '#1b1714',
  uiBorder: '#6e583b',
  uiAccent: '#f2b84b',
} as const;

/** Game configuration schema. */
export const CONFIG = {
  // --- Game ---
  title: {
    value: 'Worm Tower',
    type: 'string',
    label: 'Game Title',
    group: 'Game',
  },
  baseCanvasWidth: {
    value: 1280,
    type: 'number',
    label: 'Base Canvas Width',
    group: 'Game',
  },
  baseCanvasHeight: {
    value: 720,
    type: 'number',
    label: 'Base Canvas Height',
    group: 'Game',
  },

  // --- Camera (Angled 3/4 Miniature-Diorama Perspective) ---
  fov: {
    value: 44,
    type: 'number',
    label: 'Field of View',
    group: 'Camera',
    min: 34,
    max: 72,
    step: 2,
  },
  cameraX: {
    value: 0,
    type: 'number',
    label: 'Camera X',
    group: 'Camera',
  },
  cameraY: {
    value: 4.5,
    type: 'number',
    label: 'Camera Y Offset',
    group: 'Camera',
    min: 2,
    max: 10,
    step: 0.4,
  },
  cameraZ: {
    value: 15.8,
    type: 'number',
    label: 'Camera Orbit Distance',
    group: 'Camera',
    min: 11,
    max: 24,
    step: 0.5,
  },

  // --- Visuals (High-Contrast Golden-Hour Diorama Lighting) ---
  backgroundColor: {
    value: '#c89c60',
    type: 'color',
    label: 'Background Color',
    group: 'Visuals',
  },
  primaryColor: {
    value: '#f2b84b',
    type: 'color',
    label: 'Primary Color',
    group: 'Visuals',
  },
  fontFamily: {
    value: "'Cinzel', Georgia, serif",
    type: 'string',
    label: 'Font Family',
    group: 'Visuals',
  },
  ambientColor: {
    value: '#2c3d52',
    type: 'color',
    label: 'Ambient Light Color',
    group: 'Visuals',
  },
  ambientIntensity: {
    value: 0.34,
    type: 'number',
    label: 'Ambient Intensity',
    group: 'Visuals',
    min: 0.1,
    max: 2.0,
    step: 0.05,
  },
  sunColor: {
    value: '#ffbe6b',
    type: 'color',
    label: 'Sun Color',
    group: 'Visuals',
  },
  sunIntensity: {
    value: 2.9,
    type: 'number',
    label: 'Sun Intensity',
    group: 'Visuals',
    min: 1.5,
    max: 6,
    step: 0.1,
  },
  hemiSkyColor: {
    value: '#3b4f63',
    type: 'color',
    label: 'Hemisphere Sky Color',
    group: 'Visuals',
  },
  hemiGroundColor: {
    value: '#4d3b2b',
    type: 'color',
    label: 'Hemisphere Ground Color',
    group: 'Visuals',
  },
  hemiIntensity: {
    value: 0.35,
    type: 'number',
    label: 'Hemisphere Intensity',
    group: 'Visuals',
    min: 0.1,
    max: 1.5,
    step: 0.05,
  },

  // --- Physics & Parkour ---
  gravity: {
    value: -26,
    type: 'number',
    label: 'Gravity',
    group: 'Physics',
    min: -40,
    max: -12,
    step: 1,
  },
  climbSpeed: {
    value: 7.4,
    type: 'number',
    label: 'Run Speed',
    group: 'Physics',
    min: 4.5,
    max: 11,
    step: 0.5,
  },
  jumpVelocity: {
    value: 12.6,
    type: 'number',
    label: 'Jump Velocity',
    group: 'Physics',
    min: 9,
    max: 17,
    step: 0.5,
  },
  grappleRange: {
    value: 11.5,
    type: 'number',
    label: 'Grapple Range',
    group: 'Physics',
    min: 7,
    max: 16,
    step: 0.5,
  },
  steamBoostVelocity: {
    value: 16.5,
    type: 'number',
    label: 'Steam Updraft Power',
    group: 'Physics',
    min: 12,
    max: 24,
    step: 0.5,
  },
  dashSpeed: {
    value: 15.5,
    type: 'number',
    label: 'Dash Burst Speed',
    group: 'Physics',
    min: 10,
    max: 22,
    step: 0.5,
  },
  crumbleDelay: {
    value: 0.85,
    type: 'number',
    label: 'Crumble Delay (s)',
    group: 'Physics',
    min: 0.4,
    max: 1.6,
    step: 0.05,
  },

  // --- Rules & Leviathan ---
  startingLives: {
    value: 3,
    type: 'number',
    label: 'Starting Hearts',
    group: 'Rules',
    min: 1,
    max: 6,
    step: 1,
  },
  wormAggression: {
    value: 1.0,
    type: 'number',
    label: 'Leviathan Aggression',
    group: 'Rules',
    min: 0.5,
    max: 1.8,
    step: 0.1,
  },
  coinScoreValue: {
    value: 50,
    type: 'number',
    label: 'Coin Points',
    group: 'Rules',
    min: 10,
    max: 200,
    step: 10,
  },
  tierClearBonus: {
    value: 250,
    type: 'number',
    label: 'Tier Clear Bonus',
    group: 'Rules',
    min: 100,
    max: 1000,
    step: 50,
  },

  // --- Touch & Input Controls (constants.ts only) ---
  touchDeadZone: {
    value: 0.14,
    type: 'number',
    label: 'Touch Stick Dead Zone',
    group: 'CONTROLS',
    min: 0.05,
    max: 0.3,
    step: 0.01,
  },
  touchSteerExpo: {
    value: 1.5,
    type: 'number',
    label: 'Touch Response Curve',
    group: 'CONTROLS',
    min: 1.0,
    max: 2.2,
    step: 0.1,
  },
  moveApproachRate: {
    value: 14,
    type: 'number',
    label: 'Movement Smoothing Rate',
    group: 'CONTROLS',
    min: 6,
    max: 24,
    step: 1,
  },
  moveReturnRate: {
    value: 18,
    type: 'number',
    label: 'Stop Smoothing Rate',
    group: 'CONTROLS',
    min: 8,
    max: 28,
    step: 1,
  },
  stickRadiusPx: {
    value: 60,
    type: 'number',
    label: 'Touch Stick Radius (px)',
    group: 'CONTROLS',
    min: 48,
    max: 72,
    step: 2,
  },

  // --- System ---
  targetFPS: {
    value: 60,
    type: 'number',
    label: 'Target FPS',
    group: 'System',
  },
  stepMs: {
    value: 1000 / 60,
    type: 'number',
    label: 'Step MS',
    group: 'System',
  },
  maxSubSteps: {
    value: 5,
    type: 'number',
    label: 'Max Sub Steps',
    group: 'System',
  },

  // --- Audio ---
  defaultMusicVolume: {
    value: 0.22,
    type: 'number',
    label: 'Default Music Volume',
    group: 'Audio',
    min: 0,
    max: 1,
    step: 0.05,
  },
  defaultSfxVolume: {
    value: 0.65,
    type: 'number',
    label: 'Default SFX Volume',
    group: 'Audio',
    min: 0,
    max: 1,
    step: 0.05,
  },
  backgroundMusicUrl: {
    value:
      'https://storage.googleapis.com/assets-gen-playground/musiclibrary/heroes_journey.mp3',
    type: 'string',
    label: 'Background Music URL',
    group: 'Audio',
  },
};

// Merge customized config values if present (injected by Playground)
const {playgroundConfig} = globalThis as {
  playgroundConfig?: Record<string, unknown>;
};
if (playgroundConfig) {
  for (const [key, value] of Object.entries(playgroundConfig)) {
    if (key in CONFIG) {
      Object.assign(CONFIG[key as keyof typeof CONFIG], {value});
    }
  }
}

/** Type helper for reading values in game code. */
export type ConfigKey = keyof typeof CONFIG;

/**
 * Gets a configuration value by key.
 * @param key The configuration key.
 * @return The configuration value.
 */
export function getConfig<K extends ConfigKey>(
  key: K,
): (typeof CONFIG)[K]['value'] {
  return CONFIG[key].value;
}

/** Optional presets for the game. */
export const PRESETS = {};

/** Background music tracks available for the game to use. */
export const AVAILABLE_MUSIC_TRACKS: readonly MusicTrack[] = [
  {
    name: 'heroes_journey',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/heroes_journey.mp3',
    description:
      'Uplifting orchestral adventure with horns, flute and harp. Use this for fantasy, RPG or exploration games.',
  },
  {
    name: 'titan_clash',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/titan_clash.mp3',
    description:
      'Epic, relentless orchestral battle music with war drums and brass. Use this for boss fights or intense final levels.',
  },
  {
    name: 'tavern_tales',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/tavern_tales.mp3',
    description:
      'Lively medieval folk dance with lute and hurdy-gurdy. Use this for medieval, tavern or kingdom games.',
  },
  {
    name: 'verdant_bloom',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/verdant_bloom.mp3',
    description:
      'A relaxing, nature-inspired track with a calm and peaceful atmosphere.',
  },
];
