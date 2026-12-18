// tslint:disable
/* eslint-disable */
import {
  Info,
  Play,
  RotateCw,
  Settings,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {getConfig, THEME, TOTAL_TIERS} from './constants';
import {Game} from './Game';
import {createInitialInputSnapshot, type InputSnapshot} from './input';
import {
  ATTRIBUTE_CATALOG,
  type AttributeKey,
  GEAR_CATALOG,
  type GearKey,
  getAttributeCost,
  getGearNextCost,
  loadProgression,
  MAX_ATTR_LEVEL,
  MAX_GEAR_TIER,
  type PlayerProgression,
  saveProgression,
} from './progression';
import {
  createTouchState,
  useTouchMode,
  useTouchReset,
  WormTowerTouchControls,
} from './TouchControls';
import type {HudTelemetry} from './types';
import BackgroundMusic from './utils/BackgroundMusic';
import {
  gameAudio,
  type GameState,
  MenuOverlay,
  useIsMobile,
} from './utils/helper';
import {
  usePlayground,
  usePlaygroundGameLifecycle,
  usePlaygroundResume,
  useRpc,
} from './utils/usePlayground';

export default function App() {
  // --- PLAYGROUND SDK INTEGRATION ---
  const {sdk, isReady} = usePlayground();
  const [exitChat] = useRpc<Record<string, unknown>, void>('ExitChat');
  const isMobile = useIsMobile();
  const playfieldRef = useRef<HTMLDivElement>(null);
  const sharedInputRef = useRef<InputSnapshot>(createInitialInputSnapshot());
  const touchRef = useRef(createTouchState());
  const showTouchControls = useTouchMode(touchRef);

  // Bind non-passive touchstart/touchmove/touchend on the playfield container so rapid thumb swipes
  // & simultaneous multi-touch jump/hook inputs never stall or trigger mobile browser scroll/zoom jitter.
  useEffect(() => {
    const el = playfieldRef.current;
    if (!el) return;
    const preventScrollZoom = (e: TouchEvent) => {
      if (
        (e.target as Element | null)?.closest?.(
          '[data-playground-modal="true"], [data-overlay-container], dialog, [role="dialog"]',
        )
      ) {
        return;
      }
      if (e.cancelable) {
        e.preventDefault();
      }
    };
    el.addEventListener('touchstart', preventScrollZoom, {passive: false});
    el.addEventListener('touchmove', preventScrollZoom, {passive: false});
    el.addEventListener('touchend', preventScrollZoom, {passive: false});
    return () => {
      el.removeEventListener('touchstart', preventScrollZoom);
      el.removeEventListener('touchmove', preventScrollZoom);
      el.removeEventListener('touchend', preventScrollZoom);
    };
  }, []);

  // Persistent localStorage Progression (Coins, Highest Tier 1-20, Attributes & Tiered Gear)
  const [progression, setProgression] = useState<PlayerProgression>(() =>
    loadProgression(),
  );
  const progressionRef = useRef<PlayerProgression>(progression);
  progressionRef.current = progression;

  useEffect(() => {
    saveProgression(progression);
  }, [progression]);

  // Do not remove: Playground save/resume
  const {initialLevel, initialScore, persistenceEnabled, autoStartPending} =
    usePlaygroundResume({
      isReady,
      onAutoStart: () => {
        if (gameStateRef.current.status === 'START') {
          initGame();
        }
      },
    });

  const startLevel = Math.min(
    Math.max(initialLevel, progression.highestTier),
    TOTAL_TIERS,
  );
  const startScore = initialScore;

  const levelStartScoreRef = useRef(startScore);
  const prevLevelRef = useRef(startLevel);
  const runWonRef = useRef(false);

  const [gameState, setGameState] = useState<GameState>({
    status: 'START',
    score: startScore,
    level: startLevel,
    lives: getConfig('startingLives'),
  });

  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;

  const [gameKey, setGameKey] = useState(0);
  const [isGameMenuOpen, setIsGameMenuOpen] = useState(false);
  const [isHowToPlayOpen, setIsHowToPlayOpen] = useState(false);
  const [isOutpostOpen, setIsOutpostOpen] = useState(false);
  const [outpostTab, setOutpostTab] = useState<'attributes' | 'gear'>(
    'attributes',
  );
  const [isMusicMuted, setIsMusicMuted] = useState(false);
  const [isSfxMuted, setIsSfxMuted] = useState(false);
  const [assistOn, setAssistOn] = useState(false);
  const assistOnRef = useRef(assistOn);
  assistOnRef.current = assistOn;

  const [showControlsHint, setShowControlsHint] = useState(true);
  const [telemetry, setTelemetry] = useState<HudTelemetry>({
    inAlcove: false,
    wormState: 'PATROL',
    wormVariant: 'stone',
    wormWarning: 0,
    grappleReady: false,
    altitudePct: 0,
    staminaPct: 100,
    combo: 0,
    hearts: getConfig('startingLives'),
    maxHearts: getConfig('startingLives'),
    freefalling: false,
  });

  // Placed strictly AFTER gameState & isGameMenuOpen useState declarations
  useTouchReset(touchRef, gameState.status, showTouchControls, isGameMenuOpen);

  useEffect(() => {
    gameAudio.setVolume(getConfig('defaultSfxVolume'));
  }, []);

  useEffect(() => {
    if (gameState.level !== prevLevelRef.current) {
      prevLevelRef.current = gameState.level;
      levelStartScoreRef.current = gameStateRef.current.score;
    }
  }, [gameState.level]);

  // Persist highest unlocked tier whenever a tier is cleared or Summit reached
  useEffect(() => {
    if (gameState.status === 'LEVEL_COMPLETE') {
      const unlocked = Math.min(TOTAL_TIERS, gameState.level + 1);
      setProgression((prev) =>
        unlocked > prev.highestTier ? {...prev, highestTier: unlocked} : prev,
      );
    } else if (gameState.status === 'VICTORY') {
      runWonRef.current = true;
      setProgression((prev) =>
        prev.highestTier < TOTAL_TIERS
          ? {...prev, highestTier: TOTAL_TIERS}
          : prev,
      );
    }
  }, [gameState.status, gameState.level]);

  // Auto-hide subtle desktop control hint after 5.5 seconds of play
  useEffect(() => {
    if (gameState.status !== 'PLAYING') return;
    setShowControlsHint(true);
    const id = window.setTimeout(() => setShowControlsHint(false), 5500);
    return () => window.clearTimeout(id);
  }, [gameState.status, gameKey]);

  // Android TV / host Back-key handshake
  useEffect(() => {
    const canHandle =
      ['PLAYING', 'PAUSED'].includes(gameState.status) ||
      isGameMenuOpen ||
      isHowToPlayOpen ||
      isOutpostOpen;
    (window as unknown as Record<string, unknown>).canHandleBackKey = canHandle;
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        {
          type: 'PLAYGROUND_CAN_HANDLE_BACK_KEY',
          value: canHandle,
        },
        '*',
      );
    }
  }, [gameState.status, isGameMenuOpen, isHowToPlayOpen, isOutpostOpen]);

  // Escape key toggles Game Menu during gameplay or closes modals cleanly
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (event.key !== 'Escape' && event.code !== 'Escape') return;

      if (isHowToPlayOpen) {
        event.preventDefault();
        setIsHowToPlayOpen(false);
        return;
      }
      if (isOutpostOpen) {
        event.preventDefault();
        setIsOutpostOpen(false);
        return;
      }

      const status = gameStateRef.current.status;
      if (status === 'PLAYING') {
        event.preventDefault();
        setIsGameMenuOpen((open) => !open);
      } else if (status === 'START') {
        exitChat({}).catch(() => {});
      } else if (status === 'GAME_OVER' || status === 'VICTORY') {
        event.preventDefault();
        setIsGameMenuOpen(false);
        setIsHowToPlayOpen(false);
        setIsOutpostOpen(false);
        setGameState((prev) => ({...prev, status: 'START'}));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isHowToPlayOpen, isOutpostOpen, exitChat]);

  // --- Game Init / Run Control ---
  const startRun = useCallback(
    (level: number, score: number) => {
      const clampedLevel = Math.max(1, Math.min(TOTAL_TIERS, level));
      levelStartScoreRef.current = score;
      prevLevelRef.current = clampedLevel;
      runWonRef.current = false;
      setIsGameMenuOpen(false);
      setIsHowToPlayOpen(false);
      setIsOutpostOpen(false);
      Object.assign(sharedInputRef.current, createInitialInputSnapshot());
      setGameState((prev) => ({
        ...prev,
        status: 'PLAYING',
        level: clampedLevel,
        score,
        lives: getConfig('startingLives'),
      }));
      setGameKey((prev) => prev + 1);
      if (sdk) {
        sdk.startGame();
      }
    },
    [sdk],
  );

  const initGame = useCallback(() => {
    gameAudio.playCrispClick();
    if (persistenceEnabled && !runWonRef.current) {
      startRun(gameStateRef.current.level, levelStartScoreRef.current);
    } else if (
      gameStateRef.current.status === 'GAME_OVER' ||
      progressionRef.current.highestTier > 1
    ) {
      startRun(gameStateRef.current.level, levelStartScoreRef.current);
    } else {
      startRun(1, 0);
    }
  }, [startRun, persistenceEnabled]);

  const resetGame = useCallback(() => {
    gameAudio.playCrispClick();
    startRun(1, 0);
  }, [startRun]);

  const advanceNextTier = useCallback(() => {
    gameAudio.playCrispClick();
    const nextTier = Math.min(TOTAL_TIERS, gameStateRef.current.level + 1);
    startRun(nextTier, gameStateRef.current.score);
  }, [startRun]);

  const retryCurrentTier = useCallback(() => {
    gameAudio.playCrispClick();
    setIsGameMenuOpen(false);
    setIsHowToPlayOpen(false);
    setIsOutpostOpen(false);
    startRun(gameStateRef.current.level, levelStartScoreRef.current);
  }, [startRun]);

  const quitToMenu = useCallback(() => {
    gameAudio.playCrispClick();
    setIsGameMenuOpen(false);
    setIsHowToPlayOpen(false);
    setIsOutpostOpen(false);
    setGameState((prev) => ({...prev, status: 'START'}));
  }, []);

  const handleEarnCoins = useCallback((amount: number) => {
    if (amount <= 0) return;
    setProgression((prev) => ({...prev, coins: prev.coins + amount}));
  }, []);

  const buyAttribute = useCallback((key: AttributeKey) => {
    const item = ATTRIBUTE_CATALOG.find((a) => a.key === key);
    if (!item) return;
    setProgression((prev) => {
      const lv = prev.upgrades[key];
      if (lv >= MAX_ATTR_LEVEL) return prev;
      const cost = getAttributeCost(item, lv);
      if (prev.coins < cost) return prev;
      gameAudio.playPowerupChime();
      return {
        ...prev,
        coins: prev.coins - cost,
        upgrades: {...prev.upgrades, [key]: lv + 1},
      };
    });
  }, []);

  const buyGear = useCallback((key: GearKey) => {
    const item = GEAR_CATALOG.find((g) => g.key === key);
    if (!item) return;
    setProgression((prev) => {
      const curTier = prev.gear[key];
      if (curTier >= MAX_GEAR_TIER) return prev;
      const cost = getGearNextCost(item, curTier);
      if (prev.coins < cost) return prev;
      gameAudio.playLevelUpStinger();
      return {
        ...prev,
        coins: prev.coins - cost,
        gear: {...prev.gear, [key]: curTier + 1},
      };
    });
  }, []);

  const toggleSfx = useCallback(() => {
    const muted = gameAudio.toggleMute();
    setIsSfxMuted(muted);
    if (!muted) gameAudio.playCrispClick();
  }, []);

  const toggleMusic = useCallback(() => {
    gameAudio.playCrispClick();
    setIsMusicMuted((prev) => !prev);
  }, []);

  const toggleAssist = useCallback(() => {
    gameAudio.playCrispClick();
    setAssistOn((prev) => !prev);
  }, []);

  // --- PLAYGROUND SDK SCORE & LIFECYCLE REPORTING ---
  usePlaygroundGameLifecycle(gameState, sdk);

  // Auto-start when ?autoplay is in the URL
  const hasAutoplayed = useRef(false);
  useEffect(() => {
    if (
      !hasAutoplayed.current &&
      new URLSearchParams(window.location.search).has('autoplay')
    ) {
      hasAutoplayed.current = true;
      initGame();
    }
  }, [initGame]);

  const isPaused = isGameMenuOpen || isHowToPlayOpen || isOutpostOpen;
  const isMusicPlaying =
    ['PLAYING', 'LEVEL_COMPLETE'].includes(gameState.status) && !isPaused;
  const wormDanger =
    gameState.status === 'PLAYING' &&
    !telemetry.inAlcove &&
    !telemetry.freefalling &&
    (telemetry.wormState === 'TELEGRAPH' || telemetry.wormState === 'LUNGE');

  const variantLabel =
    telemetry.wormVariant === 'twin'
      ? 'TWIN HYDRA'
      : telemetry.wormVariant === 'armored'
        ? 'ARMORED'
        : null;

  return (
    <div
      className="fixed inset-0 overflow-hidden touch-none flex flex-col bg-[#1b1714] text-amber-50 select-none"
      style={{fontFamily: THEME.fontBody}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Plus+Jakarta+Sans:wght@500;700;800&display=swap');
      `}</style>

      <BackgroundMusic
        url={getConfig('backgroundMusicUrl')}
        isPlaying={isMusicPlaying}
        isMuted={isMusicMuted}
        volume={getConfig('defaultMusicVolume')}
      />

      {/* Compact Responsive Gameplay Header (zero horizontal overflow at 360px, Menu exclusively top-right) */}
      {gameState.status === 'PLAYING' && (
        <header className="w-full max-w-full overflow-x-hidden flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1 px-2 sm:px-3 py-1.5 bg-[#1b1714]/92 border-b border-amber-700/40 z-20 shrink-0">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            <div className="px-1.5 sm:px-2 py-0.5 rounded-md bg-amber-900/60 border border-amber-500/40 text-amber-200 text-[10px] sm:text-xs font-bold whitespace-nowrap">
              T{gameState.level}/{TOTAL_TIERS}
            </div>
            <div className="px-1.5 sm:px-2 py-0.5 rounded-md bg-stone-900/80 border border-stone-600/50 text-amber-100 text-[10px] sm:text-xs font-bold whitespace-nowrap">
              {gameState.score} pts
            </div>
            <div className="px-1.5 sm:px-2 py-0.5 rounded-md bg-amber-950/85 border border-amber-400/50 text-amber-300 text-[10px] sm:text-xs font-bold whitespace-nowrap">
              {progression.coins}g
            </div>
            <div
              className="px-1.5 sm:px-2 py-0.5 rounded-md bg-stone-900/80 border border-rose-500/40 text-rose-200 text-[10px] sm:text-xs font-bold whitespace-nowrap"
              aria-label={`Hearts ${telemetry.hearts} of ${telemetry.maxHearts}`}>
              {'♥'.repeat(Math.max(0, telemetry.hearts))}
              <span className="text-stone-600">
                {'♥'.repeat(Math.max(0, telemetry.maxHearts - telemetry.hearts))}
              </span>
            </div>
            <div className="px-1.5 sm:px-2 py-0.5 rounded-md bg-stone-900/80 border border-cyan-500/40 text-cyan-200 text-[10px] sm:text-xs font-semibold whitespace-nowrap">
              Grip {telemetry.staminaPct}%
            </div>
            <div className="px-1.5 sm:px-2 py-0.5 rounded-md bg-stone-900/80 border border-amber-500/30 text-amber-200/90 text-[10px] sm:text-xs font-semibold whitespace-nowrap">
              {telemetry.altitudePct}%
            </div>
            {variantLabel && (
              <div className="hidden sm:block px-2 py-0.5 rounded-md bg-stone-800/90 border border-orange-500/50 text-orange-200 text-[10px] font-bold whitespace-nowrap">
                {variantLabel}
              </div>
            )}
            {telemetry.inAlcove && (
              <div className="px-1.5 sm:px-2 py-0.5 rounded-md bg-emerald-900/85 border border-emerald-400 text-emerald-200 text-[10px] sm:text-xs font-extrabold whitespace-nowrap">
                SAFE
              </div>
            )}
            {wormDanger && (
              <div className="px-1.5 sm:px-2 py-0.5 rounded-md bg-orange-950/90 border border-orange-400 text-orange-200 text-[10px] sm:text-xs font-extrabold whitespace-nowrap animate-pulse">
                BREACH!
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              gameAudio.playCrispClick();
              setIsGameMenuOpen((open) => !open);
            }}
            className="shrink-0 min-h-[36px] px-2.5 sm:px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/60 text-amber-100 text-xs font-bold flex items-center gap-1 transition-colors">
            <Settings size={14} />
            <span>Menu</span>
          </button>
        </header>
      )}

      {/* Main 3D WebGL Canvas Wrapper (touch-action: none + passive: false touch lock) */}
      <div
        ref={playfieldRef}
        className="flex-1 w-full min-h-0 relative overflow-hidden touch-none"
        style={{touchAction: 'none'}}>
        <Game
          key={gameKey}
          gameState={gameState}
          setGameState={setGameState}
          gameStateRef={gameStateRef}
          externalInputRef={sharedInputRef}
          touchRef={touchRef}
          assistOnRef={assistOnRef}
          progressionRef={progressionRef}
          isPaused={isPaused}
          onTelemetry={setTelemetry}
          onEarnCoins={handleEarnCoins}
        />

        {/* Subtle Fiery Edge Vignette when Giant Worm Breaches / Locks On */}
        {wormDanger && (
          <div
            className="absolute inset-0 pointer-events-none z-10 transition-opacity duration-200"
            style={{
              boxShadow: 'inset 0 0 65px rgba(255, 72, 20, 0.58)',
            }}
          />
        )}

        {/* Slow-Motion Freefall Capture Banner */}
        {telemetry.freefalling && gameState.status === 'PLAYING' && (
          <div className="absolute inset-x-4 top-8 flex justify-center pointer-events-none z-10">
            <div
              className="px-4 py-1.5 rounded-full bg-orange-950/85 border border-orange-400/80 text-orange-200 text-sm sm:text-base font-black tracking-widest uppercase shadow-xl"
              style={{fontFamily: THEME.fontDisplay}}>
              Into the Clouds...
            </div>
          </div>
        )}

        {/* Two-Thumb Touch Controls Overlay (HTML DOM sibling outside <Game />, gated strictly on useTouchMode) */}
        {showTouchControls &&
          gameState.status === 'PLAYING' &&
          !isPaused &&
          !telemetry.freefalling && (
            <WormTowerTouchControls
              touchRef={touchRef}
              grappleReady={telemetry.grappleReady}
              stickRadiusPx={getConfig('stickRadiusPx')}
            />
          )}

        {/* Brief Auto-Hiding Desktop Hint (never rendered during touch mode) */}
        {gameState.status === 'PLAYING' &&
          !isPaused &&
          !showTouchControls &&
          !telemetry.freefalling &&
          showControlsHint && (
            <div className="absolute bottom-3 inset-x-4 flex justify-center pointer-events-none z-10">
              <div className="px-3 py-1.5 rounded-full bg-stone-950/75 border border-amber-500/35 text-amber-100/95 text-xs font-medium shadow-md">
                A/D Orbit · Space Jump · E/Click Grapple · W Hide in Emerald Alcove · Q Dash
              </div>
            </div>
          )}
      </div>

      {/* START SCREEN OVERLAY (Mounted at Root, Short-Landscape Safe) */}
      {gameState.status === 'START' &&
        !autoStartPending &&
        !isHowToPlayOpen &&
        !isOutpostOpen && (
          <MenuOverlay tone="neutral" zIndex={40} backdropClassName="bg-black/45">
            <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#1e1915]/95 border-2 border-amber-500/60 rounded-2xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
              <div className="px-2.5 py-0.5 rounded-full bg-emerald-950/90 border border-emerald-400/50 text-emerald-300 text-[11px] font-bold tracking-wider uppercase [@media(max-height:450px)]:hidden">
                20-Tier Diorama Ascent · {progression.coins} Gold
              </div>
              <h1
                className="text-3xl sm:text-4xl [@media(max-height:450px)]:text-2xl leading-tight font-black text-amber-300 text-center tracking-wide"
                style={{fontFamily: THEME.fontDisplay}}>
                {getConfig('title')}
              </h1>
              <p className="text-xs sm:text-sm text-amber-100/90 text-center line-clamp-2">
                Scale ancient sandstone ruins with parkour and brass grapples—duck into glowing emerald alcoves to outsmart the Giant Worm.
              </p>

              {/* Unlocked Tier Selector (1..highestTier) */}
              {progression.highestTier > 1 && (
                <div className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-stone-900/90 border border-amber-500/35 text-xs">
                  <span className="text-amber-200 font-bold">Start Tier:</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        gameAudio.playCrispClick();
                        setGameState((prev) => ({
                          ...prev,
                          level: Math.max(1, prev.level - 1),
                        }));
                      }}
                      className="w-8 h-8 rounded-lg bg-stone-800 hover:bg-stone-700 border border-amber-500/40 font-black text-amber-200">
                      -
                    </button>
                    <span className="min-w-[56px] text-center font-black text-amber-300">
                      {gameState.level} / {progression.highestTier}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        gameAudio.playCrispClick();
                        setGameState((prev) => ({
                          ...prev,
                          level: Math.min(
                            progression.highestTier,
                            prev.level + 1,
                          ),
                        }));
                      }}
                      className="w-8 h-8 rounded-lg bg-stone-800 hover:bg-stone-700 border border-amber-500/40 font-black text-amber-200">
                      +
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={initGame}
                autoFocus
                data-testid="start-button"
                className="w-full min-h-[48px] px-5 py-2.5 [@media(max-height:450px)]:py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-black text-base sm:text-lg [@media(max-height:450px)]:text-sm transition-colors flex items-center justify-center gap-2 shadow-lg">
                <Play size={20} />
                <span>
                  {gameState.level > 1
                    ? `CLIMB TIER ${gameState.level}`
                    : 'START CLIMB'}
                </span>
              </button>

              <div className="w-full grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    gameAudio.playCrispClick();
                    setIsOutpostOpen(true);
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-950/90 hover:bg-amber-900 border border-amber-400/60 text-amber-200 font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5">
                  <Zap size={16} />
                  <span>Outpost Store</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    gameAudio.playCrispClick();
                    setIsHowToPlayOpen(true);
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border border-amber-500/40 text-amber-100 font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5">
                  <Info size={16} />
                  <span>How to Play</span>
                </button>
              </div>
            </div>
          </MenuOverlay>
        )}

      {/* GAME MENU / PAUSE OVERLAY (Primary Resume full-width, ALL secondary buttons in 2-col grid) */}
      {gameState.status === 'PLAYING' &&
        isGameMenuOpen &&
        !isHowToPlayOpen &&
        !isOutpostOpen && (
          <MenuOverlay tone="neutral" zIndex={40} backdropClassName="bg-black/80">
            <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#1e1915] border-2 border-amber-500/60 rounded-2xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
              <h2
                className="text-2xl sm:text-3xl [@media(max-height:450px)]:text-xl leading-tight font-black text-amber-300 text-center"
                style={{fontFamily: THEME.fontDisplay}}>
                Game Menu
              </h2>

              <button
                type="button"
                autoFocus
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsGameMenuOpen(false);
                }}
                className="w-full min-h-[48px] px-5 py-2.5 [@media(max-height:450px)]:py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-black text-base sm:text-lg [@media(max-height:450px)]:text-sm transition-colors flex items-center justify-center gap-2 shadow-lg">
                <Play size={20} />
                <span>Resume</span>
              </button>

              <div className="w-full grid grid-cols-2 gap-2 [@media(max-height:450px)]:gap-1.5">
                <button
                  type="button"
                  onClick={retryCurrentTier}
                  className="min-h-[48px] px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border border-amber-500/40 text-amber-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                  <RotateCw size={15} />
                  <span>Try Level Again</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    gameAudio.playCrispClick();
                    setIsHowToPlayOpen(true);
                  }}
                  className="min-h-[48px] px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border border-amber-500/40 text-amber-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                  <Info size={15} />
                  <span>How to Play</span>
                </button>

                <button
                  type="button"
                  onClick={toggleSfx}
                  className="min-h-[48px] px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border border-amber-500/40 text-amber-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                  {isSfxMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  <span>SFX: {isSfxMuted ? 'Off' : 'On'}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleMusic}
                  className="min-h-[48px] px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border border-amber-500/40 text-amber-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                  {isMusicMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  <span>Music: {isMusicMuted ? 'Off' : 'On'}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleAssist}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 ${
                    assistOn
                      ? 'bg-emerald-900/80 border-emerald-400 text-emerald-100'
                      : 'bg-stone-800 hover:bg-stone-700 border-amber-500/40 text-amber-100'
                  }`}>
                  <Zap size={15} />
                  <span>Assist: {assistOn ? 'On' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={quitToMenu}
                  className="min-h-[48px] px-3 py-2 rounded-xl bg-rose-950/85 hover:bg-rose-900 border border-rose-500/50 text-rose-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5">
                  <span>Quit to Menu</span>
                </button>
              </div>
            </div>
          </MenuOverlay>
        )}

      {/* INTEGRATED OUTPOST STORE OVERLAY (Spend In-Game Gold Coins on Attributes & Tiered Gear) */}
      {isOutpostOpen && (
        <MenuOverlay tone="neutral" zIndex={50} backdropClassName="bg-black/90">
          <div className="w-full max-w-lg max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col bg-[#1d1814] border-2 border-amber-400/75 rounded-2xl p-4 [@media(max-height:450px)]:p-3 gap-2.5 shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-amber-700/40 pb-2">
              <div>
                <h2
                  className="text-xl sm:text-2xl leading-tight font-black text-amber-300"
                  style={{fontFamily: THEME.fontDisplay}}>
                  Climber&apos;s Outpost
                </h2>
                <p className="text-[11px] text-amber-100/75 [@media(max-height:450px)]:hidden">
                  Upgrade climbing stats &amp; unlock visible gear with earned coins
                </p>
              </div>
              <div className="px-3 py-1 rounded-xl bg-amber-950 border border-amber-400/70 text-amber-300 text-sm font-black whitespace-nowrap">
                {progression.coins} Gold
              </div>
            </div>

            {/* Store Category Tabs */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setOutpostTab('attributes');
                }}
                className={`min-h-[40px] rounded-xl font-bold text-xs sm:text-sm border transition-colors ${
                  outpostTab === 'attributes'
                    ? 'bg-amber-400 text-stone-950 border-amber-200'
                    : 'bg-stone-800 text-amber-100 border-stone-600 hover:bg-stone-700'
                }`}>
                Attributes
              </button>
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setOutpostTab('gear');
                }}
                className={`min-h-[40px] rounded-xl font-bold text-xs sm:text-sm border transition-colors ${
                  outpostTab === 'gear'
                    ? 'bg-amber-400 text-stone-950 border-amber-200'
                    : 'bg-stone-800 text-amber-100 border-stone-600 hover:bg-stone-700'
                }`}>
                Climbing Gear
              </button>
            </div>

            {outpostTab === 'attributes' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {ATTRIBUTE_CATALOG.map((item) => {
                  const lv = progression.upgrades[item.key];
                  const isMax = lv >= MAX_ATTR_LEVEL;
                  const cost = getAttributeCost(item, lv);
                  const canAfford = !isMax && progression.coins >= cost;
                  return (
                    <div
                      key={item.key}
                      className="flex flex-col justify-between gap-2 p-2.5 rounded-xl bg-stone-900/90 border border-amber-700/40">
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-extrabold text-amber-200">
                            {item.label}
                          </span>
                          <span className="text-[11px] font-bold text-emerald-300">
                            Lv {lv}/{MAX_ATTR_LEVEL}
                          </span>
                        </div>
                        <p className="text-[11px] text-amber-100/75 mt-0.5 leading-snug">
                          {item.shortDesc}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => buyAttribute(item.key)}
                        className={`w-full min-h-[38px] px-2 py-1.5 rounded-lg font-black text-xs transition-colors ${
                          isMax
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40 cursor-default'
                            : canAfford
                              ? 'bg-amber-400 hover:bg-amber-300 text-stone-950'
                              : 'bg-stone-800 text-stone-500 border border-stone-700 cursor-not-allowed'
                        }`}>
                        {isMax ? 'MAXED' : `Upgrade (${cost}g)`}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {GEAR_CATALOG.map((item) => {
                  const tier = progression.gear[item.key];
                  const isMax = tier >= MAX_GEAR_TIER;
                  const cost = getGearNextCost(item, tier);
                  const canAfford = !isMax && progression.coins >= cost;
                  const nextName = isMax
                    ? item.tierNames[MAX_GEAR_TIER - 1]
                    : item.tierNames[tier];
                  return (
                    <div
                      key={item.key}
                      className="flex flex-col justify-between gap-2 p-2.5 rounded-xl bg-stone-900/90 border border-amber-700/40">
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-extrabold text-amber-200">
                            {item.label}
                          </span>
                          <span className="text-[11px] font-bold text-cyan-300">
                            Tier {tier}/{MAX_GEAR_TIER}
                          </span>
                        </div>
                        <div className="text-[11px] font-bold text-amber-300 mt-0.5">
                          {item.tierNames[tier - 1]}
                        </div>
                        <p className="text-[11px] text-amber-100/75 mt-0.5 leading-snug">
                          {isMax ? item.tierDescs[tier - 1] : `Next: ${item.tierDescs[tier]}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => buyGear(item.key)}
                        className={`w-full min-h-[38px] px-2 py-1.5 rounded-lg font-black text-xs transition-colors ${
                          isMax
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40 cursor-default'
                            : canAfford
                              ? 'bg-emerald-400 hover:bg-emerald-300 text-stone-950'
                              : 'bg-stone-800 text-stone-500 border border-stone-700 cursor-not-allowed'
                        }`}>
                        {isMax ? 'EQUIPPED' : `${nextName} (${cost}g)`}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              autoFocus
              onClick={() => {
                gameAudio.playCrispClick();
                setIsOutpostOpen(false);
              }}
              className="w-full min-h-[44px] px-5 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border border-amber-500/50 text-amber-100 font-black text-sm transition-colors">
              Done
            </button>
          </div>
        </MenuOverlay>
      )}

      {/* HOW TO PLAY OVERLAY */}
      {isHowToPlayOpen && (
        <MenuOverlay tone="neutral" zIndex={50} backdropClassName="bg-black/92">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#1e1915] border-2 border-emerald-400/60 rounded-2xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <h2
              className="text-2xl sm:text-3xl [@media(max-height:450px)]:text-xl leading-tight font-black text-emerald-300 text-center"
              style={{fontFamily: THEME.fontDisplay}}>
              How to Climb
            </h2>

            <div className="w-full space-y-2 text-xs sm:text-sm text-amber-100/95 bg-stone-950/75 border border-stone-700 rounded-xl p-3">
              <p>
                <strong className="text-amber-300">Orbit &amp; Alcoves:</strong>{' '}
                {isMobile
                  ? 'Drag the left stick horizontally to run around ledges, and push Up near emerald doorways to hide inside.'
                  : 'Press A/D or Left/Right to run around the tower. Hold W or Up near glowing emerald doorways to duck inside.'}
              </p>
              <p>
                <strong className="text-amber-300">Jump, Grip &amp; Mantle:</strong>{' '}
                {isMobile
                  ? 'Hold JUMP for full height. Reach balcony rims to automatically mantle using your Grip Endurance.'
                  : 'Press or hold Space to jump. Reaching near a ledge lip automatically mantles you up using Grip Endurance.'}
              </p>
              <p>
                <strong className="text-emerald-300">Brass Grapple &amp; Outpost:</strong>{' '}
                {isMobile
                  ? 'Tap HOOK when an overhead brass ring lights up emerald to zip upward. Spend Gold Coins in the Outpost Store between tiers!'
                  : 'Press E, Shift, or Click when an overhead brass anchor glows to grapple upward. Spend earned Gold Coins in the Outpost Store!'}
              </p>
              <p>
                <strong className="text-orange-300">Watch for Breaches:</strong>{' '}
                When magma fissures crack open on the stone wall and pebbles shower down, duck into an emerald alcove to break the Leviathan&apos;s lock!
              </p>
            </div>

            <button
              type="button"
              autoFocus
              onClick={() => {
                gameAudio.playCrispClick();
                setIsHowToPlayOpen(false);
              }}
              className="w-full min-h-[48px] px-5 py-2.5 [@media(max-height:450px)]:py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-stone-950 font-black text-base transition-colors">
              Close
            </button>
          </div>
        </MenuOverlay>
      )}

      {/* TIER COMPLETE OVERLAY (Tiers 1..19 with Integrated Between-Level Outpost Store Access) */}
      {gameState.status === 'LEVEL_COMPLETE' && !isOutpostOpen && (
        <MenuOverlay tone="victory" zIndex={40} backdropClassName="bg-black/75">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#18221d] border-2 border-emerald-400/70 rounded-2xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <h2
              className="text-3xl sm:text-4xl [@media(max-height:450px)]:text-2xl leading-tight font-black text-emerald-300 text-center"
              style={{fontFamily: THEME.fontDisplay}}>
              Tier {gameState.level} Cleared!
            </h2>
            <p className="text-xs sm:text-sm text-emerald-100/90 text-center">
              Score: <strong className="text-amber-300">{gameState.score}</strong> · Gold:{' '}
              <strong className="text-amber-300">{progression.coins}g</strong>
            </p>
            <button
              type="button"
              autoFocus
              onClick={advanceNextTier}
              className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-stone-950 font-black text-base transition-colors flex items-center justify-center gap-2">
              <Play size={18} />
              <span>Ascend to Tier {gameState.level + 1}</span>
            </button>
            <div className="w-full grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsOutpostOpen(true);
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-950/90 hover:bg-amber-900 border border-amber-400/70 text-amber-200 font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5">
                <Zap size={16} />
                <span>Outpost Store</span>
              </button>
              <button
                type="button"
                onClick={quitToMenu}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border border-stone-600 text-amber-100 font-bold text-xs sm:text-sm transition-colors">
                Main Menu
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* GAME OVER OVERLAY */}
      {gameState.status === 'GAME_OVER' && !isOutpostOpen && (
        <MenuOverlay tone="danger" zIndex={40} backdropClassName="bg-black/80">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#241614] border-2 border-orange-500/70 rounded-2xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <h2
              className="text-3xl sm:text-4xl [@media(max-height:450px)]:text-2xl leading-tight font-black text-orange-300 text-center"
              style={{fontFamily: THEME.fontDisplay}}>
              Fallen Climber
            </h2>
            <p className="text-xs sm:text-sm text-amber-100/90 text-center">
              Tier {gameState.level}/{TOTAL_TIERS} · Score:{' '}
              <strong className="text-amber-300">{gameState.score}</strong> · Gold:{' '}
              <strong className="text-amber-300">{progression.coins}g</strong>
            </p>
            <button
              type="button"
              autoFocus
              onClick={initGame}
              data-testid="start-button"
              className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-black text-base transition-colors flex items-center justify-center gap-2">
              <RotateCw size={18} />
              <span>TRY AGAIN</span>
            </button>
            <div className="w-full grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsOutpostOpen(true);
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-950/90 hover:bg-amber-900 border border-amber-400/70 text-amber-200 font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5">
                <Zap size={16} />
                <span>Outpost Store</span>
              </button>
              <button
                type="button"
                onClick={quitToMenu}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 border border-stone-600 text-amber-100 font-bold text-xs sm:text-sm transition-colors">
                Main Menu
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* VICTORY OVERLAY (Tier 20 Summit Beacon) */}
      {gameState.status === 'VICTORY' && !isOutpostOpen && (
        <MenuOverlay tone="victory" zIndex={40} backdropClassName="bg-black/75">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-[#1e1d14] border-2 border-amber-400/80 rounded-2xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <Trophy
              size={36}
              className="text-amber-300 [@media(max-height:450px)]:hidden"
            />
            <h2
              className="text-3xl sm:text-4xl [@media(max-height:450px)]:text-2xl leading-tight font-black text-amber-300 text-center"
              style={{fontFamily: THEME.fontDisplay}}>
              Summit Crowned!
            </h2>
            <p className="text-xs sm:text-sm text-amber-100/90 text-center">
              All {TOTAL_TIERS} tiers conquered · Final Score:{' '}
              <strong className="text-emerald-300">{gameState.score}</strong>
            </p>
            <div className="w-full grid grid-cols-1 [@media(max-height:450px)]:grid-cols-2 gap-2">
              <button
                type="button"
                autoFocus
                onClick={resetGame}
                data-testid="start-button"
                className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-black text-base transition-colors flex items-center justify-center gap-2">
                <RotateCw size={18} />
                <span>PLAY AGAIN</span>
              </button>
              <button
                type="button"
                onClick={quitToMenu}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 border border-stone-600 text-amber-100 font-bold text-sm transition-colors">
                Main Menu
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}
    </div>
  );
}
