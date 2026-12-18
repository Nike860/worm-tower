import {Canvas, useFrame, useThree} from '@react-three/fiber';
import {Physics, RigidBody, type RapierRigidBody} from '@react-three/rapier';
import type {MutableRefObject} from 'react';
import React, {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import {
  ClimberCharacter,
  type ClimberVisualRef,
} from './components/ClimberCharacter';
import {GiantWorm, type WormRuntimeState} from './components/GiantWorm';
import {
  GoldenHourAtmosphere,
  TowerWorld,
  type CrumbleRuntime,
  type WorldVisualSync,
} from './components/TowerWorld';
import {
  ALCOVE_DEPTH_RADIUS,
  getConfig,
  PLAYER_ORBIT_RADIUS,
  TOTAL_TIERS,
  TOWER_RADIUS,
} from './constants';
import {type InputSnapshot, useInput} from './input';
import {createGoldenHourEnvironment, createTowerMaterials} from './materials';
import {
  getEffectiveStats,
  type PlayerProgression,
} from './progression';
import {approach, shapeStick, type TouchState} from './TouchControls';
import {generateTowerTier, wrapAngleDelta} from './towerGenerator';
import type {
  AlcoveData,
  GrappleAnchorData,
  HudTelemetry,
  PlatformData,
  TowerTierData,
  WormVariant,
} from './types';
import {isBodyAlive} from './utils';
import {gameAudio, type GameState, usePageVisibility} from './utils/helper';

declare interface PlaygroundWindow extends Window {
  __PLAYGROUND_RENDER_ON_CAPTURE__?: boolean;
  __PLAYGROUND_WRAP_WEBGL_RENDERER__?: unknown;
}

const CANVAS_CAMERA = {
  fov: 44,
  near: 0.5,
  far: 180,
  position: [0, 5.5, 16.5] as [number, number, number],
};

const CANVAS_RESIZE = {
  scroll: false,
  debounce: {scroll: 50, resize: 16},
};

const CANVAS_DPR: [number, number] = [1, 1.75];

// Scratch objects allocated once outside useFrame (zero GC churn)
const _camDesired = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _sunFocus = new THREE.Vector3();
const _tetherStart = new THREE.Vector3();
const _tetherEnd = new THREE.Vector3();
const _tetherMid = new THREE.Vector3();
const _tetherDir = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);
const _tetherQuat = new THREE.Quaternion();
const _burstDummy = new THREE.Object3D();

interface DebrisParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  life: number;
  scale: number;
}

interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
}

const MAX_SPARKS = 48;
const MAX_DEBRIS = 32;

function getWormVariantForTier(tier: number): WormVariant {
  if (tier >= 12) return 'twin';
  if (tier >= 6) return 'armored';
  return 'stone';
}

/**
 * Sets up controlled Golden-Hour IBL PMREM Environment Map + Glowing Golden-Amber Horizon Fog.
 * Never disposes/recreates on resize; cleanly regenerates only if WebGL context is lost and restored.
 */
function GoldenHourIBL() {
  const {gl, scene} = useThree();

  useEffect(() => {
    let envTex: THREE.Texture | null = null;
    const applyEnvironment = () => {
      if (envTex) {
        envTex.dispose();
        envTex = null;
      }
      envTex = createGoldenHourEnvironment(gl);
      scene.environment = envTex;
      (
        scene as THREE.Scene & {environmentIntensity?: number}
      ).environmentIntensity = 0.38;
      scene.fog = new THREE.FogExp2(getConfig('backgroundColor'), 0.0125);
    };

    applyEnvironment();

    const canvas = gl?.domElement;
    const handleContextRestored = () => {
      applyEnvironment();
    };
    if (canvas && typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextrestored', handleContextRestored);
    }

    return () => {
      if (canvas && typeof canvas.removeEventListener === 'function') {
        canvas.removeEventListener(
          'webglcontextrestored',
          handleContextRestored,
        );
      }
      scene.environment = null;
      if (envTex) {
        envTex.dispose();
        envTex = null;
      }
    };
  }, [gl, scene]);

  return null;
}

/**
 * Bulletproof native canvas sizing & WebGL context guard (direct WebGLRenderer, zero EffectComposer).
 * Sizes the canvas cleanly via ResizeObserver on the root container—skipping any frame where
 * width < 10 || height < 10—caps pixel ratio to <= 2, never recreates the renderer/textures/geometries,
 * and handles webglcontextlost / webglcontextrestored cleanly without flashing black.
 */
function ViewportSyncController({
  containerRef,
  onContextLostChange,
}: {
  containerRef: React.RefObject<HTMLDivElement>;
  onContextLostChange: (lost: boolean) => void;
}) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const setR3fSize = useThree((s) => s.setSize);
  const invalidate = useThree((s) => s.invalidate);

  const lastValidRef = useRef({w: 0, h: 0, dpr: 0});
  const rafIdRef = useRef(0);
  const settleTimerRef = useRef(0);
  const pendingForceRef = useRef(false);
  const contextLostRef = useRef(false);

  const applyAtomicResize = useCallback(
    (force = false) => {
      if (contextLostRef.current) return;
      const container = containerRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);

      // Strict minimum-size guard: skip updates when width < 10 || height < 10
      if (!Number.isFinite(w) || !Number.isFinite(h) || w < 10 || h < 10) {
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const prev = lastValidRef.current;
      if (!force && prev.w === w && prev.h === h && prev.dpr === dpr) {
        return;
      }
      lastValidRef.current = {w, h, dpr};

      // 1. Update Camera aspect, tight near/far (0.5..180) for max depth precision & responsive FOV
      camera.rotation.order = 'YXZ';
      if (camera instanceof THREE.PerspectiveCamera) {
        const aspect = w / h;
        const baseFov = getConfig('fov');
        camera.near = 0.5;
        camera.far = 180;
        camera.aspect = aspect;
        camera.fov =
          aspect < 1
            ? Math.min(82, baseFov / Math.pow(Math.max(aspect, 0.45), 0.45))
            : baseFov;
        camera.updateProjectionMatrix();
      }

      // 2. Synchronize native WebGLRenderer drawing buffer & pixel ratio (never recreates renderer)
      gl.setPixelRatio(dpr);
      gl.setSize(w, h, false);
      if (typeof setR3fSize === 'function') {
        setR3fSize(w, h);
      }

      // Immediately paint the resized frame directly so fullscreen/windowed transitions never flash black
      gl.render(scene, camera);
      if (typeof invalidate === 'function') {
        invalidate();
      }
    },
    [camera, gl, scene, setR3fSize, invalidate, containerRef],
  );

  const scheduleResize = useCallback(
    (force = false) => {
      if (force) pendingForceRef.current = true;
      if (rafIdRef.current !== 0) return;
      rafIdRef.current = window.requestAnimationFrame(() => {
        rafIdRef.current = 0;
        const shouldForce = pendingForceRef.current;
        pendingForceRef.current = false;
        applyAtomicResize(shouldForce);
      });
    },
    [applyAtomicResize],
  );

  useEffect(() => {
    scheduleResize(true);

    const onFullscreenOrOrient = () => {
      scheduleResize(true);
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
      }
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = 0;
        scheduleResize(true);
      }, 120);
    };

    window.addEventListener('orientationchange', onFullscreenOrOrient);
    document.addEventListener('fullscreenchange', onFullscreenOrOrient);
    document.addEventListener('webkitfullscreenchange', onFullscreenOrOrient);

    let observer: ResizeObserver | null = null;
    const container = containerRef.current;
    if (typeof ResizeObserver !== 'undefined' && container) {
      observer = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const {width, height} = entry.contentRect;
        if (width < 10 || height < 10) return;
        scheduleResize(false);
      });
      observer.observe(container);
    }

    const canvas = gl?.domElement;
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLostRef.current = true;
      onContextLostChange(true);
    };
    const handleContextRestored = () => {
      contextLostRef.current = false;
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.15;
      gl.shadowMap.enabled = true;
      gl.shadowMap.type = THREE.PCFShadowMap;
      gl.shadowMap.autoUpdate = false;
      gl.shadowMap.needsUpdate = true;
      onContextLostChange(false);
      scheduleResize(true);
    };

    if (canvas && typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextlost', handleContextLost, false);
      canvas.addEventListener(
        'webglcontextrestored',
        handleContextRestored,
        false,
      );
    }

    return () => {
      if (rafIdRef.current !== 0) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = 0;
      }
      window.removeEventListener('orientationchange', onFullscreenOrOrient);
      document.removeEventListener('fullscreenchange', onFullscreenOrOrient);
      document.removeEventListener(
        'webkitfullscreenchange',
        onFullscreenOrOrient,
      );
      observer?.disconnect();
      if (canvas && typeof canvas.removeEventListener === 'function') {
        canvas.removeEventListener(
          'webglcontextlost',
          handleContextLost,
          false,
        );
        canvas.removeEventListener(
          'webglcontextrestored',
          handleContextRestored,
          false,
        );
      }
    };
  }, [containerRef, gl, onContextLostChange, scheduleResize]);

  return null;
}

/**
 * High-Contrast Golden-Hour Key Light + Warm Backlight Rim Rig:
 * - 1024x1024 PCFShadowMap with shadow.autoUpdate = false; updates manually ONLY when the player
 *   moves vertically by > 1.0 unit (or on tier init), eliminating both shadow-pass lag & edge shimmer!
 * - Tight shadow frustum (-14..14, -20..20) with bias=-0.001 and normalBias=0.04 for acne-free stone shadows.
 */
