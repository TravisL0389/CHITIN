'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Box,
  Flame,
  Gauge,
  Keyboard,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Trophy,
  Tv,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { POWERUP_META } from '@/data/bestiary';
import { SHIP_CHASSIS, SHIP_CHASSIS_LIST } from '@/data/chassis';
import { synthAudio } from '@/lib/audio';
import {
  applyDraftMod,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  createGameEngine,
  GameEngine,
  getHudSnapshot,
  InputState,
  startNextWave,
  stepGame,
} from '@/lib/game-engine';
import {
  clearHighScores,
  isQualifyingHighScore,
  loadHighScores,
  loadSettings,
  saveHighScore,
  saveSettings,
} from '@/lib/storage';
import {
  ChitinThreeRenderer,
  ResolvedGpuTier,
} from '@/lib/three-renderer';
import {
  DifficultyMode,
  GameSettings,
  GameState,
  GpuQualityPreference,
  HighScoreEntry,
  HudSnapshot,
  ModId,
  WaveSummary,
} from '@/types/game';
import BestiaryModal from '@/components/BestiaryModal';
import ChassisSelectScreen from '@/components/ChassisSelectScreen';
import ControlsModal from '@/components/ControlsModal';
import HighScoresModal from '@/components/HighScoresModal';
import ModDraftModal from '@/components/ModDraftModal';
import TopNav from '@/components/TopNav';

const INITIAL_HUD: HudSnapshot = {
  score: 0,
  highScore: 0,
  wave: 1,
  lives: 3,
  nextExtraLifeAt: 12000,
  activePowerups: [],
  shotsFired: 0,
  shotsHit: 0,
  enemiesDestroyed: 0,
  comboMultiplier: 1,
  comboProgress: 0,
  overdriveCharge: 0,
  overdriveActive: false,
  overdriveTimer: 0,
  dashReadyPct: 100,
  chassis: 'VANGUARD',
  equippedMods: [],
  boss: null,
};

const GPU_CYCLE: readonly GpuQualityPreference[] = ['AUTO', 'HIGH', 'LITE'];

