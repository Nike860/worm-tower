import {useFrame} from '@react-three/fiber';
import React, {useEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import {TOWER_RADIUS} from '../constants';
import type {TowerMaterials} from '../materials';
import type {WormAIState, WormVariant} from '../types';

export interface WormRuntimeState {
  headTheta: number;
  headY: number;
  headRadius: number;
  coilDir: number; // +1 or -1
  aiState: WormAIState;
  variant: WormVariant;
  stateTimer: number;
  jawOpen: number; // 0..1
  targetTheta: number;
  targetY: number;
  lungeHitDone: boolean;
  // Twin-headed secondary Leviathan state (active when variant === 'twin')
  twinTheta: number;
  twinY: number;
  twinRadius: number;
  twinJawOpen: number;
}

const SEGMENT_COUNT = 28;
const TWIN_SEGMENTS = 16;
const SPLINE_KNOTS = 9;
const TWIN_KNOTS = 6;
const EMBER_COUNT = 44;

// Pre-allocated scratch math objects (zero allocations inside useFrame)
const _segPos = new THREE.Vector3();
const _nextPos = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _instMat = new THREE.Matrix4();
const _emberDummy = new THREE.Object3D();

interface EmberParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
}

function createMoltenMawShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    precision: 'mediump',
    uniforms: {
      uTime: {value: 0},
      uIntensity: {value: 1.0},
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormal;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      void main() {
        vec2 uv = vUv * 5.5;
        float n1 = noise(uv + vec2(uTime * 1.6, -uTime * 2.2));
        float n2 = noise(uv * 2.4 - vec2(uTime * 2.0, uTime * 1.2) + n1 * 1.5);
        float heat = smoothstep(0.18, 0.84, n2);
        vec3 crust = vec3(0.32, 0.04, 0.0);
        vec3 magma = vec3(1.45, 0.34, 0.0);
        vec3 core = vec3(2.4, 1.15, 0.22);
        vec3 col = mix(crust, magma, heat);
        col = mix(col, core, pow(heat, 2.1));
        col *= (1.35 + uIntensity * 0.95);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    toneMapped: false,
  });
}

/**
 * Reusable Articulated Chitinous Leviathan Head with 4 hinged pincer mandibles
 * and a custom animated molten-lava interior maw shader.
 */
