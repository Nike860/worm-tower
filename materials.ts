import * as THREE from 'three';
import {createSeededRandom} from './utils';

export interface ProceduralPBRSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
}

export interface TowerMaterials {
  towerWall: THREE.MeshStandardMaterial;
  mortarCore: THREE.MeshStandardMaterial;
  brickCourse: THREE.MeshStandardMaterial;
  balconyStone: THREE.MeshStandardMaterial;
  crumbleStone: THREE.MeshStandardMaterial;
  brickTrim: THREE.MeshStandardMaterial;
  corbelStone: THREE.MeshStandardMaterial;
  darkStone: THREE.MeshStandardMaterial;
  alcoveInteriorStone: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  emeraldGlow: THREE.MeshStandardMaterial;
  emeraldRuneSoft: THREE.MeshStandardMaterial;
  steamGlow: THREE.MeshStandardMaterial;
  goldCoin: THREE.MeshStandardMaterial;
  wormArmor: THREE.MeshStandardMaterial;
  wormMagma: THREE.MeshStandardMaterial;
  emeraldHalo: THREE.SpriteMaterial;
  magmaHalo: THREE.SpriteMaterial;
  goldHalo: THREE.SpriteMaterial;
  steamHalo: THREE.SpriteMaterial;
  batchedHaloPoints: THREE.PointsMaterial;
  dispose: () => void;
}

/**
 * Merges an array of transformed BufferGeometries into a single static BufferGeometry
 * to collapse draw calls strictly below mobile GPU budgets. Safely normalizes indexed/non-indexed inputs
 * and preserves vertex colors when present.
 */
