import {useFrame} from '@react-three/fiber';
import React, {forwardRef, useEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import {mergeTransformedGeometries} from '../materials';

export type ClimberAnimState =
  | 'idle'
  | 'run'
  | 'jump'
  | 'mantle'
  | 'grapple'
  | 'crouch'
  | 'dash'
  | 'freefall';

export interface ClimberVisualRef {
  animState: ClimberAnimState;
  speedRatio: number;
  vTheta: number;
  vy: number;
  hurtFlash: number;
  inAlcove: boolean;
  wallProximity: number; // 0..1 for procedural wall-hand IK placement
  grappleTier: number; // 1..3
  axesTier: number; // 1..3
  bootsTier: number; // 1..3
}

/**
 * Generates a subtle tactile pebble-grain tangent-space NormalMap for worn expedition leather.
 */
function createLeatherNormalMap(size = 256): THREE.CanvasTexture {
  const height = new Float32Array(size * size);
  let seed = 48271;
  const rng = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const grid = 22;
  const pts = new Float32Array(grid * grid * 2);
  for (let i = 0; i < grid * grid; i++) {
    pts[i * 2] = 0.15 + rng() * 0.7;
    pts[i * 2 + 1] = 0.15 + rng() * 0.7;
  }

  for (let y = 0; y < size; y++) {
    const v = (y / size) * grid;
    const iy = Math.floor(v);
    const fy = v - iy;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * grid;
      const ix = Math.floor(u);
      const fx = u - ix;
      let d1 = 9;
      let d2 = 9;
      for (let oy = -1; oy <= 1; oy++) {
        const cy = (iy + oy + grid) % grid;
        for (let ox = -1; ox <= 1; ox++) {
          const cx = (ix + ox + grid) % grid;
          const idx = (cy * grid + cx) * 2;
          const dx = ox + pts[idx] - fx;
          const dy = oy + pts[idx + 1] - fy;
          const d = dx * dx + dy * dy;
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
      const edge = Math.sqrt(d2) - Math.sqrt(d1);
      height[y * size + x] = Math.min(1, edge * 2.2) * 0.7 + rng() * 0.15;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const out = img.data;
  const sample = (x: number, y: number) =>
    height[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * 1.9;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * 1.9;
      const dz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, dz);
      const idx = (y * size + x) * 4;
      out[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Smooth-shaded MeshStandardMaterial with view-dependent Fresnel rim highlight
 * so the heroic silhouette pops crisply against warm tan sandstone & dark alcoves.
 */
function createRimStandardMaterial(
  params: NonNullable<ConstructorParameters<typeof THREE.MeshStandardMaterial>[0]>,
  rimHex = '#ffe8b8',
  rimPower = 2.6,
  rimStrength = 0.56,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    flatShading: false,
    ...params,
  });
  const rimCol = new THREE.Color(rimHex);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = {value: rimCol};
    shader.uniforms.uRimPower = {value: rimPower};
    shader.uniforms.uRimStrength = {value: rimStrength};

    shader.fragmentShader =
      `uniform vec3 uRimColor;\nuniform float uRimPower;\nuniform float uRimStrength;\n` +
      shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      vec3 fViewDir = normalize(vViewPosition);
      float fNdotV = clamp(dot(normalize(normal), fViewDir), 0.0, 1.0);
      float fRim = pow(1.0 - fNdotV, uRimPower);
      totalEmissiveRadiance += uRimColor * fRim * uRimStrength;`,
    );
  };
  mat.customProgramCacheKey = () =>
    `hero7-fresnel-${rimHex}-${rimPower}-${rimStrength}`;
  return mat;
}

/**
 * Solid, continuous inner hair volume shell tightly enveloping the crown, temples,
 * back of the head, nape of the neck, and tapered sideburns with zero scalp gaps,
 * while cleanly tucking behind the natural forehead hairline so the face stays crisp.
 */
function createSolidHairCapGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.112, 32, 24);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const rootCol = new THREE.Color('#27150c');
  const midCol = new THREE.Color('#422515');
  const tipCol = new THREE.Color('#5a351e');
  const tmpCol = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Match the ovoid skull base proportions first
    x *= 0.91;
    y *= 1.22;
    z *= 1.07;
    if (z > 0 && y > 0) {
      z *= 1.08;
    }

    const ax = Math.abs(x);
    // Natural arched forehead hairline curving down smoothly into the temples
    const hairlineY = 0.054 - 0.03 * Math.pow(Math.min(1, ax / 0.098), 1.5);

    // Coverage weights (0 = exposed face/jaw/neck front, 1 = solid hair volume)
    let cover = 0;

    // 1. Crown & upper head coverage
    const crownMask = THREE.MathUtils.smoothstep(y, hairlineY - 0.012, hairlineY + 0.016);
    cover = Math.max(cover, crownMask);

    // 2. Back of head & nape of neck coverage (wraps solidly down behind ears to upper nape)
    const backZMask = THREE.MathUtils.smoothstep(z, -0.012, 0.024);
    const napeFloorY = -0.092 + Math.min(0.028, (ax / 0.1) * 0.028);
    const napeYMask = THREE.MathUtils.smoothstep(y, napeFloorY - 0.016, napeFloorY + 0.018);
    cover = Math.max(cover, backZMask * napeYMask);

    // 3. Tapered sideburns hugging the temples just in front of the ears
    const sideburnX = THREE.MathUtils.smoothstep(ax, 0.068, 0.088);
    const sideburnZ =
      THREE.MathUtils.smoothstep(z, -0.052, -0.028) *
      (1 - THREE.MathUtils.smoothstep(z, 0.018, 0.042));
    const sideburnY =
      THREE.MathUtils.smoothstep(y, -0.056, -0.032) *
      (1 - THREE.MathUtils.smoothstep(y, 0.055, 0.085));
    cover = Math.max(cover, sideburnX * sideburnZ * sideburnY * 0.95);

    if (cover > 0.001) {
      // Expand outside the skull to form solid, sculpted hair mass with gentle organic volume
      const crownLift = y > 0.04 ? Math.max(0, y - 0.04) * 0.16 : 0;
      const backFullness = z > 0.02 ? Math.max(0, z - 0.02) * 0.14 : 0;
      const shellScale = THREE.MathUtils.lerp(0.84, 1.135, cover);
      x *= shellScale;
      y = y * shellScale + crownLift * cover;
      z = z * shellScale + backFullness * cover;

      // Subtle sculpted nape taper so rear hair hugs cleanly above the collar
      if (z > 0.03 && y < -0.02) {
        const napeT = Math.min(1, Math.abs(y + 0.02) / 0.085);
        z += napeT * 0.014 * cover;
        x *= 1 - napeT * 0.12 * cover;
      }
    } else {
      // Tuck cleanly inside the face/chin so zero polygons poke through skin
      x *= 0.8;
      y *= 0.82;
      z *= 0.8;
    }

    pos.setXYZ(i, x, y, z);

    // Subtle tonal depth: darker recessed roots/nape, warmer chestnut across the upper crown
    const heightGrad = THREE.MathUtils.clamp((y + 0.09) / 0.24, 0, 1);
    if (heightGrad < 0.55) {
      tmpCol.lerpColors(rootCol, midCol, heightGrad / 0.55);
    } else {
      tmpCol.lerpColors(midCol, tipCol, (heightGrad - 0.55) / 0.45);
    }
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a wide, overlapping, flattened tapered hair ribbon along a 3D spline
 * oriented cleanly around the head normal with root-to-tip chestnut vertex-color shading.
 * Merges directly into the solid inner hair cap with zero thin-tube gaps.
 */
function createWideHairRibbonGeometry(
  points: [number, number, number][],
  width: number,
  thickness: number,
  rootHex = '#2c170d',
  midHex = '#53301a',
  tipHex = '#7c4c2a',
  tubularSegments = 16,
  radialSegments = 10,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
  );

  const ringStride = radialSegments + 1;
  const vertCount = (tubularSegments + 1) * ringStride;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const rootCol = new THREE.Color(rootHex);
  const midCol = new THREE.Color(midHex);
  const tipCol = new THREE.Color(tipHex);
  const tmpCol = new THREE.Color();

  const center = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const outNormal = new THREE.Vector3();
  const sideBinormal = new THREE.Vector3();
  const pt = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    curve.getPointAt(u, center);
    curve.getTangentAt(u, tangent).normalize();

    // Point local "outward" away from head center (0, 0.01, 0) so ribbons lie flat against the cranium!
    outNormal.set(center.x, center.y - 0.01, center.z);
    if (outNormal.lengthSq() < 1e-5) outNormal.set(0, 1, 0);
    outNormal.normalize();

    sideBinormal.crossVectors(tangent, outNormal);
    if (sideBinormal.lengthSq() < 1e-5) {
      sideBinormal.set(1, 0, 0);
    } else {
      sideBinormal.normalize();
    }
    // Re-orthogonalize outward normal against tangent & side
    outNormal.crossVectors(sideBinormal, tangent).normalize();

    // Broad sculpted ribbon silhouette: embeds snugly at root, swells wide in mid-lock, tapers sharply to a stylized tip
    const widthScale =
      u < 0.22
        ? 0.65 + (u / 0.22) * 0.35
        : Math.max(0.06, Math.pow(1 - (u - 0.22) / 0.78, 1.05));
    const thickScale =
      u < 0.18
        ? 0.55 + (u / 0.18) * 0.45
        : Math.max(0.08, Math.pow(1 - (u - 0.18) / 0.82, 1.2));

    const w = width * 0.5 * widthScale;
    const th = thickness * 0.5 * thickScale;

    // Root-to-tip tonal gradient (darker recessed roots -> rich chestnut -> warm sunlit tips)
    if (u < 0.5) {
      tmpCol.lerpColors(rootCol, midCol, u / 0.5);
    } else {
      tmpCol.lerpColors(midCol, tipCol, (u - 0.5) / 0.5);
    }

    for (let j = 0; j < ringStride; j++) {
      const a = (j / radialSegments) * Math.PI * 2;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      // Slight sculpted central crest ridge on top of each lock for crisp specular catch
      const ridgeBoost = sinA > 0 ? 1 + Math.pow(sinA, 2) * 0.28 : 0.82;

      pt.copy(center)
        .addScaledVector(sideBinormal, cosA * w)
        .addScaledVector(outNormal, sinA * th * ridgeBoost);

      const idx = i * ringStride + j;
      positions[idx * 3] = pt.x;
      positions[idx * 3 + 1] = pt.y;
      positions[idx * 3 + 2] = pt.z;

      // Slightly deepen underside of each lock for self-layered depth
      const shade = sinA >= 0 ? 1.0 : 0.78;
      colors[idx * 3] = tmpCol.r * shade;
      colors[idx * 3 + 1] = tmpCol.g * shade;
      colors[idx * 3 + 2] = tmpCol.b * shade;
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Anatomical ovoid skull (~0.274 total head height on a 2.00-tall hero -> 7.3 heads tall!)
 * with sculpted cranium depth, cheekbones, angular jawline, and defined chin facing -Z.
 */
function createAnatomicalHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.112, 28, 22);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Craniometric ovoid proportions: taller & deeper front-to-back than wide
    x *= 0.91;
    y *= 1.22;
    z *= 1.07;

    // Back of cranium fullness (+Z upper half)
    if (z > 0 && y > 0) {
      z *= 1.08;
    }

    // Defined angular jawline & tapered athletic chin (lower half)
    if (y < 0) {
      const t = Math.min(1, Math.abs(y) / 0.137);
      // Taper jaw smoothly into a chiseled chin
      const jawTaper = 1 - Math.pow(t, 1.15) * 0.48;
      x *= jawTaper;
      if (z < 0) {
        // Forward chin projection
        z *= 1 + t * 0.14;
      } else {
        // Clean undercut beneath occiput into neck
        z *= 1 - t * 0.42;
      }
    }

    // Subtle zygomatic cheekbones on front-sides (-Z, slightly below midline)
    if (z < -0.02 && y > -0.03 && y < 0.032) {
      const cheek = Math.exp(-Math.pow((Math.abs(x) - 0.068) / 0.028, 2));
      const yBand = 1 - Math.abs(y - 0.002) / 0.032;
      x += Math.sign(x) * cheek * Math.max(0, yBand) * 0.01;
      z -= cheek * Math.max(0, yBand) * 0.009;
    }

    // Subtle heroic brow ridge & recessed eye socket plane
    if (z < -0.06 && y > 0.028 && y < 0.068) {
      const brow = Math.cos(((y - 0.048) / 0.02) * (Math.PI * 0.5));
      z -= Math.max(0, brow) * 0.012;
    }
    if (z < -0.075 && y > -0.005 && y < 0.03) {
      const socket = Math.exp(-Math.pow((Math.abs(x) - 0.042) / 0.024, 2));
      z += socket * 0.009;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom vertex-deformed heroic V-tapered athletic torso mesh (Y = 0.96..1.64):
 * Broad heroic shoulders (width ~0.46 ≈ 2.3x head width) tapering cleanly down
 * into a narrow athletic waist (width ~0.26) with pectoral contour & V-shaped back.
 */
function createHeroicTorsoGeometry(): THREE.BufferGeometry {
  const heightSegs = 24;
  const radialSegs = 28;
  const yMin = 0.96;
  const yMax = 1.64;

  const geo = new THREE.CylinderGeometry(
    1,
    1,
    yMax - yMin,
    radialSegs,
    heightSegs,
    false,
  );
  geo.translate(0, (yMin + yMax) * 0.5, 0);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const y = pos.getY(i);
    const uz = pos.getZ(i);
    const rOrig = Math.hypot(ux, uz);
    if (rOrig < 0.001) continue;

    const nx = ux / rOrig;
    const nz = uz / rOrig;
    const u = THREE.MathUtils.clamp((y - yMin) / (yMax - yMin), 0, 1);

    // Heroic V-taper width & depth profile from pelvis (0) -> waist (0.30) -> chest/lats (0.72) -> shoulders (0.86) -> neck base (1.0)
    let halfW: number;
    let halfD: number;
    if (u < 0.28) {
      const k = u / 0.28;
      halfW = THREE.MathUtils.lerp(0.155, 0.128, k); // hips -> narrow athletic waist
      halfD = THREE.MathUtils.lerp(0.106, 0.094, k);
    } else if (u < 0.72) {
      const k = (u - 0.28) / 0.44;
      const smooth = k * k * (3 - 2 * k);
      halfW = THREE.MathUtils.lerp(0.128, 0.205, smooth); // V-tapered lats & ribcage
      halfD = THREE.MathUtils.lerp(0.094, 0.122, smooth);
    } else if (u < 0.87) {
      const k = (u - 0.72) / 0.15;
      halfW = THREE.MathUtils.lerp(0.205, 0.232, k); // broad heroic shoulders
      halfD = THREE.MathUtils.lerp(0.122, 0.114, k);
    } else {
      const k = (u - 0.87) / 0.13;
      const smooth = Math.pow(k, 1.35);
      halfW = THREE.MathUtils.lerp(0.232, 0.062, smooth); // trapezius slope into neck
      halfD = THREE.MathUtils.lerp(0.114, 0.058, smooth);
    }

    let x = nx * halfW * rOrig;
    let z = nz * halfD * rOrig;

    // Pectoral chest projection on front (-Z) around upper chest (u = 0.62..0.84)
    if (nz < 0 && u > 0.52 && u < 0.88) {
      const pecY = Math.sin(((u - 0.52) / 0.36) * Math.PI);
      const pecSide = Math.sin(Math.min(1, Math.abs(nx)) * Math.PI);
      z -= pecY * (0.012 + pecSide * 0.014) * (-nz);
    }
    // Subtle athletic spine hollow & scapula fullness on V-shaped back (+Z)
    if (nz > 0 && u > 0.25 && u < 0.86) {
      const backY = Math.sin(((u - 0.25) / 0.61) * Math.PI);
      const spineDip = Math.exp(-Math.pow(nx / 0.22, 2)) * 0.014;
      const latSwell = Math.exp(-Math.pow((Math.abs(nx) - 0.62) / 0.3, 2)) * 0.016;
      z += backY * (latSwell - spineDip) * nz;
    }
    // Slight natural forward S-curve posture
    const postureZ = Math.sin(u * Math.PI) * 0.012;
    z -= postureZ;

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Fitted adventurer leather/cloth jerkin vest sculpted directly over the V-tapered torso. */
function createFittedVestGeometry(baseTorso: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = baseTorso.clone();
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Slight proud shell between waist (1.06) and collar (1.58)
    const inVest = y >= 1.05 && y <= 1.59 ? 1.055 : 0.97;
    pos.setXYZ(i, x * inVest, y, z * inVest);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Seamless tapered upper arm (shoulder y=0 down to elbow y=-0.34) with broad sculpted deltoid & bicep. */
function createTaperedUpperArmGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, 0.072), // deltoid top dome
    new THREE.Vector2(0.048, 0.058),
    new THREE.Vector2(0.068, 0.02), // broad rounded deltoid shoulder
    new THREE.Vector2(0.066, -0.05),
    new THREE.Vector2(0.059, -0.14), // sculpted bicep belly
    new THREE.Vector2(0.055, -0.24),
    new THREE.Vector2(0.047, -0.32), // tapered elbow junction
    new THREE.Vector2(0.044, -0.355), // smooth overlap inside elbow wrap
    new THREE.Vector2(0.001, -0.36),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

/** Overlapping cloth short-sleeve shoulder cap that hides the shoulder seam cleanly. */
function createShoulderSleeveGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.02, 0.08),
    new THREE.Vector2(0.074, 0.052),
    new THREE.Vector2(0.084, 0.0),
    new THREE.Vector2(0.08, -0.09),
    new THREE.Vector2(0.076, -0.135), // rolled cloth cuff hem
    new THREE.Vector2(0.065, -0.135),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

/** Seamless tapered forearm (elbow y=0 down to slender wrist y=-0.30) with forearm muscle curve. */
function createTaperedForearmGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, 0.03),
    new THREE.Vector2(0.046, 0.02), // seamless overlap inside elbow wrap
    new THREE.Vector2(0.053, -0.05), // brachioradialis upper forearm swell
    new THREE.Vector2(0.048, -0.14),
    new THREE.Vector2(0.039, -0.23),
    new THREE.Vector2(0.033, -0.3), // slender athletic wrist
    new THREE.Vector2(0.001, -0.305),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

/** Overlapping cloth/leather elbow wrap blending the upper-arm-to-forearm bend smoothly. */
function createElbowWrapGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.054, 0.048),
    new THREE.Vector2(0.06, 0.015),
    new THREE.Vector2(0.061, -0.02),
    new THREE.Vector2(0.057, -0.065),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.computeVertexNormals();
  return geo;
}

/** Contoured tapered leather forearm climbing bracer. */
function createForearmBracerGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.042, -0.285),
    new THREE.Vector2(0.048, -0.21),
    new THREE.Vector2(0.054, -0.13),
    new THREE.Vector2(0.059, -0.115),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted tapered climbing palm (anatomical paddle silhouette, zero ball-hands!). */
function createSculptedPalmGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.026, 0.0); // wrist narrow base
  s.lineTo(0.026, 0.0);
  s.quadraticCurveTo(0.042, -0.032, 0.038, -0.066); // knuckle ridge outer
  s.quadraticCurveTo(0.0, -0.078, -0.038, -0.066); // knuckle ridge inner
  s.quadraticCurveTo(-0.042, -0.032, -0.026, 0.0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.018,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.008,
    bevelThickness: 0.008,
  });
  geo.translate(0, 0, -0.009);
  geo.computeVertexNormals();
  return geo;
}

/** Tapered athletic thigh (hip y=0 down to knee y=-0.49) with quad/hamstring curve. */
function createTaperedThighGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, 0.065),
    new THREE.Vector2(0.088, 0.04),
    new THREE.Vector2(0.095, -0.04), // full upper thigh
    new THREE.Vector2(0.089, -0.18), // quadriceps swell
    new THREE.Vector2(0.076, -0.34),
    new THREE.Vector2(0.062, -0.47), // slim knee taper
    new THREE.Vector2(0.056, -0.505), // seamless overlap under knee guard
    new THREE.Vector2(0.001, -0.51),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.scale(0.95, 1.0, 1.04);
  geo.computeVertexNormals();
  return geo;
}

/** Tapered athletic calf & shin (knee y=0 down to slim ankle y=-0.44) with gastrocnemius curve. */
function createTaperedShinGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, 0.04),
    new THREE.Vector2(0.058, 0.025), // overlap under knee guard
    new THREE.Vector2(0.064, -0.07),
    new THREE.Vector2(0.069, -0.16), // sculpted calf muscle curve
    new THREE.Vector2(0.056, -0.28),
    new THREE.Vector2(0.042, -0.4), // slim tapered ankle
    new THREE.Vector2(0.039, -0.45),
    new THREE.Vector2(0.001, -0.455),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

/** Overlapping contoured leather/cloth knee wrap & guard seamlessly hiding the knee joint. */
function createKneeWrapGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.068, 0.055),
    new THREE.Vector2(0.074, 0.01),
    new THREE.Vector2(0.072, -0.035),
    new THREE.Vector2(0.068, -0.07),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.computeVertexNormals();
  return geo;
}

/** Fitted knee-high leather boot shaft & sculpted shin greave tapering to slim ankle. */
function createBootShaftGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.046, -0.44), // ankle collar into boot vamp
    new THREE.Vector2(0.055, -0.34),
    new THREE.Vector2(0.074, -0.2), // calf curve
    new THREE.Vector2(0.078, -0.12), // flared fold-over boot cuff
    new THREE.Vector2(0.068, -0.12),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted anatomical leather boot foot (sole strictly at local y = -0.11, pointing -Z). */
function createSculptedBootGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.072, -0.11); // heel base
  s.lineTo(0.145, -0.11); // flat sole
  s.quadraticCurveTo(0.185, -0.102, 0.178, -0.056); // sleek rounded toe box
  s.quadraticCurveTo(0.132, -0.03, 0.062, -0.01); // sculpted instep arch
  s.lineTo(0.048, 0.04); // front ankle
  s.lineTo(-0.055, 0.04); // rear ankle
  s.quadraticCurveTo(-0.08, -0.035, -0.072, -0.11); // heel curve
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.072,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.018,
    bevelThickness: 0.018,
  });
  geo.translate(0, 0, -0.036);
  geo.rotateY(Math.PI / 2); // Toe points cleanly along -Z!
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    const minY = geo.boundingBox.min.y;
    geo.translate(0, -0.11 - minY, 0);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Rounded contoured expedition backpack sized proportionally for the heroic V-shaped back. */
function createRoundedBackpackGeometry(): THREE.BufferGeometry {
  const w = 0.145;
  const h = 0.175;
  const r = 0.055;
  const s = new THREE.Shape();
  s.moveTo(-w + r, -h);
  s.lineTo(w - r, -h);
  s.quadraticCurveTo(w, -h, w, -h + r);
  s.lineTo(w, h - r);
  s.quadraticCurveTo(w, h, w - r, h);
  s.lineTo(-w + r, h);
  s.quadraticCurveTo(-w, h, -w, h - r);
  s.lineTo(-w, -h + r);
  s.quadraticCurveTo(-w, -h, -w + r, -h);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.1,
    bevelEnabled: true,
    bevelSegments: 5,
    steps: 1,
    bevelSize: 0.038,
    bevelThickness: 0.042,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

/** Flowing asymmetric cloth tunic / cape / coat-tail panel with smooth beveled edges. */
function createAsymmetricClothPanelGeometry(
  topW: number,
  botW: number,
  lenL: number,
  lenR: number,
  thickness = 0.014,
): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-topW * 0.5, 0);
  s.lineTo(topW * 0.5, 0);
  s.quadraticCurveTo(botW * 0.54, -lenR * 0.55, botW * 0.5, -lenR);
  s.quadraticCurveTo(
    0,
    -(lenL + lenR) * 0.55,
    -botW * 0.5,
    -lenL,
  );
  s.quadraticCurveTo(-botW * 0.54, -lenL * 0.55, -topW * 0.5, 0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.006,
    bevelThickness: 0.006,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/** Swept gilded feather-wing blade mounted on the adventurer's boots. */
function createBootWingGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.045, 0.14, 0.18, 0.27);
  s.quadraticCurveTo(0.11, 0.12, 0.145, 0.14);
  s.quadraticCurveTo(0.085, 0.06, 0.1, 0.075);
  s.quadraticCurveTo(0.04, 0.01, 0, -0.025);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.014,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.005,
    bevelThickness: 0.005,
  });
  geo.translate(0, 0, -0.007);
  geo.computeVertexNormals();
  return geo;
}

/** Curved forged climbing-axe head blade. */
function createClimbingAxeHeadGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.075, 0.02);
  s.quadraticCurveTo(0.02, 0.048, 0.145, -0.014);
  s.quadraticCurveTo(0.038, -0.014, -0.028, -0.024);
  s.lineTo(-0.075, -0.014);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.02,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.005,
    bevelThickness: 0.005,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

/** Analytic 2-bone planar IK solver in the sagittal (Y/Z) plane. */
function solveTwoBoneIK(
  dy: number,
  dz: number,
  L1: number,
  L2: number,
  bendSign: number,
): {upperX: number; lowerX: number} {
  const distSq = dy * dy + dz * dz;
  const maxReach = Math.max(0.01, L1 + L2 - 0.008);
  const minReach = Math.max(0.01, Math.abs(L1 - L2) + 0.01);
  const d = THREE.MathUtils.clamp(Math.sqrt(distSq), minReach, maxReach);

  const cosShoulder = THREE.MathUtils.clamp(
    (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d),
    -1,
    1,
  );
  const cosElbow = THREE.MathUtils.clamp(
    (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2),
    -1,
    1,
  );

  const baseAngle = Math.atan2(-dz, -dy);
  const shoulderOffset = Math.acos(cosShoulder);
  const elbowBend = Math.PI - Math.acos(cosElbow);

  return {
    upperX: baseAngle + bendSign * shoulderOffset,
    lowerX: -bendSign * elbowBend,
  };
}

// Hoisted finger splay helper (zero per-frame closure allocation)
function applyFingerSplay(grp: THREE.Group | null, splay: number): void {
  if (!grp) return;
  grp.rotation.x = 0.58 - splay * 0.48;
  grp.scale.x = 0.92 + splay * 0.28;
}

/**
 * Heroic 7.3-Head-Tall Stylized 3D Action-Adventure Climber facing -Z with soles strictly at Y = 0.
 * - Realistic athletic proportions: 7.3 heads tall, legs = 52% of total height, arms reach mid-thigh,
 *   broad V-tapered shoulders (~2.3x head width) tapering into a narrow athletic waist.
 * - Anatomical ovoid skull with jawline/chin/cheekbones, distinct slender neck, and 18 layered swept-back
 *   spiky hair locks + sideburns (zero helmet/bowl dome!).
 * - Seamless tapered organic LatheGeometry limbs blended by shoulder sleeves, elbow wraps, knee guards,
 *   and flowing asymmetric tunic/cape—zero exposed spherical ball joints!
 * - Sculpted 5-digit climbing hands (opposable thumb + 4 tapered fingers) that splay wide when reaching & mantling.
 */
export const ClimberCharacter = forwardRef<
  THREE.Group,
  {visualRef: React.MutableRefObject<ClimberVisualRef>}
>(function ClimberCharacter({visualRef}, ref) {
  const bodyPivot = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);

  // Articulated seamless 3-part limbs (Shoulder->Elbow->Wrist, Hip->Knee->Ankle)
  const lShoulderRef = useRef<THREE.Group>(null);
  const lElbowRef = useRef<THREE.Group>(null);
  const lWristRef = useRef<THREE.Group>(null);
  const lFingersRef = useRef<THREE.Group>(null);
  const rShoulderRef = useRef<THREE.Group>(null);
  const rElbowRef = useRef<THREE.Group>(null);
  const rWristRef = useRef<THREE.Group>(null);
  const rFingersRef = useRef<THREE.Group>(null);

  const lHipRef = useRef<THREE.Group>(null);
  const lKneeRef = useRef<THREE.Group>(null);
  const lAnkleRef = useRef<THREE.Group>(null);
  const rHipRef = useRef<THREE.Group>(null);
  const rKneeRef = useRef<THREE.Group>(null);
  const rAnkleRef = useRef<THREE.Group>(null);

  // Multi-segment spring-bone scarf/cape & asymmetric flowing cloth coat-tails
  const scarfSeg0 = useRef<THREE.Group>(null);
  const scarfSeg1 = useRef<THREE.Group>(null);
  const scarfSeg2 = useRef<THREE.Group>(null);
  const scarfSeg3 = useRef<THREE.Group>(null);
  const tunicFrontRef = useRef<THREE.Group>(null);
  const coatTailLRef = useRef<THREE.Group>(null);
  const coatTailRRef = useRef<THREE.Group>(null);

  // Tiered equipment accents
  const shieldHaloRef = useRef<THREE.Mesh>(null);
  const wingLRef = useRef<THREE.Group>(null);
  const wingRRef = useRef<THREE.Group>(null);
  const packAxeLRef = useRef<THREE.Group>(null);
  const packAxeRRef = useRef<THREE.Group>(null);
  const handAxeLRef = useRef<THREE.Group>(null);
  const handAxeRRef = useRef<THREE.Group>(null);
  const grappleTier2Ref = useRef<THREE.Mesh>(null);
  const grappleTier3Ref = useRef<THREE.Mesh>(null);
  const bootSeraphLRef = useRef<THREE.Mesh>(null);
  const bootSeraphRRef = useRef<THREE.Mesh>(null);

  const springRef = useRef({
    anglesX: [0.38, 0.24, 0.18, 0.14],
    velX: [0, 0, 0, 0],
    anglesZ: [0, 0, 0, 0],
    velZ: [0, 0, 0, 0],
    coatBackX: 0.2,
    coatBackV: 0,
    coatFlareZ: 0.08,
    coatFlareV: 0,
    tabardFrontX: -0.06,
    tabardFrontV: 0,
    fingerSplay: 0,
  });

  const leatherNormal = useMemo(() => createLeatherNormalMap(256), []);

  const mats = useMemo(() => {
    const skin = createRimStandardMaterial(
      {color: '#f2bfa0', roughness: 0.62, metalness: 0.02},
      '#fff0d4',
      2.6,
      0.5,
    );
    // Solid inner hair cap & brows in rich dark chestnut brown (roughness: 0.75)
    const hairBase = createRimStandardMaterial(
      {
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.75,
        metalness: 0.03,
      },
      '#e2ae72',
      2.7,
      0.42,
    );
    // Wide overlapping swept-back locks with darker roots -> warmer chestnut tips & crisp rim
    const hairLocksMat = createRimStandardMaterial(
      {
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.73,
        metalness: 0.05,
      },
      '#ffd99c',
      2.4,
      0.54,
    );
    const hairBrow = createRimStandardMaterial(
      {color: '#341d10', roughness: 0.75, metalness: 0.02},
      '#e0b078',
      2.8,
      0.35,
    );
    const eyeWhite = new THREE.MeshStandardMaterial({
      color: '#f8f4ee',
      roughness: 0.25,
    });
    const eyeIris = new THREE.MeshStandardMaterial({
      color: '#1b1410',
      roughness: 0.18,
    });
    const navyCloth = createRimStandardMaterial(
      {color: '#1a3158', roughness: 0.75, metalness: 0.02},
      '#badcff',
      2.4,
      0.68,
    );
    const navyDeepCloth = createRimStandardMaterial(
      {color: '#12223d', roughness: 0.75, metalness: 0.02},
      '#a8ceff',
      2.5,
      0.64,
    );
    const crimsonCloth = createRimStandardMaterial(
      {color: '#cf2434', roughness: 0.75, metalness: 0.02},
      '#ffc29e',
      2.4,
      0.68,
    );
    const crimsonDeepCloth = createRimStandardMaterial(
      {color: '#9c1725', roughness: 0.75, metalness: 0.02},
      '#ffaa8a',
      2.5,
      0.62,
    );
    const wrapCloth = createRimStandardMaterial(
      {color: '#cbb99e', roughness: 0.78, metalness: 0.02},
      '#fff2d4',
      2.6,
      0.46,
    );
    const wornLeather = createRimStandardMaterial(
      {
        color: '#3f2416',
        roughness: 0.45,
        metalness: 0.08,
        normalMap: leatherNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
      },
      '#ffe0a6',
      2.5,
      0.6,
    );
    const darkLeather = createRimStandardMaterial(
      {
        color: '#28170e',
        roughness: 0.45,
        metalness: 0.08,
        normalMap: leatherNormal,
        normalScale: new THREE.Vector2(0.8, 0.8),
      },
      '#ffd898',
      2.5,
      0.58,
    );
    const bluedSteel = createRimStandardMaterial(
      {color: '#2e405c', roughness: 0.34, metalness: 0.72},
      '#d8ecff',
      2.3,
      0.72,
    );
    const brassMetal = createRimStandardMaterial(
      {color: '#f4c042', roughness: 0.3, metalness: 0.88},
      '#fff4be',
      2.2,
      0.72,
    );
    const ropeWoven = createRimStandardMaterial(
      {color: '#e5d4b0', roughness: 0.78, metalness: 0.0},
      '#fff2d0',
      2.6,
      0.45,
    );
    const forgedBlade = createRimStandardMaterial(
      {color: '#d2dce8', roughness: 0.28, metalness: 0.88},
      '#ffffff',
      2.2,
      0.64,
    );
    return {
      skin,
      hairBase,
      hairLocksMat,
      hairBrow,
      eyeWhite,
      eyeIris,
      navyCloth,
      navyDeepCloth,
      crimsonCloth,
      crimsonDeepCloth,
      wrapCloth,
      wornLeather,
      darkLeather,
      bluedSteel,
      brassMetal,
      ropeWoven,
      forgedBlade,
    };
  }, [leatherNormal]);

  // All heroic 7.3-head anatomical geometries
  const geos = useMemo(() => {
    const head = createAnatomicalHeadGeometry();
    const hairCap = createSolidHairCapGeometry();
    const torso = createHeroicTorsoGeometry();
    const vest = createFittedVestGeometry(torso);
    const upperArm = createTaperedUpperArmGeometry();
    const sleeve = createShoulderSleeveGeometry();
    const forearm = createTaperedForearmGeometry();
    const elbowWrap = createElbowWrapGeometry();
    const bracer = createForearmBracerGeometry();
    const palm = createSculptedPalmGeometry();
    const thigh = createTaperedThighGeometry();
    const shin = createTaperedShinGeometry();
    const kneeWrap = createKneeWrapGeometry();
    const bootShaft = createBootShaftGeometry();
    const boot = createSculptedBootGeometry();
    const backpack = createRoundedBackpackGeometry();
    const wing = createBootWingGeometry();
    const axeHead = createClimbingAxeHeadGeometry();

    // Distinct slender anatomical neck (visibly narrower than the 0.205-wide head & 0.46-wide shoulders!)
    const neck = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.068, 1.59), // collar trapezius blend
        new THREE.Vector2(0.052, 1.65), // slender mid-neck
        new THREE.Vector2(0.054, 1.74), // jawline insert
      ],
      20,
    );
    neck.computeVertexNormals();

    // Asymmetric flowing adventurer tunic & split coat-tails
    const tabard = createAsymmetricClothPanelGeometry(0.24, 0.34, 0.42, 0.3, 0.015);
    const coatTailL = createAsymmetricClothPanelGeometry(0.18, 0.29, 0.56, 0.42, 0.015);
    const coatTailR = createAsymmetricClothPanelGeometry(0.18, 0.27, 0.38, 0.48, 0.015);
    const scarfRibbon = createAsymmetricClothPanelGeometry(0.18, 0.17, 0.26, 0.24, 0.014);
    const scarfTip = createAsymmetricClothPanelGeometry(0.16, 0.07, 0.28, 0.18, 0.013);

    // Wide, overlapping swept-back stylized ribbon locks merging seamlessly into the solid hair cap
    // Layered with darker recessed under-locks and warmer chestnut top/fringe highlights!
    const hairLocks = [
      // --- Front Hairline Fringe & Swept-Up Heroic Crest ---
      createWideHairRibbonGeometry(
        [
          [-0.005, 0.078, -0.112],
          [0.0, 0.168, -0.025],
          [0.0, 0.168, 0.085],
          [0.0, 0.098, 0.172],
        ],
        0.094,
        0.042,
        '#2c170d',
        '#5b351d',
        '#865430',
      ),
      createWideHairRibbonGeometry(
        [
          [-0.042, 0.074, -0.104],
          [-0.066, 0.156, -0.02],
          [-0.074, 0.146, 0.09],
          [-0.062, 0.066, 0.168],
        ],
        0.088,
        0.038,
        '#2b160c',
        '#56311b',
        '#804f2d',
      ),
      createWideHairRibbonGeometry(
        [
          [0.042, 0.074, -0.104],
          [0.066, 0.156, -0.02],
          [0.074, 0.146, 0.09],
          [0.062, 0.066, 0.168],
        ],
        0.088,
        0.038,
        '#2b160c',
        '#56311b',
        '#804f2d',
      ),
      // Asymmetric swept-up forehead fringe locks softening the front hairline
      createWideHairRibbonGeometry(
        [
          [-0.018, 0.088, -0.095],
          [-0.056, 0.094, -0.122],
          [-0.095, 0.056, -0.104],
        ],
        0.062,
        0.028,
        '#2e180e',
        '#5a341d',
        '#82512e',
      ),
      createWideHairRibbonGeometry(
        [
          [0.016, 0.092, -0.092],
          [0.058, 0.098, -0.118],
          [0.096, 0.058, -0.096],
        ],
        0.06,
        0.028,
        '#2e180e',
        '#5a341d',
        '#82512e',
      ),
      createWideHairRibbonGeometry(
        [
          [-0.008, 0.094, -0.094],
          [0.016, 0.082, -0.125],
          [0.032, 0.052, -0.126],
        ],
        0.046,
        0.022,
        '#321b10',
        '#5f381f',
        '#885632',
      ),

      // --- Wide Mid-Side Swept-Back Ribbons overlapping Crown & Temples ---
      createWideHairRibbonGeometry(
        [
          [-0.076, 0.062, -0.08],
          [-0.114, 0.108, 0.005],
          [-0.118, 0.082, 0.102],
          [-0.096, -0.005, 0.158],
        ],
        0.086,
        0.034,
        '#27140b',
        '#4c2b17',
        '#744526',
      ),
      createWideHairRibbonGeometry(
        [
          [0.076, 0.062, -0.08],
          [0.114, 0.108, 0.005],
          [0.118, 0.082, 0.102],
          [0.096, -0.005, 0.158],
        ],
        0.086,
        0.034,
        '#27140b',
        '#4c2b17',
        '#744526',
      ),

      // --- Lower Temple & Behind-Ear Swept Layers ---
      createWideHairRibbonGeometry(
        [
          [-0.094, 0.046, -0.055],
          [-0.122, 0.046, 0.024],
          [-0.11, -0.008, 0.11],
          [-0.082, -0.076, 0.138],
        ],
        0.072,
        0.03,
        '#23120a',
        '#422514',
        '#673d22',
      ),
      createWideHairRibbonGeometry(
        [
          [0.094, 0.046, -0.055],
          [0.122, 0.046, 0.024],
          [0.11, -0.008, 0.11],
          [0.082, -0.076, 0.138],
        ],
        0.072,
        0.03,
        '#23120a',
        '#422514',
        '#673d22',
      ),

      // --- Sculpted Tapered Sideburns Blending Seamlessly from Temples ---
      createWideHairRibbonGeometry(
        [
          [-0.094, 0.05, -0.042],
          [-0.106, 0.004, -0.034],
          [-0.092, -0.054, -0.028],
        ],
        0.04,
        0.02,
        '#24120a',
        '#3e2212',
        '#59331c',
      ),
      createWideHairRibbonGeometry(
        [
          [0.094, 0.05, -0.042],
          [0.106, 0.004, -0.034],
          [0.092, -0.054, -0.028],
        ],
        0.04,
        0.02,
        '#24120a',
        '#3e2212',
        '#59331c',
      ),

      // --- Layered Rear Occipital & Swept Nape Locks (Rich Silhouette from Behind!) ---
      createWideHairRibbonGeometry(
        [
          [0, 0.11, 0.055],
          [0, 0.032, 0.148],
          [0, -0.058, 0.172],
          [0, -0.105, 0.168],
        ],
        0.094,
        0.036,
        '#24130b',
        '#4b2a17',
        '#754727',
      ),
      createWideHairRibbonGeometry(
        [
          [-0.046, 0.105, 0.05],
          [-0.062, 0.026, 0.14],
          [-0.058, -0.056, 0.162],
          [-0.048, -0.102, 0.155],
        ],
        0.088,
        0.034,
        '#23120a',
        '#472816',
        '#6f4224',
      ),
      createWideHairRibbonGeometry(
        [
          [0.046, 0.105, 0.05],
          [0.062, 0.026, 0.14],
          [0.058, -0.056, 0.162],
          [0.048, -0.102, 0.155],
        ],
        0.088,
        0.034,
        '#23120a',
        '#472816',
        '#6f4224',
      ),
      createWideHairRibbonGeometry(
        [
          [-0.078, 0.058, 0.052],
          [-0.088, -0.018, 0.125],
          [-0.07, -0.092, 0.136],
        ],
        0.072,
        0.028,
        '#201009',
        '#3d2112',
        '#61391f',
      ),
      createWideHairRibbonGeometry(
        [
          [0.078, 0.058, 0.052],
          [0.088, -0.018, 0.125],
          [0.07, -0.092, 0.136],
        ],
        0.072,
        0.028,
        '#201009',
        '#3d2112',
        '#61391f',
      ),
    ];

    // Merge all 17 layered hair locks into 1 single draw call (preserves vertex colors & saves 16 draw calls!)
    const mergedHairLocks = mergeTransformedGeometries(
      hairLocks.map((g) => ({geo: g})),
      true,
    );
    hairLocks.forEach((g) => g.dispose());

    // Curved leather backpack shoulder straps contoured over the broad heroic torso (Y=1.15..1.58)
    const strapL = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.13, 1.5, 0.145),
        new THREE.Vector3(-0.165, 1.595, 0.01),
        new THREE.Vector3(-0.162, 1.48, -0.128),
        new THREE.Vector3(-0.132, 1.24, -0.122),
        new THREE.Vector3(-0.145, 1.15, 0.02),
        new THREE.Vector3(-0.125, 1.2, 0.14),
      ]),
      24,
      0.021,
      10,
      false,
    );
    const strapR = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.13, 1.5, 0.145),
        new THREE.Vector3(0.165, 1.595, 0.01),
        new THREE.Vector3(0.162, 1.48, -0.128),
        new THREE.Vector3(0.132, 1.24, -0.122),
        new THREE.Vector3(0.145, 1.15, 0.02),
        new THREE.Vector3(0.125, 1.2, 0.14),
      ]),
      24,
      0.021,
      10,
      false,
    );

    // Diagonal leather chest bandolier
    const bandolier = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.185, 1.56, -0.01),
        new THREE.Vector3(-0.07, 1.38, -0.145),
        new THREE.Vector3(0.1, 1.18, -0.125),
        new THREE.Vector3(0.165, 1.07, 0.0),
        new THREE.Vector3(0.1, 1.18, 0.128),
        new THREE.Vector3(-0.07, 1.4, 0.14),
        new THREE.Vector3(-0.185, 1.56, -0.01),
      ]),
      28,
      0.018,
      10,
      true,
    );

    const grappleProng = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.05, -0.06, 0),
        new THREE.Vector3(0.078, -0.022, 0),
      ]),
      10,
      0.011,
      8,
      false,
    );

    const axeShaft = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.25, 0),
        new THREE.Vector3(0.014, 0, 0),
        new THREE.Vector3(-0.01, 0.25, 0),
      ]),
      14,
      0.016,
      10,
      false,
    );

    const browL = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.016, 0.036, -0.115),
        new THREE.Vector3(-0.042, 0.043, -0.112),
        new THREE.Vector3(-0.068, 0.034, -0.095),
      ]),
      8,
      0.006,
      6,
      false,
    );
    const browR = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.016, 0.036, -0.115),
        new THREE.Vector3(0.042, 0.043, -0.112),
        new THREE.Vector3(0.068, 0.034, -0.095),
      ]),
      8,
      0.006,
      6,
      false,
    );

    const packFlap = new THREE.SphereGeometry(
      0.18,
      20,
      14,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.46,
    );
    packFlap.scale(1.02, 0.64, 0.78);

    // Merge static same-parent/same-material accessories to drop Climber draw calls by 22+!
    // Merge head + nose + both ears into 1 sculpted skin mesh (saves 3 draw calls!)
    const noseGeo = new THREE.CapsuleGeometry(0.011, 0.024, 6, 10);
    const earGeo = new THREE.SphereGeometry(0.028, 10, 8);
    const dTmp = new THREE.Object3D();
    const headParts: Array<{geo: THREE.BufferGeometry; matrix?: THREE.Matrix4}> = [
      {geo: head},
    ];
    dTmp.position.set(0, -0.006, -0.118);
    dTmp.rotation.set(0.24, 0, 0);
    dTmp.scale.set(1, 1, 1);
    dTmp.updateMatrix();
    headParts.push({geo: noseGeo, matrix: dTmp.matrix.clone()});
    for (const ex of [-0.102, 0.102]) {
      dTmp.position.set(ex, -0.006, 0.008);
      dTmp.rotation.set(0, 0, 0);
      dTmp.scale.set(0.42, 0.85, 0.65);
      dTmp.updateMatrix();
      headParts.push({geo: earGeo, matrix: dTmp.matrix.clone()});
    }
    const mergedHead = mergeTransformedGeometries(headParts);
    head.dispose();
    noseGeo.dispose();
    earGeo.dispose();

    // Merge eye pairs (saves 2 draw calls)
    const eyeWGeo = new THREE.SphereGeometry(0.015, 10, 8);
    const eyeIGeo = new THREE.SphereGeometry(0.0095, 8, 8);
    const mergedEyesWhite = mergeTransformedGeometries([
      {geo: eyeWGeo, matrix: new THREE.Matrix4().makeTranslation(-0.04, 0.015, -0.106)},
      {geo: eyeWGeo, matrix: new THREE.Matrix4().makeTranslation(0.04, 0.015, -0.106)},
    ]);
    const mergedEyesIris = mergeTransformedGeometries([
      {geo: eyeIGeo, matrix: new THREE.Matrix4().makeTranslation(-0.04, 0.015, -0.116)},
      {geo: eyeIGeo, matrix: new THREE.Matrix4().makeTranslation(0.04, 0.015, -0.116)},
    ]);
    eyeWGeo.dispose();
    eyeIGeo.dispose();

    const mergedBrows = mergeTransformedGeometries([{geo: browL}, {geo: browR}]);
    browL.dispose();
    browR.dispose();

    // Merge torso dark leather: shoulder straps + diagonal bandolier + cinched belt + hip scabbard!
    const beltGeo = new THREE.TorusGeometry(0.142, 0.034, 10, 22);
    const scabbardGeo = new THREE.CapsuleGeometry(0.026, 0.42, 6, 12);
    const harnessParts: Array<{geo: THREE.BufferGeometry; matrix?: THREE.Matrix4}> = [
      {geo: strapL},
      {geo: strapR},
      {geo: bandolier},
    ];
    dTmp.position.set(0, 1.12, 0);
    dTmp.rotation.set(Math.PI / 2, 0, 0);
    dTmp.scale.set(1.05, 0.78, 1.25);
    dTmp.updateMatrix();
    harnessParts.push({geo: beltGeo, matrix: dTmp.matrix.clone()});
    dTmp.position.set(-0.185, 0.96, 0.04);
    dTmp.rotation.set(0.56, 0, 0.26);
    dTmp.scale.set(1, 1, 1);
    dTmp.updateMatrix();
    harnessParts.push({geo: scabbardGeo, matrix: dTmp.matrix.clone()});
    const mergedHarness = mergeTransformedGeometries(harnessParts);
    strapL.dispose();
    strapR.dispose();
    bandolier.dispose();
    beltGeo.dispose();
    scabbardGeo.dispose();

    // Merge torso/pack brass hardware (clasp + belt buckle + pack twin buckles) into 1 draw call!
    const claspGeo = new THREE.TorusGeometry(0.032, 0.01, 8, 16);
    const buckleGeo = new THREE.TorusGeometry(0.038, 0.012, 8, 14);
    const packBuckleGeo = new THREE.CapsuleGeometry(0.018, 0.1, 6, 10);
    const brassParts: Array<{geo: THREE.BufferGeometry; matrix: THREE.Matrix4}> = [];
    dTmp.position.set(-0.02, 1.38, -0.145);
    dTmp.rotation.set(0, 0, 0);
    dTmp.scale.set(1, 1, 1);
    dTmp.updateMatrix();
    brassParts.push({geo: claspGeo, matrix: dTmp.matrix.clone()});
    dTmp.position.set(0, 1.12, -0.132);
    dTmp.rotation.set(0, 0, Math.PI / 4);
    dTmp.updateMatrix();
    brassParts.push({geo: buckleGeo, matrix: dTmp.matrix.clone()});
    for (const bx of [-0.082, 0.082]) {
      dTmp.position.set(bx, 1.38, 0.295);
      dTmp.rotation.set(0, 0, 0);
      dTmp.updateMatrix();
      brassParts.push({geo: packBuckleGeo, matrix: dTmp.matrix.clone()});
    }
    const mergedTorsoBrass = mergeTransformedGeometries(brassParts);
    claspGeo.dispose();
    buckleGeo.dispose();
    packBuckleGeo.dispose();

    // Merge 4 tapered climbing fingers into 1 articulated cluster geometry per hand (saves 6 draw calls!)
    const fSpecs = [
      {x: -0.025, len: 0.044, r: 0.0085, rz: -0.18},
      {x: -0.008, len: 0.052, r: 0.009, rz: -0.06},
      {x: 0.009, len: 0.048, r: 0.0085, rz: 0.06},
      {x: 0.025, len: 0.038, r: 0.0078, rz: 0.18},
    ];
    const fingerParts: Array<{geo: THREE.BufferGeometry; matrix: THREE.Matrix4}> = [];
    const tempFingerGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < fSpecs.length; i++) {
      const f = fSpecs[i];
      const fg = new THREE.CapsuleGeometry(f.r, f.len, 5, 8);
      tempFingerGeos.push(fg);
      dTmp.position.set(f.x, -f.len * 0.5, 0);
      dTmp.rotation.set(0, 0, f.rz);
      dTmp.scale.set(1, 1, 1);
      dTmp.updateMatrix();
      fingerParts.push({geo: fg, matrix: dTmp.matrix.clone()});
    }
    const mergedFingers = mergeTransformedGeometries(fingerParts);
    tempFingerGeos.forEach((g) => g.dispose());

    const hookShaft = new THREE.CylinderGeometry(0.014, 0.018, 0.12, 10);
    const hookParts: Array<{geo: THREE.BufferGeometry; matrix: THREE.Matrix4}> = [
      {geo: hookShaft, matrix: new THREE.Matrix4()},
    ];
    for (let p = 0; p < 3; p++) {
      dTmp.position.set(0, -0.045, 0);
      dTmp.rotation.set(0, (p * Math.PI * 2) / 3, 0);
      dTmp.scale.set(1, 1, 1);
      dTmp.updateMatrix();
      hookParts.push({geo: grappleProng, matrix: dTmp.matrix.clone()});
    }
    const mergedGrappleHook = mergeTransformedGeometries(hookParts);
    hookShaft.dispose();
    grappleProng.dispose();

    const pouchGeo = new THREE.CapsuleGeometry(0.046, 0.1, 6, 12);
    const bedStrapGeo = new THREE.TorusGeometry(0.077, 0.012, 8, 16);
    const packTrimParts: Array<{geo: THREE.BufferGeometry; matrix: THREE.Matrix4}> = [];
    dTmp.position.set(0, 0.11, 0.015);
    dTmp.rotation.set(0, 0, 0);
    dTmp.scale.set(1, 1, 1);
    dTmp.updateMatrix();
    packTrimParts.push({geo: packFlap, matrix: dTmp.matrix.clone()});
    for (const sx of [-0.185, 0.185]) {
      dTmp.position.set(sx, -0.04, 0.01);
      dTmp.rotation.set(0, 0, 0);
      dTmp.updateMatrix();
      packTrimParts.push({geo: pouchGeo, matrix: dTmp.matrix.clone()});
    }
    for (const bx of [-0.11, 0.11]) {
      dTmp.position.set(bx, 0.23, -0.01);
      dTmp.rotation.set(0, Math.PI / 2, 0);
      dTmp.updateMatrix();
      packTrimParts.push({geo: bedStrapGeo, matrix: dTmp.matrix.clone()});
    }
    const mergedPackTrim = mergeTransformedGeometries(packTrimParts);
    packFlap.dispose();
    pouchGeo.dispose();
    bedStrapGeo.dispose();

    return {
      head: mergedHead,
      mergedEyesWhite,
      mergedEyesIris,
      hairCap,
      mergedHairLocks,
      mergedBrows,
      neck,
      torso,
      vest,
      mergedHarness,
      mergedTorsoBrass,
      mergedGrappleHook,
      mergedPackTrim,
      mergedFingers,
      upperArm,
      sleeve,
      forearm,
      elbowWrap,
      bracer,
      palm,
      thigh,
      shin,
      kneeWrap,
      bootShaft,
      boot,
      backpack,
      wing,
      axeHead,
      axeShaft,
      tabard,
      coatTailL,
      coatTailR,
      scarfRibbon,
      scarfTip,
    };
  }, []);

  useEffect(
    () => () => {
      leatherNormal.dispose();
      Object.values(mats).forEach((m) => m.dispose());
      geos.head.dispose();
      geos.mergedEyesWhite.dispose();
      geos.mergedEyesIris.dispose();
      geos.hairCap.dispose();
      geos.mergedHairLocks.dispose();
      geos.mergedBrows.dispose();
      geos.neck.dispose();
      geos.torso.dispose();
      geos.vest.dispose();
      geos.mergedHarness.dispose();
      geos.mergedTorsoBrass.dispose();
      geos.mergedGrappleHook.dispose();
      geos.mergedPackTrim.dispose();
      geos.mergedFingers.dispose();
      geos.upperArm.dispose();
      geos.sleeve.dispose();
      geos.forearm.dispose();
      geos.elbowWrap.dispose();
      geos.bracer.dispose();
      geos.palm.dispose();
      geos.thigh.dispose();
      geos.shin.dispose();
      geos.kneeWrap.dispose();
      geos.bootShaft.dispose();
      geos.boot.dispose();
      geos.backpack.dispose();
      geos.wing.dispose();
      geos.axeHead.dispose();
      geos.axeShaft.dispose();
      geos.tabard.dispose();
      geos.coatTailL.dispose();
      geos.coatTailR.dispose();
      geos.scarfRibbon.dispose();
      geos.scarfTip.dispose();
    },
    [leatherNormal, mats, geos],
  );

  useFrame(({clock}, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.getElapsedTime();
    const v = visualRef.current;

    const body = bodyPivot.current;
    if (
      !body ||
      !lShoulderRef.current ||
      !lElbowRef.current ||
      !rShoulderRef.current ||
      !rElbowRef.current ||
      !lHipRef.current ||
      !lKneeRef.current ||
      !rHipRef.current ||
      !rKneeRef.current
    ) {
      return;
    }

    const lerpK = Math.min(1, dt * 16);
    // Heroic 7.3-head limb segment lengths (arms reach mid-thigh; hip-to-sole = 1.04 = 52% of 2.00 height!)
    const ARM_U = 0.34;
    const ARM_L = 0.3;
    const LEG_U = 0.49;
    const LEG_L = 0.55;

    // Expressive athletic IK targets in local joint space (dy, dz; forward = -Z, down = -Y)
    let lHandY = -0.6;
    let lHandZ = -0.08;
    let rHandY = -0.6;
    let rHandZ = -0.08;
    let lArmOutZ = 0.16;
    let rArmOutZ = -0.16;
    let lWristX = 0;
    let rWristX = 0;
    let targetSplay = 0.15; // 0 = relaxed curl, 1 = wide splayed climbing grab!

    let lFootY = -1.03;
    let lFootZ = 0.0;
    let rFootY = -1.03;
    let rFootZ = 0.0;
    let lAnkleX = 0;
    let rAnkleX = 0;

    let targetBodyY = 0;
    let targetBodyPitch = 0;
    let targetBodyRoll = 0;
    let targetScaleY = 1;
    let targetScaleXZ = 1;

    if (v.animState === 'run') {
      const cycle = t * (10.5 + v.speedRatio * 5.2);
      const stride = 0.32 + v.speedRatio * 0.36;
      const liftL = Math.max(0, Math.sin(cycle)) * 0.34;
      const liftR = Math.max(0, Math.sin(cycle + Math.PI)) * 0.34;

      lFootZ = -Math.cos(cycle) * stride;
      lFootY = -1.03 + liftL;
      rFootZ = -Math.cos(cycle + Math.PI) * stride;
      rFootY = -1.03 + liftR;
      lAnkleX = Math.sin(cycle) * 0.4;
      rAnkleX = Math.sin(cycle + Math.PI) * 0.4;

      lHandZ = Math.cos(cycle) * stride * 0.85 - v.wallProximity * 0.16;
      lHandY = -0.5 + Math.max(0, -Math.cos(cycle)) * 0.24;
      rHandZ =
        Math.cos(cycle + Math.PI) * stride * 0.85 - v.wallProximity * 0.16;
      rHandY = -0.5 + Math.max(0, -Math.cos(cycle + Math.PI)) * 0.24;
      lArmOutZ = 0.22 + v.wallProximity * 0.16;
      rArmOutZ = -0.22 - v.wallProximity * 0.16;
      targetSplay = 0.3 + v.wallProximity * 0.35;

      targetBodyY = Math.abs(Math.sin(cycle)) * 0.085;
      targetBodyPitch = 0.2 * v.speedRatio;
    } else if (v.animState === 'jump') {
      // Iconic wide-reaching parkour leap + high dynamic knee drive matching the reference artwork!
      const ascending = v.vy > 0;
      lHandY = ascending ? 0.52 : 0.4;
      lHandZ = ascending ? -0.38 : -0.3;
      rHandY = ascending ? 0.56 : 0.44;
      rHandZ = ascending ? -0.4 : -0.32;
      lArmOutZ = ascending ? 0.72 : 0.84;
      rArmOutZ = ascending ? -0.72 : -0.84;
      lWristX = -0.38;
      rWristX = -0.38;
      targetSplay = 1.0;

      // High athletic knee drive on front leg + trailing extended boot behind
      lFootY = ascending ? -0.54 : -0.82;
      lFootZ = ascending ? -0.48 : 0.24;
      rFootY = ascending ? -0.96 : -0.58;
      rFootZ = ascending ? 0.46 : -0.42;
      lAnkleX = ascending ? -0.35 : 0.32;
      rAnkleX = ascending ? 0.45 : -0.32;

      targetBodyPitch = ascending ? -0.08 : 0.18;
      targetScaleY = v.vy > 2 ? 1.05 : 0.98;
      targetScaleXZ = v.vy > 2 ? 0.96 : 1.02;
    } else if (v.animState === 'mantle') {
      // Wide reaching climbing hands gripping masonry holds & driving knees upward!
      const climbWave = Math.sin(t * 24);
      lHandY = 0.44 + climbWave * 0.16;
      lHandZ = -0.5;
      rHandY = 0.44 - climbWave * 0.16;
      rHandZ = -0.5;
      lArmOutZ = 0.48;
      rArmOutZ = -0.48;
      lWristX = 0.48;
      rWristX = 0.48;
      targetSplay = 1.0;

      lFootY = -0.58 - climbWave * 0.16;
      lFootZ = -0.46;
      rFootY = -0.84 + climbWave * 0.16;
      rFootZ = -0.2;
      lAnkleX = -0.28;
      rAnkleX = -0.28;
      targetBodyPitch = 0.32;
    } else if (v.animState === 'grapple') {
      lHandY = 0.58;
      lHandZ = -0.28;
      rHandY = 0.58;
      rHandZ = -0.28;
      lArmOutZ = 0.22;
      rArmOutZ = -0.22;
      targetSplay = 0.2;

      lFootY = -0.68;
      lFootZ = -0.3;
      rFootY = -0.94;
      rFootZ = 0.42;
      lAnkleX = 0.25;
      rAnkleX = 0.42;
      targetBodyPitch = -0.22;
      targetScaleY = 1.06;
      targetScaleXZ = 0.95;
    } else if (v.animState === 'dash') {
      lHandY = -0.28;
      lHandZ = 0.46;
      rHandY = -0.28;
      rHandZ = 0.46;
      lArmOutZ = 0.52;
      rArmOutZ = -0.52;
      targetSplay = 0.85;

      lFootY = -0.66;
      lFootZ = -0.48;
      rFootY = -0.88;
      rFootZ = 0.5;
      targetBodyPitch = 0.42;
      targetScaleY = 0.93;
      targetScaleXZ = 1.07;
    } else if (v.animState === 'crouch') {
      targetBodyY = -0.32;
      targetBodyPitch = 0.34;
      lHandY = -0.34;
      lHandZ = -0.44;
      rHandY = -0.34;
      rHandZ = -0.44;
      lFootY = -0.68;
      lFootZ = -0.24;
      rFootY = -0.68;
      rFootZ = 0.2;
      targetSplay = 0.6;
    } else if (v.animState === 'freefall') {
      const flail = Math.sin(t * 7.5);
      lHandY = 0.48 + flail * 0.22;
      lHandZ = -0.3;
      rHandY = 0.48 - flail * 0.22;
      rHandZ = -0.3;
      lArmOutZ = 0.92;
      rArmOutZ = -0.92;
      targetSplay = 1.0;

      lFootY = -0.68 + flail * 0.2;
      lFootZ = 0.34;
      rFootY = -0.68 - flail * 0.2;
      rFootZ = -0.28;
      targetBodyPitch = -0.85 + Math.sin(t * 2.4) * 0.25;
      targetBodyRoll = Math.sin(t * 3.1) * 0.42;
    } else {
      // Relaxed athletic hero stance: long arms hanging cleanly to mid-thigh!
      const breath = Math.sin(t * 2.4);
      targetBodyY = breath * 0.022;
      lHandY = -0.61 + breath * 0.02;
      rHandY = -0.61 + breath * 0.02;
      lHandZ = -0.1 - v.wallProximity * 0.16;
      rHandZ = -0.07 - v.wallProximity * 0.14;
      lArmOutZ = 0.14 + v.wallProximity * 0.14;
      rArmOutZ = -0.14 - v.wallProximity * 0.14;
      lFootZ = -0.08;
      rFootZ = 0.08;
      targetSplay = 0.12 + v.wallProximity * 0.45;
    }

    const lArmIK = solveTwoBoneIK(lHandY, lHandZ, ARM_U, ARM_L, -1);
    const rArmIK = solveTwoBoneIK(rHandY, rHandZ, ARM_U, ARM_L, -1);
    const lLegIK = solveTwoBoneIK(lFootY, lFootZ, LEG_U, LEG_L, 1);
    const rLegIK = solveTwoBoneIK(rFootY, rFootZ, LEG_U, LEG_L, 1);

    lShoulderRef.current.rotation.x = THREE.MathUtils.lerp(
      lShoulderRef.current.rotation.x,
      lArmIK.upperX,
      lerpK,
    );
    lShoulderRef.current.rotation.z = THREE.MathUtils.lerp(
      lShoulderRef.current.rotation.z,
      lArmOutZ,
      lerpK,
    );
    lElbowRef.current.rotation.x = THREE.MathUtils.lerp(
      lElbowRef.current.rotation.x,
      lArmIK.lowerX,
      lerpK,
    );
    if (lWristRef.current) {
      lWristRef.current.rotation.x = THREE.MathUtils.lerp(
        lWristRef.current.rotation.x,
        lWristX,
        lerpK,
      );
    }

    rShoulderRef.current.rotation.x = THREE.MathUtils.lerp(
      rShoulderRef.current.rotation.x,
      rArmIK.upperX,
      lerpK,
    );
    rShoulderRef.current.rotation.z = THREE.MathUtils.lerp(
      rShoulderRef.current.rotation.z,
      rArmOutZ,
      lerpK,
    );
    rElbowRef.current.rotation.x = THREE.MathUtils.lerp(
      rElbowRef.current.rotation.x,
      rArmIK.lowerX,
      lerpK,
    );
    if (rWristRef.current) {
      rWristRef.current.rotation.x = THREE.MathUtils.lerp(
        rWristRef.current.rotation.x,
        rWristX,
        lerpK,
      );
    }

    // Dynamically splay & uncurl the 4 sculpted climbing fingers (zero per-frame closure allocation)
    const sp = springRef.current;
    sp.fingerSplay = THREE.MathUtils.lerp(sp.fingerSplay, targetSplay, lerpK);
    applyFingerSplay(lFingersRef.current, sp.fingerSplay);
    applyFingerSplay(rFingersRef.current, sp.fingerSplay);

    lHipRef.current.rotation.x = THREE.MathUtils.lerp(
      lHipRef.current.rotation.x,
      lLegIK.upperX,
      lerpK,
    );
    lKneeRef.current.rotation.x = THREE.MathUtils.lerp(
      lKneeRef.current.rotation.x,
      lLegIK.lowerX,
      lerpK,
    );
    if (lAnkleRef.current) {
      lAnkleRef.current.rotation.x = THREE.MathUtils.lerp(
        lAnkleRef.current.rotation.x,
        lAnkleX,
        lerpK,
      );
    }

    rHipRef.current.rotation.x = THREE.MathUtils.lerp(
      rHipRef.current.rotation.x,
      rLegIK.upperX,
      lerpK,
    );
    rKneeRef.current.rotation.x = THREE.MathUtils.lerp(
      rKneeRef.current.rotation.x,
      rLegIK.lowerX,
      lerpK,
    );
    if (rAnkleRef.current) {
      rAnkleRef.current.rotation.x = THREE.MathUtils.lerp(
        rAnkleRef.current.rotation.x,
        rAnkleX,
        lerpK,
      );
    }

    body.position.y = THREE.MathUtils.lerp(body.position.y, targetBodyY, lerpK);
    body.rotation.x = THREE.MathUtils.lerp(
      body.rotation.x,
      targetBodyPitch,
      lerpK,
    );
    body.rotation.z = THREE.MathUtils.lerp(
      body.rotation.z,
      targetBodyRoll,
      lerpK,
    );
    body.scale.y = THREE.MathUtils.lerp(body.scale.y, targetScaleY, lerpK);
    body.scale.x = THREE.MathUtils.lerp(body.scale.x, targetScaleXZ, lerpK);
    body.scale.z = THREE.MathUtils.lerp(body.scale.z, targetScaleXZ, lerpK);

    if (headRef.current) {
      headRef.current.rotation.y =
        v.animState === 'idle' ? Math.sin(t * 1.4) * 0.16 : 0;
    }

    // --- Multi-Segment Spring-Bone Cloth Physics for Scarf & Flowing Asymmetric Tunic ---
    const speedFlow = Math.min(1.8, Math.abs(v.vTheta) * 0.18);
    const fallFlow =
      v.animState === 'freefall'
        ? 1.65
        : THREE.MathUtils.clamp(-v.vy * 0.1, -0.35, 1.2);
    const windBase = 0.4 + speedFlow * 0.78 + fallFlow * 0.85;

    for (let i = 0; i < 4; i++) {
      const flutter =
        Math.sin(t * (10.5 + speedFlow * 6) - i * 1.1) *
        (0.18 + speedFlow * 0.16 + (v.animState === 'freefall' ? 0.28 : 0));
      const targetX = (i === 0 ? windBase : windBase * 0.26) + flutter;
      const targetZ = Math.cos(t * 7.6 - i * 0.9) * (0.14 + speedFlow * 0.16);

      const stiffness = 60 - i * 8;
      const damping = 7.0;
      sp.velX[i] +=
        ((targetX - sp.anglesX[i]) * stiffness - sp.velX[i] * damping) * dt;
      sp.anglesX[i] += sp.velX[i] * dt;
      sp.velZ[i] +=
        ((targetZ - sp.anglesZ[i]) * stiffness - sp.velZ[i] * damping) * dt;
      sp.anglesZ[i] += sp.velZ[i] * dt;

      const seg =
        i === 0
          ? scarfSeg0.current
          : i === 1
            ? scarfSeg1.current
            : i === 2
              ? scarfSeg2.current
              : scarfSeg3.current;
      if (seg) {
        seg.rotation.x = sp.anglesX[i];
        seg.rotation.z = sp.anglesZ[i];
      }
    }

    const targetCoatBack =
      0.22 + speedFlow * 0.54 + fallFlow * 0.62 + Math.sin(t * 9.5) * 0.08;
    const targetCoatFlare =
      0.08 + speedFlow * 0.24 + Math.abs(fallFlow) * 0.26;
    const targetTabardFront =
      -0.06 - speedFlow * 0.22 + Math.cos(t * 9) * 0.06;

    sp.coatBackV +=
      ((targetCoatBack - sp.coatBackX) * 48 - sp.coatBackV * 6.8) * dt;
    sp.coatBackX += sp.coatBackV * dt;
    sp.coatFlareV +=
      ((targetCoatFlare - sp.coatFlareZ) * 44 - sp.coatFlareV * 6.8) * dt;
    sp.coatFlareZ += sp.coatFlareV * dt;
    sp.tabardFrontV +=
      ((targetTabardFront - sp.tabardFrontX) * 50 - sp.tabardFrontV * 7) * dt;
    sp.tabardFrontX += sp.tabardFrontV * dt;

    if (tunicFrontRef.current)
      tunicFrontRef.current.rotation.x = sp.tabardFrontX;
    if (coatTailLRef.current) {
      coatTailLRef.current.rotation.x = sp.coatBackX;
      coatTailLRef.current.rotation.z = -sp.coatFlareZ;
    }
    if (coatTailRRef.current) {
      coatTailRRef.current.rotation.x = sp.coatBackX;
      coatTailRRef.current.rotation.z = sp.coatFlareZ;
    }

    // --- Tiered Equipment Visuals ---
    const showAxesInHands = v.animState === 'mantle' && v.axesTier >= 2;
    if (packAxeLRef.current) packAxeLRef.current.visible = !showAxesInHands;
    if (packAxeRRef.current)
      packAxeRRef.current.visible = !showAxesInHands && v.axesTier >= 2;
    if (handAxeLRef.current) handAxeLRef.current.visible = showAxesInHands;
    if (handAxeRRef.current) handAxeRRef.current.visible = showAxesInHands;

    if (grappleTier2Ref.current)
      grappleTier2Ref.current.visible = v.grappleTier >= 2;
    if (grappleTier3Ref.current)
      grappleTier3Ref.current.visible = v.grappleTier >= 3;

    const wingScale = 0.74 + (v.bootsTier - 1) * 0.32;
    const wingFlap =
      v.animState === 'jump' ||
      v.animState === 'dash' ||
      v.animState === 'freefall'
        ? Math.sin(t * 28) * 0.42
        : Math.sin(t * 4) * 0.08;
    if (wingLRef.current) {
      wingLRef.current.scale.setScalar(wingScale);
      wingLRef.current.rotation.y = -0.35 + wingFlap;
    }
    if (wingRRef.current) {
      wingRRef.current.scale.setScalar(wingScale);
      wingRRef.current.rotation.y = 0.35 - wingFlap;
    }
    if (bootSeraphLRef.current)
      bootSeraphLRef.current.visible = v.bootsTier >= 3;
    if (bootSeraphRRef.current)
      bootSeraphRRef.current.visible = v.bootsTier >= 3;

    if (shieldHaloRef.current) {
      shieldHaloRef.current.visible = v.inAlcove;
      if (v.inAlcove) {
        shieldHaloRef.current.rotation.y = t * 1.8;
        const pulse = 0.96 + Math.sin(t * 5) * 0.06;
        shieldHaloRef.current.scale.set(pulse, 1, pulse);
      }
    }
  });

  return (
    // 2.00 local hero height * 1.22 = 2.44 world units tall (prominent diorama silhouette, soles strictly at Y = 0!)
    <group ref={ref} scale={1.22}>
      <group ref={bodyPivot}>
        {/* Distinct Slender Anatomical Neck (visibly narrower than head & broad shoulders) */}
        <mesh geometry={geos.neck} material={mats.skin} castShadow />

        {/* --- SCULPTED ANATOMICAL OVOID HEAD & COHESIVE LAYERED HAIR (facing -Z) --- */}
        <group ref={headRef} position={[0, 1.855, -0.006]}>
          {/* Merged Ovoid Skull + Nose Bridge + Ears (1 draw call) */}
          <mesh
            geometry={geos.head}
            material={mats.skin}
            castShadow
            receiveShadow
          />
          {/* Merged Eye Pairs & Brows (3 draw calls total) */}
          <mesh geometry={geos.mergedEyesWhite} material={mats.eyeWhite} />
          <mesh geometry={geos.mergedEyesIris} material={mats.eyeIris} />
          <mesh geometry={geos.mergedBrows} material={mats.hairBrow} />

          {/* Solid Continuous Inner Hair Volume Shell (Crown, Back, Nape & Sideburns — Zero Scalp Gaps!) */}
          <mesh
            geometry={geos.hairCap}
            material={mats.hairBase}
            castShadow
            receiveShadow
          />

          {/* 17 Wide Overlapping Swept-Back Ribbon Hair Locks merged into 1 single draw call! */}
          <mesh
            geometry={geos.mergedHairLocks}
            material={mats.hairLocksMat}
            castShadow
            receiveShadow
          />

          {/* Sleek Brass Adventurer Brow Circlet (sized cleanly outside the solid hair volume) */}
          <mesh
            position={[0, 0.064, -0.003]}
            rotation={[Math.PI / 2 - 0.14, 0, 0]}
            material={mats.brassMetal}
            castShadow>
            <torusGeometry args={[0.118, 0.01, 10, 24]} />
          </mesh>
        </group>

        {/* --- MULTI-SEGMENT SPRING-BONE FLUTTERING CRIMSON SCARF / ASYMMETRIC NECK CAPE --- */}
        <group position={[0, 1.615, 0.005]}>
          <mesh
            rotation={[Math.PI / 2 + 0.12, 0, 0]}
            scale={[1.15, 0.96, 0.9]}
            material={mats.crimsonCloth}
            castShadow>
            <torusGeometry args={[0.108, 0.044, 14, 24]} />
          </mesh>
          <mesh
            position={[0, -0.025, -0.012]}
            rotation={[Math.PI / 2 + 0.22, 0, 0]}
            scale={[1.22, 1.0, 0.88]}
            material={mats.crimsonDeepCloth}
            castShadow>
            <torusGeometry args={[0.118, 0.032, 12, 24]} />
          </mesh>
          <group ref={scarfSeg0} position={[0.04, -0.01, 0.11]}>
            <mesh
              geometry={geos.scarfRibbon}
              material={mats.crimsonCloth}
              castShadow
            />
            <group ref={scarfSeg1} position={[0, -0.23, 0.01]}>
              <mesh
                geometry={geos.scarfRibbon}
                material={mats.crimsonDeepCloth}
                castShadow
              />
              <group ref={scarfSeg2} position={[0, -0.23, 0.01]}>
                <mesh
                  geometry={geos.scarfRibbon}
                  material={mats.crimsonCloth}
                  castShadow
                />
                <group ref={scarfSeg3} position={[0, -0.23, 0.01]}>
                  <mesh
                    geometry={geos.scarfTip}
                    material={mats.brassMetal}
                    castShadow
                  />
                </group>
              </group>
            </group>
          </group>
        </group>

        {/* --- HEROIC V-TAPERED TORSO, FITTED TUNIC, LEATHER HARNESS & FLOWING ASYMMETRIC COAT-TAILS --- */}
        <mesh
          geometry={geos.torso}
          material={mats.navyCloth}
          castShadow
          receiveShadow
        />
        <mesh
          geometry={geos.vest}
          material={mats.navyDeepCloth}
          castShadow
          receiveShadow
        />

        {/* Merged Shoulder Straps + Diagonal Bandolier + Cinched Belt + Scabbard (1 draw call!) */}
        <mesh geometry={geos.mergedHarness} material={mats.darkLeather} castShadow />
        {/* Merged Brass Clasp + Belt Buckle + Pack Buckles (1 draw call!) */}
        <mesh geometry={geos.mergedTorsoBrass} material={mats.brassMetal} castShadow />

        {/* Hip-Mounted Sculpted Brass Grappling Hook & Coiled Rope */}
        <group position={[0.185, 1.09, -0.01]}>
          <mesh
            rotation={[0.15, Math.PI / 2, 0]}
            material={mats.ropeWoven}
            castShadow>
            <torusGeometry args={[0.078, 0.02, 10, 18]} />
          </mesh>
          <mesh
            position={[0.04, -0.025, 0]}
            geometry={geos.mergedGrappleHook}
            material={mats.brassMetal}
            castShadow
          />
          <mesh
            ref={grappleTier2Ref}
            position={[0.04, -0.095, 0]}
            visible={false}>
            <octahedronGeometry args={[0.058, 0]} />
            <meshStandardMaterial
              color="#4cf5b0"
              emissive="#2ef2a0"
              emissiveIntensity={1.8}
              toneMapped={false}
            />
          </mesh>
          <mesh ref={grappleTier3Ref} position={[0.045, 0, 0]} visible={false}>
            <torusGeometry args={[0.098, 0.015, 8, 16]} />
            <meshStandardMaterial
              color="#ffe270"
              emissive="#ffaa22"
              emissiveIntensity={2.2}
              toneMapped={false}
            />
          </mesh>
        </group>

        {/* Flowing Asymmetric Cloth Tunic Skirt & Split Coat-Tails (Blends Hip Seam Naturally!) */}
        <group ref={tunicFrontRef} position={[0, 1.09, -0.11]}>
          <mesh
            geometry={geos.tabard}
            material={mats.navyCloth}
            castShadow
            receiveShadow
          />
          <mesh
            position={[0, -0.35, -0.008]}
            rotation={[0, 0, Math.PI / 2 - 0.3]}
            material={mats.brassMetal}>
            <capsuleGeometry args={[0.011, 0.25, 6, 10]} />
          </mesh>
        </group>

        <group
          ref={coatTailLRef}
          position={[-0.09, 1.09, 0.1]}
          rotation={[0, -0.22, 0]}>
          <mesh
            geometry={geos.coatTailL}
            material={mats.navyCloth}
            castShadow
            receiveShadow
          />
          <mesh
            position={[0, -0.48, 0.008]}
            rotation={[0, 0, Math.PI / 2 - 0.38]}
            material={mats.crimsonCloth}>
            <capsuleGeometry args={[0.015, 0.24, 6, 10]} />
          </mesh>
        </group>

        <group
          ref={coatTailRRef}
          position={[0.09, 1.09, 0.1]}
          rotation={[0, 0.22, 0]}>
          <mesh
            geometry={geos.coatTailR}
            material={mats.navyCloth}
            castShadow
            receiveShadow
          />
          <mesh
            position={[0, -0.42, 0.008]}
            rotation={[0, 0, Math.PI / 2 + 0.3]}
            material={mats.crimsonCloth}>
            <capsuleGeometry args={[0.015, 0.22, 6, 10]} />
          </mesh>
        </group>

        {/* --- CONTOURED EXPEDITION BACKPACK (Merged Flap, Side Pouches & Bedroll Straps!) --- */}
        <group position={[0, 1.34, 0.19]}>
          <mesh
            geometry={geos.backpack}
            material={mats.wornLeather}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={geos.mergedPackTrim}
            material={mats.darkLeather}
            castShadow
          />
          {/* Rolled Crimson Canvas Bedroll on Top */}
          <mesh
            position={[0, 0.23, -0.01]}
            rotation={[0, 0, Math.PI / 2]}
            material={mats.crimsonDeepCloth}
            castShadow
            receiveShadow>
            <cylinderGeometry args={[0.075, 0.075, 0.39, 18]} />
          </mesh>

          {/* Coiled Climbing Rope Mounted on Pack Side */}
          <mesh
            position={[0.2, 0.04, 0.025]}
            rotation={[0.1, Math.PI / 2, 0]}
            material={mats.ropeWoven}
            castShadow>
            <torusGeometry args={[0.09, 0.024, 12, 22]} />
          </mesh>

          {/* Strapped Forged Climbing Axe #1 */}
          <group
            ref={packAxeLRef}
            position={[-0.07, 0.05, 0.125]}
            rotation={[0, 0, -0.44]}>
            <mesh
              geometry={geos.axeShaft}
              material={mats.darkLeather}
              castShadow
            />
            <mesh
              position={[0.02, 0.23, 0]}
              geometry={geos.axeHead}
              material={mats.forgedBlade}
              castShadow
            />
          </group>

          {/* Strapped Twin Forged Climbing Axe #2 (Axes Tier >= 2) */}
          <group
            ref={packAxeRRef}
            position={[0.07, 0.05, 0.135]}
            rotation={[0, 0, 0.44]}
            visible={false}>
            <mesh
              geometry={geos.axeShaft}
              material={mats.darkLeather}
              castShadow
            />
            <mesh
              position={[-0.02, 0.23, 0]}
              scale={[-1, 1, 1]}
              geometry={geos.axeHead}
              material={mats.forgedBlade}
              castShadow
            />
          </group>
        </group>

        {/* --- SEAMLESS TAPERED LEFT ARM (Reaches Mid-Thigh; Overlapping Sleeve & Elbow Wrap, Zero Exposed Ball-Joints!) --- */}
        <group ref={lShoulderRef} position={[-0.228, 1.53, 0]}>
          {/* Overlapping Fitted Cloth Cap Sleeve + Curved Shoulder Pauldron */}
          <mesh
            geometry={geos.sleeve}
            material={mats.navyCloth}
            castShadow
            receiveShadow
          />
          <group position={[-0.015, 0.04, 0]} rotation={[0, 0, 0.44]}>
            <mesh material={mats.bluedSteel} castShadow receiveShadow>
              <sphereGeometry
                args={[0.096, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.54]}
              />
            </mesh>
            <mesh
              position={[0, -0.008, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.brassMetal}>
              <torusGeometry args={[0.094, 0.012, 10, 22]} />
            </mesh>
          </group>
          {/* Seamless Tapered Lathe Upper Arm (Deltoid -> Bicep -> Elbow) */}
          <mesh
            geometry={geos.upperArm}
            material={mats.skin}
            castShadow
            receiveShadow
          />

          {/* Elbow Joint Pivot (Blended by Overlapping Cloth Elbow Wrap) */}
          <group ref={lElbowRef} position={[0, -0.34, 0]}>
            <mesh
              geometry={geos.elbowWrap}
              material={mats.wrapCloth}
              castShadow
            />
            {/* Seamless Tapered Lathe Forearm (Elbow -> Narrow Wrist) */}
            <mesh
              geometry={geos.forearm}
              material={mats.skin}
              castShadow
              receiveShadow
            />
            {/* Contoured Leather Climbing Bracer + Brass Cuffs */}
            <mesh
              geometry={geos.bracer}
              material={mats.wornLeather}
              castShadow
            />
            <mesh
              position={[0, -0.14, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.brassMetal}>
              <torusGeometry args={[0.056, 0.008, 8, 18]} />
            </mesh>
            <mesh
              position={[0, -0.26, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.brassMetal}>
              <torusGeometry args={[0.044, 0.008, 8, 18]} />
            </mesh>

            {/* Sculpted Climbing Hand (Palm + Opposable Thumb + 4 Dynamic Splaying Fingers) */}
            <group ref={lWristRef} position={[0, -0.3, 0]}>
              <mesh
                geometry={geos.palm}
                material={mats.darkLeather}
                castShadow
              />
              {/* Opposable Thumb (inner side +X on left hand) */}
              <mesh
                position={[0.036, -0.036, -0.012]}
                rotation={[0.35, 0, -0.78]}
                material={mats.skin}
                castShadow>
                <capsuleGeometry args={[0.01, 0.032, 6, 10]} />
              </mesh>
              {/* Articulated 4-Finger Climbing Silhouette (1 merged draw call!) */}
              <group ref={lFingersRef} position={[0, -0.068, -0.004]}>
                <mesh
                  geometry={geos.mergedFingers}
                  material={mats.skin}
                  castShadow
                />
              </group>
              {/* Active Climbing Axe during Mantle */}
              <group
                ref={handAxeLRef}
                position={[0, -0.06, -0.035]}
                rotation={[Math.PI / 2, 0, 0]}
                visible={false}>
                <mesh
                  scale={[0.75, 0.72, 0.75]}
                  geometry={geos.axeShaft}
                  material={mats.darkLeather}
                />
                <mesh
                  position={[0, 0.17, 0]}
                  geometry={geos.axeHead}
                  material={mats.forgedBlade}
                />
              </group>
            </group>
          </group>
        </group>

        {/* --- SEAMLESS TAPERED RIGHT ARM --- */}
        <group ref={rShoulderRef} position={[0.228, 1.53, 0]}>
          <mesh
            geometry={geos.sleeve}
            material={mats.navyCloth}
            castShadow
            receiveShadow
          />
          <group position={[0.015, 0.04, 0]} rotation={[0, 0, -0.44]}>
            <mesh material={mats.bluedSteel} castShadow receiveShadow>
              <sphereGeometry
                args={[0.096, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.54]}
              />
            </mesh>
            <mesh
              position={[0, -0.008, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.brassMetal}>
              <torusGeometry args={[0.094, 0.012, 10, 22]} />
            </mesh>
          </group>
          <mesh
            geometry={geos.upperArm}
            material={mats.skin}
            castShadow
            receiveShadow
          />

          <group ref={rElbowRef} position={[0, -0.34, 0]}>
            <mesh
              geometry={geos.elbowWrap}
              material={mats.wrapCloth}
              castShadow
            />
            <mesh
              geometry={geos.forearm}
              material={mats.skin}
              castShadow
              receiveShadow
            />
            <mesh
              geometry={geos.bracer}
              material={mats.wornLeather}
              castShadow
            />
            <mesh
              position={[0, -0.14, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.brassMetal}>
              <torusGeometry args={[0.056, 0.008, 8, 18]} />
            </mesh>
            <mesh
              position={[0, -0.26, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.brassMetal}>
              <torusGeometry args={[0.044, 0.008, 8, 18]} />
            </mesh>

            <group ref={rWristRef} position={[0, -0.3, 0]}>
              <mesh
                geometry={geos.palm}
                material={mats.darkLeather}
                castShadow
              />
              {/* Opposable Thumb (inner side -X on right hand) */}
              <mesh
                position={[-0.036, -0.036, -0.012]}
                rotation={[0.35, 0, 0.78]}
                material={mats.skin}
                castShadow>
                <capsuleGeometry args={[0.01, 0.032, 6, 10]} />
              </mesh>
              <group ref={rFingersRef} position={[0, -0.068, -0.004]}>
                <mesh
                  geometry={geos.mergedFingers}
                  material={mats.skin}
                  castShadow
                />
              </group>
              <group
                ref={handAxeRRef}
                position={[0, -0.06, -0.035]}
                rotation={[Math.PI / 2, 0, 0]}
                visible={false}>
                <mesh
                  scale={[0.75, 0.72, 0.75]}
                  geometry={geos.axeShaft}
                  material={mats.darkLeather}
                />
                <mesh
                  position={[0, 0.17, 0]}
                  geometry={geos.axeHead}
                  material={mats.forgedBlade}
                />
              </group>
            </group>
          </group>
        </group>

        {/* --- LONG ATHLETIC SEAMLESS LEFT LEG (Hip 1.04 -> Knee -0.49 -> Ankle -0.44 -> Sole -0.11 = Y 0.000!) --- */}
        <group ref={lHipRef} position={[-0.105, 1.04, 0]}>
          {/* Seamless Tapered Athletic Thigh (No exposed hip ball!) */}
          <mesh
            geometry={geos.thigh}
            material={mats.navyDeepCloth}
            castShadow
            receiveShadow
          />

          {/* Knee Pivot (Blended by Overlapping Cloth Knee Wrap & Curved Steel Knee Guard) */}
          <group ref={lKneeRef} position={[0, -0.49, 0]}>
            <mesh
              geometry={geos.kneeWrap}
              material={mats.wrapCloth}
              castShadow
            />
            <mesh
              position={[0, 0.005, -0.038]}
              rotation={[-Math.PI / 2, 0, 0]}
              material={mats.bluedSteel}
              castShadow>
              <sphereGeometry
                args={[0.064, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45]}
              />
            </mesh>
            {/* Seamless Tapered Calf & Fitted Knee-High Leather Boot Shaft */}
            <mesh
              geometry={geos.shin}
              material={mats.navyDeepCloth}
              castShadow
              receiveShadow
            />
            <mesh
              geometry={geos.bootShaft}
              material={mats.wornLeather}
              castShadow
              receiveShadow
            />
            {/* Brass Boot Cuff Strap & Mid-Calf Buckle */}
            <mesh
              position={[0, -0.145, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.brassMetal}>
              <torusGeometry args={[0.078, 0.009, 8, 20]} />
            </mesh>
            <mesh
              position={[0, -0.29, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.darkLeather}>
              <torusGeometry args={[0.064, 0.009, 8, 18]} />
            </mesh>

            {/* Ankle Pivot & Fitted Sculpted Leather Boot (Bottom Sole Strictly at local y = -0.11 -> World Y = 0.000!) */}
            <group ref={lAnkleRef} position={[0, -0.44, 0]}>
              <mesh
                geometry={geos.boot}
                material={mats.wornLeather}
                castShadow
                receiveShadow
              />
              <mesh
                position={[0, 0.022, 0]}
                rotation={[Math.PI / 2, 0, 0]}
                material={mats.brassMetal}>
                <torusGeometry args={[0.052, 0.009, 8, 18]} />
              </mesh>
              <group ref={wingLRef} position={[-0.058, -0.015, 0.035]}>
                <mesh
                  rotation={[0, -Math.PI * 0.42, 0.12]}
                  geometry={geos.wing}
                  material={mats.brassMetal}
                  castShadow
                />
                <mesh
                  ref={bootSeraphLRef}
                  position={[-0.022, 0.045, 0.035]}
                  rotation={[0, -Math.PI * 0.42, 0.28]}
                  scale={[1.12, 1.12, 1]}
                  geometry={geos.wing}
                  visible={false}>
                  <meshStandardMaterial
                    color="#fff0a6"
                    emissive="#ffbb33"
                    emissiveIntensity={2.0}
                    toneMapped={false}
                  />
                </mesh>
              </group>
            </group>
          </group>
        </group>

        {/* --- LONG ATHLETIC SEAMLESS RIGHT LEG (Bottom Sole Strictly at Y = 0.000!) --- */}
        <group ref={rHipRef} position={[0.105, 1.04, 0]}>
          <mesh
            geometry={geos.thigh}
            material={mats.navyDeepCloth}
            castShadow
            receiveShadow
          />

          <group ref={rKneeRef} position={[0, -0.49, 0]}>
            <mesh
              geometry={geos.kneeWrap}
              material={mats.wrapCloth}
              castShadow
            />
            <mesh
              position={[0, 0.005, -0.038]}
              rotation={[-Math.PI / 2, 0, 0]}
              material={mats.bluedSteel}
              castShadow>
              <sphereGeometry
                args={[0.064, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45]}
              />
            </mesh>
            <mesh
              geometry={geos.shin}
              material={mats.navyDeepCloth}
              castShadow
              receiveShadow
            />
            <mesh
              geometry={geos.bootShaft}
              material={mats.wornLeather}
              castShadow
              receiveShadow
            />
            <mesh
              position={[0, -0.145, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.brassMetal}>
              <torusGeometry args={[0.078, 0.009, 8, 20]} />
            </mesh>
            <mesh
              position={[0, -0.29, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.darkLeather}>
              <torusGeometry args={[0.064, 0.009, 8, 18]} />
            </mesh>

            <group ref={rAnkleRef} position={[0, -0.44, 0]}>
              <mesh
                geometry={geos.boot}
                material={mats.wornLeather}
                castShadow
                receiveShadow
              />
              <mesh
                position={[0, 0.022, 0]}
                rotation={[Math.PI / 2, 0, 0]}
                material={mats.brassMetal}>
                <torusGeometry args={[0.052, 0.009, 8, 18]} />
              </mesh>
              <group ref={wingRRef} position={[0.058, -0.015, 0.035]}>
                <mesh
                  rotation={[0, Math.PI * 0.42, -0.12]}
                  scale={[-1, 1, 1]}
                  geometry={geos.wing}
                  material={mats.brassMetal}
                  castShadow
                />
                <mesh
                  ref={bootSeraphRRef}
                  position={[0.022, 0.045, 0.035]}
                  rotation={[0, Math.PI * 0.42, -0.28]}
                  scale={[-1.12, 1.12, 1]}
                  geometry={geos.wing}
                  visible={false}>
                  <meshStandardMaterial
                    color="#fff0a6"
                    emissive="#ffbb33"
                    emissiveIntensity={2.0}
                    toneMapped={false}
                  />
                </mesh>
              </group>
            </group>
          </group>
        </group>
      </group>

      {/* Emerald Sanctuary Stealth Ring (only visible inside safe alcove) */}
      <mesh
        ref={shieldHaloRef}
        position={[0, 1.05, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        visible={false}>
        <torusGeometry args={[0.74, 0.045, 8, 24]} />
        <meshStandardMaterial
          color="#5effc0"
          emissive="#2ef2a0"
          emissiveIntensity={2.2}
          toneMapped={false}
          transparent
          opacity={0.78}
        />
      </mesh>
    </group>
  );
});