function LeviathanHead({
  headRef,
  jawTopRef,
  jawBotRef,
  jawLeftRef,
  jawRightRef,
  magmaLightRef,
  mawHaloRef,
  materials,
  mawShaderMat,
  carapaceMat,
  ridgeMat,
  scale = 1.0,
}: {
  headRef: React.RefObject<THREE.Group>;
  jawTopRef: React.RefObject<THREE.Group>;
  jawBotRef: React.RefObject<THREE.Group>;
  jawLeftRef: React.RefObject<THREE.Group>;
  jawRightRef: React.RefObject<THREE.Group>;
  magmaLightRef?: React.RefObject<THREE.PointLight>;
  mawHaloRef?: React.RefObject<THREE.Sprite>;
  materials: TowerMaterials;
  mawShaderMat: THREE.ShaderMaterial;
  carapaceMat: THREE.Material;
  ridgeMat: THREE.Material;
  scale?: number;
}) {
  return (
    <group ref={headRef} scale={scale}>
      {/* Faceted Octagonal Chitinous Skull Crest */}
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow material={carapaceMat}>
        <cylinderGeometry args={[1.05, 1.42, 1.75, 8]} />
      </mesh>
      {/* Warm Golden-Bronze Edge Highlight Crown Trim */}
      <mesh position={[0, 0, -0.35]} material={ridgeMat} castShadow>
        <torusGeometry args={[1.28, 0.14, 6, 8]} />
      </mesh>
      <mesh position={[0, 0, 0.42]} material={materials.darkStone} castShadow>
        <torusGeometry args={[1.08, 0.13, 6, 8]} />
      </mesh>

      {/* Deeply Recessed Dark Iron Maw Cavity Framing the Blazing #ff3b00 Molten Core */}
      <mesh position={[0, 0, 0.56]} rotation={[Math.PI / 2, 0, 0]} material={materials.darkStone}>
        <cylinderGeometry args={[0.96, 1.08, 0.65, 8]} />
      </mesh>
      <mesh position={[0, 0, 0.72]} material={mawShaderMat}>
        <sphereGeometry args={[0.88, 14, 12]} />
      </mesh>
      <mesh position={[0, 0, 0.94]} material={materials.wormMagma}>
        <octahedronGeometry args={[0.52, 0]} />
      </mesh>
      {/* Soft Additive Magma Jaw Glow Halo (direct native rendering, zero bloom pass) */}
      <sprite
        ref={mawHaloRef}
        position={[0, 0, 1.32]}
        scale={[3.6, 3.6, 1]}
        material={materials.magmaHalo}
      />
      {/* Predator Glowing Eyes */}
      <mesh position={[-0.82, 0.5, 0.64]} material={materials.wormMagma}>
        <octahedronGeometry args={[0.19, 0]} />
      </mesh>
      <mesh position={[0.82, 0.5, 0.64]} material={materials.wormMagma}>
        <octahedronGeometry args={[0.19, 0]} />
      </mesh>

      {/* Top Hinged Serrated Pincer Mandible */}
      <group ref={jawTopRef} position={[0, 0.54, 0.68]}>
        <mesh position={[0, 0.18, 0.76]} rotation={[0.24, 0, 0]} castShadow material={carapaceMat}>
          <coneGeometry args={[0.74, 1.55, 6]} />
        </mesh>
        <mesh position={[0, 0.34, 0.58]} rotation={[0.24, 0, 0]} material={ridgeMat}>
          <boxGeometry args={[0.32, 0.12, 1.1]} />
        </mesh>
        <mesh position={[-0.32, -0.08, 1.24]} rotation={[Math.PI * 0.88, 0, 0]} material={materials.wormMagma}>
          <coneGeometry args={[0.15, 0.58, 5]} />
        </mesh>
        <mesh position={[0.32, -0.08, 1.24]} rotation={[Math.PI * 0.88, 0, 0]} material={materials.wormMagma}>
          <coneGeometry args={[0.15, 0.58, 5]} />
        </mesh>
      </group>

      {/* Bottom Hinged Pincer Mandible */}
      <group ref={jawBotRef} position={[0, -0.54, 0.68]}>
        <mesh position={[0, -0.18, 0.74]} rotation={[-0.24, 0, 0]} castShadow material={carapaceMat}>
          <coneGeometry args={[0.7, 1.48, 6]} />
        </mesh>
        <mesh position={[0, 0.1, 1.22]} rotation={[0.25, 0, 0]} material={materials.wormMagma}>
          <coneGeometry args={[0.17, 0.56, 5]} />
        </mesh>
      </group>

      {/* Left Curved Chitin Pincer */}
      <group ref={jawLeftRef} position={[-0.66, 0, 0.65]}>
        <mesh position={[-0.24, 0, 0.72]} rotation={[Math.PI / 2, 0, 0.38]} castShadow material={carapaceMat}>
          <coneGeometry args={[0.48, 1.52, 5]} />
        </mesh>
        <mesh position={[-0.08, 0, 1.18]} rotation={[Math.PI / 2, 0, -0.35]} material={materials.wormMagma}>
          <coneGeometry args={[0.14, 0.52, 4]} />
        </mesh>
      </group>

      {/* Right Curved Chitin Pincer */}
      <group ref={jawRightRef} position={[0.66, 0, 0.65]}>
        <mesh position={[0.24, 0, 0.72]} rotation={[Math.PI / 2, 0, -0.38]} castShadow material={carapaceMat}>
          <coneGeometry args={[0.48, 1.52, 5]} />
        </mesh>
        <mesh position={[0.08, 0, 1.18]} rotation={[Math.PI / 2, 0, 0.35]} material={materials.wormMagma}>
          <coneGeometry args={[0.14, 0.52, 4]} />
        </mesh>
      </group>

      {magmaLightRef && (
        <pointLight
          ref={magmaLightRef}
          position={[0, 0, 1.7]}
          color="#ff3b00"
          intensity={34}
          distance={16}
          decay={1.4}
          castShadow={false}
        />
      )}
    </group>
  );
}

/**
 * Colossal Chitinous Leviathan Worm driven by a smooth cubic-spline follow-the-leader chain
 * (CatmullRomCurve3), multi-faceted overlapping octagonal carapace segments with dark ridge trim
 * & warm bronze edge highlights, custom animated molten-lava maw shader, ember particle stream,
 * and higher-tier Armored & Twin-Headed variants.
 */