function GoldenSunAndRimRig({
  playerYRef,
  camThetaRef,
  tier,
}: {
  playerYRef: MutableRefObject<number>;
  camThetaRef: MutableRefObject<number>;
  tier: number;
}) {
  const {gl} = useThree();
  const keyRef = useRef<THREE.DirectionalLight>(null);
  const rimRef = useRef<THREE.DirectionalLight>(null);
  const lastShadowYRef = useRef(Number.NaN);

  // Force one clean shadow bake whenever a new tier mounts
  useEffect(() => {
    lastShadowYRef.current = Number.NaN;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
  }, [gl, tier]);

  useFrame(() => {
    const py = playerYRef.current;
    const camA = camThetaRef.current;

    // Update shadow-casting key sun & bake 1024x1024 shadow map ONLY when player moves vertically by > 1.0 unit
    if (
      keyRef.current &&
      (!Number.isFinite(lastShadowYRef.current) ||
        Math.abs(py - lastShadowYRef.current) > 1.0)
    ) {
      lastShadowYRef.current = py;
      _sunFocus.set(0, py + 1.5, 0);
      const keyAngle = camA + 0.92;
      keyRef.current.position.set(
        Math.sin(keyAngle) * 26,
        py + 15.5,
        Math.cos(keyAngle) * 26,
      );
      keyRef.current.target.position.copy(_sunFocus);
      keyRef.current.target.updateMatrixWorld();
      gl.shadowMap.needsUpdate = true;
    }

    // Non-shadow-casting warm golden rim/backlight tracks silhouette cheaply every frame
    if (rimRef.current) {
      _sunFocus.set(0, py + 1.5, 0);
      const rimAngle = camA + Math.PI * 0.88;
      rimRef.current.position.set(
        Math.sin(rimAngle) * 24,
        py + 8.5,
        Math.cos(rimAngle) * 24,
      );
      rimRef.current.target.position.copy(_sunFocus);
      rimRef.current.target.updateMatrixWorld();
    }
  });

  return (
    <>
      <directionalLight
        ref={keyRef}
        intensity={getConfig('sunIntensity')}
        color={getConfig('sunColor')}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={4}
        shadow-camera-far={64}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={20}
        shadow-camera-bottom={-20}
        shadow-bias={-0.001}
        shadow-normalBias={0.04}
      />
      <directionalLight
        ref={rimRef}
        intensity={2.45}
        color="#ffd282"
        castShadow={false}
      />
    </>
  );
}

interface SceneProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  inputRef: MutableRefObject<InputSnapshot>;
  touchRef: MutableRefObject<TouchState>;
  assistOnRef: MutableRefObject<boolean>;
  progressionRef: MutableRefObject<PlayerProgression>;
  isPaused: boolean;
  gameStateRef: MutableRefObject<GameState>;
  onTelemetry: (t: HudTelemetry) => void;
  onEarnCoins: (amount: number) => void;
}

