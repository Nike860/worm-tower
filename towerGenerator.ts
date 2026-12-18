import {
  PLAYER_ORBIT_RADIUS,
  TOTAL_TIERS,
  TOWER_RADIUS,
} from './constants';
import type {
  AlcoveData,
  BrazierData,
  CoinData,
  GrappleAnchorData,
  MasonryBrickData,
  PlatformData,
  SteamVentData,
  TowerTierData,
} from './types';
import {createSeededRandom} from './utils';

/** Normalize angle into (-PI, PI] for shortest angular delta calculations. */
export function wrapAngleDelta(delta: number): number {
  let d = (delta + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

/**
 * Generates a deterministic, guaranteed-completable parkour tier (1..20)
 * spiraling upward around the sculpted cylindrical ancient stone tower.
 */
export function generateTowerTier(tierNum: number): TowerTierData {
  const tier = Math.max(1, Math.min(TOTAL_TIERS, Math.floor(tierNum)));
  const rng = createSeededRandom(tier * 7919 + 4219);

  const progress = (tier - 1) / (TOTAL_TIERS - 1); // 0..1
  const steps = Math.round(7 + progress * 5); // 7 steps on Tier 1 -> 12 steps on Tier 20
  const baseY = 0;

  const platforms: PlatformData[] = [];
  const alcoves: AlcoveData[] = [];
  const grapples: GrappleAnchorData[] = [];
  const steamVents: SteamVentData[] = [];
  const braziers: BrazierData[] = [];
  const coins: CoinData[] = [];
  const bricks: MasonryBrickData[] = [];

  // Starting sanctuary terrace (generous wide footing for the grand recessed starter alcove chamber)
  const spawnTheta = 0;
  const spawnY = baseY + 1.0;

  platforms.push({
    id: `t${tier}-start`,
    kind: 'balcony',
    theta: spawnTheta,
    arcSpan: 1.48,
    y: spawnY,
    thickness: 0.72,
    innerRadius: TOWER_RADIUS - 0.15,
    outerRadius: TOWER_RADIUS + 2.45,
    hasArchway: true,
    archOffsetAngle: -0.54,
    corbelCount: 5,
  });

  // Grand recessed emerald safe chamber (~1.9x climber height wide & tall, 1.0 unit deep into tower masonry)
  alcoves.push({
    id: `t${tier}-alcove-start`,
    theta: spawnTheta + 0.16,
    y: spawnY,
    width: 3.35,
    height: 3.35,
    depth: 1.0,
  });

  let lastAlcoveY = spawnY;

  // Winding direction alternates or mixes cleanly per tier
  const dirSign = tier % 2 === 1 ? 1 : -1;
  let curTheta = spawnTheta;
  let curY = spawnY;

  for (let i = 1; i <= steps; i++) {
    const isFinal = i === steps;

    // Choose obstacle archetype for this step based on tier progression
    const roll = rng();
    const useSteam = !isFinal && tier >= 2 && i % 3 === 1 && roll < 0.65;
    const useGrapple =
      !isFinal && !useSteam && ((tier === 1 && i === 3) || (i % 3 === 2 && roll < 0.78));
    const useCrumble =
      !isFinal && !useSteam && tier >= 2 && i > 1 && roll > 0.45 && !useGrapple;
    const useWallPanel =
      !isFinal && !useSteam && !useCrumble && tier >= 3 && roll < 0.32;

    // Guaranteed reachable vertical & angular step budgets
    let dY = 2.05 + rng() * 0.48 + progress * 0.25; // standard jump reaches ~2.95m + mantle 1.3m
    let dTheta = (0.62 + rng() * 0.24 + progress * 0.14) * dirSign;

    if (useSteam) {
      // Place an icy-blue steam vent on the PREVIOUS platform's leading edge!
      const prevPlat = platforms[platforms.length - 1];
      const ventTheta =
        prevPlat.theta + dirSign * Math.min(prevPlat.arcSpan * 0.28, 0.26);
      steamVents.push({
        id: `t${tier}-steam-${i}`,
        theta: ventTheta,
        y: prevPlat.y,
        radius: PLAYER_ORBIT_RADIUS + 0.15,
        boostHeight: 4.5,
      });
      dY = 3.55 + rng() * 0.5;
      dTheta = (0.58 + rng() * 0.2) * dirSign;

      // Vertical arc of coins along the steam plume
      for (let c = 1; c <= 3; c++) {
        coins.push({
          id: `t${tier}-scoin-${i}-${c}`,
          theta: ventTheta + dTheta * (c / 4.2),
          y: prevPlat.y + c * 1.15 + 0.4,
          radius: PLAYER_ORBIT_RADIUS,
        });
      }
    } else if (useGrapple) {
      // Place a gleaming brass grapple anchor overhead midway between prev and next!
      const anchorTheta = curTheta + dTheta * 0.55;
      const anchorY = curY + 4.35;
      grapples.push({
        id: `t${tier}-grapple-${i}`,
        theta: anchorTheta,
        y: anchorY,
        radius: TOWER_RADIUS + 1.55,
      });
      dY = 3.35 + rng() * 0.45;
      dTheta = (0.9 + rng() * 0.28 + progress * 0.12) * dirSign;

      // Coins arcing toward the grapple anchor
      coins.push({
        id: `t${tier}-gcoin-${i}-1`,
        theta: anchorTheta - dTheta * 0.18,
        y: curY + 2.2,
        radius: PLAYER_ORBIT_RADIUS,
      });
      coins.push({
        id: `t${tier}-gcoin-${i}-2`,
        theta: anchorTheta + dTheta * 0.12,
        y: curY + 3.4,
        radius: PLAYER_ORBIT_RADIUS,
      });
    } else {
      // Standard parkour arc coins
      coins.push({
        id: `t${tier}-coin-${i}-mid`,
        theta: curTheta + dTheta * 0.5,
        y: curY + dY * 0.65 + 1.1,
        radius: PLAYER_ORBIT_RADIUS,
      });
    }

    curTheta += dTheta;
    curY += dY;

    const kind = isFinal
      ? 'sanctuary'
      : useCrumble
        ? 'crumble'
        : useWallPanel
          ? 'wallpanel'
          : 'balcony';

    const wantsAlcoveHere =
      !isFinal &&
      kind === 'balcony' &&
      curY - lastAlcoveY >= 4.4 &&
      (i % 3 === 0 || i === Math.floor(steps / 2));

    const baseArcSpan = isFinal
      ? 1.25
      : kind === 'crumble'
        ? Math.max(0.46, 0.62 - progress * 0.12)
        : kind === 'wallpanel'
          ? Math.max(0.55, 0.72 - progress * 0.1)
          : Math.max(0.68, 0.94 - progress * 0.18);

    // Give alcove-hosting balconies generous width so the wide recessed chamber has full landing space
    const arcSpan = wantsAlcoveHere ? Math.max(baseArcSpan, 1.18) : baseArcSpan;

    const outerRadius = isFinal
      ? TOWER_RADIUS + 2.55
      : kind === 'wallpanel'
        ? TOWER_RADIUS + 1.85
        : kind === 'crumble'
          ? TOWER_RADIUS + 2.05
          : wantsAlcoveHere
            ? TOWER_RADIUS + 2.45
            : TOWER_RADIUS + 2.3;

    const plat: PlatformData = {
      id: `t${tier}-plat-${i}`,
      kind,
      theta: curTheta,
      arcSpan,
      y: curY,
      thickness: kind === 'wallpanel' ? 0.45 : 0.64,
      innerRadius: TOWER_RADIUS - 0.15,
      outerRadius,
      hasArchway: !isFinal && !wantsAlcoveHere && kind === 'balcony' && i % 3 === 1,
      archOffsetAngle: -dirSign * (arcSpan * 0.22),
      corbelCount: isFinal || wantsAlcoveHere ? 4 : kind === 'balcony' ? 3 : 2,
    };
    platforms.push(plat);

    // Coins on the balcony surface
    if (!isFinal && rng() < 0.75) {
      coins.push({
        id: `t${tier}-pcoin-${i}`,
        theta: curTheta,
        y: curY + 0.95,
        radius: PLAYER_ORBIT_RADIUS,
      });
    }

    // Carve grand recessed emerald safe chambers on solid balconies with generous vertical separation
    if (wantsAlcoveHere) {
      alcoves.push({
        id: `t${tier}-alcove-${i}`,
        theta: curTheta,
        y: curY,
        width: 3.35,
        height: 3.35,
        depth: 1.0,
      });
      lastAlcoveY = curY;
    }

    // Swinging iron-chain braziers starting from Tier 3+, scaling in count/speed
    if (
      !isFinal &&
      tier >= 3 &&
      i >= 2 &&
      i < steps - 1 &&
      (i % 4 === 2 || (tier >= 10 && i % 3 === 1))
    ) {
      braziers.push({
        id: `t${tier}-brazier-${i}`,
        theta: curTheta - dTheta * 0.45,
        pivotY: curY + 3.4,
        chainLength: 2.75,
        radius: PLAYER_ORBIT_RADIUS + 0.1,
        swingAmplitude: 0.46 + progress * 0.24,
        swingSpeed: 1.7 + progress * 0.9 + (rng() - 0.5) * 0.25,
        phase: rng() * Math.PI * 2,
      });
    }
  }

  // Curated warm sandstone / pale limestone / ochre / weathered mossy-stone palette for individual 3D bricks
  const BRICK_PALETTE = [
    '#cbb38c',
    '#b89f79',
    '#a68f6d',
    '#d6c29e',
    '#9c8868',
    '#b2966e',
    '#8f8465',
    '#97956f', // subtle mossy lichen stone
    '#c4a272', // warm golden sandstone
    '#85735c', // dark weathered block
  ];

  // Build TRUE 3D staggered running-bond courses of beveled stone bricks around the entire shaft
  const brickMinY = baseY - 14.5;
  const brickMaxY = curY + 11.5;
  const courseHeight = 0.66;
  const bricksPerRing = 24;
  const arcStep = (Math.PI * 2) / bricksPerRing;
  const baseBrickW = (Math.PI * 2 * TOWER_RADIUS) / bricksPerRing; // ~1.36m
  const totalCourses = Math.ceil((brickMaxY - brickMinY) / courseHeight);
  const maxTiltRad = (1.5 * Math.PI) / 180; // ±1.5 degrees pitch/yaw/roll variation

  for (let row = 0; row < totalCourses; row++) {
    const rowY = brickMinY + row * courseHeight;
    const staggerOffset = (row % 2) * (arcStep * 0.5);

    for (let col = 0; col < bricksPerRing; col++) {
      const theta = col * arcStep + staggerOffset + (rng() - 0.5) * 0.012;

      // Carve clean wide & tall arched chamber openings right out of the 3D brick courses!
      const hitsAlcove = alcoves.some((a) => {
        const halfAng = Math.asin(Math.min(0.92, (a.width * 0.5 + 0.18) / TOWER_RADIUS));
        const dAng = Math.abs(wrapAngleDelta(theta - a.theta));
        if (dAng >= halfAng) return false;
        const springY = a.y + (a.height - 1.05);
        const archFrac = Math.min(1, dAng / halfAng);
        const archCeilingY = springY + Math.sqrt(Math.max(0, 1 - archFrac * archFrac)) * 1.15;
        return rowY > a.y - 0.18 && rowY < archCeilingY + 0.18;
      });
      if (hitsAlcove) continue;

      // Occasional hero protruding ashlar block + subtle ±0.045 radial jitter + deterministic micro-offset (0.003-0.008) to prevent coplanar z-fighting
      const isProtrudingHeader = rng() < 0.14;
      const microRadialOffset = ((row * 7 + col * 3) % 5) * 0.0035;
      const microYOffset = (((row * 5 + col * 11) % 3) - 1) * 0.004;
      const radialJitter =
        (rng() - 0.5) * 0.09 + (isProtrudingHeader ? 0.095 : 0) + microRadialOffset;
      const radius = TOWER_RADIUS - 0.08 + radialJitter;

      const wScale = baseBrickW * (0.91 + rng() * 0.07);
      const hScale = courseHeight * (0.87 + rng() * 0.07);
      const dScale = 0.44 + (isProtrudingHeader ? 0.14 : rng() * 0.08);

      const colorHex =
        BRICK_PALETTE[Math.floor(rng() * BRICK_PALETTE.length)];

      bricks.push({
        theta,
        y: rowY + (rng() - 0.5) * 0.025 + microYOffset,
        radius,
        scale: [wScale, hScale, dScale],
        pitch: (rng() - 0.5) * 2 * maxTiltRad,
        yawJitter: (rng() - 0.5) * 2 * maxTiltRad,
        roll: (rng() - 0.5) * 2 * maxTiltRad,
        colorHex,
      });
    }
  }

  return {
    tier,
    baseY,
    goalY: curY,
    goalTheta: curTheta,
    spawnTheta,
    spawnY,
    platforms,
    alcoves,
    grapples,
    steamVents,
    braziers,
    coins,
    bricks,
  };
}