function subscribeReducedMotion(callback: () => void) {
  const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

function getReducedMotionSnapshot() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getReducedMotionServerSnapshot() {
  return false;
}

function formatGpuLabel(
  pref: GpuQualityPreference,
  activeTier: ResolvedGpuTier
): string {
  if (pref === 'AUTO') {
    return activeTier === 'HIGH' ? 'Auto · High' : 'Auto · Lite';
  }
  return pref === 'HIGH' ? 'GPU · High' : 'GPU · Lite';
}

export default function GameWorkspace() {
  const arenaSlotRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const popupCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const threeRendererRef = useRef<ChitinThreeRenderer | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const gameStateRef = useRef<GameState>('TITLE_MENU');
  const lastHudSyncRef = useRef<number>(0);

  const inputRef = useRef<InputState>({
    up: false,
    down: false,
    left: false,
    right: false,
    fire: false,
    dash: false,
    pointerActive: false,
    pointerX: CANVAS_WIDTH / 2,
    pointerY: CANVAS_HEIGHT - 44,
  });

  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [waveSummary, setWaveSummary] = useState<WaveSummary | null>(null);
  const [highScores, setHighScores] = useState<HighScoreEntry[]>([]);
  const [settings, setSettings] = useState<GameSettings>({
    muted: false,
    scanlines: true,
    difficulty: 'STANDARD',
    gpuQuality: 'AUTO',
    chassis: 'VANGUARD',
    visualStyle: 'STARFOX_SNES',
  });
  const [statPointsAvailable, setStatPointsAvailable] = useState(0);
  const [statUpgrades, setStatUpgrades] = useState({ speed: 0, fireRate: 0, agility: 0 });
  const [activeGpuTier, setActiveGpuTier] = useState<ResolvedGpuTier>('HIGH');
  const [contextLost, setContextLost] = useState(false);
  const [arenaBox, setArenaBox] = useState<{ w: number; h: number } | null>(
    null
  );

  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );

  // Modals
  const [bestiaryOpen, setBestiaryOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [scoresOpen, setScoresOpen] = useState(false);

  // Game over high-score registration
  const [qualifiesForBoard, setQualifiesForBoard] = useState(false);
  const [scoreSaved, setScoreSaved] = useState(false);
  const [initials, setInitials] = useState('ACE');

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  // Initialize saved scores, settings, and demo attract engine
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const savedScores = loadHighScores();
      const savedSettings = loadSettings();

      setHighScores(savedScores);
      setSettings(savedSettings);
      synthAudio.setMuted(savedSettings.muted);

      const topScore = savedScores[0]?.score ?? 0;
      const demoEngine = createGameEngine(
        topScore,
        savedSettings.difficulty,
        getReducedMotionSnapshot(),
        'DEMO',
        savedSettings.chassis
      );
      engineRef.current = demoEngine;
      setHud(getHudSnapshot(demoEngine));

      if (threeRendererRef.current) {
        const resolved = threeRendererRef.current.setQualityPreference(
          savedSettings.gpuQuality
        );
        setActiveGpuTier(resolved);
        threeRendererRef.current.setVisualStyle(savedSettings.visualStyle);
      }
    });

    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const handleUpgradeStat = useCallback((stat: 'speed' | 'fireRate' | 'agility') => {
    const eng = engineRef.current;
    if (eng && eng.player.statPointsAvailable > 0) {
      eng.player.statPointsAvailable -= 1;
      eng.player.statUpgrades[stat] += 1;
      synthAudio.playModSelect();
      setHud(getHudSnapshot(eng));
    }
  }, []);

  const updateSettings = useCallback((patch: Partial<GameSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      synthAudio.setMuted(next.muted);
      if (patch.gpuQuality && threeRendererRef.current) {
        const resolved = threeRendererRef.current.setQualityPreference(
          patch.gpuQuality
        );
        setActiveGpuTier(resolved);
      }
      if (patch.visualStyle && threeRendererRef.current) {
        threeRendererRef.current.setVisualStyle(patch.visualStyle);
      }
      if (patch.chassis && engineRef.current && gameStateRef.current === 'TITLE_MENU') {
        engineRef.current.player.chassis = patch.chassis;
        setHud(getHudSnapshot(engineRef.current));
      }
      return next;
    });
  }, []);

  const cycleGpuQuality = useCallback(() => {
    const idx = GPU_CYCLE.indexOf(settings.gpuQuality);
    const nextPref = GPU_CYCLE[(idx + 1) % GPU_CYCLE.length];
    updateSettings({ gpuQuality: nextPref });
  }, [settings.gpuQuality, updateSettings]);

  const resetInput = useCallback(() => {
    inputRef.current.up = false;
    inputRef.current.down = false;
    inputRef.current.left = false;
    inputRef.current.right = false;
    inputRef.current.fire = false;
    inputRef.current.dash = false;
    inputRef.current.pointerActive = false;
  }, []);

  const startNewGame = useCallback(
    (overrideDifficulty?: DifficultyMode) => {
      synthAudio.unlock();
      const diff = overrideDifficulty ?? settings.difficulty;
      const topScore = loadHighScores()[0]?.score ?? 0;
      const freshEngine = createGameEngine(
        topScore,
        diff,
        reducedMotion,
        'ACTIVE',
        settings.chassis
      );
      engineRef.current = freshEngine;
      setStatPointsAvailable(freshEngine.player.statPointsAvailable);
      setStatUpgrades({ ...freshEngine.player.statUpgrades });
      resetInput();
      setWaveSummary(null);
      setQualifiesForBoard(false);
      setScoreSaved(false);
      setHud(getHudSnapshot(freshEngine));
      setGameState('PLAYING');
    },
    [reducedMotion, resetInput, settings.chassis, settings.difficulty]
  );

  const handleContinueWave = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    synthAudio.unlock();
    startNextWave(eng);
    setStatPointsAvailable(eng.player.statPointsAvailable);
    setStatUpgrades({ ...eng.player.statUpgrades });
    setWaveSummary(null);
    setHud(getHudSnapshot(eng));
    setGameState('PLAYING');
  }, []);

  const handleSelectMod = useCallback((modId: ModId) => {
    const eng = engineRef.current;
    if (!eng) return;
    synthAudio.unlock();
    applyDraftMod(eng, modId);
    startNextWave(eng);
    setStatPointsAvailable(eng.player.statPointsAvailable);
    setStatUpgrades({ ...eng.player.statUpgrades });
    setWaveSummary(null);
    setHud(getHudSnapshot(eng));
    setGameState('PLAYING');
  }, []);

  const togglePause = useCallback(() => {
    if (gameStateRef.current === 'PLAYING') {
      resetInput();
      setGameState('PAUSED');
    } else if (gameStateRef.current === 'PAUSED') {
      synthAudio.unlock();
      setGameState('PLAYING');
    }
  }, [resetInput]);

  const handleTopPrimaryAction = useCallback(() => {
    if (
      gameState === 'TITLE_MENU' ||
      gameState === 'CHASSIS_SELECT' ||
      gameState === 'GAME_OVER'
    ) {
      startNewGame();
    } else if (gameState === 'PLAYING' || gameState === 'PAUSED') {
      togglePause();
    } else if (gameState === 'ROUND_SUMMARY') {
      if (waveSummary && waveSummary.draftChoices.length > 0) {
        handleSelectMod(waveSummary.draftChoices[0].id);
      } else {
        handleContinueWave();
      }
    }
  }, [
    gameState,
    handleContinueWave,
    handleSelectMod,
    startNewGame,
    togglePause,
    waveSummary,
  ]);

  const openModalSafely = useCallback(
    (which: 'bestiary' | 'controls' | 'scores') => {
      if (gameStateRef.current === 'PLAYING') {
        resetInput();
        setGameState('PAUSED');
      }
      setBestiaryOpen(which === 'bestiary');
      setControlsOpen(which === 'controls');
      setScoresOpen(which === 'scores');
    },
    [resetInput]
  );

  // Measure available playfield slot so 7:8 arena always fits 100dvh with zero scroll/clipping
  useEffect(() => {
    const slot = arenaSlotRef.current;
    if (!slot) return;

    const updateSize = () => {
      const availW = slot.clientWidth;
      const availH = slot.clientHeight;
      if (availW <= 0 || availH <= 0) return;

      const maxDesktopH = 688;
      const targetH = Math.min(availH, availW * (8 / 7), maxDesktopH);
      const targetW = targetH * (7 / 8);
      const roundedW = Math.max(200, Math.floor(targetW));
      const roundedH = Math.max(228, Math.floor(targetH));

      setArenaBox((prev) =>
        prev && prev.w === roundedW && prev.h === roundedH
          ? prev
          : { w: roundedW, h: roundedH }
      );
      threeRendererRef.current?.resize(roundedW, roundedH);
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(slot);
    window.addEventListener('orientationchange', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', updateSize);
    };
  }, []);

  // Initialize Three.js WebGL renderer & main game loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const threeRenderer = new ChitinThreeRenderer(
      canvas,
      popupCanvasRef.current,
      loadSettings().gpuQuality,
      (lost) => setContextLost(lost)
    );
    threeRendererRef.current = threeRenderer;
    const caps = threeRenderer.getCapabilities();
    const syncCapRaf = window.requestAnimationFrame(() => {
      setActiveGpuTier(caps.activeTier);
    });

    const slot = arenaSlotRef.current;
    if (slot && slot.clientWidth > 0 && slot.clientHeight > 0) {
      const targetH = Math.min(
        slot.clientHeight,
        slot.clientWidth * (8 / 7),
        688
      );
      const targetW = targetH * (7 / 8);
      threeRenderer.resize(
        Math.max(200, Math.floor(targetW)),
        Math.max(228, Math.floor(targetH))
      );
    }

    let rafId = 0;
    let timeoutId = 0;
    let disposed = false;
    let lastTime = performance.now();

    const scheduleNext = () => {
      if (disposed) return;
      if (threeRenderer.isSoftwareGl) {
        rafId = window.requestAnimationFrame(() => {
          timeoutId = window.setTimeout(loop, 0);
        });
      } else {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    const loop = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const eng = engineRef.current;
      if (eng) {
        eng.reducedMotion = reducedMotion;

        const state = gameStateRef.current;
        if (state !== 'CHASSIS_SELECT') {
          if (state === 'TITLE_MENU' || state === 'PLAYING') {
            stepGame(eng, inputRef.current, dt, {
              onHudUpdate: (snapshot) => {
                if (now - lastHudSyncRef.current > 65) {
                  lastHudSyncRef.current = now;
                  setHud(snapshot);
                }
              },
              onWaveClear: (summary) => {
                setWaveSummary(summary);
                setHud(getHudSnapshot(eng));
                setGameState('ROUND_SUMMARY');
              },
              onGameOver: (finalHud) => {
                setHud(finalHud);
                setQualifiesForBoard(isQualifyingHighScore(finalHud.score));
                setScoreSaved(false);
                setGameState('GAME_OVER');
              },
            });
          }

          synthAudio.stepAdaptivePulse(
            dt,
            state === 'PLAYING',
            eng.wave,
            eng.player.comboMultiplier,
            eng.player.overdriveTimer > 0
          );

          threeRenderer.render(eng, dt, state === 'TITLE_MENU');
        }
      }

      scheduleNext();
    };

    scheduleNext();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(syncCapRaf);
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
      threeRenderer.dispose();
      threeRendererRef.current = null;
    };
  }, [reducedMotion]);

  // Keyboard bindings & tab-visibility pause safety
  useEffect(() => {
    const anyModalOpen = bestiaryOpen || controlsOpen || scoresOpen;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      if (anyModalOpen) return;

      const key = e.key.toLowerCase();

      if (key === 'm') {
        updateSettings({ muted: !settings.muted });
        return;
      }

      if (key === 'p' || key === 'escape') {
        if (
          gameStateRef.current === 'PLAYING' ||
          gameStateRef.current === 'PAUSED'
        ) {
          e.preventDefault();
          togglePause();
        }
        return;
      }

      if (gameStateRef.current === 'ROUND_SUMMARY') {
        if (waveSummary && waveSummary.draftChoices.length > 0) {
          if (key === '1' && waveSummary.draftChoices[0]) {
            e.preventDefault();
            handleSelectMod(waveSummary.draftChoices[0].id);
            return;
          }
          if (key === '2' && waveSummary.draftChoices[1]) {
            e.preventDefault();
            handleSelectMod(waveSummary.draftChoices[1].id);
            return;
          }
          if (key === '3' && waveSummary.draftChoices[2]) {
            e.preventDefault();
            handleSelectMod(waveSummary.draftChoices[2].id);
            return;
          }
        } else if (key === ' ' || key === 'enter') {
          e.preventDefault();
          handleContinueWave();
        }
        return;
      }

      if (gameStateRef.current !== 'PLAYING') return;

      if (
        key === 'arrowup' ||
        key === 'arrowdown' ||
        key === 'arrowleft' ||
        key === 'arrowright' ||
        key === ' '
      ) {
        e.preventDefault();
      }

      if (key === 'arrowup' || key === 'w') {
        inputRef.current.up = true;
        inputRef.current.pointerActive = false;
      } else if (key === 'arrowdown' || key === 's') {
        inputRef.current.down = true;
        inputRef.current.pointerActive = false;
      } else if (key === 'arrowleft' || key === 'a') {
        inputRef.current.left = true;
        inputRef.current.pointerActive = false;
      } else if (key === 'arrowright' || key === 'd') {
        inputRef.current.right = true;
        inputRef.current.pointerActive = false;
      } else if (key === ' ') {
        synthAudio.unlock();
        inputRef.current.fire = true;
      } else if (e.key === 'Shift') {
        e.preventDefault();
        synthAudio.unlock();
        inputRef.current.dash = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'arrowup' || key === 'w') inputRef.current.up = false;
      else if (key === 'arrowdown' || key === 's')
        inputRef.current.down = false;
      else if (key === 'arrowleft' || key === 'a')
        inputRef.current.left = false;
      else if (key === 'arrowright' || key === 'd')
        inputRef.current.right = false;
      else if (key === ' ') inputRef.current.fire = false;
    };

    const onBlurOrHide = () => {
      resetInput();
      if (gameStateRef.current === 'PLAYING') {
        setGameState('PAUSED');
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        onBlurOrHide();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlurOrHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlurOrHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    bestiaryOpen,
    controlsOpen,
    handleContinueWave,
    handleSelectMod,
    resetInput,
    scoresOpen,
    settings.muted,
    togglePause,
    updateSettings,
    waveSummary,
  ]);

  // 1:1 3D Perspective Plane Raycasting for Mouse & Direct Touch Drag
  const syncPointerCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const renderer = threeRendererRef.current;
    let lx: number;
    let ly: number;

    const rayHit = renderer?.screenToLogical(e.clientX, e.clientY);
    if (rayHit) {
      lx = rayHit.x;
      ly = rayHit.y;
    } else {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      lx = ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
      ly = ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
    }

    inputRef.current.pointerActive = true;
    inputRef.current.pointerX = lx;
    // Upward offset on touchscreens so finger never covers the Interceptor
    inputRef.current.pointerY = e.pointerType === 'touch' ? ly - 32 : ly;
  };

  const handleSaveInitials = (e: React.FormEvent) => {
    e.preventDefault();
    if (scoreSaved) return;
    const eng = engineRef.current;
    const nextList = saveHighScore({
      initials,
      score: hud.score,
      wave: eng ? eng.wave : hud.wave,
      difficulty: eng ? eng.difficulty : settings.difficulty,
    });
    setHighScores(nextList);
    setScoreSaved(true);
  };

  const handleClearScores = () => {
    clearHighScores();
    setHighScores([]);
    if (engineRef.current) {
      engineRef.current.highScore = hud.score;
      setHud(getHudSnapshot(engineRef.current));
    }
  };

  const accuracyPct =
    hud.shotsFired > 0
      ? Math.min(100, Math.round((hud.shotsHit / hud.shotsFired) * 100))
      : 100;

  const gpuLabel = formatGpuLabel(settings.gpuQuality, activeGpuTier);

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#0B0D12] text-[#F4F6FB] pb-[env(safe-area-inset-bottom)]">
      <TopNav
        gameState={gameState}
        visualStyle={settings.visualStyle}
        onToggleVisualStyle={() =>
          updateSettings({
            visualStyle:
              settings.visualStyle === 'STARFOX_SNES'
                ? 'MODERN_PBR'
                : 'STARFOX_SNES',
          })
        }
        onPrimaryAction={handleTopPrimaryAction}
        onOpenBestiary={() => openModalSafely('bestiary')}
        onOpenControls={() => openModalSafely('controls')}
        onOpenScores={() => openModalSafely('scores')}
      />

      <main className="mx-auto flex min-h-0 w-full max-w-[1180px] flex-1 flex-col items-center justify-center px-2.5 py-2 sm:px-5 sm:py-3 lg:px-6 lg:py-4">
        {gameState === 'CHASSIS_SELECT' && (
          <ChassisSelectScreen
            selectedChassis={settings.chassis}
            difficulty={settings.difficulty}
            reducedMotion={reducedMotion}
            statPointsAvailable={statPointsAvailable}
            statUpgrades={statUpgrades}
            onUpgradeStat={handleUpgradeStat}
            onSelectChassis={(chassis) => updateSettings({ chassis })}
            onSelectDifficulty={(difficulty) => updateSettings({ difficulty })}
            onLaunch={() => startNewGame()}
            onBack={() => setGameState('TITLE_MENU')}
          />
        )}

        {/* Adaptive Shell: Portrait stacks Mobile HUD -> 7:8 Playfield -> Thumb Dash;
            Short Landscape (<560px height, <1024px width) docks HUD + Dash beside Playfield;
            Desktop (>=1024px) pairs Playfield with full Telemetry Rail */}
        <div
          className={`${
            gameState === 'CHASSIS_SELECT' ? 'hidden' : 'flex'
          } min-h-0 w-full flex-1 flex-col items-center justify-center gap-2 sm:gap-3 lg:flex-row lg:items-stretch lg:gap-6 [@media(max-height:560px)_and_(max-width:1023px)]:flex-row [@media(max-height:560px)_and_(max-width:1023px)]:items-stretch`}
        >
          {/* Mobile / Tablet Compact HUD + Landscape Side Dock */}
          <div className="flex w-full max-w-[560px] shrink-0 flex-col gap-1.5 lg:hidden [@media(max-height:560px)_and_(max-width:1023px)]:w-[184px] [@media(max-height:560px)_and_(max-width:1023px)]:justify-between">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#12161F] px-3 py-2 [@media(max-height:560px)_and_(max-width:1023px)]:flex-col [@media(max-height:560px)_and_(max-width:1023px)]:items-stretch [@media(max-height:560px)_and_(max-width:1023px)]:gap-2.5">
              <div className="flex items-center gap-3.5 sm:gap-5 [@media(max-height:560px)_and_(max-width:1023px)]:justify-between">
                <div>
                  <div className="text-[10px] font-medium text-[#8B95A7]">
                    Score
                  </div>
                  <div className="font-mono text-sm sm:text-base font-bold text-[#22E58A] tabular-nums">
                    {hud.score.toLocaleString('en-US')}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-[#8B95A7]">
                    Wave
                  </div>
                  <div className="font-mono text-sm sm:text-base font-semibold text-[#F4F6FB] tabular-nums">
                    {String(hud.wave).padStart(2, '0')}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-[#8B95A7]">
                    Lives
                  </div>
                  <div className="font-mono text-sm sm:text-base font-semibold text-[#F4F6FB] tabular-nums">
                    {hud.lives}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-1 [@media(max-height:560px)_and_(max-width:1023px)]:grid [@media(max-height:560px)_and_(max-width:1023px)]:grid-cols-4">
                <button
                  type="button"
                  onClick={cycleGpuQuality}
                  aria-label={`GPU quality ${gpuLabel}`}
                  title={gpuLabel}
                  className="flex h-10 w-10 items-center justify-center rounded-md border border-white/10 bg-[#181C26] text-[#CBD5E1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#22E58A]"
                >
                  <Gauge
                    className={`h-4 w-4 ${
                      activeGpuTier === 'HIGH'
                        ? 'text-[#67E8F9]'
                        : 'text-[#F5A623]'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ muted: !settings.muted })}
                  aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
                  className="flex h-10 w-10 items-center justify-center rounded-md border border-white/10 bg-[#181C26] text-[#CBD5E1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#22E58A]"
                >
                  {settings.muted ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => openModalSafely('bestiary')}
                  aria-label="Open Field Guide"
                  className="flex h-10 w-10 items-center justify-center rounded-md border border-white/10 bg-[#181C26] text-[#CBD5E1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#22E58A]"
                >
                  <BookOpen className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => openModalSafely('scores')}
                  aria-label="Open High Scores"
                  className="flex h-10 w-10 items-center justify-center rounded-md border border-white/10 bg-[#181C26] text-[#CBD5E1] hover:text-white focus-visible:outline-2 focus-visible:outline-[#22E58A]"
                >
                  <Trophy className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Mobile Combo, Overdrive, Power-ups & Boss Status Strip */}
            {(hud.comboMultiplier > 1 ||
              hud.overdriveActive ||
              hud.overdriveCharge > 0 ||
              hud.activePowerups.length > 0 ||
              hud.boss) && (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-[11px]">
                {hud.boss && (
                  <div className="flex w-full items-center justify-between gap-2 rounded-md border border-[#FF4D6D]/30 bg-[#12161F] px-2.5 py-1 font-mono tabular-nums">
                    <span className="truncate font-semibold text-[#F4F6FB]">
                      {hud.boss.name}
                    </span>
                    <span
                      className={
                        hud.boss.vulnerable
                          ? 'text-[#FF4D6D] shrink-0'
                          : 'text-[#38BDF8] shrink-0'
                      }
                    >
                      {hud.boss.segmentsAlive}/{hud.boss.segmentsTotal} Armor
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-2.5 font-mono font-semibold tabular-nums">
                  <span
                    className={
                      hud.comboMultiplier >= 3
                        ? 'text-[#FDE047]'
                        : hud.comboMultiplier > 1
                        ? 'text-[#22E58A]'
                        : 'text-[#8B95A7]'
                    }
                  >
                    {hud.comboMultiplier.toFixed(2).replace(/\.00$/, '.0')}x
                  </span>
                  <span
                    className={
                      hud.overdriveActive ? 'text-[#FDE047]' : 'text-[#67E8F9]'
                    }
                  >
                    {hud.overdriveActive
                      ? `Surge ${hud.overdriveTimer.toFixed(1)}s`
                      : `OD ${hud.overdriveCharge}%`}
                  </span>
                </div>
                {hud.activePowerups.map((item) => {
                  const meta = POWERUP_META[item.type];
                  return (
                    <div
                      key={item.type}
                      className="flex items-center gap-1 font-mono font-semibold tabular-nums"
                      style={{ color: meta.color }}
                    >
                      <span>{meta.shortLabel}</span>
                      <span>{item.remaining.toFixed(1)}s</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Landscape Phone Thumb Dash Dock */}
            {gameState === 'PLAYING' && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  synthAudio.unlock();
                  inputRef.current.dash = true;
                }}
                disabled={hud.dashReadyPct < 100}
                className={`hidden [@media(max-height:560px)_and_(max-width:1023px)]:flex h-12 w-full items-center justify-center gap-2 rounded-md border font-mono text-xs font-semibold transition-colors touch-none ${
                  hud.dashReadyPct >= 100
                    ? 'border-[#67E8F9]/60 bg-[#0E1E29] text-[#67E8F9] active:scale-[0.98]'
                    : 'border-white/10 bg-[#12161F] text-[#8B95A7]'
                }`}
              >
                <Zap className="h-4 w-4 shrink-0" />
                <span>
                  {hud.dashReadyPct >= 100
                    ? 'Dash Ready'
                    : `${hud.dashReadyPct}%`}
                </span>
              </button>
            )}
          </div>

          {/* Three.js Playfield Slot (auto-measured 7:8 container fit) */}
          <div
            ref={arenaSlotRef}
            className="relative flex min-h-0 w-full flex-1 items-center justify-center lg:w-auto lg:flex-initial"
          >
            <div
              style={
                arenaBox
                  ? { width: `${arenaBox.w}px`, height: `${arenaBox.h}px` }
                  : undefined
              }
              className={`relative overflow-hidden rounded-lg border border-white/[0.12] bg-[#05080F] shadow-[0_24px_60px_rgba(0,0,0,0.65)] ${
                arenaBox ? '' : 'aspect-[7/8] h-full max-h-full max-w-full'
              }`}
            >
              <canvas
                ref={canvasRef}
                aria-label="Chitin 3D vector arcade playfield"
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  if (gameState !== 'PLAYING') return;
                  synthAudio.unlock();
                  if (e.button === 2) {
                    inputRef.current.dash = true;
                    return;
                  }
                  syncPointerCoords(e);
                  inputRef.current.fire = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (gameState !== 'PLAYING') return;
                  if (e.pointerType === 'touch' && e.buttons === 0) return;
                  syncPointerCoords(e);
                }}
                onPointerUp={(e) => {
                  if (e.button !== 2) {
                    inputRef.current.fire = false;
                  }
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                onPointerCancel={() => {
                  inputRef.current.fire = false;
                }}
                className={`block h-full w-full select-none ${
                  gameState === 'PLAYING'
                    ? 'touch-none cursor-crosshair'
                    : 'pointer-events-none touch-auto'
                }`}
              />

              {/* Synchronized 2D Screen-Projected Floating Callouts */}
              <canvas
                ref={popupCanvasRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full"
              />

              {/* Optional Subtle CRT Scanline Layer */}
              {settings.scanlines && (
                <div
                  aria-hidden="true"
                  className="crt-scanlines pointer-events-none absolute inset-0 opacity-35"
                />
              )}

              {/* WebGL Context Recovery Notice */}
              {contextLost && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0B0D12]/95 px-6 text-center">
                  <p className="font-mono text-xs text-[#F5A623]">
                    Restoring 3D graphics context...
                  </p>
                </div>
              )}

              {/* State Overlays (Solid-tinted scrims — no backdrop-filter over active WebGL) */}
              <AnimatePresence initial={false} mode="wait">
                {gameState === 'TITLE_MENU' && (
                  <motion.div
                    key="title-overlay"
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: reducedMotion ? 0.05 : 0.18 }}
                    onPointerMove={(e) => {
                      if (e.pointerType === 'touch') return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.width <= 0 || rect.height <= 0) return;
                      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
                      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
                      threeRendererRef.current?.setFlybyPointer(nx, ny);
                    }}
                    className="absolute inset-0 flex flex-col items-center justify-start overflow-y-auto overscroll-contain touch-pan-y bg-[#0B0D12]/74 px-4 py-4 sm:px-5 sm:py-5 text-center"
                  >
                    <div className="my-auto flex w-full max-w-xs flex-col items-center">
                      <p className="text-[11px] sm:text-xs font-medium tracking-wider text-[#22E58A]">
                        3D Vector Arcade Shooter
                      </p>
                      <h1 className="mt-1 font-display text-4xl sm:text-6xl font-bold tracking-tight text-[#F4F6FB]">
                        CHITIN
                      </h1>
                      <p className="mt-1.5 text-xs leading-snug sm:leading-relaxed text-[#CBD5E1]">
                        Carve lanes through volatile spore reefs, sever articulated
                        swarms, and survive escalating waves.
                      </p>

                      {/* Ship Chassis Quick Switcher */}
                      <div className="mt-3.5 w-full">
                        <div className="mb-1 text-[11px] font-medium text-[#8B95A7]">
                          Interceptor Chassis
                        </div>
                        <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-[#12161F] p-1">
                          {SHIP_CHASSIS_LIST.map((ch) => {
                            const selected = settings.chassis === ch.id;
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                onClick={() => updateSettings({ chassis: ch.id })}
                                className={`min-h-[38px] rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                  selected
                                    ? 'text-[#0B0D12]'
                                    : 'text-[#94A3B8] hover:text-[#F4F6FB]'
                                }`}
                                style={
                                  selected
                                    ? { backgroundColor: ch.accentColor }
                                    : undefined
                                }
                              >
                                {ch.name}
                              </button>
                            );
                          })}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-[#CBD5E1]">
                          <span
                            style={{
                              color: SHIP_CHASSIS[settings.chassis].accentColor,
                            }}
                          >
                            {SHIP_CHASSIS[settings.chassis].roleTag}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {SHIP_CHASSIS[settings.chassis].speedMult.toFixed(2)}x Spd
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {SHIP_CHASSIS[settings.chassis].fireRateMult.toFixed(2)}x Rate
                          </span>
                        </div>
                      </div>

                      {/* Difficulty Segmented Control */}
                      <div className="mt-3 w-full">
                        <div className="mb-1 text-[11px] font-medium text-[#8B95A7]">
                          Select Pace
                        </div>
                        <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.08] bg-[#12161F] p-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateSettings({ difficulty: 'STANDARD' })
                            }
                            className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                              settings.difficulty === 'STANDARD'
                                ? 'bg-[#22E58A] text-[#0B0D12]'
                                : 'text-[#94A3B8] hover:text-[#F4F6FB]'
                            }`}
                          >
                            Standard
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateSettings({ difficulty: 'OVERCLOCK' })
                            }
                            className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                              settings.difficulty === 'OVERCLOCK'
                                ? 'bg-[#F5A623] text-[#0B0D12]'
                                : 'text-[#94A3B8] hover:text-[#F4F6FB]'
                            }`}
                          >
                            Overclock 1.25x
                          </button>
                        </div>
                      </div>

                      <div className="mt-3.5 flex w-full flex-col gap-2">
                        <button
                          type="button"
                          onClick={() => startNewGame()}
                          className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#22E58A] px-6 text-sm font-semibold text-[#0B0D12] hover:bg-[#3DF09B] active:scale-[0.98] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22E58A]"
                        >
                          <Play className="h-4 w-4 fill-current" />
                          <span>Start Game</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            synthAudio.unlock();
                            setGameState('CHASSIS_SELECT');
                          }}
                          className="flex h-10 sm:h-11 w-full items-center justify-center gap-1.5 rounded-md border border-[#67E8F9]/30 bg-[#0E1E29] px-3 text-xs font-semibold text-[#67E8F9] hover:bg-[#132938] transition-colors whitespace-nowrap"
                        >
                          <Box className="h-3.5 w-3.5" />
                          <span>Open 3D Chassis Hangar</span>
                        </button>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => openModalSafely('bestiary')}
                            className="flex h-10 items-center justify-center gap-1.5 rounded-md border border-white/10 bg-[#12161F] px-3 text-xs font-medium text-[#CBD5E1] hover:bg-[#1B212E] hover:text-white transition-colors whitespace-nowrap"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>Field Guide</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openModalSafely('controls')}
                            className="flex h-10 items-center justify-center gap-1.5 rounded-md border border-white/10 bg-[#12161F] px-3 text-xs font-medium text-[#CBD5E1] hover:bg-[#1B212E] hover:text-white transition-colors whitespace-nowrap"
                          >
                            <Keyboard className="h-3.5 w-3.5" />
                            <span>Controls</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {gameState === 'PAUSED' && (
                  <motion.div
                    key="paused-overlay"
                    initial={
                      reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.98 }
                    }
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: reducedMotion ? 0.05 : 0.16 }}
                    className="absolute inset-0 flex flex-col items-center justify-start overflow-y-auto overscroll-contain touch-pan-y bg-[#0B0D12]/84 px-5 py-5 text-center"
                  >
                    <div className="my-auto flex w-full max-w-[240px] flex-col items-center">
                      <h2 className="font-display text-4xl font-bold tracking-tight text-[#F4F6FB]">
                        Game Paused
                      </h2>
                      <p className="mt-1.5 font-mono text-xs text-[#94A3B8] tabular-nums">
                        Wave {String(hud.wave).padStart(2, '0')} · Score{' '}
                        {hud.score.toLocaleString('en-US')}
                      </p>
                      <div className="mt-6 flex w-full flex-col gap-2.5">
                        <button
                          type="button"
                          onClick={togglePause}
                          className="flex h-11 items-center justify-center gap-2 rounded-md bg-[#22E58A] px-5 text-sm font-semibold text-[#0B0D12] hover:bg-[#3DF09B] transition-colors"
                        >
                          <Play className="h-4 w-4 fill-current" />
                          <span>Resume</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => startNewGame()}
                          className="flex h-11 items-center justify-center gap-2 rounded-md border border-white/10 bg-[#12161F] px-5 text-xs font-semibold text-[#F4F6FB] hover:bg-[#1B212E] transition-colors"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Restart Run</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}

                {gameState === 'ROUND_SUMMARY' && waveSummary && (
                  <motion.div
                    key="round-overlay"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: reducedMotion ? 0.05 : 0.16 }}
                    className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#0B0D12]/72 px-6 text-center"
                  >
                    <p className="text-xs font-medium text-[#22E58A]">
                      Wave {String(waveSummary.waveCleared).padStart(2, '0')} Cleared
                    </p>
                    <p className="mt-1 font-display text-2xl font-bold text-[#F4F6FB]">
                      Tactical Mod Draft Active
                    </p>
                  </motion.div>
                )}

                {gameState === 'GAME_OVER' && (
                  <motion.div
                    key="gameover-overlay"
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: reducedMotion ? 0.05 : 0.2 }}
                    className="absolute inset-0 flex flex-col items-center justify-start overflow-y-auto overscroll-contain touch-pan-y bg-[#0B0D12]/90 px-4 py-4 sm:px-5 sm:py-5 text-center"
                  >
                    <div className="my-auto flex w-full max-w-xs flex-col items-center">
                      <p className="text-xs font-medium text-[#FF4D5E]">
                        Interceptor Destroyed
                      </p>
                      <h2 className="mt-1 font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#F4F6FB]">
                        Game Over
                      </h2>

                      <div className="mt-3.5 w-full divide-y divide-white/[0.08] rounded-lg border border-white/10 bg-[#12161F] px-4 py-1 text-sm">
                        <div className="flex items-center justify-between py-2">
                          <span className="text-[#94A3B8]">Final Score</span>
                          <span className="font-mono text-base font-bold text-[#22E58A] tabular-nums">
                            {hud.score.toLocaleString('en-US')}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2">
                          <span className="text-[#94A3B8]">Wave Reached</span>
                          <span className="font-mono font-semibold text-[#F4F6FB] tabular-nums">
                            {String(hud.wave).padStart(2, '0')}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2">
                          <span className="text-[#94A3B8]">Accuracy</span>
                          <span className="font-mono font-semibold text-[#CBD5E1] tabular-nums">
                            {accuracyPct}% · {hud.enemiesDestroyed} targets
                          </span>
                        </div>
                        {hud.equippedMods.length > 0 && (
                          <div className="flex items-center justify-between py-2">
                            <span className="text-[#94A3B8]">Mods Installed</span>
                            <span className="font-mono text-xs font-semibold text-[#67E8F9] tabular-nums">
                              {hud.equippedMods.reduce((sum, m) => sum + m.rank, 0)}{' '}
                              ranks
                            </span>
                          </div>
                        )}
                      </div>

                      {qualifiesForBoard && !scoreSaved && (
                        <form
                          onSubmit={handleSaveInitials}
                          className="mt-3.5 flex w-full flex-wrap sm:flex-nowrap items-center gap-2 rounded-lg border border-[#F5A623]/40 bg-[#12161F] p-2.5"
                        >
                          <label
                            htmlFor="pilot-initials"
                            className="text-xs font-medium text-[#F5A623] whitespace-nowrap"
                          >
                            New Top 5
                          </label>
                          <input
                            id="pilot-initials"
                            type="text"
                            maxLength={3}
                            value={initials}
                            onChange={(e) =>
                              setInitials(
                                e.target.value
                                  .toUpperCase()
                                  .replace(/[^A-Z0-9]/g, '')
                              )
                            }
                            aria-label="Enter 3-letter initials"
                            className="h-9 w-16 rounded border border-white/15 bg-[#0B0D12] px-2 text-center font-mono text-sm font-bold uppercase text-[#F4F6FB] focus:border-[#22E58A] focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="h-9 flex-1 rounded bg-[#F5A623] px-3 text-xs font-semibold text-[#0B0D12] hover:bg-[#F7B84B] transition-colors whitespace-nowrap"
                          >
                            Save Score
                          </button>
                        </form>
                      )}

                      {scoreSaved && (
                        <p className="mt-3 text-xs font-medium text-[#22E58A]">
                          Score saved to High Scores board.
                        </p>
                      )}

                      <div className="mt-3.5 flex w-full flex-col gap-2">
                        <button
                          type="button"
                          onClick={() => startNewGame()}
                          className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#22E58A] px-6 text-sm font-semibold text-[#0B0D12] hover:bg-[#3DF09B] transition-colors"
                        >
                          <RotateCcw className="h-4 w-4" />
                          <span>Play Again</span>
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setGameState('CHASSIS_SELECT')}
                            className="flex h-10 items-center justify-center gap-1.5 rounded-md border border-[#67E8F9]/30 bg-[#0E1E29] px-3 text-xs font-medium text-[#67E8F9] hover:bg-[#132938] transition-colors whitespace-nowrap"
                          >
                            <Box className="h-3.5 w-3.5" />
                            <span>Switch Chassis</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setGameState('TITLE_MENU')}
                            className="flex h-10 items-center justify-center rounded-md border border-white/10 bg-[#12161F] px-3 text-xs font-medium text-[#CBD5E1] hover:bg-[#1B212E] hover:text-white transition-colors whitespace-nowrap"
                          >
                            Title Menu
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Portrait Mobile / Tablet Thumb-Zone Kinetic Dash Action */}
          {gameState === 'PLAYING' && (
            <div className="flex w-full max-w-[560px] shrink-0 items-center justify-between gap-3 lg:hidden [@media(max-height:560px)_and_(max-width:1023px)]:hidden">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  synthAudio.unlock();
                  inputRef.current.dash = true;
                }}
                disabled={hud.dashReadyPct < 100}
                className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-md border font-mono text-xs font-semibold transition-colors touch-none ${
                  hud.dashReadyPct >= 100
                    ? 'border-[#67E8F9]/60 bg-[#0E1E29] text-[#67E8F9] active:scale-[0.99]'
                    : 'border-white/10 bg-[#12161F] text-[#8B95A7]'
                }`}
              >
                <Zap className="h-4 w-4" />
                <span>
                  {hud.dashReadyPct >= 100
                    ? 'Kinetic Dash Ready'
                    : `Recharging · ${hud.dashReadyPct}%`}
                </span>
              </button>
            </div>
          )}

          {/* Desktop Telemetry & Control Rail */}
          <aside
            aria-label="Game telemetry and controls"
            className="hidden lg:flex w-[310px] max-h-[688px] shrink-0 flex-col justify-between overflow-y-auto rounded-lg border border-white/[0.08] bg-[#12161F] p-5"
          >
            <div className="space-y-4">
              {/* Primary Score Block */}
              <div className="border-b border-white/[0.07] pb-3.5">
                <div className="flex items-center justify-between text-xs text-[#8B95A7]">
                  <span>Score</span>
                  <span className="font-mono">
                    <span
                      style={{ color: SHIP_CHASSIS[hud.chassis].accentColor }}
                    >
                      {SHIP_CHASSIS[hud.chassis].name}
                    </span>{' '}
                    ·{' '}
                    {settings.difficulty === 'OVERCLOCK' ? '1.25x' : '1.0x'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-4xl font-bold tracking-tight text-[#22E58A] tabular-nums">
                  {hud.score.toLocaleString('en-US')}
                </div>
                <div className="mt-1.5 flex items-center justify-between text-xs">
                  <span className="text-[#8B95A7]">High Score</span>
                  <span className="font-mono font-semibold text-[#F4F6FB] tabular-nums">
                    {hud.highScore.toLocaleString('en-US')}
                  </span>
                </div>
              </div>

              {/* Wave & Lives */}
              <div className="grid grid-cols-2 gap-4 border-b border-white/[0.07] pb-3.5">
                <div>
                  <div className="text-xs text-[#8B95A7]">
                    {hud.boss ? 'Boss Stage' : 'Active Wave'}
                  </div>
                  <div
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      hud.boss ? 'text-[#FF4D6D]' : 'text-[#F4F6FB]'
                    }`}
                  >
                    {String(hud.wave).padStart(2, '0')}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#8B95A7]">
                    Lives · {hud.lives}
                  </div>
                  <div
                    className="mt-2 flex items-center gap-1.5"
                    aria-label={`${hud.lives} lives remaining`}
                  >
                    {Array.from({ length: Math.max(0, hud.lives) }).map(
                      (_, idx) => (
                        <Shield
                          key={idx}
                          className="h-4 w-4 text-[#22E58A] fill-[#22E58A]/20"
                        />
                      )
                    )}
                    {hud.lives === 0 && (
                      <span className="font-mono text-xs text-[#FF4D5E]">
                        00
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Kinetic Dash, Combo & Overdrive Telemetry */}
              <div className="space-y-2.5 border-b border-white/[0.07] pb-3.5">
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-[#8B95A7]">
                      <Flame className="h-3.5 w-3.5 text-[#22E58A]" />
                      <span>Combo Multiplier</span>
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        hud.comboMultiplier >= 3
                          ? 'text-[#FDE047]'
                          : hud.comboMultiplier > 1
                          ? 'text-[#22E58A]'
                          : 'text-[#CBD5E1]'
                      }`}
                    >
                      {hud.comboMultiplier.toFixed(2).replace(/\.00$/, '.0')}x
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#0B0D12]">
                    <div
                      className="h-full transition-[width] duration-75"
                      style={{
                        width: `${Math.round(hud.comboProgress * 100)}%`,
                        backgroundColor:
                          hud.comboMultiplier >= 3 ? '#FDE047' : '#22E58A',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#8B95A7]">Overdrive</span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        hud.overdriveActive
                          ? 'text-[#FDE047]'
                          : 'text-[#67E8F9]'
                      }`}
                    >
                      {hud.overdriveActive
                        ? `SURGE · ${hud.overdriveTimer.toFixed(1)}s`
                        : `${hud.overdriveCharge}%`}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#0B0D12]">
                    <div
                      className="h-full transition-[width] duration-75"
                      style={{
                        width: `${hud.overdriveCharge}%`,
                        backgroundColor: hud.overdriveActive
                          ? '#FDE047'
                          : '#38BDF8',
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-[#8B95A7]">
                    <Zap className="h-3.5 w-3.5 text-[#67E8F9]" />
                    <span>Kinetic Dash</span>
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      hud.dashReadyPct >= 100
                        ? 'text-[#67E8F9]'
                        : 'text-[#8B95A7]'
                    }`}
                  >
                    {hud.dashReadyPct >= 100
                      ? 'Ready'
                      : `${hud.dashReadyPct}%`}
                  </span>
                </div>
              </div>

              {/* Boss Telemetry when active */}
              {hud.boss && (
                <div className="border-b border-white/[0.07] pb-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#F4F6FB]">
                      {hud.boss.name}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        hud.boss.vulnerable
                          ? 'text-[#FF4D6D]'
                          : 'text-[#38BDF8]'
                      }`}
                    >
                      {hud.boss.phaseLabel}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#0B0D12]">
                    <div
                      className="h-full transition-[width] duration-75"
                      style={{
                        width: `${Math.max(
                          0,
                          Math.min(
                            100,
                            (hud.boss.totalHp /
                              Math.max(1, hud.boss.totalMaxHp)) *
                              100
                          )
                        )}%`,
                        backgroundColor: hud.boss.vulnerable
                          ? '#FF4D6D'
                          : '#38BDF8',
                      }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#8B95A7] font-mono tabular-nums">
                    <span>
                      Armor Nodes: {hud.boss.segmentsAlive}/
                      {hud.boss.segmentsTotal}
                    </span>
                    <span>
                      HP {hud.boss.totalHp}/{hud.boss.totalMaxHp}
                    </span>
                  </div>
                </div>
              )}

              {/* Tactical Build Mods + Active Cores */}
              <div className="border-b border-white/[0.07] pb-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#8B95A7]">Build & Active Cores</span>
                  <span className="font-mono text-[#94A3B8] tabular-nums">
                    {hud.equippedMods.length} Mods
                  </span>
                </div>

                {hud.equippedMods.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {hud.equippedMods.map((mod) => (
                      <div
                        key={mod.id}
                        className="flex items-center justify-between text-xs"
                      >
                        <span
                          className="font-medium truncate"
                          style={{ color: mod.accentColor }}
                        >
                          {mod.name}
                        </span>
                        <span className="font-mono text-[#CBD5E1] tabular-nums shrink-0">
                          Rank {mod.rank}/{mod.maxRank}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {hud.activePowerups.length > 0 ? (
                  <div className="mt-2.5 space-y-2">
                    {hud.activePowerups.map((item) => {
                      const meta = POWERUP_META[item.type];
                      const pct = Math.max(
                        0,
                        Math.min(100, (item.remaining / item.duration) * 100)
                      );
                      return (
                        <div key={item.type}>
                          <div className="flex items-center justify-between text-xs">
                            <span
                              className="font-medium"
                              style={{ color: meta.color }}
                            >
                              {meta.label}
                            </span>
                            <span
                              className="font-mono font-semibold tabular-nums"
                              style={{ color: meta.color }}
                            >
                              {item.remaining.toFixed(1)}s
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#0B0D12]">
                            <div
                              className="h-full transition-[width] duration-75"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: meta.color,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  hud.equippedMods.length === 0 && (
                    <p className="mt-2 text-xs leading-relaxed text-[#8B95A7]">
                      Clear waves to draft Tactical Mods and collect Rapid Fire,
                      Shield, or Speed Boost cores.
                    </p>
                  )
                )}
              </div>

              {/* Session Metrics */}
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#8B95A7]">Shot Accuracy</span>
                  <span className="font-mono font-medium text-[#CBD5E1] tabular-nums">
                    {accuracyPct}%
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#8B95A7]">Targets Destroyed</span>
                  <span className="font-mono font-medium text-[#CBD5E1] tabular-nums">
                    {hud.enemiesDestroyed}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#8B95A7]">Next Extra Life</span>
                  <span className="font-mono font-medium text-[#CBD5E1] tabular-nums">
                    {hud.nextExtraLifeAt.toLocaleString('en-US')}
                  </span>
                </div>
              </div>
            </div>

            {/* Action & Preference Controls */}
            <div className="mt-4 space-y-2 border-t border-white/[0.07] pt-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={
                    gameState === 'PLAYING' || gameState === 'PAUSED'
                      ? togglePause
                      : () => startNewGame()
                  }
                  className="flex h-9 items-center justify-center gap-1.5 rounded-md border border-white/10 bg-[#181D29] px-3 text-xs font-semibold text-[#F4F6FB] hover:bg-[#212838] transition-colors whitespace-nowrap"
                >
                  {gameState === 'PLAYING' ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>
                        {gameState === 'PAUSED' ? 'Resume' : 'Start'}
                      </span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => startNewGame()}
                  className="flex h-9 items-center justify-center gap-1.5 rounded-md border border-white/10 bg-[#181D29] px-3 text-xs font-semibold text-[#F4F6FB] hover:bg-[#212838] transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restart</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateSettings({ muted: !settings.muted })}
                  className="flex h-9 items-center justify-center gap-1.5 rounded-md border border-white/10 bg-[#0B0D12] px-3 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap"
                >
                  {settings.muted ? (
                    <>
                      <VolumeX className="h-3.5 w-3.5 text-[#FF4D5E]" />
                      <span>Audio Off</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5 text-[#22E58A]" />
                      <span>Audio On</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({ scanlines: !settings.scanlines })
                  }
                  className="flex h-9 items-center justify-center gap-1.5 rounded-md border border-white/10 bg-[#0B0D12] px-3 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap"
                >
                  <Tv
                    className={`h-3.5 w-3.5 ${
                      settings.scanlines ? 'text-[#22E58A]' : 'text-[#8B95A7]'
                    }`}
                  />
                  <span>
                    {settings.scanlines ? 'CRT On' : 'CRT Off'}
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={cycleGpuQuality}
                className="flex h-9 w-full items-center justify-between rounded-md border border-white/10 bg-[#0B0D12] px-3 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap"
              >
                <span className="flex items-center gap-1.5">
                  <Gauge
                    className={`h-3.5 w-3.5 ${
                      activeGpuTier === 'HIGH'
                        ? 'text-[#67E8F9]'
                        : 'text-[#F5A623]'
                    }`}
                  />
                  <span>3D Graphics Quality</span>
                </span>
                <span className="font-mono text-[11px] font-semibold text-[#F4F6FB]">
                  {gpuLabel}
                </span>
              </button>

              <p className="pt-0.5 text-center text-[11px] text-[#8B95A7]">
                WASD / Arrows / Mouse · Click / Space Fire · Shift / Right-Click
                Dash
              </p>
            </div>
          </aside>
        </div>
      </main>

      <AnimatePresence initial={false}>
        {gameState === 'ROUND_SUMMARY' &&
          !bestiaryOpen &&
          !controlsOpen &&
          !scoresOpen && (
            <ModDraftModal
              key={`mod-draft-wave-${waveSummary?.waveCleared ?? 0}`}
              open={true}
              waveSummary={waveSummary}
              reducedMotion={reducedMotion}
              onSelectMod={handleSelectMod}
              onContinueWave={handleContinueWave}
            />
          )}
      </AnimatePresence>

      <BestiaryModal
        open={bestiaryOpen}
        onClose={() => setBestiaryOpen(false)}
      />
      <ControlsModal
        open={controlsOpen}
        onClose={() => setControlsOpen(false)}
      />
      <HighScoresModal
        open={scoresOpen}
        scores={highScores}
        onClose={() => setScoresOpen(false)}
        onClearScores={handleClearScores}
      />
    </div>
  );
}