function TowerScene({
  gameState,
  setGameState,
  inputRef,
  touchRef,
  assistOnRef,
  progressionRef,
  isPaused,
  gameStateRef,
  onTelemetry,
  onEarnCoins,
}: SceneProps) {
  const {camera, size} = useThree();
  const tier = Math.max(1, Math.min(TOTAL_TIERS, gameState.level || 1));
  const wormVariant = getWormVariantForTier(tier);

  const materials = useMemo(() => createTowerMaterials(), []);
  useEffect(() => () => materials.dispose(), [materials]);

  const tierData: TowerTierData = useMemo(
    () => generateTowerTier(tier),
    [tier],
  );

  // Refs for imperative 60fps transforms (zero React setState inside useFrame!)
  const climberGroupRef = useRef<THREE.Group>(null);
  const climberBodyRef = useRef<RapierRigidBody>(null);
  const shadowDecalRef = useRef<THREE.Mesh>(null);
  const wallShadowRef = useRef<THREE.Mesh>(null);
  const tetherMeshRef = useRef<THREE.Mesh>(null);
  const sparkInstRef = useRef<THREE.InstancedMesh>(null);
  const debrisInstRef = useRef<THREE.InstancedMesh>(null);
  const playerYRef = useRef(tierData.spawnY);
  const camThetaRef = useRef(tierData.spawnTheta);

  // Soft-edged crisp dark radial contact shadow texture for feet & tower wall grounding
  const contactShadowTex = useMemo(() => {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.06,
      size * 0.5,
      size * 0.5,
      size * 0.5,
    );
    g.addColorStop(0, 'rgba(10, 8, 6, 0.92)');
    g.addColorStop(0.42, 'rgba(14, 11, 9, 0.68)');
    g.addColorStop(0.74, 'rgba(18, 14, 11, 0.24)');
    g.addColorStop(1, 'rgba(18, 14, 11, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }, []);
  useEffect(() => () => contactShadowTex.dispose(), [contactShadowTex]);

  const climberVisualRef = useRef<ClimberVisualRef>({
    animState: 'idle',
    speedRatio: 0,
    vTheta: 0,
    vy: 0,
    hurtFlash: 0,
    inAlcove: false,
    wallProximity: 0.4,
    grappleTier: progressionRef.current.gear.grappleTier,
    axesTier: progressionRef.current.gear.axesTier,
    bootsTier: progressionRef.current.gear.bootsTier,
  });

  const worldSyncRef = useRef<WorldVisualSync>({
    crumbleMap: new Map<string, CrumbleRuntime>(),
    collectedCoins: new Set<string>(),
    activeGrappleId: null,
    playerY: tierData.spawnY,
    playerTheta: tierData.spawnTheta,
    breach: {
      active: false,
      theta: tierData.spawnTheta,
      y: tierData.spawnY + 2,
      intensity: 0,
    },
  });

  const wormStateRef = useRef<WormRuntimeState>({
    headTheta: tierData.spawnTheta + Math.PI * 0.78,
    headY: tierData.spawnY + 3.8,
    headRadius: TOWER_RADIUS + 3.1,
    coilDir: 1,
    aiState: 'PATROL',
    variant: wormVariant,
    stateTimer: 4.5,
    jawOpen: 0.2,
    targetTheta: tierData.spawnTheta,
    targetY: tierData.spawnY,
    lungeHitDone: false,
    twinTheta: tierData.spawnTheta - Math.PI * 0.75,
    twinY: tierData.spawnY + 6.5,
    twinRadius: TOWER_RADIUS + 3.4,
    twinJawOpen: 0.25,
  });

  const debrisPoolRef = useRef<DebrisParticle[]>(
    Array.from({length: MAX_DEBRIS}, () => ({
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      avx: 0,
      avy: 0,
      life: 0,
      scale: 0.35,
    })),
  );
  const debrisCursorRef = useRef(0);
  const debrisActiveRef = useRef(false);

  const spawnDebrisChunks = useCallback((plat: PlatformData) => {
    debrisActiveRef.current = true;
    const pool = debrisPoolRef.current;
    for (let k = 0; k < 5; k++) {
      const d = pool[debrisCursorRef.current];
      debrisCursorRef.current = (debrisCursorRef.current + 1) % MAX_DEBRIS;
      const a = plat.theta + (k - 2) * 0.1;
      const r = (plat.innerRadius + plat.outerRadius) * 0.52;
      d.x = Math.sin(a) * r;
      d.y = plat.y - 0.22;
      d.z = Math.cos(a) * r;
      d.vx =
        Math.sin(a) * (1.2 + Math.random() * 2.2) +
        (Math.random() - 0.5) * 1.4;
      d.vy = -0.8 - Math.random() * 2.2;
      d.vz =
        Math.cos(a) * (1.2 + Math.random() * 2.2) +
        (Math.random() - 0.5) * 1.4;
      d.rx = Math.random() * Math.PI;
      d.ry = Math.random() * Math.PI;
      d.rz = Math.random() * Math.PI;
      d.avx = (Math.random() - 0.5) * 7;
      d.avy = (Math.random() - 0.5) * 7;
      d.life = 2.6;
      d.scale = 0.28 + Math.random() * 0.22;
    }
  }, []);

  const sparksRef = useRef<SparkParticle[]>(
    Array.from({length: MAX_SPARKS}, () => ({
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.5,
      scale: 0.1,
    })),
  );
  const sparkCursorRef = useRef(0);
  const sparksActiveRef = useRef(false);

  const spawnSparks = useCallback(
    (x: number, y: number, z: number, count: number, speed = 4.5) => {
      sparksActiveRef.current = true;
      const pool = sparksRef.current;
      for (let i = 0; i < count; i++) {
        const p = pool[sparkCursorRef.current];
        sparkCursorRef.current = (sparkCursorRef.current + 1) % MAX_SPARKS;
        const a = Math.random() * Math.PI * 2;
        const up = 0.5 + Math.random() * 1.4;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = Math.cos(a) * speed * (0.4 + Math.random() * 0.7);
        p.vy = up * speed * 0.65;
        p.vz = Math.sin(a) * speed * (0.4 + Math.random() * 0.7);
        p.maxLife = 0.32 + Math.random() * 0.25;
        p.life = p.maxLife;
        p.scale = 0.08 + Math.random() * 0.09;
      }
    },
    [],
  );

  // Primary player polar kinematics, stamina/grip endurance, slow-mo capture freefall, & damped YXZ camera
  const playerRef = useRef({
    theta: tierData.spawnTheta,
    radius: PLAYER_ORBIT_RADIUS,
    y: tierData.spawnY,
    vTheta: 0,
    vy: 0,
    facingDir: 1,
    rotY: -Math.PI / 2,
    grounded: true,
    groundedPlatId: (tierData.platforms[0]?.id ?? null) as string | null,
    coyoteTimer: 0,
    jumpBuffer: 0,
    mantleTimer: 0,
    mantleStartY: 0,
    mantleTargetY: 0,
    dashTimer: 0,
    dashCooldown: 0,
    dashDir: 1,
    grappleActive: false,
    grappleTarget: null as GrappleAnchorData | null,
    grappleTimer: 0,
    inAlcove: false,
    wasInAlcove: false,
    invulnTimer: 0,
    hearts: getConfig('startingLives'),
    maxHearts: getConfig('startingLives'),
    stamina: 100,
    maxStamina: 100,
    combo: 0,
    stepSoundTimer: 0,
    rumbleSoundTimer: 0,
    shakeIntensity: 0,
    camTheta: tierData.spawnTheta,
    camY: tierData.spawnY + 3.8,
    camDist: getConfig('cameraZ'),
    camYaw: 0,
    camPitch: -0.15,
    camRoll: 0,
    // Dramatic slow-motion freefall sequence upon capture/fatal defeat
    freefallActive: false,
    freefallTimer: 0,
    // Edge-trigger latches
    prevJumpHeld: false,
    prevGrappleHeld: false,
    prevDashHeld: false,
    prevTapClick: false,
    tierCompleted: false,
  });

  // Reset per-tier mutable state cleanly when tier changes
  useEffect(() => {
    const startHearts = getConfig('startingLives');
    const eff = getEffectiveStats(progressionRef.current);
    const p = playerRef.current;
    p.theta = tierData.spawnTheta;
    p.radius = PLAYER_ORBIT_RADIUS;
    p.y = tierData.spawnY;
    p.vTheta = 0;
    p.vy = 0;
    p.facingDir = tierData.tier % 2 === 1 ? 1 : -1;
    p.rotY = p.facingDir > 0 ? -Math.PI / 2 : Math.PI / 2;
    p.grounded = true;
    p.groundedPlatId = tierData.platforms[0]?.id ?? null;
    p.coyoteTimer = 0;
    p.jumpBuffer = 0;
    p.mantleTimer = 0;
    p.dashTimer = 0;
    p.dashCooldown = 0;
    p.grappleActive = false;
    p.grappleTarget = null;
    p.inAlcove = false;
    p.wasInAlcove = false;
    p.invulnTimer = 0.6;
    p.hearts = startHearts;
    p.maxHearts = startHearts;
    p.stamina = eff.maxStamina;
    p.maxStamina = eff.maxStamina;
    p.combo = 0;
    p.shakeIntensity = 0;
    p.camTheta = tierData.spawnTheta;
    p.camY = tierData.spawnY + 3.8;
    p.camDist = getConfig('cameraZ');
    p.camYaw = tierData.spawnTheta;
    p.camPitch = -0.14;
    p.camRoll = 0;
    p.freefallActive = false;
    p.freefallTimer = 0;
    p.tierCompleted = false;

    playerYRef.current = tierData.spawnY;
    worldSyncRef.current.crumbleMap.clear();
    worldSyncRef.current.collectedCoins.clear();
    worldSyncRef.current.activeGrappleId = null;
    worldSyncRef.current.playerY = tierData.spawnY;
    worldSyncRef.current.playerTheta = tierData.spawnTheta;
    worldSyncRef.current.breach.active = false;
    worldSyncRef.current.breach.intensity = 0;

    const w = wormStateRef.current;
    w.headTheta = tierData.spawnTheta + Math.PI * 0.78;
    w.headY = tierData.spawnY + 3.6;
    w.headRadius = TOWER_RADIUS + 3.1;
    w.aiState = 'PATROL';
    w.variant = wormVariant;
    w.stateTimer = Math.max(2.8, 5.0 - tier * 0.1);
    w.jawOpen = 0.2;
    w.lungeHitDone = false;
    w.twinTheta = tierData.spawnTheta - Math.PI * 0.78;
    w.twinY = tierData.spawnY + 6.4;
    w.twinRadius = TOWER_RADIUS + 3.4;
    w.twinJawOpen = 0.24;

    for (const d of debrisPoolRef.current) {
      d.life = 0;
    }
    debrisActiveRef.current = true;
    for (const sp of sparksRef.current) {
      sp.life = 0;
    }
    sparksActiveRef.current = true;

    onTelemetry({
      inAlcove: false,
      wormState: 'PATROL',
      wormVariant,
      wormWarning: 0,
      grappleReady: false,
      altitudePct: 0,
      staminaPct: 100,
      combo: 0,
      hearts: startHearts,
      maxHearts: startHearts,
      freefalling: false,
    });
  }, [tierData, tier, wormVariant, progressionRef, onTelemetry]);

  const lastHudSentRef = useRef<HudTelemetry>({
    inAlcove: false,
    wormState: 'PATROL',
    wormVariant,
    wormWarning: 0,
    grappleReady: false,
    altitudePct: 0,
    staminaPct: 100,
    combo: 0,
    hearts: getConfig('startingLives'),
    maxHearts: getConfig('startingLives'),
    freefalling: false,
  });

  /** Finds the nearest valid overhead brass grapple anchor within upgraded range. */
  const findBestGrappleAnchor = useCallback(
    (theta: number, y: number, maxRange: number): GrappleAnchorData | null => {
      let best: GrappleAnchorData | null = null;
      let bestScore = Infinity;

      const px = Math.sin(theta) * PLAYER_ORBIT_RADIUS;
      const pz = Math.cos(theta) * PLAYER_ORBIT_RADIUS;

      for (const a of tierData.grapples) {
        const dy = a.y - y;
        if (dy < 0.8 || dy > maxRange) continue;
        const ax = Math.sin(a.theta) * a.radius;
        const az = Math.cos(a.theta) * a.radius;
        const dist = Math.hypot(ax - px, dy, az - pz);
        if (dist <= maxRange && dist < bestScore) {
          bestScore = dist;
          best = a;
        }
      }
      return best;
    },
    [tierData.grapples],
  );

  /** Triggers dramatic slow-motion freefall into the golden cloud sea before Game Over! */
  const triggerSlowMoFreefall = useCallback(
    (pushDir: number) => {
      const p = playerRef.current;
      if (p.freefallActive || p.tierCompleted) return;
      p.freefallActive = true;
      p.freefallTimer = 1.75;
      p.hearts = 0;
      p.grounded = false;
      p.grappleActive = false;
      p.grappleTarget = null;
      p.inAlcove = false;
      p.vy = -4.2;
      p.vTheta = pushDir * 4.5;
      p.shakeIntensity = 0.72;
      gameAudio.playDefeatMotif();
      spawnSparks(
        Math.sin(p.theta) * p.radius,
        p.y + 1.0,
        Math.cos(p.theta) * p.radius,
        18,
        6.5,
      );
      setGameState((prev) => ({...prev, lives: 0}));
    },
    [setGameState, spawnSparks],
  );

  /** Applies damage from Giant Worm / Twin Head / Braziers with masonry shake & slow-mo capture on final heart. */
  const damagePlayer = useCallback(
    (pushDir: number) => {
      const p = playerRef.current;
      if (p.invulnTimer > 0 || p.tierCompleted || p.freefallActive) return;
      p.hearts = Math.max(0, p.hearts - 1);
      p.invulnTimer = 1.6;
      p.combo = 0;
      p.shakeIntensity = 0.62;
      climberVisualRef.current.hurtFlash = 0.45;
      gameAudio.playMeleePunch();
      spawnSparks(
        Math.sin(p.theta) * p.radius,
        p.y + 1.0,
        Math.cos(p.theta) * p.radius,
        12,
        5.5,
      );

      if (p.hearts <= 0) {
        triggerSlowMoFreefall(pushDir);
      } else {
        p.vy = Math.max(p.vy, 6.8);
        p.vTheta = pushDir * 6.6;
        setGameState((prev) => ({...prev, lives: p.hearts}));
      }
    },
    [setGameState, spawnSparks, triggerSlowMoFreefall],
  );

  useFrame(({clock}, delta) => {
    const rawDt = Math.min(delta, 0.05);
    const t = clock.getElapsedTime();
    const status = gameStateRef.current.status;
    const p = playerRef.current;
    const w = wormStateRef.current;
    const prog = progressionRef.current;
    const stats = getEffectiveStats(prog);

    // Sync live equipped gear tiers to Climber 3D visuals
    climberVisualRef.current.grappleTier = prog.gear.grappleTier;
    climberVisualRef.current.axesTier = prog.gear.axesTier;
    climberVisualRef.current.bootsTier = prog.gear.bootsTier;

    // Live 3D Golden-Hour Diorama Showcase on Start / End screens
    if (status !== 'PLAYING') {
      const orbitAngle = tierData.spawnTheta + Math.sin(t * 0.28) * 0.65;
      camThetaRef.current = orbitAngle;
      const aspect = size.width / Math.max(1, size.height);
      const pullback =
        aspect < 1 ? Math.min(1.5, 1 / Math.sqrt(Math.max(aspect, 0.45))) : 1;
      const dist = (getConfig('cameraZ') + 1.8) * pullback;
      const targetY = tierData.spawnY + 3.6 + Math.sin(t * 0.35) * 1.2;
      _camDesired.set(
        Math.sin(orbitAngle) * dist,
        targetY + 4.2,
        Math.cos(orbitAngle) * dist,
      );
      camera.position.lerp(_camDesired, Math.min(1, rawDt * 3));
      _camLookAt.set(0, targetY - 0.3, 0);
      camera.rotation.order = 'YXZ';
      camera.lookAt(_camLookAt);

      w.headTheta += rawDt * 0.42;
      w.headY = tierData.spawnY + 4.8 + Math.sin(t * 0.7) * 2.2;
      w.jawOpen = 0.25 + Math.sin(t * 2.1) * 0.18;
      if (wormVariant === 'twin') {
        w.twinTheta -= rawDt * 0.5;
        w.twinY = tierData.spawnY + 7.2 + Math.cos(t * 0.85) * 1.8;
      }
      if (climberGroupRef.current) {
        climberGroupRef.current.position.set(
          Math.sin(p.theta) * p.radius,
          p.y,
          Math.cos(p.theta) * p.radius,
        );
        climberGroupRef.current.rotation.y = p.rotY;
      }
      return;
    }

    if (isPaused) return;

    // --- 0. Dramatic Slow-Motion Freefall Sequence upon Capture / Fall ---
    if (p.freefallActive) {
      const slowDt = rawDt * 0.28;
      p.freefallTimer -= rawDt;
      p.radius = THREE.MathUtils.lerp(p.radius, PLAYER_ORBIT_RADIUS + 3.4, rawDt * 1.6);
      p.theta += (p.vTheta / Math.max(5, p.radius)) * slowDt;
      p.vy += getConfig('gravity') * 0.65 * slowDt;
      p.y += p.vy * slowDt;
      p.rotY += rawDt * 1.8;
      p.shakeIntensity = Math.max(0, p.shakeIntensity - rawDt * 0.5);

      const wx = Math.sin(p.theta) * p.radius;
      const wz = Math.cos(p.theta) * p.radius;
      playerYRef.current = p.y;

      if (climberGroupRef.current) {
        climberGroupRef.current.visible = true;
        climberGroupRef.current.position.set(wx, p.y, wz);
        climberGroupRef.current.rotation.y = p.rotY;
      }
      climberVisualRef.current.animState = 'freefall';
      climberVisualRef.current.vy = p.vy;
      climberVisualRef.current.vTheta = p.vTheta;

      // Dramatic camera pulling slightly higher & tilting downward in Euler 'YXZ' into the clouds!
      const aspect = size.width / Math.max(1, size.height);
      const portraitPullback =
        aspect < 1 ? Math.min(1.5, 1 / Math.sqrt(Math.max(aspect, 0.45))) : 1;
      const dist = (getConfig('cameraZ') + 4.5) * portraitPullback;
      p.camTheta += wrapAngleDelta(p.theta - p.camTheta) * Math.min(1, rawDt * 3.5);
      p.camY = THREE.MathUtils.lerp(p.camY, p.y + 6.8, Math.min(1, rawDt * 3.5));

      _camDesired.set(
        Math.sin(p.camTheta) * dist,
        p.camY,
        Math.cos(p.camTheta) * dist,
      );
      camera.position.lerp(_camDesired, Math.min(1, rawDt * 5));
      _camLookAt.set(wx * 0.65, p.y - 1.2, wz * 0.65);
      _camDir.subVectors(_camLookAt, camera.position).normalize();
      const targetYaw = Math.atan2(-_camDir.x, -_camDir.z);
      const targetPitch = Math.asin(THREE.MathUtils.clamp(_camDir.y, -0.95, 0.95));
      camera.rotation.order = 'YXZ';
      p.camYaw += wrapAngleDelta(targetYaw - p.camYaw) * Math.min(1, rawDt * 5);
      p.camPitch = THREE.MathUtils.lerp(p.camPitch, targetPitch, Math.min(1, rawDt * 5));
      p.camRoll = THREE.MathUtils.lerp(p.camRoll, 0.14, Math.min(1, rawDt * 3));
      camera.rotation.set(p.camPitch, p.camYaw, p.camRoll);

      if (!lastHudSentRef.current.freefalling) {
        const next: HudTelemetry = {
          ...lastHudSentRef.current,
          hearts: 0,
          freefalling: true,
        };
        lastHudSentRef.current = next;
        onTelemetry(next);
      }

      if (p.freefallTimer <= 0) {
        p.freefallActive = false;
        worldSyncRef.current.breach.active = false;
        setGameState((prev) => ({...prev, status: 'GAME_OVER', lives: 0}));
      }
      return;
    }

    const dt = rawDt;
    const input = inputRef.current;
    const touch = touchRef.current;
    const usingTouch = touch.usingTouch;
    const extraAssist = assistOnRef.current;

    // --- 1. Read Unified Keyboard + Analog Touch Input ---
    const kbX = (input.actions.right ? 1 : 0) - (input.actions.left ? 1 : 0);
    const kbY = (input.actions.down ? 1 : 0) - (input.actions.up ? 1 : 0);

    let moveX = kbX;
    let moveY = kbY;
    if (touch.stickActive) {
      const shaped = shapeStick(
        touch.stickX,
        touch.stickY,
        getConfig('touchDeadZone'),
        getConfig('touchSteerExpo'),
      );
      moveX = shaped.x;
      moveY = shaped.y;
    }

    const jumpHeld = Boolean(input.actions.confirm || touch.held.jump);
    const jumpPressed =
      (jumpHeld && !p.prevJumpHeld) || (touch.taps.jump ?? 0) > 0;
    if ((touch.taps.jump ?? 0) > 0) touch.taps.jump = 0;
    p.prevJumpHeld = jumpHeld;

    const grappleKey = Boolean(input.actions.grapple);
    const clickTrigger =
      !usingTouch && Boolean(input.actions.tap) && !p.prevTapClick;
    p.prevTapClick = Boolean(input.actions.tap);

    const grapplePressed =
      (grappleKey && !p.prevGrappleHeld) ||
      (touch.taps.grapple ?? 0) > 0 ||
      clickTrigger;
    if ((touch.taps.grapple ?? 0) > 0) touch.taps.grapple = 0;
    p.prevGrappleHeld = grappleKey;

    const dashKey = Boolean(input.actions.dash);
    const dashPressed =
      (dashKey && !p.prevDashHeld) || (touch.taps.dash ?? 0) > 0;
    if ((touch.taps.dash ?? 0) > 0) touch.taps.dash = 0;
    p.prevDashHeld = dashKey;

    // Update timers & stamina max sync
    p.maxStamina = stats.maxStamina;
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.dashCooldown > 0) p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    if (p.shakeIntensity > 0)
      p.shakeIntensity = Math.max(0, p.shakeIntensity - dt * 1.45);
    if (climberVisualRef.current.hurtFlash > 0) {
      climberVisualRef.current.hurtFlash = Math.max(
        0,
        climberVisualRef.current.hurtFlash - dt,
      );
    }

    // Regenerate Stamina / Grip Endurance on ledges & super-fast inside emerald alcoves
    if (p.grounded && p.dashTimer <= 0 && p.mantleTimer <= 0) {
      const regenMult = p.inAlcove ? 2.2 : 1.0;
      p.stamina = Math.min(
        p.maxStamina,
        p.stamina + stats.staminaRegen * regenMult * dt,
      );
    }

    // --- 2. Update Crumbling Platforms ---
    const crumbleDelay =
      getConfig('crumbleDelay') * (extraAssist ? 1.35 : 1.0);
    for (const plat of tierData.platforms) {
      if (plat.kind !== 'crumble') continue;
      const rt = worldSyncRef.current.crumbleMap.get(plat.id);
      if (!rt) continue;
      if (rt.state === 'shaking') {
        rt.timer -= dt;
        if (rt.timer <= 0) {
          rt.state = 'fallen';
          rt.timer = 3.4;
          p.shakeIntensity = Math.max(p.shakeIntensity, 0.28);
          gameAudio.playChiptuneExplosion();
          spawnDebrisChunks(plat);
        }
      } else if (rt.state === 'fallen') {
        rt.timer -= dt;
        if (rt.timer <= 0) {
          rt.state = 'solid';
        }
      }
    }

    // --- 3. Grapple Target Lock & Trigger (Using Upgraded Grappling Hook Range) ---
    const grappleMaxRange = stats.grappleRange * (extraAssist ? 1.2 : 1.0);
    const bestAnchor = findBestGrappleAnchor(p.theta, p.y, grappleMaxRange);
    worldSyncRef.current.activeGrappleId = bestAnchor ? bestAnchor.id : null;

    if (grapplePressed && bestAnchor && !p.grappleActive) {
      p.grappleActive = true;
      p.grappleTarget = bestAnchor;
      p.grappleTimer = 0.42;
      p.grounded = false;
      p.mantleTimer = 0;
      p.inAlcove = false;
      p.stamina = Math.max(0, p.stamina - 10 * stats.staminaDrainScale);
      gameAudio.playSwordClash();
      spawnSparks(
        Math.sin(bestAnchor.theta) * bestAnchor.radius,
        bestAnchor.y - 0.3,
        Math.cos(bestAnchor.theta) * bestAnchor.radius,
        10,
        4.2,
      );
    }

    // --- 4. Dash Trigger (Uses Stamina / Grip Endurance + Upgraded Boots Cooldown) ---
    const dashStaminaCost = 20 * stats.staminaDrainScale;
    if (
      dashPressed &&
      p.dashCooldown <= 0 &&
      !p.grappleActive &&
      p.stamina >= dashStaminaCost * 0.6
    ) {
      p.dashTimer = 0.2;
      p.dashCooldown = stats.dashCooldown;
      p.stamina = Math.max(0, p.stamina - dashStaminaCost);
      p.dashDir = Math.abs(moveX) > 0.15 ? Math.sign(moveX) : p.facingDir;
      p.facingDir = p.dashDir;
      gameAudio.playRetroJump();
      spawnSparks(
        Math.sin(p.theta) * p.radius,
        p.y + 0.6,
        Math.cos(p.theta) * p.radius,
        8,
        3.5,
      );
    }

    // --- 5. Swept Polar Parkour Kinematics (Mantle / Grapple / Free Move) ---
    const coyoteWindow =
      (usingTouch ? 0.19 : 0.14) + (extraAssist ? 0.06 : 0);
    if (jumpPressed) {
      p.jumpBuffer = usingTouch ? 0.18 : 0.14;
    } else if (p.jumpBuffer > 0) {
      p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
    }

    if (p.grappleActive && p.grappleTarget) {
      const anchor = p.grappleTarget;
      const dTheta = wrapAngleDelta(anchor.theta - p.theta);
      const targetY = anchor.y + 0.6;
      p.theta += dTheta * Math.min(1, dt * stats.grappleZipRate);
      p.y = THREE.MathUtils.lerp(
        p.y,
        targetY,
        Math.min(1, dt * (stats.grappleZipRate * 0.92)),
      );
      p.radius = THREE.MathUtils.lerp(p.radius, PLAYER_ORBIT_RADIUS, dt * 10);
      p.vy = 8.2;
      p.grappleTimer -= dt;
      if (Math.abs(dTheta) > 0.02) p.facingDir = Math.sign(dTheta);

      const distToApex = Math.hypot(
        dTheta * PLAYER_ORBIT_RADIUS,
        targetY - p.y,
      );
      if (p.grappleTimer <= 0 || distToApex < 0.85) {
        p.grappleActive = false;
        p.grappleTarget = null;
        p.vy = Math.max(8.8, stats.jumpVelocity * 0.76);
        p.vTheta = p.facingDir * stats.climbSpeed * 0.65;
      }
    } else if (p.mantleTimer > 0) {
      p.mantleTimer = Math.max(0, p.mantleTimer - dt);
      const frac = 1 - p.mantleTimer / 0.16;
      p.y = THREE.MathUtils.lerp(p.mantleStartY, p.mantleTargetY, frac);
      p.vy = 0;
      if (p.mantleTimer <= 0) {
        p.y = p.mantleTargetY;
        p.grounded = true;
        gameAudio.playJumpLandingThud();
      }
    } else {
      const targetVTheta =
        p.dashTimer > 0 ? p.dashDir * stats.dashSpeed : moveX * stats.climbSpeed;

      if (p.dashTimer > 0) {
        p.dashTimer = Math.max(0, p.dashTimer - dt);
        p.vy = Math.max(p.vy, 0.5);
      }

      const rate =
        Math.abs(moveX) > 0.05
          ? getConfig('moveApproachRate')
          : getConfig('moveReturnRate');
      p.vTheta = approach(p.vTheta, targetVTheta, rate, dt);

      if (Math.abs(moveX) > 0.12) {
        p.facingDir = Math.sign(moveX);
      }

      if (p.grounded) {
        p.coyoteTimer = coyoteWindow;
      } else {
        p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
      }

      if (p.jumpBuffer > 0 && p.coyoteTimer > 0) {
        p.vy = stats.jumpVelocity;
        p.grounded = false;
        p.coyoteTimer = 0;
        p.jumpBuffer = 0;
        p.inAlcove = false;
        gameAudio.playRetroJump();
        spawnSparks(
          Math.sin(p.theta) * p.radius,
          p.y + 0.1,
          Math.cos(p.theta) * p.radius,
          7,
          3.0,
        );
      }

      const effectiveGravity = getConfig('gravity') * stats.gravityScale;
      if (!jumpHeld && p.vy > 4.2 && p.dashTimer <= 0) {
        p.vy += effectiveGravity * 1.12 * dt;
      }

      const prevY = p.y;
      p.theta += (p.vTheta / Math.max(4.5, p.radius)) * dt;
      p.vy += effectiveGravity * dt;
      p.vy = Math.max(p.vy, -24);
      p.y += p.vy * dt;

      // Swept Polar Capsule-vs-Ledge Collision & Upgraded Climbing-Axes Magnetic Mantling
      let landedPlat: PlatformData | null = null;
      let mantlePlat: PlatformData | null = null;

      for (const plat of tierData.platforms) {
        if (plat.kind === 'crumble') {
          const rt = worldSyncRef.current.crumbleMap.get(plat.id);
          if (rt && rt.state === 'fallen') continue;
        }
        const angMargin = 0.068;
        const dAng = Math.abs(wrapAngleDelta(p.theta - plat.theta));
        if (dAng > plat.arcSpan * 0.5 + angMargin) continue;

        if (p.vy <= 0 && prevY >= plat.y - 0.22 && p.y <= plat.y + 0.12) {
          if (!landedPlat || plat.y > landedPlat.y) {
            landedPlat = plat;
          }
        } else if (
          !p.grounded &&
          p.y < plat.y - 0.12 &&
          p.y >= plat.y - stats.mantleReach &&
          p.vy > -10.5 &&
          p.stamina >= 6 &&
          dAng <= plat.arcSpan * 0.5 + 0.15
        ) {
          if (!mantlePlat || plat.y > mantlePlat.y) {
            mantlePlat = plat;
          }
        }
      }

      if (landedPlat) {
        const impactVy = -p.vy;
        p.y = landedPlat.y;
        p.vy = 0;
        if (!p.grounded && impactVy > 4.5) {
          gameAudio.playJumpLandingThud();
          spawnSparks(
            Math.sin(p.theta) * p.radius,
            p.y + 0.05,
            Math.cos(p.theta) * p.radius,
            6,
            2.4,
          );
        }
        p.grounded = true;
        p.groundedPlatId = landedPlat.id;

        if (landedPlat.kind === 'crumble') {
          let rt = worldSyncRef.current.crumbleMap.get(landedPlat.id);
          if (!rt) {
            rt = {state: 'shaking', timer: crumbleDelay};
            worldSyncRef.current.crumbleMap.set(landedPlat.id, rt);
          } else if (rt.state === 'solid') {
            rt.state = 'shaking';
            rt.timer = crumbleDelay;
          }
        }
      } else if (mantlePlat) {
        // Magnetic ledge-mantle consuming a small grip-endurance cost
        p.mantleTimer = 0.16;
        p.mantleStartY = p.y;
        p.mantleTargetY = mantlePlat.y;
        p.vy = 0;
        p.groundedPlatId = mantlePlat.id;
        p.stamina = Math.max(0, p.stamina - 12 * stats.staminaDrainScale);
      } else {
        p.grounded = false;
        p.groundedPlatId = null;
      }

      if (p.grounded && Math.abs(p.vTheta) > 2.2) {
        p.stepSoundTimer -= dt;
        if (p.stepSoundTimer <= 0) {
          gameAudio.playFootstepStone();
          p.stepSoundTimer = 0.28;
        }
      }
    }

    // --- 6. Grand Recessed Emerald Safe Chamber Entry, Clear Interior Bounds & Radial Depth ---
    let activeAlcove: AlcoveData | null = null;
    for (const a of tierData.alcoves) {
      const halfClearAng = Math.asin(
        Math.min(0.85, (a.width * 0.5 - 0.32) / TOWER_RADIUS),
      );
      const dAng = Math.abs(wrapAngleDelta(p.theta - a.theta));
      if (dAng <= halfClearAng && Math.abs(p.y - a.y) < 1.25) {
        activeAlcove = a;
        break;
      }
    }

    // Allow stepping deeply inside with Up/W (or staying inside while walking freely across the wide chamber!)
    const wantsAlcove =
      activeAlcove !== null &&
      p.grounded &&
      (moveY < -0.18 || (p.inAlcove && moveY <= 0.28));
    p.inAlcove = wantsAlcove;
    if (p.inAlcove && !p.wasInAlcove) {
      gameAudio.playPowerupChime();
    }
    p.wasInAlcove = p.inAlcove;

    // Smoothly step all the way inside to ALCOVE_DEPTH_RADIUS (4.55) without jamb clipping
    const targetRadius = p.inAlcove
      ? ALCOVE_DEPTH_RADIUS
      : PLAYER_ORBIT_RADIUS + THREE.MathUtils.clamp(moveY * 0.35, -0.3, 0.35);
    p.radius = THREE.MathUtils.lerp(
      p.radius,
      targetRadius,
      Math.min(1, dt * (p.inAlcove ? 9.5 : 13.5)),
    );

    // --- 7. Pressurized Steam Vents ---
    for (const v of tierData.steamVents) {
      const dAng = Math.abs(wrapAngleDelta(p.theta - v.theta));
      if (dAng < 0.14 && p.y >= v.y - 0.35 && p.y <= v.y + 1.4 && p.vy < 11) {
        p.vy = getConfig('steamBoostVelocity');
        p.grounded = false;
        p.inAlcove = false;
        gameAudio.playRetroJump();
        spawnSparks(
          Math.sin(v.theta) * v.radius,
          v.y + 0.5,
          Math.cos(v.theta) * v.radius,
          10,
          5.0,
        );
      }
    }

    // --- 8. Swinging Iron-Chain Braziers Hazard Check ---
    for (const b of tierData.braziers) {
      const swing = Math.sin(t * b.swingSpeed + b.phase) * b.swingAmplitude;
      const bowlTheta =
        b.theta + (Math.sin(swing) * b.chainLength) / b.radius;
      const bowlY = b.pivotY - Math.cos(swing) * b.chainLength;
      const dAng = wrapAngleDelta(p.theta - bowlTheta);
      const dist = Math.hypot(dAng * p.radius, p.y + 0.9 - bowlY);
      if (dist < 0.95 && !p.inAlcove && p.dashTimer <= 0) {
        damagePlayer(dAng >= 0 ? 1 : -1);
      }
    }

    // --- 9. Collectible Gold Coins (Awards Score + Persistent Spendable Outpost Coins) ---
    const collectRadius = extraAssist ? 1.45 : 1.15;
    let newlyCollected = 0;
    for (const c of tierData.coins) {
      if (worldSyncRef.current.collectedCoins.has(c.id)) continue;
      const dAng = wrapAngleDelta(p.theta - c.theta);
      const dist = Math.hypot(dAng * p.radius, p.y + 0.9 - c.y);
      if (dist < collectRadius) {
        worldSyncRef.current.collectedCoins.add(c.id);
        newlyCollected++;
        p.combo++;
        gameAudio.playCoinPickup();
        spawnSparks(
          Math.sin(c.theta) * c.radius,
          c.y,
          Math.cos(c.theta) * c.radius,
          8,
          3.8,
        );
      }
    }
    if (newlyCollected > 0) {
      const coinPts = getConfig('coinScoreValue');
      const bonus = newlyCollected * coinPts + Math.min(p.combo, 10) * 5;
      setGameState((prev) => ({...prev, score: prev.score + bonus}));
      onEarnCoins(newlyCollected * 5);
    }

    // --- 10. Giant Chitinous Leviathan Worm + Interactive Breach Telegraphing + Twin Variant ---
    const aggroScale =
      getConfig('wormAggression') *
      (0.85 + ((tier - 1) / (TOTAL_TIERS - 1)) * 0.65) *
      (extraAssist ? 0.78 : 1.0);
    const breach = worldSyncRef.current.breach;

    w.stateTimer -= dt;
    if (w.aiState === 'PATROL') {
      breach.active = false;
      breach.intensity = 0;
      w.headTheta += dt * (0.58 * aggroScale) * w.coilDir;
      const desiredY = THREE.MathUtils.lerp(w.headY, p.y + 1.8, dt * 1.4);
      w.headY = desiredY + Math.sin(t * 2.2) * 0.03;
      w.headRadius = THREE.MathUtils.lerp(
        w.headRadius,
        TOWER_RADIUS + 3.2,
        dt * 3,
      );
      w.jawOpen = THREE.MathUtils.lerp(w.jawOpen, 0.22, dt * 4);

      if (w.stateTimer <= 0 && !p.inAlcove) {
        const telegraphDur = extraAssist
          ? 1.8
          : Math.max(1.08, 1.5 - tier * 0.018);
        w.aiState = 'TELEGRAPH';
        w.stateTimer = telegraphDur;
        w.targetTheta = p.theta;
        w.targetY = p.y + 0.95;
        w.coilDir = wrapAngleDelta(p.theta - w.headTheta) >= 0 ? 1 : -1;
        w.lungeHitDone = false;

        // Open glowing magma fissure crack right on the curved tower masonry where the breach will burst!
        breach.active = true;
        breach.theta = p.theta - w.coilDir * 0.58;
        breach.y = p.y + 1.15;
        breach.intensity = 0.25;
        p.shakeIntensity = Math.max(p.shakeIntensity, 0.26);
        p.rumbleSoundTimer = 0.35;
        gameAudio.playJumpLandingThud();
        gameAudio.playChiptuneExplosion();
      }
    } else if (w.aiState === 'TELEGRAPH') {
      if (p.inAlcove) {
        // Occlusion breaks line-of-sight immediately!
        w.aiState = 'COOLDOWN';
        w.stateTimer = 3.2;
        breach.active = false;
      } else {
        w.targetTheta = p.theta;
        w.targetY = p.y + 0.95;
        const dAng = wrapAngleDelta(w.targetTheta - w.headTheta);
        const desiredAng = w.targetTheta - Math.sign(dAng || 1) * 1.08;
        w.headTheta +=
          wrapAngleDelta(desiredAng - w.headTheta) * Math.min(1, dt * 3.8);
        w.headY = THREE.MathUtils.lerp(w.headY, w.targetY + 0.45, dt * 4);
        w.headRadius = THREE.MathUtils.lerp(
          w.headRadius,
          TOWER_RADIUS + 3.5,
          dt * 4,
        );
        w.jawOpen = THREE.MathUtils.lerp(w.jawOpen, 0.94, dt * 6);

        // Ramp physical masonry fissure glow, dust bursts & seismic rumble
        breach.active = true;
        breach.intensity = Math.min(1.0, breach.intensity + dt * 0.72);
        p.shakeIntensity = Math.max(
          p.shakeIntensity,
          0.12 + breach.intensity * 0.2,
        );
        p.rumbleSoundTimer -= dt;
        if (p.rumbleSoundTimer <= 0) {
          gameAudio.playJumpLandingThud();
          p.rumbleSoundTimer = 0.42;
        }

        if (w.stateTimer <= 0) {
          w.aiState = 'LUNGE';
          w.stateTimer = 0.95;
          w.coilDir = wrapAngleDelta(w.targetTheta - w.headTheta) >= 0 ? 1 : -1;
          // Masonry breach slam shake + bursting stone sparks!
          p.shakeIntensity = Math.max(p.shakeIntensity, 0.56);
          gameAudio.playChiptuneExplosion();
          spawnSparks(
            Math.sin(breach.theta) * (TOWER_RADIUS + 0.4),
            breach.y,
            Math.cos(breach.theta) * (TOWER_RADIUS + 0.4),
            14,
            5.5,
          );
        }
      }
    } else if (w.aiState === 'LUNGE') {
      const lungeSpeed =
        (wormVariant === 'armored' ? 2.95 : 2.68) * aggroScale;
      w.headTheta += w.coilDir * lungeSpeed * dt;
      w.headY = THREE.MathUtils.lerp(w.headY, w.targetY, dt * 5.8);
      w.headRadius = THREE.MathUtils.lerp(
        w.headRadius,
        PLAYER_ORBIT_RADIUS + 0.25,
        dt * 7.5,
      );
      w.jawOpen = 1.0;
      breach.intensity = Math.max(0.2, breach.intensity - dt * 0.8);

      if (!w.lungeHitDone && !p.inAlcove && p.dashTimer <= 0) {
        const dAng = wrapAngleDelta(p.theta - w.headTheta);
        const hitDist = Math.hypot(
          dAng * PLAYER_ORBIT_RADIUS,
          p.y + 0.9 - w.headY,
        );
        if (hitDist < 1.55) {
          w.lungeHitDone = true;
          damagePlayer(w.coilDir);
        }
      }

      if (w.stateTimer <= 0) {
        w.aiState = 'COOLDOWN';
        w.stateTimer = Math.max(2.0, 3.8 - tier * 0.08);
        breach.active = false;
      }
    } else {
      breach.active = false;
      w.headTheta += w.coilDir * 0.95 * dt;
      w.headRadius = THREE.MathUtils.lerp(
        w.headRadius,
        TOWER_RADIUS + 4.0,
        dt * 3,
      );
      w.jawOpen = THREE.MathUtils.lerp(w.jawOpen, 0.15, dt * 4);
      if (w.stateTimer <= 0) {
        w.aiState = 'PATROL';
        w.stateTimer = Math.max(2.5, 4.9 - tier * 0.11);
      }
    }

    // Secondary Twin Leviathan Head Flanking & Hazard Check (Tiers 12-20)
    if (wormVariant === 'twin') {
      w.twinTheta -= w.coilDir * (0.78 * aggroScale) * dt;
      w.twinY = THREE.MathUtils.lerp(
        w.twinY,
        p.y + 1.1 + Math.sin(t * 1.9) * 2.4,
        dt * 1.6,
      );
      const twinClose =
        Math.abs(wrapAngleDelta(p.theta - w.twinTheta)) < 0.65 &&
        Math.abs(p.y + 0.9 - w.twinY) < 2.2 &&
        !p.inAlcove;
      w.twinRadius = THREE.MathUtils.lerp(
        w.twinRadius,
        twinClose ? PLAYER_ORBIT_RADIUS + 0.4 : TOWER_RADIUS + 3.4,
        dt * 4,
      );
      w.twinJawOpen = THREE.MathUtils.lerp(
        w.twinJawOpen,
        twinClose ? 0.95 : 0.25,
        dt * 5,
      );
      if (!p.inAlcove && p.dashTimer <= 0) {
        const dAngT = wrapAngleDelta(p.theta - w.twinTheta);
        const twinDist = Math.hypot(
          dAngT * PLAYER_ORBIT_RADIUS,
          p.y + 0.9 - w.twinY,
        );
        if (twinDist < 1.25) {
          damagePlayer(-w.coilDir);
        }
      }
    }

    // --- 11. Sanctuary Goal Reach & Cloud Sea Slow-Mo Freefall Check ---
    const goalDistAng = Math.abs(wrapAngleDelta(p.theta - tierData.goalTheta));
    if (
      !p.tierCompleted &&
      goalDistAng < 0.34 &&
      Math.abs(p.y - tierData.goalY) < 1.85
    ) {
      p.tierCompleted = true;
      breach.active = false;
      const tierBonus = getConfig('tierClearBonus') + tier * 25;
      const coinReward = 20 + tier * 5;
      onEarnCoins(coinReward);

      if (tier >= TOTAL_TIERS) {
        gameAudio.playVictoryFanfare();
        setGameState((prev) => ({
          ...prev,
          score: prev.score + tierBonus + 500,
          status: 'VICTORY',
        }));
      } else {
        gameAudio.playLevelUpStinger();
        setGameState((prev) => ({
          ...prev,
          score: prev.score + tierBonus,
          status: 'LEVEL_COMPLETE',
        }));
      }
      return;
    }

    if (p.y < tierData.baseY - 7.5 && !p.freefallActive) {
      triggerSlowMoFreefall(p.facingDir);
      return;
    }

    // --- 12. Sync Climber 3D Visuals, Procedural IK Inputs, Ground Ring, Tether, Debris & Sparks ---
    const wx = Math.sin(p.theta) * p.radius;
    const wz = Math.cos(p.theta) * p.radius;
    playerYRef.current = p.y;
    worldSyncRef.current.playerY = p.y;
    worldSyncRef.current.playerTheta = p.theta;

    let desiredRotY: number;
    if (p.inAlcove && Math.abs(p.vTheta) < 0.6) {
      // Face outward toward the arched opening/camera when standing inside so the climber reads clearly!
      desiredRotY = Math.atan2(-Math.sin(p.theta), -Math.cos(p.theta));
    } else {
      const tx = Math.cos(p.theta) * p.facingDir;
      const tz = -Math.sin(p.theta) * p.facingDir;
      desiredRotY = Math.atan2(-tx, -tz);
    }
    const rotDelta = wrapAngleDelta(desiredRotY - p.rotY);
    p.rotY += THREE.MathUtils.clamp(rotDelta, -12 * dt, 12 * dt);

    if (climberGroupRef.current) {
      climberGroupRef.current.position.set(wx, p.y, wz);
      climberGroupRef.current.rotation.y = p.rotY;
      climberGroupRef.current.visible =
        p.invulnTimer <= 0 || Math.floor(p.invulnTimer * 18) % 2 === 0;
    }
    if (climberBodyRef.current && isBodyAlive(climberBodyRef.current)) {
      climberBodyRef.current.setNextKinematicTranslation({
        x: wx,
        y: p.y + 0.9,
        z: wz,
      });
    }

    const cv = climberVisualRef.current;
    cv.vy = p.vy;
    cv.vTheta = p.vTheta;
    cv.inAlcove = p.inAlcove;
    cv.wallProximity = THREE.MathUtils.clamp(
      1 - (p.radius - TOWER_RADIUS) / 2.2,
      0,
      1,
    );
    cv.speedRatio = Math.min(1, Math.abs(p.vTheta) / stats.climbSpeed);
    if (p.grappleActive) cv.animState = 'grapple';
    else if (p.mantleTimer > 0) cv.animState = 'mantle';
    else if (p.dashTimer > 0) cv.animState = 'dash';
    else if (!p.grounded) cv.animState = 'jump';
    else if (Math.abs(p.vTheta) > 0.6) cv.animState = 'run';
    else cv.animState = 'idle';

    // Crisp dark contact shadow directly under the climber's feet on ledges & alcove floors
    if (shadowDecalRef.current) {
      let bestFloorY = -999;
      for (const plat of tierData.platforms) {
        if (plat.kind === 'crumble') {
          const rt = worldSyncRef.current.crumbleMap.get(plat.id);
          if (rt && rt.state === 'fallen') continue;
        }
        const dAng = Math.abs(wrapAngleDelta(p.theta - plat.theta));
        if (dAng <= plat.arcSpan * 0.5 + 0.08 && plat.y <= p.y + 0.15) {
          if (plat.y > bestFloorY) bestFloorY = plat.y;
        }
      }
      if (bestFloorY > -500 && p.y - bestFloorY < 10) {
        const hAbove = Math.max(0, p.y - bestFloorY);
        shadowDecalRef.current.visible = true;
        shadowDecalRef.current.position.set(wx, bestFloorY + 0.032, wz);
        const s = Math.max(0.45, 1.25 - hAbove * 0.09);
        shadowDecalRef.current.scale.set(s, s, 1);
        const mat = shadowDecalRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = THREE.MathUtils.clamp(0.86 - hAbove * 0.08, 0.24, 0.86);
      } else {
        shadowDecalRef.current.visible = false;
      }
    }

    // Grounded vertical contact shadow cast directly onto the curved tower wall behind the climber
    if (wallShadowRef.current) {
      const distFromWall = p.radius - TOWER_RADIUS;
      if (!p.inAlcove && distFromWall > 0.15 && distFromWall < 2.8) {
        wallShadowRef.current.visible = true;
        wallShadowRef.current.position.set(
          Math.sin(p.theta) * (TOWER_RADIUS + 0.16),
          p.y + 1.15,
          Math.cos(p.theta) * (TOWER_RADIUS + 0.16),
        );
        wallShadowRef.current.rotation.set(0, p.theta, 0);
        const prox = THREE.MathUtils.clamp(1 - distFromWall / 2.8, 0, 1);
        wallShadowRef.current.scale.set(1.15 + (1 - prox) * 0.4, 2.2, 1);
        const wMat = wallShadowRef.current.material as THREE.MeshBasicMaterial;
        wMat.opacity = 0.22 + prox * 0.44;
      } else {
        wallShadowRef.current.visible = false;
      }
    }

    if (tetherMeshRef.current) {
      if (p.grappleActive && p.grappleTarget) {
        const a = p.grappleTarget;
        _tetherStart.set(wx, p.y + 1.3, wz);
        _tetherEnd.set(
          Math.sin(a.theta) * a.radius,
          a.y - 0.3,
          Math.cos(a.theta) * a.radius,
        );
        _tetherDir.subVectors(_tetherEnd, _tetherStart);
        const len = _tetherDir.length();
        if (len > 0.05) {
          _tetherMid.addVectors(_tetherStart, _tetherEnd).multiplyScalar(0.5);
          tetherMeshRef.current.visible = true;
          tetherMeshRef.current.position.copy(_tetherMid);
          _tetherDir.normalize();
          _tetherQuat.setFromUnitVectors(_yAxis, _tetherDir);
          tetherMeshRef.current.quaternion.copy(_tetherQuat);
          tetherMeshRef.current.scale.set(1, len, 1);
        }
      } else {
        tetherMeshRef.current.visible = false;
      }
    }

    // Update Tumbling Crumble Debris Pool (zero GC, skips GPU upload when idle)
    if (debrisInstRef.current && debrisActiveRef.current) {
      const dPool = debrisPoolRef.current;
      const g = getConfig('gravity');
      let anyAlive = false;
      for (let i = 0; i < MAX_DEBRIS; i++) {
        const d = dPool[i];
        if (d.life > 0) {
          anyAlive = true;
          d.life -= dt;
          d.vy += g * 0.65 * dt;
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.z += d.vz * dt;
          d.rx += d.avx * dt;
          d.ry += d.avy * dt;
          _burstDummy.position.set(d.x, d.y, d.z);
          _burstDummy.rotation.set(d.rx, d.ry, d.rz);
          _burstDummy.scale.set(d.scale * 1.15, d.scale * 0.85, d.scale);
        } else {
          _burstDummy.position.set(0, -999, 0);
          _burstDummy.rotation.set(0, 0, 0);
          _burstDummy.scale.setScalar(0.001);
        }
        _burstDummy.updateMatrix();
        debrisInstRef.current.setMatrixAt(i, _burstDummy.matrix);
      }
      debrisInstRef.current.instanceMatrix.needsUpdate = true;
      debrisActiveRef.current = anyAlive;
    }

    // Update Spark Particles (zero GC, skips GPU upload when idle)
    if (sparkInstRef.current && sparksActiveRef.current) {
      const pool = sparksRef.current;
      let anyAlive = false;
      for (let i = 0; i < MAX_SPARKS; i++) {
        const sp = pool[i];
        if (sp.life > 0) {
          anyAlive = true;
          sp.life -= dt;
          sp.vy -= 9.5 * dt;
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          sp.z += sp.vz * dt;
          const sc = sp.scale * Math.max(0, sp.life / sp.maxLife);
          _burstDummy.position.set(sp.x, sp.y, sp.z);
          _burstDummy.rotation.set(0, 0, 0);
          _burstDummy.scale.setScalar(sc);
        } else {
          _burstDummy.position.set(0, -999, 0);
          _burstDummy.scale.setScalar(0.001);
        }
        _burstDummy.updateMatrix();
        sparkInstRef.current.setMatrixAt(i, _burstDummy.matrix);
      }
      sparkInstRef.current.instanceMatrix.needsUpdate = true;
      sparksActiveRef.current = anyAlive;
    }

    // --- 13. Smart Off-Center Miniature-Diorama Orbit Camera (Closer + Context Zoom + Touch-Safe) ---
    const wormAttacking =
      w.aiState === 'TELEGRAPH' || w.aiState === 'LUNGE';
    let onWallPanel = false;
    if (p.groundedPlatId !== null) {
      for (let i = 0; i < tierData.platforms.length; i++) {
        const pl = tierData.platforms[i];
        if (pl.id === p.groundedPlatId) {
          onWallPanel = pl.kind === 'wallpanel';
          break;
        }
      }
    }
    const climbingCloseWall = !p.inAlcove && (onWallPanel || p.mantleTimer > 0);

    // Off-center horizontal lead frames the climber cleanly clear of the virtual joystick & shows upcoming ledges!
    const horizontalLead = p.inAlcove
      ? 0
      : p.facingDir * (usingTouch ? 0.2 : 0.17);
    const leadTheta =
      p.inAlcove && activeAlcove
        ? activeAlcove.theta
        : p.theta + horizontalLead;
    p.camTheta += wrapAngleDelta(leadTheta - p.camTheta) * Math.min(1, dt * 6.5);
    camThetaRef.current = p.camTheta;

    // Gentle camera height keeps climber framed in the clear upper-middle third (above touch controls, below overhangs)
    const targetCamY = p.inAlcove
      ? p.y + 2.65
      : p.y +
        getConfig('cameraY') +
        (p.grappleActive ? 1.2 : 0) +
        (wormAttacking ? 0.9 : 0) -
        (climbingCloseWall ? 0.55 : 0);
    p.camY = THREE.MathUtils.lerp(p.camY, targetCamY, Math.min(1, dt * 6.0));

    const aspect = size.width / Math.max(1, size.height);
    const portraitPullback =
      aspect < 1 ? Math.min(1.48, 1 / Math.sqrt(Math.max(aspect, 0.45))) : 1;

    // Smooth context-aware distance: tighter on flat walls/alcoves, pulling smoothly out on worm lunges!
    let contextMult = 1.0;
    if (wormAttacking) contextMult = 1.24;
    else if (p.grappleActive) contextMult = 1.12;
    else if (p.inAlcove) contextMult = 0.88;
    else if (climbingCloseWall) contextMult = 0.87;

    const targetDist = getConfig('cameraZ') * contextMult * portraitPullback;
    p.camDist = THREE.MathUtils.lerp(p.camDist, targetDist, Math.min(1, dt * 4.5));

    const shakeX =
      p.shakeIntensity > 0 ? (Math.random() - 0.5) * p.shakeIntensity : 0;
    const shakeY =
      p.shakeIntensity > 0 ? (Math.random() - 0.5) * p.shakeIntensity : 0;
    const shakeRoll =
      p.shakeIntensity > 0 ? (Math.random() - 0.5) * p.shakeIntensity * 0.08 : 0;

    _camDesired.set(
      Math.sin(p.camTheta) * p.camDist + shakeX,
      p.camY + shakeY,
      Math.cos(p.camTheta) * p.camDist,
    );
    camera.position.lerp(_camDesired, Math.min(1, dt * 9));

    if (p.inAlcove) {
      // Aim cleanly beneath the vaulted arch straight at the 1.38x climber
      _camLookAt.set(wx, p.y + 1.35, wz);
    } else {
      // Off-center look-at keeps climber framed slightly above center (away from bottom virtual controls)
      // while showing forward ledges and the coiling Leviathan
      const touchYBias = usingTouch ? -0.35 : 0.0;
      _camLookAt.set(
        Math.sin(p.camTheta) * 2.4,
        p.y + 1.55 + touchYBias,
        Math.cos(p.camTheta) * 2.4,
      );
    }
    _camDir.subVectors(_camLookAt, camera.position).normalize();
    const targetYaw = Math.atan2(-_camDir.x, -_camDir.z);
    const targetPitch = Math.asin(THREE.MathUtils.clamp(_camDir.y, -0.9, 0.9));

    camera.rotation.order = 'YXZ';
    p.camYaw += wrapAngleDelta(targetYaw - p.camYaw) * Math.min(1, dt * 10);
    p.camPitch = THREE.MathUtils.lerp(p.camPitch, targetPitch, Math.min(1, dt * 10));
    p.camRoll = THREE.MathUtils.lerp(p.camRoll, shakeRoll, Math.min(1, dt * 12));
    camera.rotation.set(p.camPitch, p.camYaw, p.camRoll);

    // --- 14. Throttled Discrete HUD Telemetry Push ---
    const altPct = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          ((p.y - tierData.spawnY) /
            Math.max(1, tierData.goalY - tierData.spawnY)) *
            100,
        ),
      ),
    );
    const stamPct = Math.max(
      0,
      Math.min(100, Math.round((p.stamina / Math.max(1, p.maxStamina)) * 100)),
    );
    const wormWarning =
      w.aiState === 'LUNGE' ? 1 : w.aiState === 'TELEGRAPH' ? 0.7 : 0;
    const grappleReady = bestAnchor !== null;
    const last = lastHudSentRef.current;
    if (
      last.inAlcove !== p.inAlcove ||
      last.wormState !== w.aiState ||
      last.wormVariant !== wormVariant ||
      last.grappleReady !== grappleReady ||
      Math.abs(last.altitudePct - altPct) >= 2 ||
      Math.abs(last.staminaPct - stamPct) >= 4 ||
      last.combo !== p.combo ||
      last.hearts !== p.hearts ||
      last.freefalling !== p.freefallActive
    ) {
      const next: HudTelemetry = {
        inAlcove: p.inAlcove,
        wormState: w.aiState,
        wormVariant,
        wormWarning,
        grappleReady,
        altitudePct: altPct,
        staminaPct: stamPct,
        combo: p.combo,
        hearts: p.hearts,
        maxHearts: p.maxHearts,
        freefalling: p.freefallActive,
      };
      lastHudSentRef.current = next;
      onTelemetry(next);
    }
  });

  return (
    <group>
      <GoldenHourIBL />

      {/* High-Contrast Golden-Hour Key + Cool Slate-Blue Shadow Fill + Strong Warm Rim Backlight */}
      <ambientLight
        color={getConfig('ambientColor')}
        intensity={getConfig('ambientIntensity')}
      />
      <hemisphereLight
        color={getConfig('hemiSkyColor')}
        groundColor={getConfig('hemiGroundColor')}
        intensity={getConfig('hemiIntensity')}
      />
      <GoldenSunAndRimRig
        playerYRef={playerYRef}
        camThetaRef={camThetaRef}
        tier={tier}
      />

      {/* Volumetric Cloud Sea, Golden Sky, Sunbeams & Dust Motes */}
      <GoldenHourAtmosphere playerYRef={playerYRef} baseY={tierData.baseY} />

      {/* Sculpted Procedural 20-Tier Stone Tower + Breach Fissures */}
      <TowerWorld
        tierData={tierData}
        materials={materials}
        worldSyncRef={worldSyncRef}
      />

      {/* Colossal Cubic-Spline Chitinous Leviathan Worm (Stone / Armored / Twin Variants) */}
      <GiantWorm
        wormStateRef={wormStateRef}
        materials={materials}
        variant={wormVariant}
      />

      {/* Articulated Hero Climber (Heroic 7.3-Head Proportions, High-Contrast Palette & Built-In Fresnel Rim Shader) */}
      <group ref={climberGroupRef}>
        <ClimberCharacter visualRef={climberVisualRef} />
      </group>

      {/* Kinematic Collider Synced to Climber */}
      <RigidBody
        ref={climberBodyRef}
        type="kinematicPosition"
        colliders="ball"
        position={[0, tierData.spawnY + 0.9, PLAYER_ORBIT_RADIUS]}>
        <mesh visible={false}>
          <sphereGeometry args={[0.55]} />
        </mesh>
      </RigidBody>

      {/* Crisp Dark Contact Shadow Directly Beneath Climber's Feet */}
      <mesh
        ref={shadowDecalRef}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}>
        <planeGeometry args={[1.38, 1.38]} />
        <meshBasicMaterial
          map={contactShadowTex}
          transparent
          opacity={0.84}
          depthWrite={false}
        />
      </mesh>

      {/* Grounded Contact Shadow Cast Onto the Curved Tower Masonry Behind the Climber */}
      <mesh ref={wallShadowRef} visible={false}>
        <planeGeometry args={[1.0, 1.0]} />
        <meshBasicMaterial
          map={contactShadowTex}
          transparent
          opacity={0.5}
          depthWrite={false}
        />
      </mesh>

      {/* Taut Brass Grapple Tether Rope */}
      <mesh ref={tetherMeshRef} visible={false} material={materials.brass}>
        <cylinderGeometry args={[0.045, 0.045, 1, 6]} />
      </mesh>

      {/* Tumbling Sandstone Crumble Debris Pool (no shadow-casting overhead on small debris) */}
      <instancedMesh
        ref={debrisInstRef}
        args={[undefined, undefined, MAX_DEBRIS]}
        material={materials.crumbleStone}
        castShadow={false}
        frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>

      {/* Impact & Coin Spark Burst Pool */}
      <instancedMesh
        ref={sparkInstRef}
        args={[undefined, undefined, MAX_SPARKS]}
        frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color="#ffe07a" />
      </instancedMesh>
    </group>
  );
}

