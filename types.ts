// tslint:disable
/* eslint-disable */

/** 3D Vector. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 3D Position as a tuple. */
export type Position3D = [number, number, number];

/** Represents an object in the 3D scene. */
export interface Entity3D {
  id: string | number;
  type?: string;
  position: Vec3 | Position3D;
  rotation?: Vec3 | Position3D;
  scale?: Vec3 | Position3D;
  velocity?: Vec3;
  active?: boolean;
  [key: string]: any;
}

/** Represents a particle in a particle system. */
export interface Particle {
  id: string | number;
  position: Vec3 | Position3D;
  velocity?: Vec3 | Position3D;
  life: number;
  maxLife: number;
  color?: string;
  size?: number;
  [key: string]: any;
}

export type PlatformKind = 'balcony' | 'crumble' | 'wallpanel' | 'sanctuary';

export interface PlatformData {
  id: string;
  kind: PlatformKind;
  theta: number; // center angle in radians
  arcSpan: number; // angular width in radians
  y: number; // top walkable surface Y
  thickness: number;
  innerRadius: number;
  outerRadius: number;
  hasArchway?: boolean;
  archOffsetAngle?: number;
  corbelCount: number;
}

export interface AlcoveData {
  id: string;
  theta: number;
  y: number; // floor Y matching host balcony
  width: number;
  height: number;
  depth: number;
}

export interface GrappleAnchorData {
  id: string;
  theta: number;
  y: number;
  radius: number;
}

export interface SteamVentData {
  id: string;
  theta: number;
  y: number;
  radius: number;
  boostHeight: number;
}

export interface BrazierData {
  id: string;
  theta: number;
  pivotY: number;
  chainLength: number;
  radius: number;
  swingAmplitude: number;
  swingSpeed: number;
  phase: number;
}

export interface CoinData {
  id: string;
  theta: number;
  y: number;
  radius: number;
}

export interface MasonryBrickData {
  theta: number;
  y: number;
  radius: number;
  scale: [number, number, number];
  pitch: number;
  yawJitter: number;
  roll: number;
  colorHex: string;
}

export interface TowerTierData {
  tier: number;
  baseY: number;
  goalY: number;
  goalTheta: number;
  spawnTheta: number;
  spawnY: number;
  platforms: PlatformData[];
  alcoves: AlcoveData[];
  grapples: GrappleAnchorData[];
  steamVents: SteamVentData[];
  braziers: BrazierData[];
  coins: CoinData[];
  bricks: MasonryBrickData[];
}

export type WormAIState = 'PATROL' | 'TELEGRAPH' | 'LUNGE' | 'COOLDOWN';
export type WormVariant = 'stone' | 'armored' | 'twin';

export interface BreachTelegraphState {
  active: boolean;
  theta: number;
  y: number;
  intensity: number; // 0..1 ramp as breach nears impact
}

export interface HudTelemetry {
  inAlcove: boolean;
  wormState: WormAIState;
  wormVariant: WormVariant;
  wormWarning: number; // 0..1
  grappleReady: boolean;
  altitudePct: number; // 0..100
  staminaPct: number; // 0..100
  combo: number;
  hearts: number;
  maxHearts: number;
  freefalling: boolean;
}