export const GiantWorm = React.memo(function GiantWorm({
  wormStateRef,
  materials,
  variant,
}: {
  wormStateRef: React.MutableRefObject<WormRuntimeState>;
  materials: TowerMaterials;
  variant: WormVariant;
}) {
  const headGroupRef = useRef<THREE.Group>(null);
  const jawTopRef = useRef<THREE.Group>(null);
  const jawBotRef = useRef<THREE.Group>(null);
  const jawLeftRef = useRef<THREE.Group>(null);
  const jawRightRef = useRef<THREE.Group>(null);
  const magmaLightRef = useRef<THREE.PointLight>(null);
  const mawHaloRef = useRef<THREE.Sprite>(null);

  // Secondary Twin Head refs (active on Tiers 12-20)
  const twinHeadRef = useRef<THREE.Group>(null);
  const twinJawTopRef = useRef<THREE.Group>(null);
  const twinJawBotRef = useRef<THREE.Group>(null);
  const twinJawLeftRef = useRef<THREE.Group>(null);
  const twinJawRightRef = useRef<THREE.Group>(null);
  const twinMawHaloRef = useRef<THREE.Sprite>(null);

  const carapaceInstRef = useRef<THREE.InstancedMesh>(null);
  const ridgeInstRef = useRef<THREE.InstancedMesh>(null);
  const highlightInstRef = useRef<THREE.InstancedMesh>(null);
  const spineInstRef = useRef<THREE.InstancedMesh>(null);
  const emberInstRef = useRef<THREE.InstancedMesh>(null);

  const twinBodyInstRef = useRef<THREE.InstancedMesh>(null);
  const twinRidgeInstRef = useRef<THREE.InstancedMesh>(null);

  const mawShaderMat = useMemo(() => createMoltenMawShaderMaterial(), []);
  const armoredCarapaceMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#2c3038'),
        roughness: 0.34,
        metalness: 0.45,
        flatShading: true,
      }),
    [],
  );
  const warmHighlightMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#a68b67'),
        roughness: 0.35,
        metalness: 0.45,
        flatShading: true,
      }),
    [],
  );

  useEffect(
    () => () => {
      mawShaderMat.dispose();
      armoredCarapaceMat.dispose();
      warmHighlightMat.dispose();
    },
    [mawShaderMat, armoredCarapaceMat, warmHighlightMat],
  );

  // Thick, sharp-edged overlapping octagonal beveled chitin/iron carapace armor plates
  const geometries = useMemo(() => {
    const shape = new THREE.Shape();
    const sides = 8;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      // Pronounced dorsal & lateral armor ridges
      const r = i % 2 === 0 ? 1.18 : 1.02;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();

    const carapace = new THREE.ExtrudeGeometry(shape, {
      depth: 0.92,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: 0.14,
      bevelThickness: 0.18,
    });
    carapace.center();
    carapace.computeVertexNormals();

    const darkRidge = new THREE.TorusGeometry(1.12, 0.14, 5, 8);
    const warmTrim = new THREE.TorusGeometry(0.98, 0.085, 5, 8);
    const spine = new THREE.ConeGeometry(0.42, 1.1, 4);
    const ember = new THREE.OctahedronGeometry(1, 0);
    return {carapace, darkRidge, warmTrim, spine, ember};
  }, []);

  useEffect(
    () => () => {
      geometries.carapace.dispose();
      geometries.darkRidge.dispose();
      geometries.warmTrim.dispose();
      geometries.spine.dispose();
      geometries.ember.dispose();
    },
    [geometries],
  );

  // Pre-allocated cubic Catmull-Rom splines (zero allocations in useFrame)
  const primarySpline = useMemo(() => {
    const pts = Array.from({length: SPLINE_KNOTS}, () => new THREE.Vector3());
    return {pts, curve: new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5)};
  }, []);

  const twinSpline = useMemo(() => {
    const pts = Array.from({length: TWIN_KNOTS}, () => new THREE.Vector3());
    return {pts, curve: new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5)};
  }, []);

  const embersRef = useRef<EmberParticle[]>(
    Array.from({length: EMBER_COUNT}, () => ({
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.8,
      size: 0.1,
    })),
  );
  const emberCursorRef = useRef(0);
  const emberEmitAccumRef = useRef(0);

  const carapaceMat =
    variant === 'stone' ? materials.wormArmor : armoredCarapaceMat;

  useFrame(({clock}, delta) => {
    const dt = Math.min(delta, 0.05);
    const w = wormStateRef.current;
    const t = clock.getElapsedTime();

    // Update animated molten-lava maw shader uniforms
    mawShaderMat.uniforms.uTime.value = t;
    mawShaderMat.uniforms.uIntensity.value =
      w.aiState === 'LUNGE' ? 1.85 : w.aiState === 'TELEGRAPH' ? 1.45 : 0.75;

    // --- 1. Build Smooth Cubic-Spline Spine Knots Coiling In & Out of Tower Breaches ---
    const {pts, curve} = primarySpline;
    for (let k = 0; k < SPLINE_KNOTS; k++) {
      const frac = k / (SPLINE_KNOTS - 1);
      const theta = w.headTheta - frac * 3.85 * w.coilDir;
      // Organic in-and-out tower breach weaving on middle coils!
      const breachWeave =
        k >= 2 && k <= 6
          ? Math.sin(t * 1.45 - k * 1.15) * 1.85
          : Math.sin(t * 2.2 - k) * 0.28;
      const r =
        k === 0
          ? w.headRadius
          : Math.max(
              TOWER_RADIUS - 1.1,
              w.headRadius + 0.35 + Math.sin(frac * Math.PI) * 0.8 + breachWeave,
            );
      const y =
        w.headY -
        frac * 9.8 +
        Math.cos(t * 2.3 - k * 0.85) * (k === 0 ? 0 : 0.75);
      pts[k].set(Math.sin(theta) * r, y, Math.cos(theta) * r);
    }

    // Position primary head at spline origin looking along spline forward tangent
    if (headGroupRef.current) {
      headGroupRef.current.position.copy(pts[0]);
      const aheadTheta = w.headTheta + w.coilDir * 0.22;
      const aheadY =
        w.aiState === 'LUNGE' || w.aiState === 'TELEGRAPH'
          ? THREE.MathUtils.lerp(w.headY, w.targetY, 0.5)
          : w.headY + Math.sin(t * 2.2) * 0.4;
      _nextPos.set(
        Math.sin(aheadTheta) * w.headRadius,
        aheadY,
        Math.cos(aheadTheta) * w.headRadius,
      );
      headGroupRef.current.lookAt(_nextPos);
    }

    // Articulated pincer mandibles
    const tremble =
      w.aiState === 'TELEGRAPH' ? Math.sin(t * 38) * 0.09 : Math.sin(t * 5) * 0.03;
    const jawAngle = 0.2 + w.jawOpen * 0.62 + tremble;
    if (jawTopRef.current) jawTopRef.current.rotation.x = -jawAngle;
    if (jawBotRef.current) jawBotRef.current.rotation.x = jawAngle;
    if (jawLeftRef.current) jawLeftRef.current.rotation.y = jawAngle * 0.92;
    if (jawRightRef.current) jawRightRef.current.rotation.y = -jawAngle * 0.92;

    if (magmaLightRef.current) {
      magmaLightRef.current.intensity =
        w.aiState === 'LUNGE'
          ? 56
          : w.aiState === 'TELEGRAPH'
            ? 42 + Math.sin(t * 26) * 14
            : 24 + Math.sin(t * 6) * 4;
    }
    if (mawHaloRef.current) {
      const haloSize =
        2.6 +
        w.jawOpen * 2.2 +
        (w.aiState === 'TELEGRAPH' ? Math.sin(t * 26) * 0.45 : Math.sin(t * 5) * 0.16);
      mawHaloRef.current.scale.set(haloSize, haloSize, 1);
    }
    if (twinMawHaloRef.current) {
      const tHalo = 2.1 + w.twinJawOpen * 1.6 + Math.sin(t * 6) * 0.14;
      twinMawHaloRef.current.scale.set(tHalo, tHalo, 1);
    }

    // --- 2. Sample Smooth Cubic-Spline Chain for N Overlapping Chitinous Carapace Segments ---
    const cMesh = carapaceInstRef.current;
    const rMesh = ridgeInstRef.current;
    const hMesh = highlightInstRef.current;
    const sMesh = spineInstRef.current;
    if (cMesh && rMesh && hMesh && sMesh) {
      for (let i = 0; i < SEGMENT_COUNT; i++) {
        const u = Math.min(0.985, (i + 0.65) / (SEGMENT_COUNT + 0.5));
        const uPrev = Math.max(0.0, u - 0.028);
        curve.getPoint(u, _segPos);
        curve.getPoint(uPrev, _nextPos);

        _lookMat.lookAt(_segPos, _nextPos, _up);
        _quat.setFromRotationMatrix(_lookMat);

        const frac = i / SEGMENT_COUNT;
        const armorBulk = variant === 'stone' ? 1.0 : 1.12;
        const taper = (1.06 - frac * 0.62) * armorBulk;

        // Overlapping tapered octagonal carapace segment
        _scale.set(taper, taper, 1.04);
        _instMat.compose(_segPos, _quat, _scale);
        cMesh.setMatrixAt(i, _instMat);

        // Dark ridge trim collar
        _scale.set(taper * 0.98, taper * 0.98, taper * 0.98);
        _instMat.compose(_segPos, _quat, _scale);
        rMesh.setMatrixAt(i, _instMat);

        // Warm golden-bronze edge highlight trim slightly offset forward on each carapace lip
        _nextPos.subVectors(_nextPos, _segPos).normalize().multiplyScalar(0.32);
        _segPos.add(_nextPos);
        _scale.set(taper * 0.94, taper * 0.94, taper * 0.94);
        _instMat.compose(_segPos, _quat, _scale);
        hMesh.setMatrixAt(i, _instMat);

        // Jagged dorsal chitin spine
        _segPos.y += 0.98 * taper;
        _scale.set(taper * 0.88, taper * (variant === 'armored' ? 1.25 : 1.0), taper * 0.88);
        _instMat.compose(_segPos, _quat, _scale);
        sMesh.setMatrixAt(i, _instMat);
      }
      cMesh.instanceMatrix.needsUpdate = true;
      rMesh.instanceMatrix.needsUpdate = true;
      hMesh.instanceMatrix.needsUpdate = true;
      sMesh.instanceMatrix.needsUpdate = true;
    }

    // --- 3. Twin-Headed Leviathan Variant (Tiers 12-20) ---
    if (variant === 'twin' && twinHeadRef.current && twinBodyInstRef.current && twinRidgeInstRef.current) {
      const tPts = twinSpline.pts;
      for (let k = 0; k < TWIN_KNOTS; k++) {
        const frac = k / (TWIN_KNOTS - 1);
        const theta = w.twinTheta + frac * 2.4 * w.coilDir;
        const r =
          k === 0
            ? w.twinRadius
            : Math.max(
                TOWER_RADIUS - 0.8,
                w.twinRadius + Math.sin(t * 2.0 + k) * 1.1,
              );
        const y = w.twinY - frac * 5.8 + Math.sin(t * 2.5 - k) * 0.45;
        tPts[k].set(Math.sin(theta) * r, y, Math.cos(theta) * r);
      }

      twinHeadRef.current.position.copy(tPts[0]);
      const tAhead = w.twinTheta - w.coilDir * 0.25;
      _nextPos.set(
        Math.sin(tAhead) * w.twinRadius,
        w.twinY + Math.cos(t * 2.5) * 0.3,
        Math.cos(tAhead) * w.twinRadius,
      );
      twinHeadRef.current.lookAt(_nextPos);

      const tJaw = 0.22 + w.twinJawOpen * 0.56;
      if (twinJawTopRef.current) twinJawTopRef.current.rotation.x = -tJaw;
      if (twinJawBotRef.current) twinJawBotRef.current.rotation.x = tJaw;
      if (twinJawLeftRef.current) twinJawLeftRef.current.rotation.y = tJaw * 0.9;
      if (twinJawRightRef.current) twinJawRightRef.current.rotation.y = -tJaw * 0.9;

      for (let i = 0; i < TWIN_SEGMENTS; i++) {
        const u = Math.min(0.98, (i + 0.6) / (TWIN_SEGMENTS + 0.5));
        const uPrev = Math.max(0, u - 0.04);
        twinSpline.curve.getPoint(u, _segPos);
        twinSpline.curve.getPoint(uPrev, _nextPos);
        _lookMat.lookAt(_segPos, _nextPos, _up);
        _quat.setFromRotationMatrix(_lookMat);

        const taper = 0.78 - (i / TWIN_SEGMENTS) * 0.4;
        _scale.set(taper, taper, 0.9);
        _instMat.compose(_segPos, _quat, _scale);
        twinBodyInstRef.current.setMatrixAt(i, _instMat);
        twinRidgeInstRef.current.setMatrixAt(i, _instMat);
      }
      twinBodyInstRef.current.instanceMatrix.needsUpdate = true;
      twinRidgeInstRef.current.instanceMatrix.needsUpdate = true;
    }

    // --- 4. Fiery Molten Maw Ember Particle Stream ---
    const emitRate = w.aiState === 'LUNGE' ? 42 : w.aiState === 'TELEGRAPH' ? 30 : 12;
    emberEmitAccumRef.current += dt * emitRate;
    const embers = embersRef.current;
    while (emberEmitAccumRef.current >= 1) {
      emberEmitAccumRef.current -= 1;
      const e = embers[emberCursorRef.current];
      emberCursorRef.current = (emberCursorRef.current + 1) % EMBER_COUNT;
      e.x = pts[0].x + (Math.random() - 0.5) * 1.1;
      e.y = pts[0].y + (Math.random() - 0.5) * 0.9;
      e.z = pts[0].z + (Math.random() - 0.5) * 1.1;
      e.vx = (Math.random() - 0.5) * 2.8;
      e.vy = 1.6 + Math.random() * 2.8;
      e.vz = (Math.random() - 0.5) * 2.8;
      e.maxLife = 0.55 + Math.random() * 0.55;
      e.life = e.maxLife;
      e.size = 0.08 + Math.random() * 0.12;
    }

    if (emberInstRef.current) {
      for (let i = 0; i < EMBER_COUNT; i++) {
        const e = embers[i];
        if (e.life > 0) {
          e.life -= dt;
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          e.z += e.vz * dt;
          e.vy += 0.8 * dt;
          const sc = e.size * Math.max(0, e.life / e.maxLife);
          _emberDummy.position.set(e.x, e.y, e.z);
          _emberDummy.rotation.set(t * 4 + i, t * 3, 0);
          _emberDummy.scale.setScalar(sc);
        } else {
          _emberDummy.position.set(0, -999, 0);
          _emberDummy.scale.setScalar(0.001);
        }
        _emberDummy.updateMatrix();
        emberInstRef.current.setMatrixAt(i, _emberDummy.matrix);
      }
      emberInstRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Primary Chitinous Leviathan Head */}
      <LeviathanHead
        headRef={headGroupRef}
        jawTopRef={jawTopRef}
        jawBotRef={jawBotRef}
        jawLeftRef={jawLeftRef}
        jawRightRef={jawRightRef}
        magmaLightRef={magmaLightRef}
        mawHaloRef={mawHaloRef}
        materials={materials}
        mawShaderMat={mawShaderMat}
        carapaceMat={carapaceMat}
        ridgeMat={warmHighlightMat}
        scale={variant === 'armored' ? 1.12 : 1.0}
      />

      {/* Overlapping Tapered Octagonal Chitinous Carapace Plates */}
      <instancedMesh
        ref={carapaceInstRef}
        args={[geometries.carapace, carapaceMat, SEGMENT_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      {/* Dark Ridge Trim Collars */}
      <instancedMesh
        ref={ridgeInstRef}
        args={[geometries.darkRidge, materials.darkStone, SEGMENT_COUNT]}
        frustumCulled={false}
      />
      {/* Warm Bronze-Gold Edge Highlight Trim Rings */}
      <instancedMesh
        ref={highlightInstRef}
        args={[geometries.warmTrim, warmHighlightMat, SEGMENT_COUNT]}
        frustumCulled={false}
      />
      {/* Dorsal Spines */}
      <instancedMesh
        ref={spineInstRef}
        args={[geometries.spine, carapaceMat, SEGMENT_COUNT]}
        castShadow
        frustumCulled={false}
      />

      {/* Secondary Agile Twin Leviathan Head & Coiling Neck (Unlocked Tiers 12-20) */}
      {variant === 'twin' && (
        <group>
          <LeviathanHead
            headRef={twinHeadRef}
            jawTopRef={twinJawTopRef}
            jawBotRef={twinJawBotRef}
            jawLeftRef={twinJawLeftRef}
            jawRightRef={twinJawRightRef}
            mawHaloRef={twinMawHaloRef}
            materials={materials}
            mawShaderMat={mawShaderMat}
            carapaceMat={armoredCarapaceMat}
            ridgeMat={warmHighlightMat}
            scale={0.76}
          />
          <instancedMesh
            ref={twinBodyInstRef}
            args={[geometries.carapace, armoredCarapaceMat, TWIN_SEGMENTS]}
            castShadow
            receiveShadow
            frustumCulled={false}
          />
          <instancedMesh
            ref={twinRidgeInstRef}
            args={[geometries.warmTrim, warmHighlightMat, TWIN_SEGMENTS]}
            frustumCulled={false}
          />
        </group>
      )}

      {/* Molten Maw Ember Particle Stream */}
      <instancedMesh
        ref={emberInstRef}
        args={[geometries.ember, materials.wormMagma, EMBER_COUNT]}
        frustumCulled={false}
      />
    </group>
  );
});