/** WebGL2 context preflight probe. */
function canCreateWebGLContext(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    probeCanvas.width = 0;
    probeCanvas.height = 0;
    return true;
  } catch {
    return false;
  }
}

function WebGlUnavailableFallback() {
  return (
    <div
      role="alert"
      className="w-full h-full flex items-center justify-center bg-stone-950 text-amber-100 p-6 text-center text-sm">
      3D graphics unavailable on this device or browser tab.
    </div>
  );
}

const WEBGL_CONTEXT_ERROR_RE = /webgl2? context/i;

class CanvasErrorBoundary extends Component<
  {children: React.ReactNode},
  {error: Error | null}
> {
  state: {error: Error | null} = {error: null};

  static getDerivedStateFromError(error: Error) {
    return {error};
  }

  componentDidCatch(error: Error) {
    if (WEBGL_CONTEXT_ERROR_RE.test(error?.message ?? '')) {
      console.error(error);
    }
  }

  render() {
    const {error} = this.state;
    if (error) {
      if (!WEBGL_CONTEXT_ERROR_RE.test(error.message ?? '')) {
        throw error;
      }
      return <WebGlUnavailableFallback />;
    }
    return this.props.children;
  }
}

function CanvasSleepInvalidator({
  paused,
  visible,
}: {
  paused: boolean;
  visible: boolean;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const gl = useThree((state) => state.gl);
  const clock = useThree((state) => state.clock);
  const frameloop = useThree((state) => state.frameloop);
  const maxElapsedRef = useRef(0);
  const prevFrameloopRef = useRef(frameloop);

  useFrame((state, delta) => {
    const frameClock = state?.clock;
    if (typeof frameClock?.elapsedTime !== 'number') return;
    if (frameClock.elapsedTime < maxElapsedRef.current) {
      const safeDelta = Number.isFinite(delta)
        ? Math.min(Math.max(delta, 0), 0.1)
        : 0;
      frameClock.elapsedTime = maxElapsedRef.current + safeDelta;
    }
    maxElapsedRef.current = frameClock.elapsedTime;
  }, -100);

  useEffect(() => {
    if (
      typeof clock?.elapsedTime === 'number' &&
      clock.elapsedTime < maxElapsedRef.current
    ) {
      clock.elapsedTime = maxElapsedRef.current;
    }
    const prevFrameloop = prevFrameloopRef.current;
    prevFrameloopRef.current = frameloop;
    if (!visible || frameloop === 'never' || typeof invalidate !== 'function') {
      return;
    }
    if (paused || prevFrameloop !== 'always') {
      invalidate();
    }
    if (!paused) return;
    const canvas = gl?.domElement;
    if (typeof canvas?.addEventListener !== 'function') return;
    const handleContextRestored = () => invalidate();
    canvas.addEventListener('webglcontextrestored', handleContextRestored);
    return () => {
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
    };
  }, [clock, frameloop, gl, invalidate, paused, visible]);

  return null;
}

export function Game({
  gameState,
  setGameState,
  gameStateRef,
  externalInputRef,
  touchRef,
  assistOnRef,
  progressionRef,
  isPaused,
  onTelemetry,
  onEarnCoins,
}: {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  gameStateRef: React.MutableRefObject<GameState>;
  externalInputRef?: React.MutableRefObject<InputSnapshot>;
  touchRef: React.MutableRefObject<TouchState>;
  assistOnRef: React.MutableRefObject<boolean>;
  progressionRef: React.MutableRefObject<PlayerProgression>;
  isPaused: boolean;
  onTelemetry: (t: HudTelemetry) => void;
  onEarnCoins: (amount: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useInput(containerRef, {enabled: true, externalInputRef});
  const [webGlAvailable, setWebGlAvailable] = useState(canCreateWebGLContext);
  const [isContextLost, setIsContextLost] = useState(false);
  const isPageVisible = usePageVisibility();

  const pgWindow =
    typeof window !== 'undefined' ? (window as PlaygroundWindow) : undefined;
  const isHeadlessRenderThrottled =
    pgWindow?.__PLAYGROUND_RENDER_ON_CAPTURE__ === true ||
    typeof pgWindow?.__PLAYGROUND_WRAP_WEBGL_RENDERER__ === 'function';

  const sceneBg = useMemo(
    () => ({background: new THREE.Color(getConfig('backgroundColor'))}),
    [],
  );

  const createGlRenderer = useCallback(
    (defaultProps: Record<string, unknown>) => {
      try {
        const context =
          !defaultProps.context &&
          defaultProps.canvas instanceof HTMLCanvasElement
            ? (defaultProps.canvas.getContext('webgl2', {
                alpha: false,
                antialias: false,
                powerPreference: 'high-performance',
                preserveDrawingBuffer: true,
              }) ?? undefined)
            : undefined;
        const renderer = new THREE.WebGLRenderer({
          ...defaultProps,
          ...(context ? {context} : {}),
          alpha: false,
          antialias: false,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        });
        // Hard guard against sub-10px drawing buffer resizing during fullscreen/minimize transitions
        const origSetSize = renderer.setSize.bind(renderer);
        renderer.setSize = (
          width: number,
          height: number,
          updateStyle?: boolean,
        ) => {
          if (
            !Number.isFinite(width) ||
            !Number.isFinite(height) ||
            width < 10 ||
            height < 10
          ) {
            return;
          }
          origSetSize(width, height, updateStyle);
        };
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = true;
        return renderer;
      } catch (err) {
        console.error(err);
        setWebGlAvailable(false);
        return new Promise<never>(() => {});
      }
    },
    [],
  );

  const effectivelyPaused = isPaused || isContextLost;

  return (
    <div
      ref={containerRef}
      className="w-full h-full canvas-wrapper bg-[#c89c60]">
      {webGlAvailable ? (
        <CanvasErrorBoundary>
          <Canvas
            frameloop={
              !isPageVisible || isContextLost
                ? 'never'
                : isPaused && !isHeadlessRenderThrottled
                  ? 'demand'
                  : 'always'
            }
            shadows="percentage"
            dpr={CANVAS_DPR}
            resize={CANVAS_RESIZE}
            camera={CANVAS_CAMERA}
            gl={createGlRenderer}
            scene={sceneBg}
            className="w-full h-full block">
            <CanvasSleepInvalidator
              paused={effectivelyPaused}
              visible={isPageVisible && !isContextLost}
            />
            <ViewportSyncController
              containerRef={containerRef}
              onContextLostChange={setIsContextLost}
            />
            <Suspense fallback={null}>
              <Physics
                gravity={[0, getConfig('gravity'), 0]}
                paused={gameState.status !== 'PLAYING' || effectivelyPaused}
                timeStep={1 / 60}
                interpolate={false}>
                <TowerScene
                  gameState={gameState}
                  setGameState={setGameState}
                  inputRef={inputRef}
                  touchRef={touchRef}
                  assistOnRef={assistOnRef}
                  progressionRef={progressionRef}
                  isPaused={effectivelyPaused}
                  gameStateRef={gameStateRef}
                  onTelemetry={onTelemetry}
                  onEarnCoins={onEarnCoins}
                />
              </Physics>
            </Suspense>
          </Canvas>
        </CanvasErrorBoundary>
      ) : (
        <WebGlUnavailableFallback />
      )}
    </div>
  );
}