export function mergeTransformedGeometries(
  items: Array<{geo: THREE.BufferGeometry; matrix?: THREE.Matrix4}>,
  includeColor = false,
): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  let totalVerts = 0;

  const normalMat = new THREE.Matrix3();
  const tmpV = new THREE.Vector3();

  for (let i = 0; i < items.length; i++) {
    const src = items[i].geo;
    const g = src.index ? src.toNonIndexed() : src.clone();
    const m = items[i].matrix;
    if (m) {
      g.applyMatrix4(m);
      // Re-normalize transformed normals cleanly
      const nAttr = g.getAttribute('normal');
      if (nAttr) {
        normalMat.getNormalMatrix(m);
        for (let k = 0; k < nAttr.count; k++) {
          tmpV.fromBufferAttribute(nAttr, k).applyMatrix3(normalMat).normalize();
          nAttr.setXYZ(k, tmpV.x, tmpV.y, tmpV.z);
        }
      }
    }
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    const pos = g.getAttribute('position');
    if (!pos || pos.count === 0) {
      g.dispose();
      continue;
    }
    totalVerts += pos.count;
    prepared.push(g);
  }

  const outPos = new Float32Array(totalVerts * 3);
  const outNorm = new Float32Array(totalVerts * 3);
  const outUv = new Float32Array(totalVerts * 2);
  const outCol = includeColor ? new Float32Array(totalVerts * 3) : null;

  let offset = 0;
  for (let i = 0; i < prepared.length; i++) {
    const g = prepared[i];
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const col = includeColor ? g.getAttribute('color') : null;
    const count = pos.count;

    for (let k = 0; k < count; k++) {
      const i3 = (offset + k) * 3;
      const i2 = (offset + k) * 2;
      outPos[i3] = pos.getX(k);
      outPos[i3 + 1] = pos.getY(k);
      outPos[i3 + 2] = pos.getZ(k);
      if (norm) {
        outNorm[i3] = norm.getX(k);
        outNorm[i3 + 1] = norm.getY(k);
        outNorm[i3 + 2] = norm.getZ(k);
      } else {
        outNorm[i3 + 1] = 1;
      }
      if (uv) {
        outUv[i2] = uv.getX(k);
        outUv[i2 + 1] = uv.getY(k);
      }
      if (outCol) {
        if (col) {
          outCol[i3] = col.getX(k);
          outCol[i3 + 1] = col.getY(k);
          outCol[i3 + 2] = col.getZ(k);
        } else {
          outCol[i3] = 1;
          outCol[i3 + 1] = 1;
          outCol[i3 + 2] = 1;
        }
      }
    }
    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  if (outCol) {
    merged.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

/** Generates a smooth radial soft-glow sprite texture for native additive halos (zero post-processing). */
function createSoftGlowTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.18, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(0.45, 'rgba(255, 255, 255, 0.24)');
  g.addColorStop(0.75, 'rgba(255, 255, 255, 0.05)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function configureTexture(
  tex: THREE.CanvasTexture,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Converts a grayscale height buffer (0..1) into a crisp Sobel tangent-space NormalMap. */
function buildNormalFromHeight(
  heightData: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const out = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightData[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      out[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(
    new THREE.CanvasTexture(canvas),
    repeatX,
    repeatY,
    false,
  );
}

/**
 * Tileable 2D Worley / Voronoi cellular noise evaluator returning F1 (pit distance)
 * and F2 - F1 (sharp crystalline facet ridge / crack edges) for authentic stone grain.
 */
function buildCellularGrid(gridSize: number, rng: () => number): Float32Array {
  const pts = new Float32Array(gridSize * gridSize * 2);
  for (let i = 0; i < gridSize * gridSize; i++) {
    pts[i * 2] = 0.12 + rng() * 0.76;
    pts[i * 2 + 1] = 0.12 + rng() * 0.76;
  }
  return pts;
}

function sampleCellular(
  u: number,
  v: number,
  gridSize: number,
  pts: Float32Array,
): {f1: number; edge: number} {
  const gx = u * gridSize;
  const gy = v * gridSize;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;

  let d1 = 9.0;
  let d2 = 9.0;

  for (let oy = -1; oy <= 1; oy++) {
    const cy = ((iy + oy) % gridSize + gridSize) % gridSize;
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ((ix + ox) % gridSize + gridSize) % gridSize;
      const idx = (cy * gridSize + cx) * 2;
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
  const f1 = Math.sqrt(d1);
  const f2 = Math.sqrt(d2);
  return {f1, edge: f2 - f1};
}

/**
 * Generates high-resolution tactile Voronoi/cellular stone PBR maps
 * (Albedo + pitted mineral erosion + dark crevices, high-depth Normal, Roughness 0.85-0.96, AO).
 */
function createCellularStonePBR(
  seed: number,
  options: {
    size?: number;
    baseHex: string;
    creviceHex: string;
    mossAmount: number;
    pitDensity: number;
    normalStrength: number;
    repeatX: number;
    repeatY: number;
    withMortarGrid?: {rows: number; cols: number};
  },
): ProceduralPBRSet {
  const size = options.size ?? 512;
  const rng = createSeededRandom(seed);

  const gCoarse = 8;
  const gMid = 18;
  const gFine = 36;
  const ptsCoarse = buildCellularGrid(gCoarse, rng);
  const ptsMid = buildCellularGrid(gMid, rng);
  const ptsFine = buildCellularGrid(gFine, rng);

  const aCan = document.createElement('canvas');
  aCan.width = aCan.height = size;
  const aCtx = aCan.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const rCan = document.createElement('canvas');
  rCan.width = rCan.height = size;
  const rCtx = rCan.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const aoCan = document.createElement('canvas');
  aoCan.width = aoCan.height = size;
  const aoCtx = aoCan.getContext('2d')!;
  const aoImg = aoCtx.createImageData(size, size);

  const heightFloats = new Float32Array(size * size);

  const baseCol = new THREE.Color(options.baseHex);
  const crevCol = new THREE.Color(options.creviceHex);
  const mossCol = new THREE.Color('#5a6d40');

  const br = baseCol.r * 255;
  const bg = baseCol.g * 255;
  const bb = baseCol.b * 255;
  const cr = crevCol.r * 255;
  const cg = crevCol.g * 255;
  const cb = crevCol.b * 255;
  const mr = mossCol.r * 255;
  const mg = mossCol.g * 255;
  const mb = mossCol.b * 255;

  const mortarGrid = options.withMortarGrid;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Multi-octave cellular Worley stone facets & mineral pits
      const c1 = sampleCellular(u, v, gCoarse, ptsCoarse);
      const c2 = sampleCellular(u, v, gMid, ptsMid);
      const c3 = sampleCellular(u, v, gFine, ptsFine);

      // Sharp crystalline fracture ridges (F2-F1 close to 0)
      const microCrack =
        c1.edge < 0.065 ? (0.065 - c1.edge) / 0.065 : 0;
      const midRidge = Math.min(1, c2.edge * 2.1);

      // Pitted sandstone erosion cavities (where F1 is very small on fine octave)
      const pitMask =
        c3.f1 < 0.24 * options.pitDensity
          ? 1 - c3.f1 / (0.24 * options.pitDensity)
          : 0;

      // Combine into crisp stone heightfield (0..1)
      let h =
        0.58 +
        (midRidge - 0.5) * 0.24 +
        (0.5 - c1.f1) * 0.16 +
        (rng() - 0.5) * 0.08 -
        microCrack * 0.34 -
        pitMask * 0.36;

      let mortarFactor = 0;
      if (mortarGrid) {
        const rowF = v * mortarGrid.rows;
        const rowIdx = Math.floor(rowF);
        const rowFrac = rowF - rowIdx;
        const colShift = (rowIdx % 2) * 0.5;
        const colF = (u * mortarGrid.cols + colShift) % mortarGrid.cols;
        const colFrac = colF - Math.floor(colF);

        const edgeDist = Math.min(
          rowFrac,
          1 - rowFrac,
          colFrac,
          1 - colFrac,
        );
        if (edgeDist < 0.055) {
          mortarFactor = Math.min(1, (0.055 - edgeDist) / 0.042);
          h -= mortarFactor * 0.52;
        }
      }

      h = THREE.MathUtils.clamp(h, 0.02, 0.99);
      heightFloats[y * size + x] = h;

      // Shade albedo from height, crevices, erosion pits, and subtle upper-edge moss
      const shade = 0.78 + h * 0.36;
      const creviceMix = THREE.MathUtils.clamp(
        microCrack * 0.65 + pitMask * 0.55 + mortarFactor * 0.9,
        0,
        1,
      );

      let r = THREE.MathUtils.lerp(br * shade, cr, creviceMix);
      let g = THREE.MathUtils.lerp(bg * shade, cg, creviceMix);
      let b = THREE.MathUtils.lerp(bb * shade, cb, creviceMix);

      if (options.mossAmount > 0 && c1.f1 < 0.42 && c2.edge < 0.38) {
        const mossMix =
          (1 - c1.f1 / 0.42) * options.mossAmount * (1 - mortarFactor * 0.3);
        r = THREE.MathUtils.lerp(r, mr, mossMix);
        g = THREE.MathUtils.lerp(g, mg, mossMix);
        b = THREE.MathUtils.lerp(b, mb, mossMix);
      }

      const idx = (y * size + x) * 4;
      aImg.data[idx] = THREE.MathUtils.clamp(Math.round(r), 0, 255);
      aImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(g), 0, 255);
      aImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(b), 0, 255);
      aImg.data[idx + 3] = 255;

      // Matte tactile roughness (0.85..0.97 -> 217..248)
      const rv = THREE.MathUtils.clamp(
        Math.round(218 + (1 - h) * 30 + pitMask * 14),
        214,
        252,
      );
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      // Deep dark crevice AO
      const aov = THREE.MathUtils.clamp(
        Math.round(240 - creviceMix * 165 - pitMask * 55),
        40,
        248,
      );
      aoImg.data[idx] = aov;
      aoImg.data[idx + 1] = aov;
      aoImg.data[idx + 2] = aov;
      aoImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);

  return {
    map: configureTexture(
      new THREE.CanvasTexture(aCan),
      options.repeatX,
      options.repeatY,
      true,
    ),
    normalMap: buildNormalFromHeight(
      heightFloats,
      size,
      options.normalStrength,
      options.repeatX,
      options.repeatY,
    ),
    roughnessMap: configureTexture(
      new THREE.CanvasTexture(rCan),
      options.repeatX,
      options.repeatY,
      false,
    ),
    aoMap: configureTexture(
      new THREE.CanvasTexture(aoCan),
      options.repeatX,
      options.repeatY,
      false,
    ),
  };
}

/** Generates brushed & hammered oxidized bronze/iron/chitin PBR maps. */
function createMetalPBR(
  seed: number,
  baseHex: string,
  patinaHex: string,
  size = 512,
): ProceduralPBRSet {
  const rng = createSeededRandom(seed);
  const aCan = document.createElement('canvas');
  aCan.width = aCan.height = size;
  const aCtx = aCan.getContext('2d')!;

  const rCan = document.createElement('canvas');
  rCan.width = rCan.height = size;
  const rCtx = rCan.getContext('2d')!;

  const aoCan = document.createElement('canvas');
  aoCan.width = aoCan.height = size;
  const aoCtx = aoCan.getContext('2d')!;

  aCtx.fillStyle = baseHex;
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#5c5c5c';
  rCtx.fillRect(0, 0, size, size);
  aoCtx.fillStyle = '#e0e0e0';
  aoCtx.fillRect(0, 0, size, size);

  const gPts = buildCellularGrid(14, rng);
  const heightFloats = new Float32Array(size * size);

  for (let i = 0; i < 650; i++) {
    const y = rng() * size;
    aCtx.strokeStyle =
      rng() > 0.5 ? 'rgba(255,236,195,0.09)' : 'rgba(18,14,10,0.16)';
    aCtx.lineWidth = 1 + rng() * 2;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(size, y + (rng() - 0.5) * 6);
    aCtx.stroke();
  }
  for (let i = 0; i < 45; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 10 + rng() * 28;
    const g = aCtx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, patinaHex);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    rCtx.fillStyle = 'rgba(195,195,195,0.45)';
    rCtx.beginPath();
    rCtx.arc(x, y, rad * 0.7, 0, Math.PI * 2);
    rCtx.fill();
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const c = sampleCellular(x / size, v, 14, gPts);
      heightFloats[y * size + x] =
        0.5 + (c.edge - 0.35) * 0.45 + (rng() - 0.5) * 0.06;
    }
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(aCan), 2, 2, true),
    normalMap: buildNormalFromHeight(heightFloats, size, 1.85, 2, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rCan), 2, 2, false),
    aoMap: configureTexture(new THREE.CanvasTexture(aoCan), 2, 2, false),
  };
}

