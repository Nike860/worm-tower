import {useFrame} from '@react-three/fiber';
import {CylinderCollider, RigidBody} from '@react-three/rapier';
import React, {useEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import {TOTAL_TIERS, TOWER_RADIUS} from '../constants';
import {
  createBeveledBalconyGeometry,
  createBeveledBrickGeometry,
  createBeveledCorbelGeometry,
  createBeveledVoussoirGeometry,
  createChippedFlagstoneGeometry,
  createVaultedAlcoveCeilingGeometry,
  mergeTransformedGeometries,
  type TowerMaterials,
} from '../materials';
import type {
  BrazierData,
  BreachTelegraphState,
  GrappleAnchorData,
  PlatformData,
  SteamVentData,
  TowerTierData,
} from '../types';

export interface CrumbleRuntime {
  state: 'solid' | 'shaking' | 'fallen';
  timer: number;
}

export interface WorldVisualSync {
  crumbleMap: Map<string, CrumbleRuntime>;
  collectedCoins: Set<string>;
  activeGrappleId: string | null;
  playerY: number;
  playerTheta: number;
  breach: BreachTelegraphState;
}

// Module-scope scratch variables (zero per-frame allocations)
const _dummyObj = new THREE.Object3D();
const _brickColor = new THREE.Color();
const _cloudWarm = new THREE.Color('#f4d49e');
const _cloudMid = new THREE.Color('#a8b8c6');
const _cloudDeep = new THREE.Color('#7a8c9d');

/**
 * Dense Volumetric-Style Swirling Cloud Banks + Golden-Amber Horizon Sky + Sunbeams + Dust Motes.
 * Collapses 70+ individual cloud/sunbeam meshes into 5 instanced/shader draw calls with `mediump` shaders!
 */
export const GoldenHourAtmosphere = React.memo(function GoldenHourAtmosphere({
  playerYRef,
  baseY,
}: {
  playerYRef: React.MutableRefObject<number>;
  baseY: number;
}) {
  const skyDomeRef = useRef<THREE.Mesh>(null);
  const cloudShaderRef = useRef<THREE.ShaderMaterial>(null);
  const cloudRingUpperRef = useRef<THREE.InstancedMesh>(null);
  const cloudRingMidRef = useRef<THREE.InstancedMesh>(null);
  const cloudRingLowerRef = useRef<THREE.InstancedMesh>(null);
  const sunbeamsRef = useRef<THREE.InstancedMesh>(null);
  const motesRef = useRef<THREE.InstancedMesh>(null);

  const cloudSeaUniforms = useMemo(
    () => ({
      uTime: {value: 0},
      uColorWarm: {value: new THREE.Color('#f7d598')},
      uColorCool: {value: new THREE.Color('#778b9c')},
      uColorDeep: {value: new THREE.Color('#42505d')},
    }),
    [],
  );

  const skyUniforms = useMemo(
    () => ({
      uZenith: {value: new THREE.Color('#395268')},
      uHorizon: {value: new THREE.Color('#e6b66f')},
      uSunGlow: {value: new THREE.Color('#ffda8c')},
      uSunDir: {value: new THREE.Vector3(0.76, 0.28, 0.56).normalize()},
    }),
    [],
  );

  const moteData = useMemo(() => {
    const arr: Array<{
      angle: number;
      r: number;
      yOff: number;
      speed: number;
      size: number;
    }> = [];
    for (let i = 0; i < 64; i++) {
      arr.push({
        angle: (i / 64) * Math.PI * 2 + (i % 7) * 0.4,
        r: TOWER_RADIUS + 1.8 + ((i * 37) % 100) * 0.14,
        yOff: ((i * 53) % 100) * 0.34 - 14,
        speed: 0.18 + ((i * 19) % 10) * 0.04,
        size: 0.045 + ((i * 13) % 10) * 0.008,
      });
    }
    return arr;
  }, []);

  const cloudGeo = useMemo(() => new THREE.DodecahedronGeometry(1, 1), []);
  useEffect(() => () => cloudGeo.dispose(), [cloudGeo]);

  // Populate 3 static InstancedMesh cloud rings once (3 draw calls instead of 68!)
  useEffect(() => {
    const fillRing = (
      mesh: THREE.InstancedMesh | null,
      count: number,
      rBase: number,
      rSpread: number,
      yBase: number,
      sBase: number,
      coolTint: THREE.Color,
    ) => {
      if (!mesh) return;
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + (i % 3) * 0.14;
        const r = rBase + ((i * 17) % 10) * (rSpread / 10);
        const y = yBase + ((i % 3) - 1) * 1.15;
        const sx = sBase * (0.9 + (i % 4) * 0.22);
        const sy = sBase * (0.36 + (i % 3) * 0.1);
        const sz = sBase * (0.85 + (i % 3) * 0.2);
        _dummyObj.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
        _dummyObj.rotation.set(0, a, 0);
        _dummyObj.scale.set(sx, sy, sz);
        _dummyObj.updateMatrix();
        mesh.setMatrixAt(i, _dummyObj.matrix);
        mesh.setColorAt(i, i % 3 !== 0 ? _cloudWarm : coolTint);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.setUsage(THREE.StaticDrawUsage);
        mesh.instanceColor.needsUpdate = true;
      }
    };

    fillRing(cloudRingUpperRef.current, 16, TOWER_RADIUS + 4.8, 5.5, baseY - 5.2, 4.4, _cloudMid);
    fillRing(cloudRingMidRef.current, 20, TOWER_RADIUS + 10.5, 9.5, baseY - 9.2, 6.8, _cloudMid);
    fillRing(cloudRingLowerRef.current, 22, TOWER_RADIUS + 18.0, 14.0, baseY - 13.0, 9.5, _cloudDeep);

    if (sunbeamsRef.current) {
      sunbeamsRef.current.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      for (let i = 0; i < 3; i++) {
        _dummyObj.position.set((i - 1) * 7, 0, (i - 1) * 3);
        _dummyObj.rotation.set(0, 0, 0);
        _dummyObj.scale.set(1, 1, 1);
        _dummyObj.updateMatrix();
        sunbeamsRef.current.setMatrixAt(i, _dummyObj.matrix);
      }
      sunbeamsRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [baseY]);

  useFrame(({clock}) => {
    const t = clock.getElapsedTime();
    const py = playerYRef.current;
    if (skyDomeRef.current) {
      skyDomeRef.current.position.y = py;
    }
    if (cloudShaderRef.current) {
      cloudShaderRef.current.uniforms.uTime.value = t;
    }
    if (cloudRingUpperRef.current) {
      cloudRingUpperRef.current.rotation.y = t * 0.042;
    }
    if (cloudRingMidRef.current) {
      cloudRingMidRef.current.rotation.y = -t * 0.028;
    }
    if (cloudRingLowerRef.current) {
      cloudRingLowerRef.current.rotation.y = t * 0.018;
    }
    if (motesRef.current) {
      for (let i = 0; i < moteData.length; i++) {
        const m = moteData[i];
        const a = m.angle + t * m.speed * 0.25;
        const y = py + m.yOff + Math.sin(t * m.speed + i) * 1.1;
        _dummyObj.position.set(Math.sin(a) * m.r, y, Math.cos(a) * m.r);
        _dummyObj.rotation.set(0, 0, 0);
        _dummyObj.scale.setScalar(m.size);
        _dummyObj.updateMatrix();
        motesRef.current.setMatrixAt(i, _dummyObj.matrix);
      }
      motesRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Golden-Hour Stylized Sky Dome (precision: mediump, radius 142 inside camera far=180) */}
      <mesh ref={skyDomeRef} position={[0, 0, 0]}>
        <sphereGeometry args={[142, 24, 16]} />
        <shaderMaterial
          precision="mediump"
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
          uniforms={skyUniforms}
          vertexShader={`
            varying vec3 vDir;
            void main() {
              vDir = normalize(position);
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={`
            uniform vec3 uZenith;
            uniform vec3 uHorizon;
            uniform vec3 uSunGlow;
            uniform vec3 uSunDir;
            varying vec3 vDir;
            void main() {
              float h = clamp(vDir.y * 0.9 + 0.16, 0.0, 1.0);
              vec3 col = mix(uHorizon, uZenith, pow(h, 0.68));
              float sun = max(dot(normalize(vDir), uSunDir), 0.0);
              col += uSunGlow * pow(sun, 9.0) * 0.95;
              col += uSunGlow * pow(sun, 2.2) * 0.26;
              gl_FragColor = vec4(col, 1.0);
            }
          `}
        />
      </mesh>

      {/* Swirling Animated Volumetric FBM Cloud Sea (precision: mediump) */}
      <mesh
        position={[0, baseY - 12.2, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={-1}>
        <circleGeometry args={[130, 36]} />
        <shaderMaterial
          ref={cloudShaderRef}
          precision="mediump"
          transparent
          depthWrite={false}
          uniforms={cloudSeaUniforms}
          vertexShader={`
            varying vec2 vUv;
            varying float vDist;
            void main() {
              vUv = uv;
              vDist = length(position.xy);
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={`
            uniform float uTime;
            uniform vec3 uColorWarm;
            uniform vec3 uColorCool;
            uniform vec3 uColorDeep;
            varying vec2 vUv;
            varying float vDist;

            float hash(vec2 p) {
              return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
            }
            float noise(vec2 p) {
              vec2 i = floor(p);
              vec2 f = fract(p);
              f = f * f * (3.0 - 2.0 * f);
              float a = hash(i);
              float b = hash(i + vec2(1.0, 0.0));
              float c = hash(i + vec2(0.0, 1.0));
              float d = hash(i + vec2(1.0, 1.0));
              return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
            }
            float fbm(vec2 p) {
              float v = 0.0;
              float amp = 0.5;
              for (int i = 0; i < 3; i++) {
                v += amp * noise(p);
                p *= 2.05;
                amp *= 0.5;
              }
              return v;
            }
            void main() {
              vec2 uv = (vUv - 0.5) * 14.0;
              float angle = uTime * 0.032;
              mat2 rot = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
              uv = rot * uv;
              float n1 = fbm(uv + vec2(uTime * 0.04, -uTime * 0.025));
              float n2 = fbm(uv * 1.7 - vec2(uTime * 0.05, uTime * 0.03) + n1 * 1.1);
              float cloud = smoothstep(0.24, 0.78, n2);
              vec3 col = mix(uColorDeep, uColorCool, smoothstep(0.15, 0.55, n1));
              col = mix(col, uColorWarm, cloud * 0.94);
              float edgeFade = 1.0 - smoothstep(82.0, 128.0, vDist);
              gl_FragColor = vec4(col, clamp(0.82 + cloud * 0.18, 0.0, 0.98) * edgeFade);
            }
          `}
        />
      </mesh>

      {/* 3 Counter-Rotating InstancedMesh Volumetric Cloud Banks (3 draw calls total!) */}
      <instancedMesh
        ref={cloudRingUpperRef}
        args={[cloudGeo, undefined, 16]}
        frustumCulled={false}>
        <meshStandardMaterial
          roughness={1}
          metalness={0}
          transparent
          opacity={0.46}
          depthWrite={false}
        />
      </instancedMesh>
      <instancedMesh
        ref={cloudRingMidRef}
        args={[cloudGeo, undefined, 20]}
        frustumCulled={false}>
        <meshStandardMaterial
          roughness={1}
          metalness={0}
          transparent
          opacity={0.56}
          depthWrite={false}
        />
      </instancedMesh>
      <instancedMesh
        ref={cloudRingLowerRef}
        args={[cloudGeo, undefined, 22]}
        frustumCulled={false}>
        <meshStandardMaterial
          roughness={1}
          metalness={0}
          transparent
          opacity={0.62}
          depthWrite={false}
        />
      </instancedMesh>

      {/* Diagonal Golden-Hour Radial Sunbeams (1 InstancedMesh draw call) */}
      <group position={[18, 22, 12]} rotation={[0.3, 0.4, -0.58]}>
        <instancedMesh
          ref={sunbeamsRef}
          args={[undefined, undefined, 3]}
          frustumCulled={false}>
          <cylinderGeometry args={[2.0, 6.2, 52, 10, 1, true]} />
          <meshBasicMaterial
            color="#ffd98e"
            transparent
            opacity={0.048}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </instancedMesh>
      </group>

      {/* Floating Sunlit Golden Dust Motes (1 InstancedMesh draw call) */}
      <instancedMesh
        ref={motesRef}
        args={[undefined, undefined, moteData.length]}
        frustumCulled={false}>
        <dodecahedronGeometry args={[1, 0]} />
        <meshBasicMaterial
          color="#ffe4a4"
          transparent
          opacity={0.58}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
});

/** Single dynamic crumbling platform (only 1-3 per tier; shakes & vanishes cleanly when triggered). */
const CrumblingPlatform = React.memo(function CrumblingPlatform({
  plat,
  materials,
  corbelGeo,
  flagstoneGeo,
  worldSyncRef,
}: {
  plat: PlatformData;
  materials: TowerMaterials;
  corbelGeo: THREE.BufferGeometry;
  flagstoneGeo: THREE.BufferGeometry;
  worldSyncRef: React.MutableRefObject<WorldVisualSync>;
}) {
  const groupRef = useRef<THREE.Group>(null);

  // Merge slab + flagstones + corbels of this crumbling platform into 1 single draw call!
  const mergedCrumbleGeo = useMemo(() => {
    const parts: Array<{geo: THREE.BufferGeometry; matrix: THREE.Matrix4}> = [];
    const slab = createBeveledBalconyGeometry(
      plat.innerRadius,
      plat.outerRadius - 0.08,
      plat.arcSpan,
      Math.max(0.32, plat.thickness - 0.14),
    );
    const mSlab = new THREE.Matrix4().makeTranslation(0, -0.14, 0);
    parts.push({geo: slab, matrix: mSlab});

    const cols = Math.max(3, Math.round(plat.arcSpan * 4.5));
    const radSpan = plat.outerRadius - plat.innerRadius;
    const dummy = new THREE.Object3D();
    for (let row = 0; row < 2; row++) {
      const r = plat.innerRadius + radSpan * ((row + 0.52) / 2);
      for (let c = 0; c < cols; c++) {
        const f = (c + 0.5) / cols + (row % 2) * (0.5 / cols) - 0.5;
        if (Math.abs(f) > 0.49) continue;
        const a = f * plat.arcSpan * 0.95;
        const arcW = (plat.arcSpan * r) / cols;
        dummy.position.set(
          Math.sin(a) * r,
          ((c + row) % 3) * 0.004,
          Math.cos(a) * r,
        );
        dummy.rotation.set(0, a, 0);
        dummy.scale.set(arcW * 0.88, 1, (radSpan / 2) * 0.9);
        dummy.updateMatrix();
        parts.push({geo: flagstoneGeo, matrix: dummy.matrix.clone()});
      }
    }

    const n = Math.max(1, plat.corbelCount);
    const span = plat.arcSpan * 0.72;
    for (let i = 0; i < n; i++) {
      const a = n === 1 ? 0 : -span * 0.5 + (span * i) / (n - 1);
      dummy.position.set(
        Math.sin(a) * (TOWER_RADIUS - 0.14),
        -plat.thickness + 0.08,
        Math.cos(a) * (TOWER_RADIUS - 0.14),
      );
      dummy.rotation.set(0, a, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      parts.push({geo: corbelGeo, matrix: dummy.matrix.clone()});
    }

    const merged = mergeTransformedGeometries(parts, false);
    slab.dispose();
    return merged;
  }, [plat, corbelGeo, flagstoneGeo]);

  useEffect(() => () => mergedCrumbleGeo.dispose(), [mergedCrumbleGeo]);

  useFrame(({clock}) => {
    const grp = groupRef.current;
    if (!grp) return;
    const dy = plat.y - worldSyncRef.current.playerY;
    if (dy < -16 || dy > 24) {
      grp.visible = false;
      return;
    }
    const rt = worldSyncRef.current.crumbleMap.get(plat.id);
    if (!rt || rt.state === 'solid') {
      grp.visible = true;
      grp.position.set(0, plat.y, 0);
    } else if (rt.state === 'shaking') {
      grp.visible = true;
      const t = clock.getElapsedTime();
      grp.position.set(
        Math.sin(t * 58) * 0.09,
        plat.y + Math.cos(t * 47) * 0.05,
        Math.cos(t * 53) * 0.09,
      );
    } else {
      grp.visible = false;
    }
  });

  return (
    <group
      ref={groupRef}
      position={[0, plat.y, 0]}
      rotation={[0, plat.theta, 0]}>
      <mesh
        geometry={mergedCrumbleGeo}
        material={materials.crumbleStone}
        castShadow
        receiveShadow
      />
    </group>
  );
});

/** Oxidized brass grapple anchor mount with active emerald target reticle. */
const BrassGrappleAnchor = React.memo(function BrassGrappleAnchor({
  anchor,
  materials,
  worldSyncRef,
}: {
  anchor: GrappleAnchorData;
  materials: TowerMaterials;
  worldSyncRef: React.MutableRefObject<WorldVisualSync>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const reticleRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame(({clock}) => {
    const grp = groupRef.current;
    if (grp) {
      const dy = anchor.y - worldSyncRef.current.playerY;
      grp.visible = dy >= -14 && dy <= 22;
      if (!grp.visible) return;
    }
    const isTarget = worldSyncRef.current.activeGrappleId === anchor.id;
    const t = clock.getElapsedTime();
    if (reticleRef.current) {
      reticleRef.current.visible = isTarget;
      if (isTarget) {
        reticleRef.current.rotation.z = t * 2.8;
        const s = 1.0 + Math.sin(t * 9) * 0.14;
        reticleRef.current.scale.setScalar(s);
      }
    }
    if (ringRef.current) {
      ringRef.current.rotation.x = Math.sin(t * 2.2 + anchor.y) * 0.18;
    }
  });

  return (
    <group
      ref={groupRef}
      position={[
        Math.sin(anchor.theta) * anchor.radius,
        anchor.y,
        Math.cos(anchor.theta) * anchor.radius,
      ]}
      rotation={[0, anchor.theta, 0]}>
      <mesh
        position={[0, 0, -0.95]}
        rotation={[Math.PI / 2, 0, 0]}
        material={materials.iron}>
        <cylinderGeometry args={[0.1, 0.14, 1.9, 8]} />
      </mesh>
      <mesh ref={ringRef} position={[0, -0.3, 0]} material={materials.brass}>
        <torusGeometry args={[0.36, 0.095, 8, 16]} />
      </mesh>
      <mesh ref={reticleRef} position={[0, -0.25, 0.18]} visible={false}>
        <ringGeometry args={[0.62, 0.8, 20]} />
        <meshBasicMaterial
          color="#5effc0"
          side={THREE.DoubleSide}
          transparent
          opacity={0.92}
        />
      </mesh>
    </group>
  );
});

/** Pressurized upward-draft icy-blue steam vent with instanced rising volumetric mist plumes (3 draw calls total). */
const SteamVentProp = React.memo(function SteamVentProp({
  vent,
  materials,
  worldSyncRef,
}: {
  vent: SteamVentData;
  materials: TowerMaterials;
  worldSyncRef: React.MutableRefObject<WorldVisualSync>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const puffsInstRef = useRef<THREE.InstancedMesh>(null);

  useFrame(({clock}) => {
    const grp = groupRef.current;
    if (grp) {
      const dy = vent.y - worldSyncRef.current.playerY;
      grp.visible = dy >= -14 && dy <= 22;
      if (!grp.visible) return;
    }
    const inst = puffsInstRef.current;
    if (!inst) return;
    const t = clock.getElapsedTime();
    for (let i = 0; i < 6; i++) {
      const phase = (t * 1.45 + i / 6) % 1;
      const s = (0.25 + phase * 0.72) * Math.sin(phase * Math.PI);
      _dummyObj.position.set(
        Math.sin(t * 4 + i * 2) * 0.16 * phase,
        0.2 + phase * (vent.boostHeight * 0.92),
        Math.cos(t * 3.5 + i * 2) * 0.16 * phase,
      );
      _dummyObj.rotation.set(0, t + i, 0);
      _dummyObj.scale.set(s, s * 1.25, s);
      _dummyObj.updateMatrix();
      inst.setMatrixAt(i, _dummyObj.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  });

  return (
    <group
      ref={groupRef}
      position={[
        Math.sin(vent.theta) * vent.radius,
        vent.y,
        Math.cos(vent.theta) * vent.radius,
      ]}
      rotation={[0, vent.theta, 0]}>
      <mesh
        position={[0, 0.12, 0]}
        material={materials.corbelStone}
        receiveShadow>
        <cylinderGeometry args={[0.64, 0.74, 0.24, 10]} />
      </mesh>
      <mesh position={[0, 0.25, 0]} material={materials.steamGlow}>
        <cylinderGeometry args={[0.46, 0.46, 0.06, 12]} />
      </mesh>
      <instancedMesh
        ref={puffsInstRef}
        args={[undefined, undefined, 6]}
        frustumCulled={false}>
        <dodecahedronGeometry args={[0.52, 0]} />
        <meshBasicMaterial
          color="#bdf3ff"
          transparent
          opacity={0.44}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
});

/** Swinging iron-chain fiery brazier pendulum hazard (merged chain+bowl -> 2 draw calls + halo). */
const SwingingBrazier = React.memo(function SwingingBrazier({
  brazier,
  materials,
  worldSyncRef,
}: {
  brazier: BrazierData;
  materials: TowerMaterials;
  worldSyncRef: React.MutableRefObject<WorldVisualSync>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const pivotRef = useRef<THREE.Group>(null);

  const ironBodyGeo = useMemo(() => {
    const chain = new THREE.CylinderGeometry(
      0.045,
      0.045,
      brazier.chainLength,
      6,
    );
    const bowl = new THREE.CylinderGeometry(0.56, 0.34, 0.45, 8);
    const mChain = new THREE.Matrix4().makeTranslation(
      0,
      -brazier.chainLength * 0.5,
      0,
    );
    const mBowl = new THREE.Matrix4().makeTranslation(
      0,
      -brazier.chainLength,
      0,
    );
    const merged = mergeTransformedGeometries([
      {geo: chain, matrix: mChain},
      {geo: bowl, matrix: mBowl},
    ]);
    chain.dispose();
    bowl.dispose();
    return merged;
  }, [brazier.chainLength]);

  useEffect(() => () => ironBodyGeo.dispose(), [ironBodyGeo]);

  useFrame(({clock}) => {
    const grp = groupRef.current;
    if (grp) {
      const dy = brazier.pivotY - worldSyncRef.current.playerY;
      grp.visible = dy >= -14 && dy <= 22;
      if (!grp.visible) return;
    }
    if (!pivotRef.current) return;
    const t = clock.getElapsedTime();
    pivotRef.current.rotation.z =
      Math.sin(t * brazier.swingSpeed + brazier.phase) * brazier.swingAmplitude;
  });

  return (
    <group
      ref={groupRef}
      position={[
        Math.sin(brazier.theta) * brazier.radius,
        brazier.pivotY,
        Math.cos(brazier.theta) * brazier.radius,
      ]}
      rotation={[0, brazier.theta, 0]}>
      <group ref={pivotRef}>
        <mesh geometry={ironBodyGeo} material={materials.iron} />
        <mesh
          position={[0, -brazier.chainLength + 0.18, 0]}
          material={materials.wormMagma}>
          <dodecahedronGeometry args={[0.42, 0]} />
        </mesh>
        <sprite
          position={[0, -brazier.chainLength + 0.22, 0]}
          scale={[1.85, 1.85, 1]}
          material={materials.magmaHalo}
        />
      </group>
    </group>
  );
});

/** Tier Sanctuary Portal Core / Tier 20 Golden Summit Beacon (its stone archway is batched into static stonework!). */
const SanctuaryBeacon = React.memo(function SanctuaryBeacon({
  tier,
  theta,
  y,
  materials,
}: {
  tier: number;
  theta: number;
  y: number;
  materials: TowerMaterials;
}) {
  const beaconRef = useRef<THREE.Mesh>(null);
  const isSummit = tier >= TOTAL_TIERS;

  useFrame(({clock}) => {
    if (!beaconRef.current) return;
    const t = clock.getElapsedTime();
    beaconRef.current.rotation.y = t * 1.4;
    beaconRef.current.position.y = 1.65 + Math.sin(t * 2.8) * 0.18;
  });

  return (
    <group
      position={[
        Math.sin(theta) * (TOWER_RADIUS + 1.25),
        y,
        Math.cos(theta) * (TOWER_RADIUS + 1.25),
      ]}
      rotation={[0, theta, 0]}>
      <mesh ref={beaconRef} position={[0, 1.65, 0]}>
        <octahedronGeometry args={[isSummit ? 0.82 : 0.58, 0]} />
        <meshStandardMaterial
          color={isSummit ? '#ffe26a' : '#7affcf'}
          emissive={isSummit ? '#ffaa18' : '#2ef2a0'}
          emissiveIntensity={2.2}
          toneMapped={false}
          roughness={0.18}
          metalness={0.35}
        />
      </mesh>
      <sprite
        position={[0, 1.7, 0]}
        scale={isSummit ? [4.2, 4.2, 1] : [3.1, 3.1, 1]}
        material={isSummit ? materials.goldHalo : materials.emeraldHalo}
      />
      <mesh position={[0, 5.5, 0]}>
        <cylinderGeometry args={[0.45, 1.05, 11, 12, 1, true]} />
        <meshBasicMaterial
          color={isSummit ? '#ffd45e' : '#3bf5ae'}
          transparent
          opacity={0.18}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
});

const BRICK_BAND_HEIGHT = 8.0;

interface BrickInstanceEntry {
  matrix: THREE.Matrix4;
  color: string;
  y: number;
}

/** Static vertically-culled masonry brick band (uploaded ONCE on tier generation, zero per-frame matrix updates). */
const StaticBrickBand = React.memo(function StaticBrickBand({
  entries,
  bandMinY,
  bandMaxY,
  brickGeo,
  material,
  worldSyncRef,
}: {
  entries: BrickInstanceEntry[];
  bandMinY: number;
  bandMaxY: number;
  brickGeo: THREE.BufferGeometry;
  material: THREE.Material;
  worldSyncRef: React.MutableRefObject<WorldVisualSync>;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    for (let i = 0; i < entries.length; i++) {
      mesh.setMatrixAt(i, entries[i].matrix);
      _brickColor.set(entries[i].color);
      mesh.setColorAt(i, _brickColor);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.setUsage(THREE.StaticDrawUsage);
      mesh.instanceColor.needsUpdate = true;
    }
  }, [entries]);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const py = worldSyncRef.current.playerY;
    mesh.visible = bandMaxY >= py - 16 && bandMinY <= py + 24;
  });

  if (entries.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[brickGeo, material, entries.length]}
      castShadow={false}
      receiveShadow
      frustumCulled={false}
    />
  );
});

/** Static single-draw-call InstancedMesh uploaded ONCE on tier generation. */
const StaticInstancedStoneBatch = React.memo(function StaticInstancedStoneBatch({
  entries,
  geometry,
  material,
  castShadow = false,
}: {
  entries: BrickInstanceEntry[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow?: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    for (let i = 0; i < entries.length; i++) {
      mesh.setMatrixAt(i, entries[i].matrix);
      _brickColor.set(entries[i].color);
      mesh.setColorAt(i, _brickColor);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.setUsage(THREE.StaticDrawUsage);
      mesh.instanceColor.needsUpdate = true;
    }
  }, [entries]);

  if (entries.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, entries.length]}
      castShadow={castShadow}
      receiveShadow
      frustumCulled={false}
    />
  );
});

/**
 * Complete 3D Sculpted Procedural Tower Architecture Batched for Mobile 60 FPS (< 80 draw calls total!).
 * Batches ALL static tier stonework—staggered tower bricks, solid balcony slabs, chipped flagstones,
 * carved corbel brackets, ruined archways, alcove vaults, jambs, keystone arches, emerald runes,
 * mortar core, and additive glow halos—into shared static InstancedMesh / merged BufferGeometry buffers.
 */
export const TowerWorld = React.memo(function TowerWorld({
  tierData,
  materials,
  worldSyncRef,
}: {
  tierData: TowerTierData;
  materials: TowerMaterials;
  worldSyncRef: React.MutableRefObject<WorldVisualSync>;
}) {
  const coinsRef = useRef<THREE.InstancedMesh>(null);
  const halosPointsRef = useRef<THREE.Points>(null);
  const alcoveLightRef = useRef<THREE.PointLight>(null);

  const brickGeo = useMemo(() => createBeveledBrickGeometry(), []);
  const flagstoneGeo = useMemo(() => createChippedFlagstoneGeometry(), []);
  const voussoirGeo = useMemo(() => createBeveledVoussoirGeometry(), []);
  const corbelGeo = useMemo(() => createBeveledCorbelGeometry(), []);
  const vaultCeilingGeo = useMemo(
    () => createVaultedAlcoveCeilingGeometry(3.35, 1.05, 1.44),
    [],
  );
  const coinGeo = useMemo(() => {
    const g = new THREE.CylinderGeometry(0.36, 0.36, 0.1, 12);
    g.rotateX(Math.PI / 2);
    return g;
  }, []);

  useEffect(
    () => () => {
      brickGeo.dispose();
      flagstoneGeo.dispose();
      voussoirGeo.dispose();
      corbelGeo.dispose();
      vaultCeilingGeo.dispose();
      coinGeo.dispose();
    },
    [brickGeo, flagstoneGeo, voussoirGeo, corbelGeo, vaultCeilingGeo, coinGeo],
  );

  const shaftHeight = Math.max(58, tierData.goalY - tierData.baseY + 46);
  const shaftCenterY = tierData.baseY + shaftHeight * 0.5 - 22;
  const shaftBottomY = shaftCenterY - shaftHeight * 0.5;
  const shaftTopY = shaftCenterY + shaftHeight * 0.5;

  // Build ALL batched static stonework buffers ONCE per tier & dispose cleanly on tier unload!
  const batchedTier = useMemo(() => {
    const brickBandsMap = new Map<
      number,
      {minY: number; maxY: number; entries: BrickInstanceEntry[]}
    >();
    const pushBrick = (matrix: THREE.Matrix4, color: string, y: number) => {
      const key = Math.floor(y / BRICK_BAND_HEIGHT);
      let entry = brickBandsMap.get(key);
      if (!entry) {
        entry = {
          minY: key * BRICK_BAND_HEIGHT,
          maxY: (key + 1) * BRICK_BAND_HEIGHT,
          entries: [],
        };
        brickBandsMap.set(key, entry);
      }
      entry.entries.push({matrix, color, y});
    };

    const flagstoneEntries: BrickInstanceEntry[] = [];
    const corbelEntries: BrickInstanceEntry[] = [];
    const voussoirEntries: BrickInstanceEntry[] = [];
    const solidSlabParts: Array<{geo: THREE.BufferGeometry; matrix: THREE.Matrix4}> = [];
    const tempGeosToDispose: THREE.BufferGeometry[] = [];
    const crumblingPlatforms: PlatformData[] = [];

    const parentObj = new THREE.Object3D();
    const childObj = new THREE.Object3D();
    const archParentObj = new THREE.Object3D();
    const worldMat = new THREE.Matrix4();

    // 1. Tower shaft 3D staggered brick courses
    for (let i = 0; i < tierData.bricks.length; i++) {
      const b = tierData.bricks[i];
      childObj.position.set(
        Math.sin(b.theta) * b.radius,
        b.y,
        Math.cos(b.theta) * b.radius,
      );
      childObj.rotation.set(b.pitch, b.theta + b.yawJitter, b.roll);
      childObj.scale.set(b.scale[0], b.scale[1], b.scale[2]);
      childObj.updateMatrix();
      pushBrick(childObj.matrix.clone(), b.colorHex, b.y);
    }

    // Helper: append a monumental multi-stone archway's pillars (bricks) + 7 radial voussoirs into static batches
    const appendArchwayToBatches = (
      ax: number,
      ay: number,
      az: number,
      rotY: number,
    ) => {
      archParentObj.position.set(ax, ay, az);
      archParentObj.rotation.set(0, rotY, 0);
      archParentObj.scale.set(1, 1, 1);
      archParentObj.updateMatrix();

      const pillarCourses = [0.24, 0.72, 1.2, 1.68, 2.16];
      for (let idx = 0; idx < pillarCourses.length; idx++) {
        const py = pillarCourses[idx];
        const sx = idx === 0 ? 0.72 : 0.56;
        const sz = idx === 0 ? 0.74 : 0.58;

        childObj.position.set(
          -1.14 + (idx % 2) * 0.03,
          py,
          idx % 2 === 0 ? -0.004 : 0.004,
        );
        childObj.rotation.set(0, 0, 0);
        childObj.scale.set(sx, 0.45, sz);
        childObj.updateMatrix();
        worldMat.multiplyMatrices(archParentObj.matrix, childObj.matrix);
        pushBrick(
          worldMat.clone(),
          idx % 2 === 0 ? '#bda480' : '#cfb996',
          ay + py,
        );

        childObj.position.set(
          1.14 - (idx % 2) * 0.03,
          py,
          idx % 2 === 0 ? 0.004 : -0.004,
        );
        childObj.updateMatrix();
        worldMat.multiplyMatrices(archParentObj.matrix, childObj.matrix);
        pushBrick(
          worldMat.clone(),
          idx % 2 === 1 ? '#bda480' : '#cfb996',
          ay + py,
        );
      }

      // Impost capitals
      for (const side of [-1, 1]) {
        childObj.position.set(side * 1.14, 2.486, side * 0.005);
        childObj.rotation.set(0, 0, 0);
        childObj.scale.set(0.76, 0.24, 0.76);
        childObj.updateMatrix();
        worldMat.multiplyMatrices(archParentObj.matrix, childObj.matrix);
        pushBrick(worldMat.clone(), '#d2be9e', ay + 2.48);
      }

      // 7 radial beveled voussoirs + proud keystone
      const count = 7;
      const archR = 1.18;
      for (let i = 0; i < count; i++) {
        const a = Math.PI * (0.08 + (0.84 * i) / (count - 1));
        const isKey = i === Math.floor(count / 2);
        childObj.position.set(
          Math.cos(a) * archR,
          2.52 + Math.sin(a) * archR,
          isKey ? 0.008 : i % 2 === 0 ? -0.004 : 0.004,
        );
        childObj.rotation.set(0, 0, a - Math.PI / 2);
        childObj.scale.set(
          isKey ? 1.15 : 1,
          isKey ? 1.28 : 1,
          isKey ? 1.18 : 1,
        );
        childObj.updateMatrix();
        worldMat.multiplyMatrices(archParentObj.matrix, childObj.matrix);
        voussoirEntries.push({
          matrix: worldMat.clone(),
          color: isKey ? '#d6c29e' : '#b89f79',
          y: ay + 2.52,
        });
      }
    };

    // 2. Batch all solid balconies (slabs, flagstones, rim stones, corbels, archways)
    for (let pIdx = 0; pIdx < tierData.platforms.length; pIdx++) {
      const plat = tierData.platforms[pIdx];
      if (plat.kind === 'crumble') {
        crumblingPlatforms.push(plat);
        continue;
      }

      parentObj.position.set(0, plat.y, 0);
      parentObj.rotation.set(0, plat.theta, 0);
      parentObj.scale.set(1, 1, 1);
      parentObj.updateMatrix();

      // Structural under-slab merged into 1 single shadow-casting balcony geometry
      const slabGeo = createBeveledBalconyGeometry(
        plat.innerRadius,
        plat.outerRadius - 0.08,
        plat.arcSpan,
        Math.max(0.32, plat.thickness - 0.14),
      );
      tempGeosToDispose.push(slabGeo);
      childObj.position.set(0, -0.14, 0);
      childObj.rotation.set(0, 0, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
      solidSlabParts.push({geo: slabGeo, matrix: worldMat.clone()});

      // Chipped top flagstones -> shared flagstone InstancedMesh
      const cols = Math.max(3, Math.round(plat.arcSpan * 5.2));
      const radSpan = plat.outerRadius - plat.innerRadius;
      for (let row = 0; row < 2; row++) {
        const r = plat.innerRadius + radSpan * ((row + 0.52) / 2);
        const stagger = (row % 2) * (0.5 / cols);
        for (let c = 0; c < cols; c++) {
          const f = (c + 0.5) / cols + stagger - 0.5;
          if (Math.abs(f) > 0.49) continue;
          const a = f * plat.arcSpan * 0.96;
          const arcW = (plat.arcSpan * r) / cols;
          const microY = ((c * 3 + row * 5) % 4) * 0.004;
          const microR = ((c + row) % 3 - 1) * 0.005;
          const fr = r + microR;
          childObj.position.set(
            Math.sin(a) * fr,
            ((c + row * 2) % 3 === 0 ? -0.014 : 0.004) + microY,
            Math.cos(a) * fr,
          );
          childObj.rotation.set(
            0,
            a + (((c * 7 + row * 3) % 5) - 2) * 0.025,
            0,
          );
          childObj.scale.set(
            arcW * (0.88 + ((c + row) % 2) * 0.06),
            1,
            (radSpan / 2) * 0.9,
          );
          childObj.updateMatrix();
          worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
          flagstoneEntries.push({
            matrix: worldMat.clone(),
            color: (c + row) % 2 === 0 ? '#cdb794' : '#b79f7b',
            y: plat.y,
          });
        }
      }

      // Outer rim fascia stones -> shared brick InstancedMesh bands
      const rimCount = Math.max(4, Math.floor(plat.arcSpan * 7));
      for (let i = 0; i < rimCount; i++) {
        const f = (i + 0.5) / rimCount - 0.5;
        const a = f * plat.arcSpan * 0.94;
        const w = 0.62 + (i % 3) * 0.16;
        const h = 0.34 + (i % 2) * 0.12;
        const d = 0.48 + (i % 2) * 0.1;
        const r =
          plat.outerRadius - 0.2 + (i % 3 === 0 ? 0.1 : -0.02) + (i % 4) * 0.005;
        const tilt = ((i % 3) - 1) * 0.03;
        childObj.position.set(
          Math.sin(a) * r,
          -h * 0.62 - 0.06 + (i % 2) * 0.004,
          Math.cos(a) * r,
        );
        childObj.rotation.set(tilt, a, -tilt);
        childObj.scale.set(w, h, d);
        childObj.updateMatrix();
        worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
        pushBrick(
          worldMat.clone(),
          i % 2 === 0 ? '#baa17d' : '#ceb895',
          plat.y,
        );
      }

      // Carved stone corbel brackets -> shared corbel InstancedMesh
      const nCorb = Math.max(1, plat.corbelCount);
      const corbSpan = plat.arcSpan * 0.74;
      for (let i = 0; i < nCorb; i++) {
        const a =
          nCorb === 1 ? 0 : -corbSpan * 0.5 + (corbSpan * i) / (nCorb - 1);
        const r = TOWER_RADIUS - 0.14 + (i % 2) * 0.005;
        childObj.position.set(
          Math.sin(a) * r,
          -plat.thickness + 0.08,
          Math.cos(a) * r,
        );
        childObj.rotation.set(0, a, 0);
        childObj.scale.set(1, 1, 1);
        childObj.updateMatrix();
        worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
        corbelEntries.push({
          matrix: worldMat.clone(),
          color: '#937f64',
          y: plat.y,
        });
      }

      // Monumental ruined archway
      if (plat.hasArchway) {
        const archA = plat.theta + (plat.archOffsetAngle ?? 0);
        appendArchwayToBatches(
          Math.sin(archA) * (TOWER_RADIUS + 1.18),
          plat.y,
          Math.cos(archA) * (TOWER_RADIUS + 1.18),
          archA + Math.PI / 2,
        );
      }
    }

    // Sanctuary gate archway batched into static stonework too!
    appendArchwayToBatches(
      Math.sin(tierData.goalTheta) * (TOWER_RADIUS + 1.25),
      tierData.goalY,
      Math.cos(tierData.goalTheta) * (TOWER_RADIUS + 1.25),
      tierData.goalTheta,
    );

    // 3. Batch ALL Recessed Emerald Safe Alcoves (interior stone pockets + runes + jambs + keystone arches)
    const alcoveInteriorParts: Array<{geo: THREE.BufferGeometry; matrix: THREE.Matrix4}> = [];
    const alcoveRuneParts: Array<{geo: THREE.BufferGeometry; matrix: THREE.Matrix4}> = [];
    const staticHaloSpecs: Array<{x: number; y: number; z: number; color: string}> = [];

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const floorRingGeo = new THREE.RingGeometry(0.68, 0.84, 24);
    const diamondRingGeo = new THREE.RingGeometry(0.32, 0.44, 4);
    tempGeosToDispose.push(unitBox, floorRingGeo, diamondRingGeo);

    for (let aIdx = 0; aIdx < tierData.alcoves.length; aIdx++) {
      const a = tierData.alcoves[aIdx];
      const clearW = a.width;
      const halfW = clearW * 0.5;
      const depth = a.depth;
      const archRise = 1.05;
      const springY = a.height - archRise;

      parentObj.position.set(
        Math.sin(a.theta) * TOWER_RADIUS,
        a.y,
        Math.cos(a.theta) * TOWER_RADIUS,
      );
      parentObj.rotation.set(0, a.theta, 0);
      parentObj.scale.set(1, 1, 1);
      parentObj.updateMatrix();

      // Interior floor, side walls, back wall & vaulted ceiling -> 1 merged alcove interior mesh!
      const pushInteriorBox = (
        px: number,
        py: number,
        pz: number,
        sx: number,
        sy: number,
        sz: number,
      ) => {
        childObj.position.set(px, py, pz);
        childObj.rotation.set(0, 0, 0);
        childObj.scale.set(sx, sy, sz);
        childObj.updateMatrix();
        worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
        alcoveInteriorParts.push({geo: unitBox, matrix: worldMat.clone()});
      };

      pushInteriorBox(0, -0.11, -depth * 0.36, clearW + 0.65, 0.23, depth + 0.92);
      pushInteriorBox(-(halfW + 0.14), springY * 0.5 + 0.25, -depth * 0.56, 0.32, springY + 0.6, depth + 0.56);
      pushInteriorBox(halfW + 0.14, springY * 0.5 + 0.25, -depth * 0.56, 0.32, springY + 0.6, depth + 0.56);
      pushInteriorBox(0, a.height * 0.5 + 0.15, -(depth + 0.14), clearW + 0.72, a.height + 0.65, 0.28);

      // Barrel vault ceiling
      childObj.position.set(0, springY, 0.28);
      childObj.rotation.set(0, 0, 0);
      childObj.scale.set(1, 1, 1);
      childObj.updateMatrix();
      worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
      alcoveInteriorParts.push({geo: vaultCeilingGeo, matrix: worldMat.clone()});

      // Soft emerald sanctuary runes (threshold, floor ring, back wall bars, diamond crest, jamb inlays, keystone gem)
      const pushRune = (
        geo: THREE.BufferGeometry,
        px: number,
        py: number,
        pz: number,
        rx: number,
        ry: number,
        rz: number,
        sx: number,
        sy: number,
        sz: number,
      ) => {
        childObj.position.set(px, py, pz);
        childObj.rotation.set(rx, ry, rz);
        childObj.scale.set(sx, sy, sz);
        childObj.updateMatrix();
        worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
        alcoveRuneParts.push({geo, matrix: worldMat.clone()});
      };

      pushRune(unitBox, 0, 0.02, 0.24, 0, 0, 0, clearW - 0.12, 0.03, 0.11);
      pushRune(floorRingGeo, 0, 0.028, -depth * 0.44, -Math.PI / 2, 0, 0, 1, 1, 1);
      pushRune(unitBox, -0.96, 1.32, -(depth - 0.018), 0, 0, 0, 0.075, 1.85, 0.05);
      pushRune(unitBox, 0.96, 1.32, -(depth - 0.018), 0, 0, 0, 0.075, 1.85, 0.05);
      pushRune(unitBox, 0, 2.28, -(depth - 0.026), 0, 0, 0, 1.98, 0.075, 0.05);
      pushRune(diamondRingGeo, 0, 1.45, -(depth - 0.034), 0, 0, Math.PI / 4, 1, 1, 1);
      pushRune(unitBox, -(halfW + 0.02), springY * 0.52, 0.34, 0, 0, 0, 0.075, springY - 0.32, 0.075);
      pushRune(unitBox, halfW + 0.02, springY * 0.52, 0.34, 0, 0, 0, 0.075, springY - 0.32, 0.075);
      pushRune(unitBox, 0, springY + archRise + 0.28, 0.61, 0, 0, Math.PI / 4, 0.24, 0.24, 0.1);

      // Static emerald alcove glow halos into the batched Points system
      const haloPos = new THREE.Vector3();
      haloPos.set(0, 1.45, -(depth - 0.16)).applyMatrix4(parentObj.matrix);
      staticHaloSpecs.push({x: haloPos.x, y: haloPos.y, z: haloPos.z, color: '#34f5a8'});
      haloPos.set(0, springY + archRise + 0.28, 0.68).applyMatrix4(parentObj.matrix);
      staticHaloSpecs.push({x: haloPos.x, y: haloPos.y, z: haloPos.z, color: '#34f5a8'});

      // Entrance sill & jamb blocks -> shared brick bands
      childObj.position.set(0, -0.055, 0.365);
      childObj.rotation.set(0, 0, 0);
      childObj.scale.set(clearW + 1.15, 0.16, 0.46);
      childObj.updateMatrix();
      worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
      pushBrick(worldMat.clone(), '#d2be9e', a.y);

      const jambCourses = [0.3, 0.86, 1.42, 1.98];
      for (let idx = 0; idx < jambCourses.length; idx++) {
        const jy = jambCourses[idx];
        const sx = idx === 0 ? 0.66 : 0.56;
        for (const side of [-1, 1]) {
          childObj.position.set(
            side * (halfW + 0.25),
            jy,
            -0.08 + (idx % 2 === 0 ? side * 0.005 : -side * 0.005),
          );
          childObj.rotation.set(0, 0, 0);
          childObj.scale.set(sx, 0.54, 0.92);
          childObj.updateMatrix();
          worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
          pushBrick(
            worldMat.clone(),
            (idx + (side > 0 ? 1 : 0)) % 2 === 0 ? '#d2be9e' : '#bda480',
            a.y + jy,
          );
        }
      }

      for (const side of [-1, 1]) {
        childObj.position.set(side * (halfW + 0.25), springY - 0.04, 0.025);
        childObj.rotation.set(0, 0, 0);
        childObj.scale.set(0.74, 0.24, 1.02);
        childObj.updateMatrix();
        worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
        pushBrick(worldMat.clone(), '#d2be9e', a.y + springY);
      }

      // 9-stone beveled keystone arch -> shared voussoir InstancedMesh
      const vCount = 9;
      const rx = halfW + 0.24;
      const ry = archRise + 0.24;
      for (let i = 0; i < vCount; i++) {
        const ang = Math.PI * (0.06 + (0.88 * i) / (vCount - 1));
        const isKey = i === Math.floor(vCount / 2);
        const nx = Math.cos(ang) / rx;
        const ny = Math.sin(ang) / ry;
        childObj.position.set(
          Math.cos(ang) * rx,
          springY + Math.sin(ang) * ry,
          0.16 + (isKey ? 0.068 : i % 2 === 0 ? -0.005 : 0.005),
        );
        childObj.rotation.set(0, 0, Math.atan2(ny, nx) - Math.PI / 2);
        childObj.scale.set(
          isKey ? 1.34 : 1.18,
          isKey ? 1.48 : 1.15,
          isKey ? 1.38 : 1.16,
        );
        childObj.updateMatrix();
        worldMat.multiplyMatrices(parentObj.matrix, childObj.matrix);
        voussoirEntries.push({
          matrix: worldMat.clone(),
          color: isKey ? '#d6c29e' : '#baa17d',
          y: a.y + springY,
        });
      }
    }

    // Steam vent halos into the batched Points system
    for (let i = 0; i < tierData.steamVents.length; i++) {
      const v = tierData.steamVents[i];
      staticHaloSpecs.push({
        x: Math.sin(v.theta) * v.radius,
        y: v.y + 0.55,
        z: Math.cos(v.theta) * v.radius,
        color: '#80ecff',
      });
    }

    // 4. Merge carved dark-mortar inner core bands into ONE single mesh
    const mortarParts: Array<{geo: THREE.BufferGeometry; matrix: THREE.Matrix4}> = [];
    const sortedAlcoves = [...tierData.alcoves].sort((a, b) => a.y - b.y);
    let cursorY = shaftBottomY;
    const addMortarBand = (y0: number, y1: number, tStart: number, tLen: number) => {
      if (y1 <= y0 + 0.05) return;
      const g = new THREE.CylinderGeometry(
        TOWER_RADIUS - 0.24,
        TOWER_RADIUS - 0.24,
        y1 - y0,
        24,
        1,
        false,
        tStart,
        tLen,
      );
      tempGeosToDispose.push(g);
      mortarParts.push({
        geo: g,
        matrix: new THREE.Matrix4().makeTranslation(0, (y0 + y1) * 0.5, 0),
      });
    };
    for (let i = 0; i < sortedAlcoves.length; i++) {
      const a = sortedAlcoves[i];
      const cutBot = Math.max(cursorY, a.y - 0.08);
      const cutTop = Math.min(shaftTopY, a.y + a.height + 0.16);
      addMortarBand(cursorY, cutBot, 0, Math.PI * 2);
      const halfOpen = Math.asin(
        Math.min(0.92, (a.width * 0.5 + 0.14) / TOWER_RADIUS),
      );
      addMortarBand(cutBot, cutTop, a.theta + halfOpen, Math.PI * 2 - halfOpen * 2);
      cursorY = Math.max(cursorY, cutTop);
    }
    addMortarBand(cursorY, shaftTopY, 0, Math.PI * 2);

    const mergedMortarGeo = mergeTransformedGeometries(mortarParts, false);
    const mergedSlabsGeo = mergeTransformedGeometries(solidSlabParts, false);
    const mergedAlcoveInteriorGeo = mergeTransformedGeometries(alcoveInteriorParts, false);
    const mergedAlcoveRunesGeo = mergeTransformedGeometries(alcoveRuneParts, false);

    // Batched Points geometry for ALL coin halos (first N points) + ALL static alcove/steam halos!
    const totalHalos = tierData.coins.length + staticHaloSpecs.length;
    const haloPositions = new Float32Array(Math.max(1, totalHalos) * 3);
    const haloColors = new Float32Array(Math.max(1, totalHalos) * 3);
    const cTmp = new THREE.Color('#ffd452');
    for (let i = 0; i < tierData.coins.length; i++) {
      const c = tierData.coins[i];
      haloPositions[i * 3] = Math.sin(c.theta) * c.radius;
      haloPositions[i * 3 + 1] = c.y;
      haloPositions[i * 3 + 2] = Math.cos(c.theta) * c.radius;
      haloColors[i * 3] = cTmp.r;
      haloColors[i * 3 + 1] = cTmp.g;
      haloColors[i * 3 + 2] = cTmp.b;
    }
    for (let i = 0; i < staticHaloSpecs.length; i++) {
      const s = staticHaloSpecs[i];
      const idx = tierData.coins.length + i;
      cTmp.set(s.color);
      haloPositions[idx * 3] = s.x;
      haloPositions[idx * 3 + 1] = s.y;
      haloPositions[idx * 3 + 2] = s.z;
      haloColors[idx * 3] = cTmp.r;
      haloColors[idx * 3 + 1] = cTmp.g;
      haloColors[idx * 3 + 2] = cTmp.b;
    }
    const batchedHalosGeo = new THREE.BufferGeometry();
    batchedHalosGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(haloPositions, 3),
    );
    batchedHalosGeo.setAttribute(
      'color',
      new THREE.BufferAttribute(haloColors, 3),
    );

    // Cleanly dispose temporary building geometries right after merging
    for (let i = 0; i < tempGeosToDispose.length; i++) {
      tempGeosToDispose[i].dispose();
    }

    return {
      brickBands: Array.from(brickBandsMap.entries()).map(([key, val]) => ({
        key,
        ...val,
      })),
      flagstoneEntries,
      corbelEntries,
      voussoirEntries,
      crumblingPlatforms,
      mergedMortarGeo,
      mergedSlabsGeo,
      mergedAlcoveInteriorGeo,
      mergedAlcoveRunesGeo,
      batchedHalosGeo,
      totalHalos,
    };
  }, [tierData, vaultCeilingGeo, shaftBottomY, shaftTopY]);

  // Dispose merged tier geometries cleanly whenever tier unloads
  useEffect(
    () => () => {
      batchedTier.mergedMortarGeo.dispose();
      batchedTier.mergedSlabsGeo.dispose();
      batchedTier.mergedAlcoveInteriorGeo.dispose();
      batchedTier.mergedAlcoveRunesGeo.dispose();
      batchedTier.batchedHalosGeo.dispose();
    },
    [batchedTier],
  );

  useFrame(({clock}) => {
    const t = clock.getElapsedTime();
    const sync = worldSyncRef.current;

    // Spin & bob collectible gold coins + sync coin halo positions in the single Points buffer
    if (coinsRef.current) {
      const posAttr = halosPointsRef.current
        ? (halosPointsRef.current.geometry.getAttribute(
            'position',
          ) as THREE.BufferAttribute)
        : null;
      for (let i = 0; i < tierData.coins.length; i++) {
        const c = tierData.coins[i];
        if (sync.collectedCoins.has(c.id)) {
          _dummyObj.position.set(0, -999, 0);
          _dummyObj.scale.setScalar(0.001);
          if (posAttr) posAttr.setXYZ(i, 0, -999, 0);
        } else {
          const cx = Math.sin(c.theta) * c.radius;
          const cy = c.y + Math.sin(t * 3.4 + i) * 0.14;
          const cz = Math.cos(c.theta) * c.radius;
          _dummyObj.position.set(cx, cy, cz);
          _dummyObj.rotation.set(0, t * 2.4 + i * 0.7, 0);
          _dummyObj.scale.setScalar(1);
          if (posAttr) posAttr.setXYZ(i, cx, cy, cz);
        }
        _dummyObj.updateMatrix();
        coinsRef.current.setMatrixAt(i, _dummyObj.matrix);
      }
      coinsRef.current.instanceMatrix.needsUpdate = true;
      if (posAttr) posAttr.needsUpdate = true;
    }

    // Single pooled dynamic PointLight for nearest emerald alcove (Light #1 of 2 scene PointLights)
    if (alcoveLightRef.current && tierData.alcoves.length > 0) {
      let best = tierData.alcoves[0];
      let bestDist = Infinity;
      for (let i = 0; i < tierData.alcoves.length; i++) {
        const a = tierData.alcoves[i];
        const dy = Math.abs(a.y - sync.playerY);
        if (dy < bestDist) {
          bestDist = dy;
          best = a;
        }
      }
      alcoveLightRef.current.position.set(
        Math.sin(best.theta) * (TOWER_RADIUS + 0.25),
        best.y + 2.0,
        Math.cos(best.theta) * (TOWER_RADIUS + 0.25),
      );
      alcoveLightRef.current.intensity = 28 + Math.sin(t * 2.8) * 3.5;
    }
  });

  return (
    <group>
      {/* Recessed Physics Core Collider (behind alcove back walls) + 1 Merged Dark-Mortar Mesh */}
      <RigidBody type="fixed" colliders={false} position={[0, shaftCenterY, 0]}>
        <CylinderCollider args={[shaftHeight * 0.5, TOWER_RADIUS - 1.12]} />
      </RigidBody>
      <mesh
        geometry={batchedTier.mergedMortarGeo}
        material={materials.mortarCore}
        receiveShadow
      />

      {/* Vertically-Culled Static 3D Beveled Brick Bands (Tower Shaft + Rim Fascia + Jambs + Arch Pillars) */}
      {batchedTier.brickBands.map((band) => (
        <StaticBrickBand
          key={`bb-${band.key}`}
          entries={band.entries}
          bandMinY={band.minY}
          bandMaxY={band.maxY}
          brickGeo={brickGeo}
          material={materials.brickCourse}
          worldSyncRef={worldSyncRef}
        />
      ))}

      {/* 1 Merged Shadow-Casting Balcony Structural Slab Mesh (ALL solid balconies in 1 draw call!) */}
      <mesh
        geometry={batchedTier.mergedSlabsGeo}
        material={materials.corbelStone}
        castShadow
        receiveShadow
      />

      {/* 1 Static InstancedMesh for ALL Chipped Balcony Flagstone Pavers */}
      <StaticInstancedStoneBatch
        entries={batchedTier.flagstoneEntries}
        geometry={flagstoneGeo}
        material={materials.brickCourse}
      />

      {/* 1 Static InstancedMesh for ALL Carved Corbel Support Brackets */}
      <StaticInstancedStoneBatch
        entries={batchedTier.corbelEntries}
        geometry={corbelGeo}
        material={materials.brickCourse}
      />

      {/* 1 Static InstancedMesh for ALL Radial Voussoir Arch Stones & Keystones */}
      <StaticInstancedStoneBatch
        entries={batchedTier.voussoirEntries}
        geometry={voussoirGeo}
        material={materials.brickCourse}
      />

      {/* 1 Merged Recessed Alcove Interior Pocket Mesh + 1 Merged Emerald Sanctuary Rune Mesh */}
      <mesh
        geometry={batchedTier.mergedAlcoveInteriorGeo}
        material={materials.alcoveInteriorStone}
        receiveShadow
      />
      <mesh
        geometry={batchedTier.mergedAlcoveRunesGeo}
        material={materials.emeraldRuneSoft}
      />

      {/* Dynamic Crumbling Bridges (only 1-3 per tier) */}
      {batchedTier.crumblingPlatforms.map((plat) => (
        <CrumblingPlatform
          key={plat.id}
          plat={plat}
          materials={materials}
          corbelGeo={corbelGeo}
          flagstoneGeo={flagstoneGeo}
          worldSyncRef={worldSyncRef}
        />
      ))}

      {/* Brass Grapple Anchors */}
      {tierData.grapples.map((anchor) => (
        <BrassGrappleAnchor
          key={anchor.id}
          anchor={anchor}
          materials={materials}
          worldSyncRef={worldSyncRef}
        />
      ))}

      {/* Pressurized Icy-Blue Steam Vents */}
      {tierData.steamVents.map((vent) => (
        <SteamVentProp
          key={vent.id}
          vent={vent}
          materials={materials}
          worldSyncRef={worldSyncRef}
        />
      ))}

      {/* Swinging Iron-Chain Braziers */}
      {tierData.braziers.map((brazier) => (
        <SwingingBrazier
          key={brazier.id}
          brazier={brazier}
          materials={materials}
          worldSyncRef={worldSyncRef}
        />
      ))}

      {/* Tier Sanctuary Beacon / Tier 20 Summit Crown */}
      <SanctuaryBeacon
        tier={tierData.tier}
        theta={tierData.goalTheta}
        y={tierData.goalY}
        materials={materials}
      />

      {/* Collectible Spinning Gold Coins (1 InstancedMesh) + 1 Batched Additive Glow Points System */}
      {tierData.coins.length > 0 && (
        <instancedMesh
          ref={coinsRef}
          args={[coinGeo, materials.goldCoin, tierData.coins.length]}
          castShadow={false}
          frustumCulled={false}
        />
      )}
      {batchedTier.totalHalos > 0 && (
        <points
          ref={halosPointsRef}
          geometry={batchedTier.batchedHalosGeo}
          material={materials.batchedHaloPoints}
          frustumCulled={false}
        />
      )}

      {/* Pooled Emerald Alcove Light (Light #1 of 2 scene PointLights; #2 is Giant Worm's maw) */}
      <pointLight
        ref={alcoveLightRef}
        color="#4cf2be"
        intensity={28}
        distance={13}
        decay={1.35}
        castShadow={false}
      />

      {/* Interactive Masonry Breach Telegraph */}
      <MasonryBreachFissure materials={materials} worldSyncRef={worldSyncRef} />
    </group>
  );
});

const PEBBLE_COUNT = 22;
const _pebbleDummy = new THREE.Object3D();

interface PebbleGrain {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  size: number;
}

const MasonryBreachFissure = React.memo(function MasonryBreachFissure({
  materials,
  worldSyncRef,
}: {
  materials: TowerMaterials;
  worldSyncRef: React.MutableRefObject<WorldVisualSync>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const glowGroupRef = useRef<THREE.Group>(null);
  const dustRef = useRef<THREE.Mesh>(null);
  const pebblesRef = useRef<THREE.InstancedMesh>(null);

  const grainsRef = useRef<PebbleGrain[]>(
    Array.from({length: PEBBLE_COUNT}, () => ({
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      size: 0.12,
    })),
  );
  const cursorRef = useRef(0);
  const accumRef = useRef(0);
  const pebblesActiveRef = useRef(true);

  // Merge all 6 shattered masonry rim stones & 4 magma fissure bars into 2 single meshes!
  const {crackGeo, magmaGeo} = useMemo(() => {
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();
    const stones = [
      {pos: [-0.92, 0.72, 0.14], rot: [0.1, 0.2, 0.42], scale: [0.55, 0.34, 0.34]},
      {pos: [0.88, 0.65, 0.144], rot: [-0.1, -0.2, -0.38], scale: [0.52, 0.32, 0.32]},
      {pos: [-1.02, -0.45, 0.128], rot: [0.15, 0.1, -0.32], scale: [0.5, 0.36, 0.3]},
      {pos: [0.95, -0.58, 0.132], rot: [-0.12, -0.15, 0.28], scale: [0.58, 0.34, 0.32]},
      {pos: [0.05, 1.18, 0.116], rot: [0.22, 0, 0.08], scale: [0.78, 0.32, 0.3]},
      {pos: [-0.08, -1.12, 0.12], rot: [-0.2, 0, -0.06], scale: [0.74, 0.3, 0.28]},
    ];
    const crackParts = stones.map((s) => {
      dummy.position.set(s.pos[0], s.pos[1], s.pos[2]);
      dummy.rotation.set(s.rot[0], s.rot[1], s.rot[2]);
      dummy.scale.set(s.scale[0], s.scale[1], s.scale[2]);
      dummy.updateMatrix();
      return {geo: unitBox, matrix: dummy.matrix.clone()};
    });
    const cGeo = mergeTransformedGeometries(crackParts, false);

    const bars = [
      {z: 0, rz: 0.35, sx: 0.16, sy: 2.35},
      {z: 0.008, rz: -0.78, sx: 0.14, sy: 2.05},
      {z: 0.016, rz: 1.32, sx: 0.12, sy: 1.85},
    ];
    const barParts = bars.map((b) => {
      dummy.position.set(0, 0, b.z);
      dummy.rotation.set(0, 0, b.rz);
      dummy.scale.set(b.sx, b.sy, 0.05);
      dummy.updateMatrix();
      return {geo: unitBox, matrix: dummy.matrix.clone()};
    });
    const mGeo = mergeTransformedGeometries(barParts, false);
    unitBox.dispose();
    return {crackGeo: cGeo, magmaGeo: mGeo};
  }, []);

  useEffect(
    () => () => {
      crackGeo.dispose();
      magmaGeo.dispose();
    },
    [crackGeo, magmaGeo],
  );

  useFrame(({clock}, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.getElapsedTime();
    const breach = worldSyncRef.current.breach;

    if (groupRef.current) {
      groupRef.current.visible = breach.active;
      if (breach.active) {
        const vib = Math.sin(t * 52) * 0.045 * breach.intensity;
        groupRef.current.position.set(
          Math.sin(breach.theta) * (TOWER_RADIUS + 0.12),
          breach.y + vib,
          Math.cos(breach.theta) * (TOWER_RADIUS + 0.12),
        );
        groupRef.current.rotation.set(0, breach.theta, 0);
        const s = 0.65 + breach.intensity * 0.55;
        groupRef.current.scale.set(s, s, 1);
      }
    }

    if (glowGroupRef.current && breach.active) {
      const pulse = 0.85 + Math.sin(t * 24) * 0.2 + breach.intensity * 0.35;
      glowGroupRef.current.scale.set(pulse, pulse, 1);
    }

    if (dustRef.current && breach.active) {
      dustRef.current.rotation.z = t * 1.4;
      const ds = 0.75 + breach.intensity * 1.2 + Math.sin(t * 9) * 0.15;
      dustRef.current.scale.set(ds, ds, ds);
    }

    const grains = grainsRef.current;
    if (breach.active) {
      pebblesActiveRef.current = true;
      accumRef.current += dt * (18 + breach.intensity * 24);
      const bx = Math.sin(breach.theta) * (TOWER_RADIUS + 0.4);
      const bz = Math.cos(breach.theta) * (TOWER_RADIUS + 0.4);
      while (accumRef.current >= 1) {
        accumRef.current -= 1;
        const g = grains[cursorRef.current];
        cursorRef.current = (cursorRef.current + 1) % PEBBLE_COUNT;
        const tanX = Math.cos(breach.theta);
        const tanZ = -Math.sin(breach.theta);
        const spread = (Math.random() - 0.5) * 1.9;
        g.x = bx + tanX * spread;
        g.y = breach.y + (Math.random() - 0.5) * 1.6;
        g.z = bz + tanZ * spread;
        g.vx =
          Math.sin(breach.theta) * (1.2 + Math.random() * 2.2) +
          tanX * (Math.random() - 0.5) * 2;
        g.vy = 0.6 + Math.random() * 1.8;
        g.vz =
          Math.cos(breach.theta) * (1.2 + Math.random() * 2.2) +
          tanZ * (Math.random() - 0.5) * 2;
        g.life = 1.2 + Math.random() * 0.6;
        g.size = 0.09 + Math.random() * 0.16;
      }
    }

    if (pebblesRef.current && pebblesActiveRef.current) {
      let anyAlive = false;
      for (let i = 0; i < PEBBLE_COUNT; i++) {
        const g = grains[i];
        if (g.life > 0) {
          anyAlive = true;
          g.life -= dt;
          g.vy -= 18 * dt;
          g.x += g.vx * dt;
          g.y += g.vy * dt;
          g.z += g.vz * dt;
          _pebbleDummy.position.set(g.x, g.y, g.z);
          _pebbleDummy.rotation.set(t * 7 + i, t * 5 + i, i);
          _pebbleDummy.scale.setScalar(g.size);
        } else {
          _pebbleDummy.position.set(0, -999, 0);
          _pebbleDummy.scale.setScalar(0.001);
        }
        _pebbleDummy.updateMatrix();
        pebblesRef.current.setMatrixAt(i, _pebbleDummy.matrix);
      }
      pebblesRef.current.instanceMatrix.needsUpdate = true;
      pebblesActiveRef.current = anyAlive || breach.active;
    }
  });

  return (
    <>
      <group ref={groupRef} visible={false}>
        <mesh position={[0, 0, 0.04]} material={materials.darkStone}>
          <circleGeometry args={[1.15, 7]} />
        </mesh>
        <group ref={glowGroupRef} position={[0, 0, 0.084]}>
          <mesh geometry={magmaGeo} material={materials.wormMagma} />
          <sprite
            position={[0, 0, 0.28]}
            scale={[3.8, 3.8, 1]}
            material={materials.magmaHalo}
          />
        </group>
        <mesh geometry={crackGeo} material={materials.crumbleStone} />
        <mesh ref={dustRef} position={[0, 0, 0.34]}>
          <dodecahedronGeometry args={[0.9, 0]} />
          <meshBasicMaterial
            color="#cbb797"
            transparent
            opacity={0.34}
            depthWrite={false}
          />
        </mesh>
      </group>

      <instancedMesh
        ref={pebblesRef}
        args={[undefined, undefined, PEBBLE_COUNT]}
        material={materials.corbelStone}
        castShadow={false}
        frustumCulled={false}>
        <dodecahedronGeometry args={[1, 0]} />
      </instancedMesh>
    </>
  );
});