/** Builds the sculpted, tactile miniature-diorama PBR material suite. */
export function createTowerMaterials(): TowerMaterials {
  // Neutral bright cellular stone grain for InstancedMesh per-brick vertex/instance tinting!
  const brickGrainSet = createCellularStonePBR(111, {
    size: 512,
    baseHex: '#e8e2d6',
    creviceHex: '#5a4a3a',
    mossAmount: 0.22,
    pitDensity: 1.05,
    normalStrength: 3.6,
    repeatX: 1,
    repeatY: 1,
  });

  // Balcony & flagstone multi-octave cellular stone with deep dark mortar crevices
  const balconySet = createCellularStonePBR(202, {
    size: 512,
    baseHex: '#bda480',
    creviceHex: '#2f251b',
    mossAmount: 0.28,
    pitDensity: 1.0,
    normalStrength: 3.4,
    repeatX: 2,
    repeatY: 2,
    withMortarGrid: {rows: 4, cols: 4},
  });

  // Cracked, fractured amber sandstone for crumbling bridges
  const crumbleSet = createCellularStonePBR(303, {
    size: 512,
    baseHex: '#bd8a5a',
    creviceHex: '#28180e',
    mossAmount: 0.08,
    pitDensity: 1.35,
    normalStrength: 4.2,
    repeatX: 2,
    repeatY: 2,
    withMortarGrid: {rows: 3, cols: 3},
  });

  // Dark forged iron/chitin cellular carapace for the Giant Worm
  const wormSet = createCellularStonePBR(606, {
    size: 512,
    baseHex: '#434850',
    creviceHex: '#15171b',
    mossAmount: 0,
    pitDensity: 0.9,
    normalStrength: 3.8,
    repeatX: 2,
    repeatY: 2,
  });

  const brassSet = createMetalPBR(
    404,
    '#c9963e',
    'rgba(48, 114, 92, 0.34)',
    512,
  );
  const ironSet = createMetalPBR(505, '#3b3f46', 'rgba(84, 48, 28, 0.36)', 512);

  // Recessed dark rough mortar core sealing the gaps behind 3D instanced masonry bricks
  const mortarCore = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#272019'),
    roughness: 0.96,
    metalness: 0.02,
  });

  // Individual 3D beveled stone bricks (white base lets per-brick instanceColor shine)
  const brickCourse = new THREE.MeshStandardMaterial({
    map: brickGrainSet.map,
    normalMap: brickGrainSet.normalMap,
    normalScale: new THREE.Vector2(1.85, 1.85),
    roughnessMap: brickGrainSet.roughnessMap,
    roughness: 0.92,
    metalness: 0.02,
    aoMap: brickGrainSet.aoMap,
    aoMapIntensity: 0.85,
  });

  const towerWall = brickCourse;

  const balconyStone = new THREE.MeshStandardMaterial({
    map: balconySet.map,
    normalMap: balconySet.normalMap,
    normalScale: new THREE.Vector2(1.7, 1.7),
    roughnessMap: balconySet.roughnessMap,
    roughness: 0.9,
    metalness: 0.02,
    aoMap: balconySet.aoMap,
    aoMapIntensity: 0.8,
  });

  const crumbleStone = new THREE.MeshStandardMaterial({
    map: crumbleSet.map,
    normalMap: crumbleSet.normalMap,
    normalScale: new THREE.Vector2(1.95, 1.95),
    roughnessMap: crumbleSet.roughnessMap,
    roughness: 0.93,
    metalness: 0.02,
    emissive: new THREE.Color('#5a2a0a'),
    emissiveIntensity: 0.14,
  });

  const brickTrim = new THREE.MeshStandardMaterial({
    map: brickGrainSet.map,
    normalMap: brickGrainSet.normalMap,
    normalScale: new THREE.Vector2(1.65, 1.65),
    roughnessMap: brickGrainSet.roughnessMap,
    roughness: 0.88,
    metalness: 0.03,
    color: new THREE.Color('#c8b08a'),
  });

  const corbelStone = new THREE.MeshStandardMaterial({
    map: brickGrainSet.map,
    normalMap: brickGrainSet.normalMap,
    normalScale: new THREE.Vector2(1.6, 1.6),
    roughnessMap: brickGrainSet.roughnessMap,
    roughness: 0.92,
    metalness: 0.02,
    color: new THREE.Color('#8e7a5f'),
  });

  const darkStone = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#241e19'),
    roughness: 0.96,
    metalness: 0.04,
  });

  // Darkened recessed masonry stone for alcove interior floor, side walls, back wall & vaulted soffit
  const alcoveInteriorStone = new THREE.MeshStandardMaterial({
    map: brickGrainSet.map,
    normalMap: brickGrainSet.normalMap,
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughnessMap: brickGrainSet.roughnessMap,
    roughness: 0.94,
    metalness: 0.03,
    color: new THREE.Color('#474c4c'),
  });

  const brass = new THREE.MeshStandardMaterial({
    map: brassSet.map,
    normalMap: brassSet.normalMap,
    roughnessMap: brassSet.roughnessMap,
    roughness: 0.34,
    metalness: 0.86,
    emissive: new THREE.Color('#613d08'),
    emissiveIntensity: 0.22,
  });

  const iron = new THREE.MeshStandardMaterial({
    map: ironSet.map,
    normalMap: ironSet.normalMap,
    roughnessMap: ironSet.roughnessMap,
    roughness: 0.44,
    metalness: 0.82,
  });

  // High-intensity emissive materials paired with soft additive sprite halos (direct native render, zero bloom pass)
  const emeraldGlow = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#78ffd0'),
    emissive: new THREE.Color('#2ef2a0'),
    emissiveIntensity: 2.2,
    roughness: 0.18,
    metalness: 0.1,
    toneMapped: false,
  });

  // Soft interior emerald rune glow for threshold & back-wall sanctuary sigils (keeps climber crisp)
  const emeraldRuneSoft = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#5ef5be'),
    emissive: new THREE.Color('#24d890'),
    emissiveIntensity: 2.0,
    roughness: 0.24,
    metalness: 0.08,
    toneMapped: false,
  });

  const steamGlow = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c6f7ff'),
    emissive: new THREE.Color('#6ee6ff'),
    emissiveIntensity: 2.0,
    roughness: 0.22,
    metalness: 0.1,
    toneMapped: false,
  });

  const goldCoin = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffe066'),
    emissive: new THREE.Color('#f5a618'),
    emissiveIntensity: 2.0,
    roughness: 0.22,
    metalness: 0.9,
  });

  // Thick sharp-edged dark iron/chitin plates with metallic edge specular (metalness: 0.4, roughness: 0.35)
  const wormArmor = new THREE.MeshStandardMaterial({
    map: wormSet.map,
    normalMap: wormSet.normalMap,
    normalScale: new THREE.Vector2(1.75, 1.75),
    roughness: 0.35,
    metalness: 0.42,
    flatShading: true,
  });

  // Blazing deeply-recessed molten magma core (#ff3b00)
  const wormMagma = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ff8424'),
    emissive: new THREE.Color('#ff3b00'),
    emissiveIntensity: 2.6,
    roughness: 0.2,
    metalness: 0.05,
    toneMapped: false,
  });

  // Soft additive glow sprite halos (replaces offscreen UnrealBloomPass cleanly with zero FBO cost)
  const softGlowTex = createSoftGlowTexture(128);
  const emeraldHalo = new THREE.SpriteMaterial({
    map: softGlowTex,
    color: new THREE.Color('#34f5a8'),
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const magmaHalo = new THREE.SpriteMaterial({
    map: softGlowTex,
    color: new THREE.Color('#ff5514'),
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const goldHalo = new THREE.SpriteMaterial({
    map: softGlowTex,
    color: new THREE.Color('#ffd452'),
    transparent: true,
    opacity: 0.56,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const steamHalo = new THREE.SpriteMaterial({
    map: softGlowTex,
    color: new THREE.Color('#80ecff'),
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  // Single-draw-call batched additive glow points for all coins, alcoves & steam vents
  const batchedHaloPoints = new THREE.PointsMaterial({
    map: softGlowTex,
    size: 2.35,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const allSets = [
    brickGrainSet,
    balconySet,
    crumbleSet,
    wormSet,
    brassSet,
    ironSet,
  ];
  const allMats: THREE.Material[] = [
    mortarCore,
    brickCourse,
    balconyStone,
    crumbleStone,
    brickTrim,
    corbelStone,
    darkStone,
    alcoveInteriorStone,
    brass,
    iron,
    emeraldGlow,
    emeraldRuneSoft,
    steamGlow,
    goldCoin,
    wormArmor,
    wormMagma,
    emeraldHalo,
    magmaHalo,
    goldHalo,
    steamHalo,
    batchedHaloPoints,
  ];

  return {
    towerWall,
    mortarCore,
    brickCourse,
    balconyStone,
    crumbleStone,
    brickTrim,
    corbelStone,
    darkStone,
    alcoveInteriorStone,
    brass,
    iron,
    emeraldGlow,
    emeraldRuneSoft,
    steamGlow,
    goldCoin,
    wormArmor,
    wormMagma,
    emeraldHalo,
    magmaHalo,
    goldHalo,
    steamHalo,
    batchedHaloPoints,
    dispose: () => {
      softGlowTex.dispose();
      for (const s of allSets) {
        s.map.dispose();
        s.normalMap.dispose();
        s.roughnessMap.dispose();
        s.aoMap.dispose();
      }
      for (const m of allMats) {
        m.dispose();
      }
    },
  };
}

/**
 * Generates an in-memory Golden-Hour IBL PMREM Environment Texture
 * tuned for high-contrast slate-blue shadows and radiant golden-amber rim speculars.
 */
export function createGoldenHourEnvironment(
  renderer: THREE.WebGLRenderer,
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  const skyGeo = new THREE.SphereGeometry(50, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    precision: 'mediump',
    side: THREE.BackSide,
    uniforms: {
      topColor: {value: new THREE.Color('#2c3e52')},
      midColor: {value: new THREE.Color('#d8a45c')},
      bottomColor: {value: new THREE.Color('#3b2f24')},
      sunDir: {value: new THREE.Vector3(0.76, 0.3, 0.56).normalize()},
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 bottomColor;
      uniform vec3 sunDir;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = dir.y;
        vec3 col = h >= 0.0
          ? mix(midColor, topColor, pow(clamp(h, 0.0, 1.0), 0.6))
          : mix(midColor, bottomColor, pow(clamp(-h, 0.0, 1.0), 0.55));
        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += vec3(1.0, 0.78, 0.42) * pow(sunAmt, 16.0) * 2.4;
        col += vec3(1.0, 0.72, 0.36) * pow(sunAmt, 3.5) * 0.3;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  envScene.add(skyMesh);

  const rt = pmrem.fromScene(envScene, 0.04);
  skyGeo.dispose();
  skyMat.dispose();
  pmrem.dispose();
  return rt.texture;
}

/**
 * Creates a true 3D beveled stone masonry brick (centered at origin, unit width/height/depth)
 * with chamfered edges so every course catches golden rim light and casts deep mortar shadows.
 */
export function createBeveledBrickGeometry(): THREE.BufferGeometry {
  const w = 0.88;
  const h = 0.84;
  const chamfer = 0.07;

  const shape = new THREE.Shape();
  const hw = w * 0.5;
  const hh = h * 0.5;
  shape.moveTo(-hw + chamfer, -hh);
  shape.lineTo(hw - chamfer, -hh);
  shape.lineTo(hw, -hh + chamfer);
  shape.lineTo(hw, hh - chamfer);
  shape.lineTo(hw - chamfer, hh);
  shape.lineTo(-hw + chamfer, hh);
  shape.lineTo(-hw, hh - chamfer);
  shape.lineTo(-hw, -hh + chamfer);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.76,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: 0.06,
    bevelThickness: 0.09,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a chipped, chamfered octagonal flagstone paver slab for clustered balcony tops
 * (top surface strictly at local y = 0).
 */
export function createChippedFlagstoneGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.46, -0.44);
  shape.lineTo(0.38, -0.47);
  shape.lineTo(0.49, -0.34);
  shape.lineTo(0.46, 0.42);
  shape.lineTo(0.34, 0.49);
  shape.lineTo(-0.41, 0.45);
  shape.lineTo(-0.49, 0.31);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: 0.045,
    bevelThickness: 0.045,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, -0.045, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Creates an individual trapezoidal beveled stone voussoir block for ruined archways. */
export function createBeveledVoussoirGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.24, -0.22);
  shape.lineTo(0.24, -0.22);
  shape.lineTo(0.33, 0.24);
  shape.lineTo(-0.33, 0.24);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.5,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: 0.045,
    bevelThickness: 0.05,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a sculpted, beveled curved sandstone balcony under-slab using ExtrudeGeometry
 * so every edge catches real golden-hour specular rim highlights.
 */
export function createBeveledBalconyGeometry(
  innerR: number,
  outerR: number,
  arcSpan: number,
  thickness: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const half = arcSpan * 0.5;
  const segs = Math.max(8, Math.ceil((arcSpan / Math.PI) * 18));

  for (let i = 0; i <= segs; i++) {
    const a = -half + (arcSpan * i) / segs;
    const x = Math.sin(a) * outerR;
    const y = Math.cos(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const a = -half + (arcSpan * i) / segs;
    const x = Math.sin(a) * innerR;
    const y = Math.cos(a) * innerR;
    shape.lineTo(x, y);
  }
  shape.closePath();

  const bevelSize = 0.09;
  const bevelThickness = 0.09;
  const depth = Math.max(0.18, thickness - bevelThickness * 2);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize,
    bevelThickness,
  });

  geo.rotateX(Math.PI / 2);
  geo.translate(0, -bevelThickness, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Creates a carved stone corbel support bracket using beveled ExtrudeGeometry. */
export function createBeveledCorbelGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(1.58, 0);
  shape.lineTo(1.58, -0.32);
  shape.lineTo(1.12, -0.5);
  shape.lineTo(0.84, -0.96);
  shape.lineTo(0.36, -1.38);
  shape.lineTo(0, -1.62);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.055,
    bevelThickness: 0.055,
  });
  geo.translate(0, 0, -0.22);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Creates a carved stone doorway lintel arch using beveled ExtrudeGeometry. */
export function createBeveledArchGeometry(
  outerR = 1.45,
  innerR = 0.96,
  depth = 0.56,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI, false);
  shape.lineTo(-innerR, 0);
  shape.absarc(0, 0, innerR, Math.PI, 0, true);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.06,
    bevelThickness: 0.06,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a true recessed barrel-vault stone ceiling spanning the full depth of a safe alcove chamber.
 * Inner curved soffit opens cleanly above the climber; outer solid stone hood seals against the tower masonry.
 */
export function createVaultedAlcoveCeilingGeometry(
  clearWidth = 3.35,
  archRise = 1.05,
  depth = 1.42,
): THREE.BufferGeometry {
  const halfW = clearWidth * 0.5;
  const outerHalfW = halfW + 0.44;
  const topH = archRise + 0.42;

  const shape = new THREE.Shape();
  // Outer rectangular stone hood
  shape.moveTo(-outerHalfW, 0);
  shape.lineTo(-outerHalfW, topH);
  shape.lineTo(outerHalfW, topH);
  shape.lineTo(outerHalfW, 0);
  // Step inward to inner vault springline
  shape.lineTo(halfW, 0);
  // Elliptical inner barrel-vault soffit curve back to -halfW
  const segs = 16;
  for (let i = 1; i <= segs; i++) {
    const a = (i / segs) * Math.PI;
    const x = Math.cos(a) * halfW;
    const y = Math.sin(a) * archRise;
    shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: 0.03,
    bevelThickness: 0.03,
  });
  // Extrude spans z in [-depth, 0] + small front lip
  geo.translate(0, 0, -depth);
  geo.computeVertexNormals();
  return geo;
}
