import { POWERUP_DURATION_SEC, POWERUP_META } from '@/data/bestiary';
import { SHIP_CHASSIS } from '@/data/chassis';
import { TACTICAL_MODS, TACTICAL_MOD_LIST } from '@/data/mods';
import { synthAudio } from '@/lib/audio';
import {
  ActivePowerupEffect,
  BossArchetype,
  BossEntity,
  BossHudInfo,
  BossProjectile,
  BossSegment,
  BossSegmentRole,
  Bullet,
  CentipedeChain,
  CentipedeSegment,
  CryoNode,
  DashGhost,
  DifficultyMode,
  DynamicFlashLight,
  EquippedModHud,
  Flea,
  HudSnapshot,
  LightningArc,
  ModDraftOption,
  ModId,
  Mushroom,
  Particle,
  PendingBlast,
  Player,
  PowerupDrop,
  PowerupType,
  ScorePopup,
  Scorpion,
  ShipChassisId,
  SonarRipple,
  Spider,
  WaveSummary,
} from '@/types/game';

export function isBossWave(wave: number): boolean {
  return wave > 0 && wave % 5 === 0;
}

export const COLS = 28;
export const ROWS = 32;
export const CELL = 20;
export const CANVAS_WIDTH = COLS * CELL; // 560
export const CANVAS_HEIGHT = ROWS * CELL; // 640
export const PLAYER_ZONE_TOP_ROW = 25;
export const PLAYER_ZONE_TOP_Y = PLAYER_ZONE_TOP_ROW * CELL; // 500
export const EXTRA_LIFE_STEP = 12000;

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  fire: boolean;
  dash: boolean;
  pointerActive: boolean;
  pointerX: number;
  pointerY: number;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onWaveClear: (summary: WaveSummary) => void;
  onGameOver: (finalHud: HudSnapshot) => void;
}

export interface AmbientMote {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
}

export interface WavePalette {
  name: string;
  headOuter: string;
  headCore: string;
  bodyHighlight: string;
  bodyMid: string;
  bodyDeep: string;
  mushroomHighlight: string;
  mushroomMid: string;
  mushroomDeep: string;
  ambientGlow: string;
}

const WAVE_PALETTES: readonly WavePalette[] = [
  {
    name: 'Phosphor Reef',
    headOuter: '#FF4D6D',
    headCore: '#FF9EAB',
    bodyHighlight: '#E0F2FE',
    bodyMid: '#38BDF8',
    bodyDeep: '#0369A1',
    mushroomHighlight: '#D1FAE5',
    mushroomMid: '#34D399',
    mushroomDeep: '#065F46',
    ambientGlow: 'rgba(34, 229, 138, 0.08)',
  },
  {
    name: 'Solar Foundry',
    headOuter: '#FB7185',
    headCore: '#FECDD3',
    bodyHighlight: '#FEF3C7',
    bodyMid: '#F59E0B',
    bodyDeep: '#B45309',
    mushroomHighlight: '#E0F2FE',
    mushroomMid: '#60A5FA',
    mushroomDeep: '#1E3A8A',
    ambientGlow: 'rgba(56, 189, 248, 0.08)',
  },
  {
    name: 'Violet Lattice',
    headOuter: '#F43F5E',
    headCore: '#FDA4AF',
    bodyHighlight: '#EDE9FE',
    bodyMid: '#A78BFA',
    bodyDeep: '#5B21B6',
    mushroomHighlight: '#CCFBF1',
    mushroomMid: '#2DD4BF',
    mushroomDeep: '#115E59',
    ambientGlow: 'rgba(167, 139, 250, 0.085)',
  },
  {
    name: 'Coral Rift',
    headOuter: '#F97316',
    headCore: '#FED7AA',
    bodyHighlight: '#CFFAFE',
    bodyMid: '#22D3EE',
    bodyDeep: '#0E7490',
    mushroomHighlight: '#FFE4E6',
    mushroomMid: '#FB7185',
    mushroomDeep: '#881337',
    ambientGlow: 'rgba(245, 166, 35, 0.08)',
  },
];

export function getWavePalette(wave: number): WavePalette {
  return WAVE_PALETTES[(Math.max(1, wave) - 1) % WAVE_PALETTES.length];
}

export interface GameEngine {
  mode: 'DEMO' | 'ACTIVE';
  difficulty: DifficultyMode;
  score: number;
  highScore: number;
  wave: number;
  lives: number;
  nextExtraLifeAt: number;
  shotsFired: number;
  shotsHit: number;
  waveShotsFired: number;
  waveShotsHit: number;
  enemiesDestroyed: number;
  time: number;
  shakeTimer: number;
  shakeIntensity: number;
  hitStopTimer: number;
  reducedMotion: boolean;
  player: Player;
  mushrooms: Map<string, Mushroom>;
  chains: CentipedeChain[];
  bullets: Bullet[];
  spiders: Spider[];
  fleas: Flea[];
  scorpions: Scorpion[];
  powerups: PowerupDrop[];
  boss: BossEntity | null;
  bossProjectiles: BossProjectile[];
  particles: Particle[];
  popups: ScorePopup[];
  dashGhosts: DashGhost[];
  cryoNodes: CryoNode[];
  lightningArcs: LightningArc[];
  sonarRipples: SonarRipple[];
  pendingBlasts: PendingBlast[];
  flashLights: DynamicFlashLight[];
  ambientMotes: AmbientMote[];
  spiderTimer: number;
  fleaTimer: number;
  scorpionTimer: number;
  loneHeadTimer: number;
  uidCounter: number;
}

function createEmptyMods(): Record<ModId, number> {
  return {
    TWIN_SPLIT: 0,
    PIERCING_BOLTS: 0,
    CHAIN_ARC: 0,
    DASH_SHOCKWAVE: 0,
    CRYO_TRAIL: 0,
    AEGIS_CAPACITOR: 0,
    SPORE_DETONATOR: 0,
    MAGNET_CORE: 0,
    AUTO_DRONE: 0,
  };
}

export function generateDraftChoices(engine: GameEngine): ModDraftOption[] {
  const available = TACTICAL_MOD_LIST.filter(
    (m) => (engine.player.mods[m.id] ?? 0) < m.maxRank
  );
  const shuffled = [...available];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, 3).map((m) => ({
    id: m.id,
    nextRank: (engine.player.mods[m.id] ?? 0) + 1,
    maxRank: m.maxRank,
  }));
}

export function applyDraftMod(engine: GameEngine, modId: ModId) {
  const def = TACTICAL_MODS[modId];
  const current = engine.player.mods[modId] ?? 0;
  if (!def || current >= def.maxRank) return;

  engine.player.mods[modId] = current + 1;
  const chassisDef = SHIP_CHASSIS[engine.player.chassis];
  engine.player.dashMaxCooldown =
    chassisDef.dashCooldownSec * Math.pow(0.85, engine.player.mods.CRYO_TRAIL);

  if (modId === 'AEGIS_CAPACITOR') {
    const cycle = Math.max(10, 24 - engine.player.mods.AEGIS_CAPACITOR * 4);
    engine.player.aegisRechargeTimer = Math.min(
      engine.player.aegisRechargeTimer || cycle,
      cycle
    );
  }
  synthAudio.playModSelect();
}

function cellKey(col: number, row: number): string {
  return `${col},${row}`;
}

function nextUid(engine: GameEngine, prefix: string): string {
  engine.uidCounter += 1;
  return `${prefix}-${engine.uidCounter}`;
}

function scoreMultiplier(difficulty: DifficultyMode): number {
  return difficulty === 'OVERCLOCK' ? 1.25 : 1;
}

function addScore(engine: GameEngine, basePoints: number, applyMultiplier = true) {
  const pts = applyMultiplier
    ? Math.round(
        basePoints *
          scoreMultiplier(engine.difficulty) *
          engine.player.comboMultiplier
      )
    : basePoints;
  engine.score += pts;
  if (engine.score > engine.highScore) {
    engine.highScore = engine.score;
  }
  while (engine.score >= engine.nextExtraLifeAt) {
    engine.lives = Math.min(6, engine.lives + 1);
    engine.nextExtraLifeAt += EXTRA_LIFE_STEP;
    synthAudio.playExtraLife();
    spawnPopup(
      engine,
      engine.player.x,
      engine.player.y - 24,
      '+1 LIFE',
      '#22E58A'
    );
  }
  return pts;
}

function spawnPopup(
  engine: GameEngine,
  x: number,
  y: number,
  text: string,
  color: string
) {
  engine.popups.push({
    id: nextUid(engine, 'pop'),
    x: Math.max(28, Math.min(CANVAS_WIDTH - 28, x)),
    y: Math.max(24, y),
    text,
    color,
    life: 0.85,
    maxLife: 0.85,
  });
}

function spawnParticles(
  engine: GameEngine,
  x: number,
  y: number,
  color: string,
  count: number,
  speed = 130,
  includeRing = false
) {
  const actualCount = engine.reducedMotion ? Math.min(4, count) : count;
  for (let i = 0; i < actualCount; i += 1) {
    const angle = (Math.PI * 2 * i) / actualCount + (Math.random() - 0.5) * 0.5;
    const spd = speed * (0.45 + Math.random() * 0.75);
    engine.particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      life: 0.28 + Math.random() * 0.22,
      maxLife: 0.5,
      size: 2 + Math.random() * 2.5,
      color,
      shape: i % 2 === 0 ? 'SQUARE' : 'SPARK',
    });
  }
  if (includeRing && !engine.reducedMotion) {
    engine.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.32,
      maxLife: 0.32,
      size: 6,
      color,
      shape: 'RING',
    });
  }
}

function triggerShake(engine: GameEngine, intensity: number, duration: number) {
  if (engine.reducedMotion) return;
  engine.shakeIntensity = Math.max(engine.shakeIntensity, intensity);
  engine.shakeTimer = Math.max(engine.shakeTimer, duration);
}

function triggerHitStop(engine: GameEngine, duration: number) {
  if (engine.reducedMotion) return;
  engine.hitStopTimer = Math.max(engine.hitStopTimer, duration);
}

function emitSonar(
  engine: GameEngine,
  x: number,
  y: number,
  maxRadius: number,
  color: string,
  duration = 0.55
) {
  if (engine.sonarRipples.length >= 16) {
    engine.sonarRipples.shift();
  }
  engine.sonarRipples.push({
    x,
    y,
    maxRadius,
    life: duration,
    maxLife: duration,
    color,
  });
}

function emitFlash(
  engine: GameEngine,
  x: number,
  y: number,
  color: string,
  intensity = 3.2,
  duration = 0.24
) {
  if (engine.flashLights.length >= 8) {
    engine.flashLights.shift();
  }
  engine.flashLights.push({
    x,
    y,
    color,
    intensity,
    life: duration,
    maxLife: duration,
  });
}

function registerKillCombo(engine: GameEngine, overdriveGain: number) {
  const p = engine.player;
  p.comboMultiplier = Math.min(
    8.0,
    Math.round((p.comboMultiplier + 0.25) * 100) / 100
  );
  p.comboTimer = p.comboMaxTimer;
  p.maxComboReached = Math.max(p.maxComboReached, p.comboMultiplier);

  if (p.overdriveTimer <= 0) {
    const gain = overdriveGain * (1 + (p.comboMultiplier - 1) * 0.14);
    p.overdriveCharge = Math.min(100, p.overdriveCharge + gain);
    if (p.overdriveCharge >= 100) {
      const duration = 6.0 + p.mods.MAGNET_CORE * 1.5;
      p.overdriveDuration = duration;
      p.overdriveTimer = duration;
      p.overdriveCharge = 100;
      synthAudio.playOverdriveIgnite();
      triggerHitStop(engine, 0.032);
      triggerShake(engine, 4.5, 0.22);
      emitSonar(engine, p.x, p.y, 150, '#FDE047', 0.65);
      emitFlash(engine, p.x, p.y, '#FDE047', 4.5, 0.45);
      spawnParticles(engine, p.x, p.y, '#22E58A', 18, 210, true);
      spawnParticles(engine, p.x, p.y, '#FDE047', 12, 175, true);
      spawnPopup(engine, p.x, p.y - 22, 'OVERDRIVE SURGE!', '#FDE047');
    }
  }
}

function seedVolatilePods(engine: GameEngine, targetCount: number) {
  let existing = 0;
  engine.mushrooms.forEach((m) => {
    if (m.volatile) existing += 1;
  });
  let attempts = 0;
  while (existing < targetCount && attempts < targetCount * 20) {
    attempts += 1;
    const col = 2 + Math.floor(Math.random() * (COLS - 4));
    const row = 4 + Math.floor(Math.random() * (PLAYER_ZONE_TOP_ROW - 7));
    const key = cellKey(col, row);
    const current = engine.mushrooms.get(key);
    if (current && current.volatile) continue;
    engine.mushrooms.set(key, {
      col,
      row,
      hp: 2,
      maxHp: 2,
      poisoned: false,
      volatile: true,
      hitFlash: 0,
      healFlash: 0.6,
    });
    existing += 1;
  }
}

function seedMushrooms(engine: GameEngine, count: number) {
  engine.mushrooms.clear();
  let placed = 0;
  let attempts = 0;
  while (placed < count && attempts < count * 12) {
    attempts += 1;
    const col = Math.floor(Math.random() * COLS);
    const row = 2 + Math.floor(Math.random() * (ROWS - 4)); // rows 2..29
    // Keep player spawn area clear
    if (row >= PLAYER_ZONE_TOP_ROW + 2 && col >= 11 && col <= 16) continue;
    const key = cellKey(col, row);
    if (engine.mushrooms.has(key)) continue;
    engine.mushrooms.set(key, {
      col,
      row,
      hp: 4,
      maxHp: 4,
      poisoned: false,
      volatile: false,
      hitFlash: 0,
      healFlash: 0,
    });
    placed += 1;
  }
  seedVolatilePods(engine, 4);
}

function createCentipedeChain(
  engine: GameEngine,
  length: number,
  startCol: number,
  startRow: number,
  dir: 1 | -1,
  speed: number
): CentipedeChain {
  const segments: CentipedeSegment[] = [];
  for (let i = 0; i < length; i += 1) {
    const col = startCol - dir * i;
    segments.push({
      id: nextUid(engine, 'seg'),
      isHead: i === 0,
      prevCol: col,
      prevRow: startRow,
      targetCol: col + dir,
      targetRow: startRow,
      dir,
      vDir: 1,
      poisonedDive: false,
      hitFlash: 0,
    });
  }
  return {
    id: nextUid(engine, 'chain'),
    progress: 0,
    speedCellsPerSec: speed,
    segments,
  };
}

function spawnWaveChains(engine: GameEngine, wave: number) {
  engine.chains = [];
  const baseSpeed =
    (engine.difficulty === 'OVERCLOCK' ? 9.6 : 7.5) +
    Math.min(8.5, (wave - 1) * 0.72);
  const mainLength = Math.min(18, 9 + wave);
  const soloHeads = Math.min(5, Math.floor((wave - 1) / 2));

  const mainDir: 1 | -1 = wave % 2 === 1 ? 1 : -1;
  const startCol = mainDir === 1 ? 0 : COLS - 1;
  engine.chains.push(
    createCentipedeChain(engine, mainLength, startCol, 0, mainDir, baseSpeed)
  );

  for (let i = 0; i < soloHeads; i += 1) {
    const dir: 1 | -1 = i % 2 === 0 ? -1 : 1;
    const col = Math.max(
      2,
      Math.min(COLS - 3, Math.floor(((i + 1) / (soloHeads + 1)) * COLS))
    );
    engine.chains.push(
      createCentipedeChain(engine, 1, col, 0, dir, baseSpeed * 1.12)
    );
  }
}

function createBossSegment(
  engine: GameEngine,
  role: BossSegmentRole,
  offsetX: number,
  offsetY: number,
  radius: number,
  hp: number,
  originX: number,
  originY: number
): BossSegment {
  return {
    id: nextUid(engine, 'bseg'),
    role,
    offsetX,
    offsetY,
    x: originX + offsetX,
    y: originY + offsetY,
    radius,
    hp,
    maxHp: hp,
    hitFlash: 0,
    alive: true,
  };
}

function getBossArchetypeForTier(tier: number): BossArchetype {
  const cycle = (Math.max(1, tier) - 1) % 3;
  if (cycle === 1) return 'ABYSSAL_HYDRA';
  if (cycle === 2) return 'PRISM_LEVIATHAN';
  return 'APEX_CARAPACE';
}

function spawnBoss(engine: GameEngine, wave: number) {
  const tier = Math.max(1, Math.floor(wave / 5));
  const archetype = getBossArchetypeForTier(tier);
  const startX = CANVAS_WIDTH / 2;
  const startY = -68;
  const wingHp = 11 + (tier - 1) * 5;
  const flankHp = 10 + (tier - 1) * 4;
  const stingerHp = 9 + (tier - 1) * 4;
  const coreHp = 26 + (tier - 1) * 14;

  // Clear mushrooms in the upper boss staging corridor so boss silhouette is unobstructed
  engine.mushrooms.forEach((m, key) => {
    if (m.row <= 7) {
      engine.mushrooms.delete(key);
    }
  });

  const segments: BossSegment[] = [
    createBossSegment(engine, 'WING_TURRET', -52, -4, 15, wingHp, startX, startY),
    createBossSegment(engine, 'WING_TURRET', 52, -4, 15, wingHp, startX, startY),
    createBossSegment(engine, 'FLANK_SHIELD', -30, 20, 13, flankHp, startX, startY),
    createBossSegment(engine, 'FLANK_SHIELD', 30, 20, 13, flankHp, startX, startY),
    createBossSegment(engine, 'STINGER_NODE', -34, -28, 12, stingerHp, startX, startY),
    createBossSegment(engine, 'STINGER_NODE', 34, -28, 12, stingerHp, startX, startY),
  ];

  const baseName =
    archetype === 'ABYSSAL_HYDRA'
      ? 'ABYSSAL HYDRA'
      : archetype === 'PRISM_LEVIATHAN'
      ? 'PRISM LEVIATHAN'
      : 'APEX CARAPACE';

  const cycleNum = Math.floor((tier - 1) / 3) + 1;
  const displayName = cycleNum > 1 ? `${baseName} MK-${cycleNum}` : baseName;

  engine.boss = {
    id: nextUid(engine, 'boss'),
    name: displayName,
    archetype,
    tier,
    x: startX,
    y: startY,
    vx:
      (archetype === 'ABYSSAL_HYDRA' ? 148 : 118) + (tier - 1) * 18,
    vy: 120,
    radius: 23,
    coreHp,
    coreMaxHp: coreHp,
    coreHitFlash: 0,
    phase: 'ENTERING',
    phaseTimer: 1.5,
    fireTimer: 1.2,
    diveTargetX: startX,
    regenUsed: false,
    spiralAngle: 0,
    segments,
  };
  engine.bossProjectiles = [];
  synthAudio.playBossSpawn();
  emitSonar(
    engine,
    CANVAS_WIDTH / 2,
    130,
    160,
    archetype === 'ABYSSAL_HYDRA'
      ? '#A78BFA'
      : archetype === 'PRISM_LEVIATHAN'
      ? '#38BDF8'
      : '#FF4D6D',
    0.75
  );
  spawnPopup(engine, CANVAS_WIDTH / 2, 160, `${displayName} · WAVE ${wave}`, '#FF4D6D');
}

export function createGameEngine(
  highScore: number,
  difficulty: DifficultyMode,
  reducedMotion: boolean,
  mode: 'DEMO' | 'ACTIVE' = 'ACTIVE',
  chassis: ShipChassisId = 'VANGUARD'
): GameEngine {
  const chassisDef = SHIP_CHASSIS[chassis] ?? SHIP_CHASSIS.VANGUARD;
  const engine: GameEngine = {
    mode,
    difficulty,
    score: 0,
    highScore,
    wave: 1,
    lives: 3,
    nextExtraLifeAt: EXTRA_LIFE_STEP,
    shotsFired: 0,
    shotsHit: 0,
    waveShotsFired: 0,
    waveShotsHit: 0,
    enemiesDestroyed: 0,
    time: 0,
    shakeTimer: 0,
    shakeIntensity: 0,
    hitStopTimer: 0,
    reducedMotion,
    player: {
      x: CANVAS_WIDTH / 2,
      y: CANVAS_HEIGHT - CELL * 2.2,
      radius: 8.5,
      fireCooldown: 0,
      rapidAlternator: false,
      invulnerableTimer: mode === 'ACTIVE' ? 1.4 : 0,
      recoil: 0,
      rapidFireTimer: 0,
      shieldTimer: 0,
      speedBoostTimer: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashMaxCooldown: chassisDef.dashCooldownSec,
      dashDirX: 0,
      dashDirY: -1,
      comboMultiplier: 1.0,
      comboTimer: 0,
      comboMaxTimer: 3.2,
      maxComboReached: 1.0,
      overdriveCharge: 0,
      overdriveTimer: 0,
      overdriveDuration: 6.0,
      droneAngle: 0,
      droneFireTimer: 0.5,
      aegisRechargeTimer: chassis === 'BASTION' ? 20 : 18,
      chassis,
      mods: createEmptyMods(),
      statPointsAvailable: 0,
      statUpgrades: { speed: 0, fireRate: 0, agility: 0 },
    },
    mushrooms: new Map(),
    chains: [],
    bullets: [],
    spiders: [],
    fleas: [],
    scorpions: [],
    powerups: [],
    boss: null,
    bossProjectiles: [],
    particles: [],
    popups: [],
    dashGhosts: [],
    cryoNodes: [],
    lightningArcs: [],
    sonarRipples: [],
    pendingBlasts: [],
    flashLights: [],
    ambientMotes: Array.from({ length: 26 }, () => ({
      x: Math.random() * CANVAS_WIDTH,
      y: Math.random() * CANVAS_HEIGHT,
      r: 0.7 + Math.random() * 1.4,
      vy: -6 - Math.random() * 12,
      vx: (Math.random() - 0.5) * 8,
      alpha: 0.08 + Math.random() * 0.16,
    })),
    spiderTimer: difficulty === 'OVERCLOCK' ? 5.5 : 8.0,
    fleaTimer: 4.5,
    scorpionTimer: difficulty === 'OVERCLOCK' ? 10.5 : 14.0,
    loneHeadTimer: 16,
    uidCounter: 0,
  };

  seedMushrooms(engine, 36);
  spawnWaveChains(engine, 1);
  return engine;
}

export function startNextWave(engine: GameEngine) {
  engine.wave += 1;
  engine.waveShotsFired = 0;
  engine.waveShotsHit = 0;
  engine.bullets = [];
  engine.spiders = [];
  engine.fleas = [];
  engine.scorpions = [];
  engine.powerups = [];
  engine.boss = null;
  engine.bossProjectiles = [];
  engine.dashGhosts = [];
  engine.cryoNodes = [];
  engine.lightningArcs = [];
  engine.pendingBlasts = [];
  engine.loneHeadTimer = 14;
  engine.spiderTimer = Math.max(3.5, 8.5 - engine.wave * 0.45);
  engine.scorpionTimer = Math.max(7.5, 14 - engine.wave * 0.65);

  // Add a few fresh mushrooms if field got super sparse
  if (engine.mushrooms.size < 22) {
    let added = 0;
    let tries = 0;
    while (added < 10 && tries < 80) {
      tries += 1;
      const col = Math.floor(Math.random() * COLS);
      const row = 2 + Math.floor(Math.random() * (PLAYER_ZONE_TOP_ROW - 4));
      const key = cellKey(col, row);
      if (!engine.mushrooms.has(key)) {
        engine.mushrooms.set(key, {
          col,
          row,
          hp: 4,
          maxHp: 4,
          poisoned: false,
          volatile: false,
          hitFlash: 0,
          healFlash: 0.7,
        });
        added += 1;
      }
    }
  }

  seedVolatilePods(engine, isBossWave(engine.wave) ? 3 : 4 + Math.min(2, Math.floor(engine.wave / 4)));

  if (isBossWave(engine.wave)) {
    engine.chains = [];
    spawnBoss(engine, engine.wave);
  } else {
    spawnWaveChains(engine, engine.wave);
  }
  engine.player.invulnerableTimer = 1.4;
}

export function getHudSnapshot(engine: GameEngine): HudSnapshot {
  const p = engine.player;
  const powerupDuration = POWERUP_DURATION_SEC + p.mods.MAGNET_CORE * 2;
  const activePowerups: ActivePowerupEffect[] = [];
  if (p.rapidFireTimer > 0) {
    activePowerups.push({
      type: 'RAPID_FIRE',
      remaining: p.rapidFireTimer,
      duration: powerupDuration,
    });
  }
  if (p.shieldTimer > 0) {
    activePowerups.push({
      type: 'SHIELD',
      remaining: p.shieldTimer,
      duration: Math.max(4, powerupDuration),
    });
  }
  if (p.speedBoostTimer > 0) {
    activePowerups.push({
      type: 'SPEED_BOOST',
      remaining: p.speedBoostTimer,
      duration: powerupDuration,
    });
  }

  const equippedMods: EquippedModHud[] = TACTICAL_MOD_LIST.filter(
    (m) => (p.mods[m.id] ?? 0) > 0
  ).map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    rank: p.mods[m.id],
    maxRank: m.maxRank,
    accentColor: m.accentColor,
  }));

  const dashReadyPct =
    p.dashCooldown <= 0
      ? 100
      : Math.max(
          0,
          Math.min(100, Math.round((1 - p.dashCooldown / p.dashMaxCooldown) * 100))
        );

  let bossHud: BossHudInfo | null = null;
  if (engine.boss) {
    const b = engine.boss;
    const segmentsAlive = b.segments.filter((s) => s.alive).length;
    const totalHp =
      b.coreHp + b.segments.reduce((acc, s) => acc + (s.alive ? s.hp : 0), 0);
    const totalMaxHp =
      b.coreMaxHp + b.segments.reduce((acc, s) => acc + s.maxHp, 0);
    const vulnerable = segmentsAlive === 0 || b.phase === 'VENT_BARRAGE';

    let phaseLabel = segmentsAlive === 0 ? 'CORE EXPOSED' : 'CORE SHIELDED';
    if (b.phase === 'ENTERING') phaseLabel = 'INBOUND';
    else if (b.phase === 'TELEGRAPH_SLAM') phaseLabel = 'DIVE LOCK';
    else if (b.phase === 'DIVE_SWOOP') phaseLabel = 'APEX DIVE';
    else if (b.phase === 'RECOVER') phaseLabel = 'ASCENDING';
    else if (b.phase === 'VENT_BARRAGE') phaseLabel = 'VENT · CORE EXPOSED';

    bossHud = {
      name: b.name,
      archetype: b.archetype,
      tier: b.tier,
      totalHp,
      totalMaxHp,
      segmentsAlive,
      segmentsTotal: b.segments.length,
      phaseLabel,
      vulnerable,
    };
  }

  return {
    score: engine.score,
    highScore: engine.highScore,
    wave: engine.wave,
    lives: engine.lives,
    nextExtraLifeAt: engine.nextExtraLifeAt,
    activePowerups,
    shotsFired: engine.shotsFired,
    shotsHit: engine.shotsHit,
    enemiesDestroyed: engine.enemiesDestroyed,
    comboMultiplier: p.comboMultiplier,
    comboProgress:
      p.comboMultiplier > 1
        ? Math.max(0, Math.min(1, p.comboTimer / p.comboMaxTimer))
        : 0,
    overdriveCharge: Math.round(p.overdriveCharge),
    overdriveActive: p.overdriveTimer > 0,
    overdriveTimer: p.overdriveTimer,
    dashReadyPct,
    chassis: p.chassis,
    equippedMods,
    boss: bossHud,
  };
}

function getMushroomAt(engine: GameEngine, col: number, row: number): Mushroom | undefined {
  return engine.mushrooms.get(cellKey(col, row));
}

function placeMushroom(engine: GameEngine, col: number, row: number) {
  if (col < 0 || col >= COLS || row < 1 || row >= ROWS - 1) return;
  const key = cellKey(col, row);
  if (engine.mushrooms.has(key)) return;
  engine.mushrooms.set(key, {
    col,
    row,
    hp: 4,
    maxHp: 4,
    poisoned: false,
    hitFlash: 0.5,
    healFlash: 0,
  });
}

function healAllMushrooms(engine: GameEngine): { count: number; bonus: number } {
  let healed = 0;
  engine.mushrooms.forEach((m) => {
    if (m.hp < m.maxHp || m.poisoned) {
      m.hp = m.maxHp;
      m.poisoned = false;
      m.healFlash = 1;
      healed += 1;
    }
  });
  const bonus = healed > 0 ? addScore(engine, healed * 5, false) : 0;
  return { count: healed, bonus };
}

function collidesWithMushroom(
  engine: GameEngine,
  x: number,
  y: number,
  radius: number
): boolean {
  const minCol = Math.max(0, Math.floor((x - radius) / CELL));
  const maxCol = Math.min(COLS - 1, Math.floor((x + radius) / CELL));
  const minRow = Math.max(0, Math.floor((y - radius) / CELL));
  const maxRow = Math.min(ROWS - 1, Math.floor((y + radius) / CELL));

  for (let r = minRow; r <= maxRow; r += 1) {
    for (let c = minCol; c <= maxCol; c += 1) {
      if (!engine.mushrooms.has(cellKey(c, r))) continue;
      const boxLeft = c * CELL + 2;
      const boxRight = (c + 1) * CELL - 2;
      const boxTop = r * CELL + 2;
      const boxBottom = (r + 1) * CELL - 2;
      const closestX = Math.max(boxLeft, Math.min(x, boxRight));
      const closestY = Math.max(boxTop, Math.min(y, boxBottom));
      const dx = x - closestX;
      const dy = y - closestY;
      if (dx * dx + dy * dy < radius * radius) {
        return true;
      }
    }
  }
  return false;
}

function triggerDash(engine: GameEngine, input: InputState) {
  const p = engine.player;
  if (p.dashCooldown > 0 || p.dashTimer > 0) return;

  const kbX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const kbY = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  let dx = kbX;
  let dy = kbY;

  if (dx === 0 && dy === 0 && input.pointerActive) {
    const pdx = input.pointerX - p.x;
    const pdy = input.pointerY - p.y;
    if (Math.hypot(pdx, pdy) > 6) {
      dx = pdx;
      dy = pdy;
    }
  }
  if (dx === 0 && dy === 0) {
    if (p.y <= PLAYER_ZONE_TOP_Y + 26) {
      dx = p.x > CANVAS_WIDTH / 2 ? -1 : 1;
      dy = 0;
    } else {
      dx = 0;
      dy = -1;
    }
  }

  const chassisDef = SHIP_CHASSIS[p.chassis];
  const len = Math.hypot(dx, dy) || 1;
  p.dashDirX = dx / len;
  p.dashDirY = dy / len;
  p.dashTimer = p.chassis === 'MANTIS' ? 0.17 : 0.15;
  p.dashMaxCooldown =
    chassisDef.dashCooldownSec * Math.pow(0.85, p.mods.CRYO_TRAIL);
  p.dashCooldown = p.dashMaxCooldown;
  p.invulnerableTimer = Math.max(
    p.invulnerableTimer,
    0.24 + p.mods.AEGIS_CAPACITOR * 0.08
  );

  synthAudio.playDash();
  emitSonar(engine, p.x, p.y, 72, '#67E8F9', 0.42);
  emitFlash(engine, p.x, p.y, '#67E8F9', 2.4, 0.22);
  engine.dashGhosts.push({
    x: p.x,
    y: p.y,
    life: 0.24,
    maxLife: 0.24,
    overdrive: p.overdriveTimer > 0,
  });
  spawnParticles(engine, p.x, p.y, '#67E8F9', 8, 125, false);

  // CRYO_TRAIL mod: drop slowing cryo crystal at dash origin
  if (p.mods.CRYO_TRAIL > 0) {
    const duration = 3.5 + p.mods.CRYO_TRAIL * 0.8;
    engine.cryoNodes.push({
      x: p.x,
      y: p.y,
      radius: 36 + p.mods.CRYO_TRAIL * 6,
      life: duration,
      maxLife: duration,
    });
  }

  // DASH_SHOCKWAVE mod: radial blast clearing projectiles & damaging close enemies
  if (p.mods.DASH_SHOCKWAVE > 0) {
    const blastRadius = 72 + p.mods.DASH_SHOCKWAVE * 24;
    spawnParticles(engine, p.x, p.y, '#38BDF8', 12, 185, true);
    triggerShake(engine, 3.0, 0.12);

    for (let i = engine.bossProjectiles.length - 1; i >= 0; i -= 1) {
      const bp = engine.bossProjectiles[i];
      if (Math.hypot(bp.x - p.x, bp.y - p.y) <= blastRadius) {
        spawnParticles(engine, bp.x, bp.y, '#38BDF8', 5, 90, false);
        engine.bossProjectiles.splice(i, 1);
      }
    }

    for (let cIdx = engine.chains.length - 1; cIdx >= 0; cIdx -= 1) {
      const chain = engine.chains[cIdx];
      for (let sIdx = chain.segments.length - 1; sIdx >= 0; sIdx -= 1) {
        const seg = chain.segments[sIdx];
        const pos = getSegmentWorldPos(seg, chain.progress);
        if (Math.hypot(pos.x - p.x, pos.y - p.y) <= blastRadius) {
          hitCentipedeSegment(engine, cIdx, sIdx, false);
          break;
        }
      }
    }

    for (let i = engine.spiders.length - 1; i >= 0; i -= 1) {
      const sp = engine.spiders[i];
      if (Math.hypot(sp.x - p.x, sp.y - p.y) <= blastRadius) {
        registerKillCombo(engine, 14);
        const awarded = addScore(engine, 600);
        engine.enemiesDestroyed += 1;
        spawnParticles(engine, sp.x, sp.y, '#38BDF8', 12, 150, true);
        spawnPopup(engine, sp.x, sp.y - 10, `+${awarded}`, '#38BDF8');
        engine.spiders.splice(i, 1);
      }
    }

    for (let i = engine.fleas.length - 1; i >= 0; i -= 1) {
      const fl = engine.fleas[i];
      if (Math.hypot(fl.x - p.x, fl.y - p.y) <= blastRadius) {
        registerKillCombo(engine, 10);
        const awarded = addScore(engine, 200);
        engine.enemiesDestroyed += 1;
        spawnParticles(engine, fl.x, fl.y, '#38BDF8', 10, 140, true);
        spawnPopup(engine, fl.x, fl.y - 10, `+${awarded}`, '#38BDF8');
        engine.fleas.splice(i, 1);
      }
    }
  }
}

function movePlayer(engine: GameEngine, input: InputState, dt: number) {
  const p = engine.player;
  const chassisDef = SHIP_CHASSIS[p.chassis];
  const speedMult =
    chassisDef.speedMult *
    (1 + p.statUpgrades.speed * 0.12) *
    (p.speedBoostTimer > 0 ? 1.55 : 1) *
    (p.overdriveTimer > 0 ? 1.18 : 1);
  const minX = p.radius + 3;
  const maxX = CANVAS_WIDTH - p.radius - 3;
  const minY = PLAYER_ZONE_TOP_Y + p.radius + 3;
  const maxY = CANVAS_HEIGHT - p.radius - 3;

  if (p.dashTimer > 0) {
    const dashSpeed = 295 * 4.2 * chassisDef.speedMult * (1 + p.statUpgrades.speed * 0.12);
    p.x = Math.max(minX, Math.min(maxX, p.x + p.dashDirX * dashSpeed * dt));
    p.y = Math.max(minY, Math.min(maxY, p.y + p.dashDirY * dashSpeed * dt));
    return;
  }

  let dx = 0;
  let dy = 0;
  const kbX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const kbY = (input.down ? 1 : 0) - (input.up ? 1 : 0);

  if (kbX !== 0 || kbY !== 0) {
    const len = Math.hypot(kbX, kbY) || 1;
    const speed = 295 * speedMult;
    dx = (kbX / len) * speed * dt;
    dy = (kbY / len) * speed * dt;
  } else if (input.pointerActive) {
    const targetX = Math.max(minX, Math.min(maxX, input.pointerX));
    const targetY = Math.max(minY, Math.min(maxY, input.pointerY));
    const diffX = targetX - p.x;
    const diffY = targetY - p.y;
    const dist = Math.hypot(diffX, diffY);
    const maxStep = 640 * speedMult * dt;
    if (dist > 0.5) {
      const scale = Math.min(1, maxStep / dist);
      dx = diffX * scale;
      dy = diffY * scale;
    }
  }

  // Allow exiting if dash ended overlapping a spore node, otherwise slide cleanly around edges
  const currentlyInside = collidesWithMushroom(engine, p.x, p.y, p.radius);
  if (dx !== 0) {
    const candX = Math.max(minX, Math.min(maxX, p.x + dx));
    if (currentlyInside || !collidesWithMushroom(engine, candX, p.y, p.radius)) {
      p.x = candX;
    }
  }
  if (dy !== 0) {
    const candY = Math.max(minY, Math.min(maxY, p.y + dy));
    if (currentlyInside || !collidesWithMushroom(engine, p.x, candY, p.radius)) {
      p.y = candY;
    }
  }
}

function fireWeapons(engine: GameEngine) {
  const p = engine.player;
  const chassisDef = SHIP_CHASSIS[p.chassis];
  const effectiveFireRate = chassisDef.fireRateMult * (1 + p.statUpgrades.fireRate * 0.12);
  const overdrive = p.overdriveTimer > 0;
  const rapidActive = p.rapidFireTimer > 0 || overdrive;
  const splitRank = p.mods.TWIN_SPLIT;
  const maxBullets = (rapidActive ? 18 : 9) + splitRank * 6;
  if (engine.bullets.length >= maxBullets) return;

  const basePierce =
    chassisDef.basePierce + p.mods.PIERCING_BOLTS + (overdrive ? 1 : 0);
  const splitSpeedFactor = splitRank >= 2 ? 0.9 : 1;
  const velScale = p.chassis === 'MANTIS' ? 1.15 : 1.0;

  if (rapidActive) {
    p.fireCooldown =
      ((overdrive ? 0.05 : 0.056) * splitSpeedFactor) /
      effectiveFireRate;
    p.rapidAlternator = !p.rapidAlternator;
    const offsetX = p.rapidAlternator ? -4.2 : 4.2;
    engine.bullets.push({
      id: nextUid(engine, 'b'),
      x: p.x + offsetX,
      y: p.y - 11,
      vx: overdrive ? (p.rapidAlternator ? -22 : 22) : 0,
      vy: (overdrive ? -940 : -900) * velScale,
      pierceLeft: basePierce,
      hitIds: [],
      kind: 'RAPID',
    });
    engine.shotsFired += 1;
    engine.waveShotsFired += 1;
    synthAudio.playShoot('RAPID', p.comboMultiplier);
  } else {
    p.fireCooldown =
      (0.115 * splitSpeedFactor) / effectiveFireRate;
    engine.bullets.push({
      id: nextUid(engine, 'b'),
      x: p.x,
      y: p.y - 11,
      vx: 0,
      vy: -760 * velScale,
      pierceLeft: basePierce,
      hitIds: [],
      kind: 'STANDARD',
    });
    engine.shotsFired += 1;
    engine.waveShotsFired += 1;
    synthAudio.playShoot('STANDARD', p.comboMultiplier);
  }

  // BASTION Chassis native triple-fan scatter bolts
  if (chassisDef.spreadMode === 'TRIPLE') {
    for (const sideVx of [-110, 110]) {
      engine.bullets.push({
        id: nextUid(engine, 'b'),
        x: p.x + (sideVx > 0 ? 5 : -5),
        y: p.y - 8,
        vx: sideVx,
        vy: (overdrive ? -840 : -720) * velScale,
        pierceLeft: basePierce,
        hitIds: [],
        kind: rapidActive ? 'RAPID' : 'STANDARD',
      });
    }
  }

  // TWIN_SPLIT tactical mod side plasma bolts
  if (splitRank >= 1) {
    const angles = splitRank >= 3 ? [125, -125, 240, -240] : [145, -145];
    for (const sideVx of angles) {
      engine.bullets.push({
        id: nextUid(engine, 'b'),
        x: p.x + (sideVx > 0 ? 5 : -5),
        y: p.y - 8,
        vx: sideVx,
        vy: (overdrive ? -840 : -740) * velScale,
        pierceLeft: basePierce,
        hitIds: [],
        kind: overdrive ? 'RAPID' : 'STANDARD',
      });
    }
  }

  p.recoil = 1;
}

function maybeDropPowerup(engine: GameEngine, x: number, y: number, chance: number) {
  if (engine.mode !== 'ACTIVE') return;
  if (engine.powerups.length >= 3) return;
  if (Math.random() > chance) return;

  const allTypes: PowerupType[] = ['RAPID_FIRE', 'SHIELD', 'SPEED_BOOST'];
  const fallingTypes = new Set(engine.powerups.map((pw) => pw.type));
  const pool = allTypes.filter((t) => !fallingTypes.has(t));
  const candidates = pool.length > 0 ? pool : allTypes;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];

  engine.powerups.push({
    id: nextUid(engine, 'pwr'),
    type: chosen,
    x: Math.max(20, Math.min(CANVAS_WIDTH - 20, x)),
    y,
    vy: 72,
    ttl: 11,
  });
}

function triggerChainArc(
  engine: GameEngine,
  originX: number,
  originY: number,
  maxTargets: number
) {
  if (maxTargets <= 0) return;

  const makeJagged = (
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): [number, number][] => {
    const mx = (x1 + x2) * 0.5 + (Math.random() - 0.5) * 18;
    const my = (y1 + y2) * 0.5 + (Math.random() - 0.5) * 18;
    return [
      [x1, y1],
      [mx, my],
      [x2, y2],
    ];
  };

  let remaining = maxTargets;
  const range = 140;

  // Prefer nearby centipede segments first
  for (let cIdx = engine.chains.length - 1; cIdx >= 0 && remaining > 0; cIdx -= 1) {
    const chain = engine.chains[cIdx];
    for (let sIdx = chain.segments.length - 1; sIdx >= 0 && remaining > 0; sIdx -= 1) {
      const seg = chain.segments[sIdx];
      const pos = getSegmentWorldPos(seg, chain.progress);
      const dist = Math.hypot(pos.x - originX, pos.y - originY);
      if (dist > 6 && dist <= range) {
        engine.lightningArcs.push({
          points: makeJagged(originX, originY, pos.x, pos.y),
          color: '#FDE047',
          life: 0.16,
          maxLife: 0.16,
        });
        synthAudio.playChainArc();
        hitCentipedeSegment(engine, cIdx, sIdx, false);
        remaining -= 1;
        break;
      }
    }
  }

  for (let i = engine.fleas.length - 1; i >= 0 && remaining > 0; i -= 1) {
    const fl = engine.fleas[i];
    if (Math.hypot(fl.x - originX, fl.y - originY) <= range) {
      engine.lightningArcs.push({
        points: makeJagged(originX, originY, fl.x, fl.y),
        color: '#FDE047',
        life: 0.16,
        maxLife: 0.16,
      });
      synthAudio.playChainArc();
      registerKillCombo(engine, 8);
      const awarded = addScore(engine, 200);
      engine.enemiesDestroyed += 1;
      spawnParticles(engine, fl.x, fl.y, '#FDE047', 10, 140, false);
      spawnPopup(engine, fl.x, fl.y - 10, `ARC +${awarded}`, '#FDE047');
      engine.fleas.splice(i, 1);
      remaining -= 1;
    }
  }

  for (let i = engine.spiders.length - 1; i >= 0 && remaining > 0; i -= 1) {
    const sp = engine.spiders[i];
    if (Math.hypot(sp.x - originX, sp.y - originY) <= range) {
      engine.lightningArcs.push({
        points: makeJagged(originX, originY, sp.x, sp.y),
        color: '#FDE047',
        life: 0.16,
        maxLife: 0.16,
      });
      synthAudio.playChainArc();
      registerKillCombo(engine, 12);
      const awarded = addScore(engine, 300);
      engine.enemiesDestroyed += 1;
      spawnParticles(engine, sp.x, sp.y, '#FDE047', 10, 150, false);
      spawnPopup(engine, sp.x, sp.y - 10, `ARC +${awarded}`, '#FDE047');
      engine.spiders.splice(i, 1);
      remaining -= 1;
    }
  }

  if (engine.boss && remaining > 0) {
    for (const seg of engine.boss.segments) {
      if (!seg.alive || remaining <= 0) continue;
      if (Math.hypot(seg.x - originX, seg.y - originY) <= range + 30) {
        engine.lightningArcs.push({
          points: makeJagged(originX, originY, seg.x, seg.y),
          color: '#FDE047',
          life: 0.16,
          maxLife: 0.16,
        });
        synthAudio.playChainArc();
        seg.hp = Math.max(0, seg.hp - 1);
        seg.hitFlash = 1;
        if (seg.hp === 0) {
          seg.alive = false;
          engine.enemiesDestroyed += 1;
          addScore(engine, 500);
          synthAudio.playBossSegmentBreak();
        }
        remaining -= 1;
      }
    }
  }
}

function detonateVolatilePod(
  engine: GameEngine,
  x: number,
  y: number,
  depth = 1
) {
  const blastRadius = 70;
  synthAudio.playVolatileChain(depth);
  triggerShake(engine, Math.min(6.5, 3.0 + depth * 0.7), 0.18);
  triggerHitStop(engine, 0.022);
  emitSonar(engine, x, y, 108, depth > 1 ? '#FB7185' : '#F59E0B', 0.56);
  emitFlash(engine, x, y, depth > 1 ? '#FB7185' : '#F59E0B', 3.8, 0.3);
  spawnParticles(engine, x, y, '#F59E0B', 18, 195, true);
  spawnParticles(engine, x, y, '#FB7185', 10, 150, false);

  if (depth > 1) {
    spawnPopup(engine, x, y - 14, `CHAIN x${depth}!`, '#FDE047');
  } else {
    spawnPopup(engine, x, y - 12, 'VOLATILE BLAST', '#F59E0B');
  }

  // Damage enemies caught inside blast radius
  for (let cIdx = engine.chains.length - 1; cIdx >= 0; cIdx -= 1) {
    const chain = engine.chains[cIdx];
    for (let sIdx = chain.segments.length - 1; sIdx >= 0; sIdx -= 1) {
      const seg = chain.segments[sIdx];
      const pos = getSegmentWorldPos(seg, chain.progress);
      if (Math.hypot(pos.x - x, pos.y - y) <= blastRadius) {
        hitCentipedeSegment(engine, cIdx, sIdx, false);
        break;
      }
    }
  }

  for (let i = engine.spiders.length - 1; i >= 0; i -= 1) {
    const sp = engine.spiders[i];
    if (Math.hypot(sp.x - x, sp.y - y) <= blastRadius) {
      registerKillCombo(engine, 14);
      const awarded = addScore(engine, 500);
      engine.enemiesDestroyed += 1;
      spawnPopup(engine, sp.x, sp.y - 10, `+${awarded}`, '#F59E0B');
      engine.spiders.splice(i, 1);
    }
  }

  for (let i = engine.fleas.length - 1; i >= 0; i -= 1) {
    const fl = engine.fleas[i];
    if (Math.hypot(fl.x - x, fl.y - y) <= blastRadius) {
      registerKillCombo(engine, 10);
      const awarded = addScore(engine, 250);
      engine.enemiesDestroyed += 1;
      spawnPopup(engine, fl.x, fl.y - 10, `+${awarded}`, '#F59E0B');
      engine.fleas.splice(i, 1);
    }
  }

  if (engine.boss) {
    for (const seg of engine.boss.segments) {
      if (!seg.alive) continue;
      if (Math.hypot(seg.x - x, seg.y - y) <= blastRadius + 16) {
        seg.hp = Math.max(0, seg.hp - 3);
        seg.hitFlash = 1;
        if (seg.hp === 0) {
          seg.alive = false;
          engine.enemiesDestroyed += 1;
          addScore(engine, 500);
          synthAudio.playBossSegmentBreak();
        }
      }
    }
  }

  // Clear nearby standard mushrooms and queue staggered chain blasts for nearby volatile pods
  const toDelete: string[] = [];
  engine.mushrooms.forEach((m, key) => {
    const mx = (m.col + 0.5) * CELL;
    const my = (m.row + 0.5) * CELL;
    const dist = Math.hypot(mx - x, my - y);
    if (m.volatile && dist > 6 && dist <= 84) {
      toDelete.push(key);
      engine.pendingBlasts.push({
        x: mx,
        y: my,
        delay: 0.095,
        depth: depth + 1,
      });
    } else if (!m.volatile && dist <= 42) {
      toDelete.push(key);
      addScore(engine, 2);
      spawnParticles(engine, mx, my, '#F59E0B', 4, 80, false);
    }
  });
  for (const key of toDelete) {
    engine.mushrooms.delete(key);
  }
}

function triggerSporeDetonation(engine: GameEngine, x: number, y: number, rank: number) {
  if (rank <= 0) return;
  const radius = 48 + rank * 14;
  synthAudio.playSporeBlast();
  emitSonar(engine, x, y, radius, '#34D399', 0.4);
  spawnParticles(engine, x, y, '#34D399', 10, 130, true);

  for (let cIdx = engine.chains.length - 1; cIdx >= 0; cIdx -= 1) {
    const chain = engine.chains[cIdx];
    for (let sIdx = chain.segments.length - 1; sIdx >= 0; sIdx -= 1) {
      const seg = chain.segments[sIdx];
      const pos = getSegmentWorldPos(seg, chain.progress);
      if (Math.hypot(pos.x - x, pos.y - y) <= radius) {
        hitCentipedeSegment(engine, cIdx, sIdx, false);
        break;
      }
    }
  }

  for (let i = engine.spiders.length - 1; i >= 0; i -= 1) {
    const sp = engine.spiders[i];
    if (Math.hypot(sp.x - x, sp.y - y) <= radius) {
      registerKillCombo(engine, 12);
      const awarded = addScore(engine, 400);
      engine.enemiesDestroyed += 1;
      spawnPopup(engine, sp.x, sp.y - 10, `SPORE +${awarded}`, '#34D399');
      engine.spiders.splice(i, 1);
    }
  }

  for (let i = engine.fleas.length - 1; i >= 0; i -= 1) {
    const fl = engine.fleas[i];
    if (Math.hypot(fl.x - x, fl.y - y) <= radius) {
      registerKillCombo(engine, 8);
      const awarded = addScore(engine, 200);
      engine.enemiesDestroyed += 1;
      spawnPopup(engine, fl.x, fl.y - 10, `SPORE +${awarded}`, '#34D399');
      engine.fleas.splice(i, 1);
    }
  }
}

function stepChain(engine: GameEngine, chain: CentipedeChain) {
  const segs = chain.segments;
  if (segs.length === 0) return;

  // Advance every segment's previous cell to its target cell
  for (let i = 0; i < segs.length; i += 1) {
    segs[i].prevCol = segs[i].targetCol;
    segs[i].prevRow = segs[i].targetRow;
  }

  const head = segs[0];
  head.isHead = true;
  const col = head.prevCol;
  const row = head.prevRow;

  if (head.poisonedDive) {
    if (row < ROWS - 1) {
      head.targetCol = col;
      head.targetRow = row + 1;
    } else {
      head.poisonedDive = false;
      head.vDir = -1;
      head.dir = (head.dir * -1) as 1 | -1;
      const nextCol = col + head.dir;
      if (nextCol >= 0 && nextCol < COLS) {
        head.targetCol = nextCol;
        head.targetRow = row;
      } else {
        head.dir = (head.dir * -1) as 1 | -1;
        head.targetCol = col;
        head.targetRow = row - 1;
      }
    }
  } else {
    const aheadCol = col + head.dir;
    const outOfBounds = aheadCol < 0 || aheadCol >= COLS;
    const aheadMushroom = !outOfBounds ? getMushroomAt(engine, aheadCol, row) : undefined;

    if (!outOfBounds && !aheadMushroom) {
      head.targetCol = aheadCol;
      head.targetRow = row;
    } else if (aheadMushroom && aheadMushroom.poisoned) {
      head.poisonedDive = true;
      head.targetCol = col;
      head.targetRow = Math.min(ROWS - 1, row + 1);
    } else {
      head.dir = (head.dir * -1) as 1 | -1;
      let nextRow = row + head.vDir;
      if (nextRow >= ROWS) {
        head.vDir = -1;
        nextRow = ROWS - 2;
      } else if (head.vDir === -1 && nextRow < PLAYER_ZONE_TOP_ROW) {
        head.vDir = 1;
        nextRow = PLAYER_ZONE_TOP_ROW + 1;
      }
      head.targetCol = col;
      head.targetRow = nextRow;
    }
  }

  // Trailing body segments follow the vacated cell of the segment in front
  for (let i = 1; i < segs.length; i += 1) {
    segs[i].isHead = false;
    segs[i].targetCol = segs[i - 1].prevCol;
    segs[i].targetRow = segs[i - 1].prevRow;
    segs[i].dir = segs[i - 1].dir;
    segs[i].vDir = segs[i - 1].vDir;
  }
}

export function getSegmentWorldPos(seg: CentipedeSegment, progress: number) {
  const x = (seg.prevCol + (seg.targetCol - seg.prevCol) * progress + 0.5) * CELL;
  const y = (seg.prevRow + (seg.targetRow - seg.prevRow) * progress + 0.5) * CELL;
  return { x, y };
}

function hitCentipedeSegment(
  engine: GameEngine,
  chainIndex: number,
  segIndex: number,
  allowChain = true
) {
  const chain = engine.chains[chainIndex];
  if (!chain) return;
  const seg = chain.segments[segIndex];
  if (!seg) return;
  const pos = getSegmentWorldPos(seg, chain.progress);

  registerKillCombo(engine, seg.isHead ? 10 : 5);
  const basePts = seg.isHead ? 100 : 10;
  const awarded = addScore(engine, basePts);
  engine.enemiesDestroyed += 1;

  synthAudio.playSegmentPop(seg.isHead, engine.player.comboMultiplier);
  spawnParticles(
    engine,
    pos.x,
    pos.y,
    seg.isHead ? '#FF4D6D' : '#F4F6FB',
    seg.isHead ? 12 : 8,
    140,
    seg.isHead
  );
  if (seg.isHead) {
    spawnPopup(engine, pos.x, pos.y - 10, `+${awarded}`, '#FF4D6D');
    triggerShake(engine, 2.2, 0.09);
    if (engine.player.comboMultiplier >= 3) {
      triggerHitStop(engine, 0.022);
    }
  }
  maybeDropPowerup(engine, pos.x, pos.y, seg.isHead ? 0.14 : 0.045);

  // Spawn mushroom at hit cell
  const mCol = Math.max(0, Math.min(COLS - 1, Math.round(pos.x / CELL - 0.5)));
  const mRow = Math.max(1, Math.min(ROWS - 2, Math.round(pos.y / CELL - 0.5)));
  placeMushroom(engine, mCol, mRow);

  // Split chain cleanly
  const before = chain.segments.slice(0, segIndex);
  const after = chain.segments.slice(segIndex + 1);

  if (before.length === 0 && after.length === 0) {
    engine.chains.splice(chainIndex, 1);
  } else if (before.length === 0) {
    after[0].isHead = true;
    chain.segments = after;
  } else if (after.length === 0) {
    chain.segments = before;
  } else {
    chain.segments = before;
    const newHead = after[0];
    newHead.isHead = true;
    newHead.dir = (newHead.dir * -1) as 1 | -1;
    engine.chains.push({
      id: nextUid(engine, 'chain'),
      progress: chain.progress,
      speedCellsPerSec: chain.speedCellsPerSec * 1.03,
      segments: after,
    });
  }

  if (allowChain && engine.player.mods.CHAIN_ARC > 0) {
    triggerChainArc(engine, pos.x, pos.y, engine.player.mods.CHAIN_ARC);
  }
}

function handlePlayerDeath(
  engine: GameEngine,
  callbacks: EngineCallbacks
): boolean {
  const p = engine.player;
  synthAudio.playPlayerHit();
  triggerShake(engine, 7, 0.35);
  spawnParticles(engine, p.x, p.y, '#22E58A', 22, 220, true);
  spawnParticles(engine, p.x, p.y, '#FF4D5E', 14, 170, false);

  engine.lives -= 1;
  p.rapidFireTimer = 0;
  p.shieldTimer = 0;
  p.speedBoostTimer = 0;
  p.dashTimer = 0;
  p.comboMultiplier = 1.0;
  p.comboTimer = 0;
  p.overdriveTimer = 0;
  p.overdriveCharge = 0;

  if (engine.lives <= 0) {
    callbacks.onHudUpdate(getHudSnapshot(engine));
    callbacks.onGameOver(getHudSnapshot(engine));
    return true;
  }

  // Respawn wave entities cleanly
  healAllMushrooms(engine);
  engine.bullets = [];
  engine.spiders = [];
  engine.fleas = [];
  engine.scorpions = [];
  engine.powerups = [];
  engine.bossProjectiles = [];
  engine.dashGhosts = [];
  engine.cryoNodes = [];
  engine.lightningArcs = [];
  p.x = CANVAS_WIDTH / 2;
  p.y = CANVAS_HEIGHT - CELL * 2.2;
  p.invulnerableTimer = 2.4;

  if (engine.boss) {
    // Preserve Boss HP/segments and reset Boss cleanly to upper patrol
    engine.boss.x = CANVAS_WIDTH / 2;
    engine.boss.y = 108;
    engine.boss.phase = 'SWEEP';
    engine.boss.phaseTimer = 3.2;
    engine.boss.fireTimer = 1.3;
  } else {
    // Count remaining segments and respawn them at top
    const totalSegs = Math.max(
      1,
      engine.chains.reduce((sum, c) => sum + c.segments.length, 0)
    );
    const baseSpeed =
      (engine.difficulty === 'OVERCLOCK' ? 9.6 : 7.5) +
      Math.min(8.5, (engine.wave - 1) * 0.72);
    engine.chains = [
      createCentipedeChain(
        engine,
        totalSegs,
        engine.wave % 2 === 1 ? 0 : COLS - 1,
        0,
        engine.wave % 2 === 1 ? 1 : -1,
        baseSpeed
      ),
    ];
  }

  callbacks.onHudUpdate(getHudSnapshot(engine));
  return false;
}

function updateBossSegmentPositions(engine: GameEngine, boss: BossEntity) {
  if (boss.archetype === 'PRISM_LEVIATHAN') {
    const orbitAngle = engine.time * 0.95;
    for (let i = 0; i < boss.segments.length; i += 1) {
      const seg = boss.segments[i];
      const angle = orbitAngle + (Math.PI * 2 * i) / boss.segments.length;
      const dist = 48 + Math.sin(engine.time * 2.2 + i) * 5;
      seg.x = boss.x + Math.cos(angle) * dist;
      seg.y = boss.y + Math.sin(angle) * (dist * 0.72);
    }
    return;
  }

  for (let i = 0; i < boss.segments.length; i += 1) {
    const seg = boss.segments[i];
    const swayX = Math.sin(engine.time * 3.4 + i * 1.1) * 2.4;
    const swayY = Math.cos(engine.time * 4.1 + i * 0.8) * 2.1;
    seg.x = boss.x + seg.offsetX + swayX;
    seg.y = boss.y + seg.offsetY + swayY;
  }
}

function fireBossAimedVolley(engine: GameEngine, boss: BossEntity) {
  const p = engine.player;
  const speedScale = engine.difficulty === 'OVERCLOCK' ? 1.18 : 1;
  const projSpeed = (225 + boss.tier * 22) * speedScale;
  const aliveTurrets = boss.segments.filter(
    (s) => s.alive && s.role === 'WING_TURRET'
  );
  const sources =
    aliveTurrets.length > 0
      ? aliveTurrets.map((t) => ({ x: t.x, y: t.y + 8 }))
      : [{ x: boss.x, y: boss.y + 18 }];

  if (boss.archetype === 'PRISM_LEVIATHAN') {
    const baseSpiral = (boss.spiralAngle ?? 0) + 0.35;
    boss.spiralAngle = baseSpiral;
    for (let k = 0; k < 4; k += 1) {
      const ang = baseSpiral + (Math.PI * 2 * k) / 4;
      engine.bossProjectiles.push({
        id: nextUid(engine, 'bproj'),
        x: boss.x,
        y: boss.y + 10,
        vx: Math.cos(ang) * (projSpeed * 0.9),
        vy: Math.sin(ang) * (projSpeed * 0.9),
        radius: 4.5,
        color: '#38BDF8',
      });
    }
    return;
  }

  for (const src of sources) {
    const angle = Math.atan2(p.y - src.y, p.x - src.x);
    const spread = boss.archetype === 'ABYSSAL_HYDRA' ? [-0.14, 0.14] : [0];
    for (const offset of spread) {
      engine.bossProjectiles.push({
        id: nextUid(engine, 'bproj'),
        x: src.x,
        y: src.y,
        vx: Math.cos(angle + offset) * projSpeed,
        vy: Math.sin(angle + offset) * projSpeed,
        radius: 4.5,
        color: boss.archetype === 'ABYSSAL_HYDRA' ? '#A78BFA' : '#F5A623',
      });
    }
  }
}

function fireBossFanBarrage(engine: GameEngine, boss: BossEntity) {
  const speedScale = engine.difficulty === 'OVERCLOCK' ? 1.15 : 1;
  const projSpeed = (205 + boss.tier * 18) * speedScale;
  const spreadCount =
    boss.archetype === 'PRISM_LEVIATHAN' ? 8 : boss.tier >= 2 ? 7 : 5;
  const maxAngle = boss.archetype === 'PRISM_LEVIATHAN' ? 0.72 : 0.56;
  const phaseShift = Math.sin(engine.time * 3) * 0.1;

  for (let i = 0; i < spreadCount; i += 1) {
    const frac = (i / (spreadCount - 1)) * 2 - 1;
    const angle = Math.PI / 2 + frac * maxAngle + phaseShift;
    engine.bossProjectiles.push({
      id: nextUid(engine, 'bproj'),
      x: boss.x,
      y: boss.y + 20,
      vx: Math.cos(angle) * projSpeed,
      vy: Math.sin(angle) * projSpeed,
      radius: 4.8,
      color:
        boss.archetype === 'ABYSSAL_HYDRA'
          ? '#A78BFA'
          : boss.archetype === 'PRISM_LEVIATHAN'
          ? '#38BDF8'
          : '#FF4D6D',
    });
  }
}

function stepBoss(engine: GameEngine, dt: number) {
  const boss = engine.boss;
  if (!boss) return;

  if (boss.coreHitFlash > 0) {
    boss.coreHitFlash = Math.max(0, boss.coreHitFlash - dt * 6);
  }
  for (const seg of boss.segments) {
    if (seg.hitFlash > 0) {
      seg.hitFlash = Math.max(0, seg.hitFlash - dt * 6);
    }
  }

  const speedScale = engine.difficulty === 'OVERCLOCK' ? 1.18 : 1;

  if (boss.phase === 'ENTERING') {
    boss.y += 120 * dt;
    if (boss.y >= 108) {
      boss.y = 108;
      boss.phase = 'SWEEP';
      boss.phaseTimer = 4.6;
      boss.fireTimer = 0.9;
    }
  } else if (boss.phase === 'SWEEP') {
    boss.x += boss.vx * speedScale * dt;
    if (boss.x < 78) {
      boss.x = 78;
      boss.vx = Math.abs(boss.vx);
    } else if (boss.x > CANVAS_WIDTH - 78) {
      boss.x = CANVAS_WIDTH - 78;
      boss.vx = -Math.abs(boss.vx);
    }
    const waveAmp = boss.archetype === 'ABYSSAL_HYDRA' ? 28 : 18;
    boss.y = 108 + Math.sin(engine.time * 2.1) * waveAmp;

    boss.fireTimer -= dt;
    if (boss.fireTimer <= 0) {
      fireBossAimedVolley(engine, boss);
      boss.fireTimer =
        boss.archetype === 'PRISM_LEVIATHAN'
          ? 0.68
          : Math.max(0.75, 1.28 - boss.tier * 0.12);
    }

    boss.phaseTimer -= dt;
    if (boss.phaseTimer <= 0) {
      boss.phase = 'TELEGRAPH_SLAM';
      boss.phaseTimer = 0.98;
      boss.diveTargetX = Math.max(76, Math.min(CANVAS_WIDTH - 76, engine.player.x));
      synthAudio.playBossTelegraph();
    }
  } else if (boss.phase === 'TELEGRAPH_SLAM') {
    boss.x += (boss.diveTargetX - boss.x) * Math.min(1, dt * 8);
    boss.y += (118 - boss.y) * Math.min(1, dt * 6);
    boss.phaseTimer -= dt;
    if (boss.phaseTimer <= 0) {
      boss.phase = 'DIVE_SWOOP';
      boss.vy = (420 + boss.tier * 35) * speedScale;
    }
  } else if (boss.phase === 'DIVE_SWOOP') {
    boss.y += boss.vy * dt;
    // Crush mushrooms directly in the core's dive path
    const bCol = Math.floor(boss.x / CELL);
    const bRow = Math.floor((boss.y + 14) / CELL);
    for (let dc = -1; dc <= 1; dc += 1) {
      const mKey = cellKey(bCol + dc, bRow);
      if (engine.mushrooms.has(mKey)) {
        engine.mushrooms.delete(mKey);
      }
    }

    if (boss.y >= PLAYER_ZONE_TOP_Y + 34) {
      boss.y = PLAYER_ZONE_TOP_Y + 34;
      triggerShake(engine, 4.5, 0.22);
      emitSonar(engine, boss.x, boss.y + 14, 120, '#FF4D6D', 0.55);
      emitFlash(engine, boss.x, boss.y + 14, '#FF4D6D', 3.5, 0.3);
      spawnParticles(engine, boss.x, boss.y + 14, '#FF4D6D', 14, 175, true);
      boss.phase = 'RECOVER';
    }
  } else if (boss.phase === 'RECOVER') {
    boss.y -= 260 * speedScale * dt;
    boss.x += (CANVAS_WIDTH / 2 - boss.x) * Math.min(1, dt * 3.5);
    if (boss.y <= 146) {
      boss.y = 146;
      boss.phase = 'VENT_BARRAGE';
      boss.phaseTimer = 3.3;
      boss.fireTimer = 0.45;
    }
  } else if (boss.phase === 'VENT_BARRAGE') {
    boss.x += (CANVAS_WIDTH / 2 - boss.x) * Math.min(1, dt * 4);
    boss.y = 146 + Math.sin(engine.time * 4.5) * 6;
    boss.fireTimer -= dt;
    if (boss.fireTimer <= 0) {
      fireBossFanBarrage(engine, boss);
      boss.fireTimer = Math.max(0.58, 0.85 - boss.tier * 0.08);
    }
    boss.phaseTimer -= dt;
    if (boss.phaseTimer <= 0) {
      // ABYSSAL_HYDRA regenerates 1 fallen node once per encounter on vent close
      if (boss.archetype === 'ABYSSAL_HYDRA' && !boss.regenUsed) {
        const dead = boss.segments.find((s) => !s.alive);
        if (dead) {
          dead.alive = true;
          dead.hp = Math.ceil(dead.maxHp * 0.65);
          dead.hitFlash = 1;
          boss.regenUsed = true;
          spawnPopup(engine, boss.x, boss.y - 24, 'NODE REGENERATED', '#A78BFA');
        }
      }
      boss.phase = 'SWEEP';
      boss.phaseTimer = 4.6;
      boss.fireTimer = 0.85;
    }
  }

  updateBossSegmentPositions(engine, boss);
}

function defeatBoss(engine: GameEngine, callbacks: EngineCallbacks) {
  const boss = engine.boss;
  if (!boss) return;

  registerKillCombo(engine, 45);
  const basePts = 5000 * boss.tier;
  const awarded = addScore(engine, basePts);
  engine.enemiesDestroyed += 1;

  synthAudio.playBossDefeat();
  triggerHitStop(engine, 0.035);
  triggerShake(engine, 9, 0.45);
  spawnParticles(engine, boss.x, boss.y, '#FF4D6D', 28, 240, true);
  spawnParticles(engine, boss.x, boss.y, '#FDE047', 18, 190, true);
  for (const seg of boss.segments) {
    if (seg.alive) {
      spawnParticles(engine, seg.x, seg.y, '#38BDF8', 10, 150, false);
    }
  }
  spawnPopup(engine, boss.x, boss.y - 18, `BOSS DEFEATED +${awarded}`, '#22E58A');

  engine.boss = null;
  engine.bossProjectiles = [];

  const healed = healAllMushrooms(engine);
  const accuracyPct =
    engine.waveShotsFired > 0
      ? Math.min(100, Math.round((engine.waveShotsHit / engine.waveShotsFired) * 100))
      : 100;

  engine.player.statPointsAvailable += 5;
  callbacks.onHudUpdate(getHudSnapshot(engine));
  callbacks.onWaveClear({
    waveCleared: engine.wave,
    healedMushrooms: healed.count,
    healBonus: healed.bonus,
    accuracyPct,
    wasBossWave: true,
    maxComboReached: engine.player.maxComboReached,
    draftChoices: generateDraftChoices(engine),
    statPointsEarned: 5,
  });
}

function findNearestThreat(
  engine: GameEngine,
  x: number,
  y: number
): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestDist = Infinity;

  for (const chain of engine.chains) {
    for (const seg of chain.segments) {
      const pos = getSegmentWorldPos(seg, chain.progress);
      const d = Math.hypot(pos.x - x, pos.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = pos;
      }
    }
  }
  for (const sp of engine.spiders) {
    const d = Math.hypot(sp.x - x, sp.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = { x: sp.x, y: sp.y };
    }
  }
  for (const fl of engine.fleas) {
    const d = Math.hypot(fl.x - x, fl.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = { x: fl.x, y: fl.y };
    }
  }
  for (const sc of engine.scorpions) {
    const d = Math.hypot(sc.x - x, sc.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = { x: sc.x, y: sc.y };
    }
  }
  if (engine.boss) {
    for (const seg of engine.boss.segments) {
      if (!seg.alive) continue;
      const d = Math.hypot(seg.x - x, seg.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = { x: seg.x, y: seg.y };
      }
    }
    if (!best) {
      best = { x: engine.boss.x, y: engine.boss.y };
    }
  }
  return best;
}

export function stepGame(
  engine: GameEngine,
  input: InputState,
  rawDt: number,
  callbacks: EngineCallbacks
) {
  const dt = Math.min(0.04, Math.max(0.001, rawDt));
  engine.time += dt;

  if (engine.shakeTimer > 0) {
    engine.shakeTimer = Math.max(0, engine.shakeTimer - dt);
    if (engine.shakeTimer === 0) engine.shakeIntensity = 0;
  }

  // Micro hit-stop freeze frame for high-impact breaks/surges
  if (engine.hitStopTimer > 0) {
    engine.hitStopTimer = Math.max(0, engine.hitStopTimer - dt);
    return;
  }

  // Decay flashes, ghosts, cryo nodes & lightning arcs
  engine.mushrooms.forEach((m) => {
    if (m.hitFlash > 0) m.hitFlash = Math.max(0, m.hitFlash - dt * 6);
    if (m.healFlash > 0) m.healFlash = Math.max(0, m.healFlash - dt * 2.2);
  });
  for (let i = engine.dashGhosts.length - 1; i >= 0; i -= 1) {
    engine.dashGhosts[i].life -= dt;
    if (engine.dashGhosts[i].life <= 0) engine.dashGhosts.splice(i, 1);
  }
  for (let i = engine.cryoNodes.length - 1; i >= 0; i -= 1) {
    engine.cryoNodes[i].life -= dt;
    if (engine.cryoNodes[i].life <= 0) engine.cryoNodes.splice(i, 1);
  }
  for (let i = engine.lightningArcs.length - 1; i >= 0; i -= 1) {
    engine.lightningArcs[i].life -= dt;
    if (engine.lightningArcs[i].life <= 0) engine.lightningArcs.splice(i, 1);
  }
  for (let i = engine.sonarRipples.length - 1; i >= 0; i -= 1) {
    engine.sonarRipples[i].life -= dt;
    if (engine.sonarRipples[i].life <= 0) engine.sonarRipples.splice(i, 1);
  }
  for (let i = engine.flashLights.length - 1; i >= 0; i -= 1) {
    engine.flashLights[i].life -= dt;
    if (engine.flashLights[i].life <= 0) engine.flashLights.splice(i, 1);
  }
  for (let i = engine.pendingBlasts.length - 1; i >= 0; i -= 1) {
    engine.pendingBlasts[i].delay -= dt;
    if (engine.pendingBlasts[i].delay <= 0) {
      const blast = engine.pendingBlasts[i];
      engine.pendingBlasts.splice(i, 1);
      detonateVolatilePod(engine, blast.x, blast.y, blast.depth);
    }
  }

  // Update ambient drifting micro-spores
  if (!engine.reducedMotion) {
    for (const mote of engine.ambientMotes) {
      mote.x += mote.vx * dt;
      mote.y += mote.vy * dt;
      if (mote.y < -4) {
        mote.y = CANVAS_HEIGHT + 4;
        mote.x = Math.random() * CANVAS_WIDTH;
      }
      if (mote.x < -4) mote.x = CANVAS_WIDTH + 4;
      if (mote.x > CANVAS_WIDTH + 4) mote.x = -4;
    }
  }

  // Update particles & popups even in demo
  for (let i = engine.particles.length - 1; i >= 0; i -= 1) {
    const pt = engine.particles[i];
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= 0.94;
    pt.vy *= 0.94;
    pt.life -= dt;
    if (pt.life <= 0) engine.particles.splice(i, 1);
  }
  for (let i = engine.popups.length - 1; i >= 0; i -= 1) {
    const pop = engine.popups[i];
    pop.y -= 26 * dt;
    pop.life -= dt;
    if (pop.life <= 0) engine.popups.splice(i, 1);
  }

  const p = engine.player;
  const totalSpentStats = p.statUpgrades.speed + p.statUpgrades.fireRate + p.statUpgrades.agility;
  const enemyScale = 1.0 + (engine.wave - 1) * 0.08 + (totalSpentStats * 0.045);

  // Demo mode: gentle background centipede patrol only
  if (engine.mode === 'DEMO') {
    for (let cIdx = 0; cIdx < engine.chains.length; cIdx += 1) {
      const chain = engine.chains[cIdx];
      chain.progress += chain.speedCellsPerSec * 0.75 * dt;
      while (chain.progress >= 1) {
        chain.progress -= 1;
        stepChain(engine, chain);
      }
    }
    return;
  }

  // Player timers & controls
  if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
  if (p.invulnerableTimer > 0) {
    p.invulnerableTimer = Math.max(0, p.invulnerableTimer - dt);
  }
  if (p.recoil > 0) p.recoil = Math.max(0, p.recoil - dt * 8);
  if (p.rapidFireTimer > 0) {
    p.rapidFireTimer = Math.max(0, p.rapidFireTimer - dt);
  }
  if (p.shieldTimer > 0) {
    p.shieldTimer = Math.max(0, p.shieldTimer - dt);
  }
  if (p.speedBoostTimer > 0) {
    p.speedBoostTimer = Math.max(0, p.speedBoostTimer - dt);
  }
  if (p.dashCooldown > 0) {
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
  }
  if (p.dashTimer > 0) {
    const prevTimer = p.dashTimer;
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    if (Math.floor(prevTimer * 35) !== Math.floor(p.dashTimer * 35)) {
      engine.dashGhosts.push({
        x: p.x,
        y: p.y,
        life: 0.22,
        maxLife: 0.22,
        overdrive: p.overdriveTimer > 0,
      });
      if (p.mods.CRYO_TRAIL > 0 && p.dashTimer === 0) {
        const duration = 3.5 + p.mods.CRYO_TRAIL * 0.8;
        engine.cryoNodes.push({
          x: p.x,
          y: p.y,
          radius: 36 + p.mods.CRYO_TRAIL * 6,
          life: duration,
          maxLife: duration,
        });
      }
    }
  }

  // Overdrive Surge & Combo decay
  if (p.overdriveTimer > 0) {
    p.overdriveTimer = Math.max(0, p.overdriveTimer - dt);
    p.overdriveCharge = (p.overdriveTimer / p.overdriveDuration) * 100;
    p.comboTimer = p.comboMaxTimer;
    if (p.overdriveTimer === 0) {
      p.overdriveCharge = 0;
    }
  } else if (p.comboMultiplier > 1) {
    p.comboTimer -= dt;
    if (p.comboTimer <= 0) {
      p.comboMultiplier = 1.0;
      p.comboTimer = 0;
    }
  }

  // AEGIS_CAPACITOR mod or BASTION native emergency shield recharge
  if ((p.mods.AEGIS_CAPACITOR > 0 || p.chassis === 'BASTION') && p.shieldTimer <= 0) {
    p.aegisRechargeTimer -= dt;
    if (p.aegisRechargeTimer <= 0) {
      p.shieldTimer = p.mods.AEGIS_CAPACITOR > 0 ? 4.0 : 3.0;
      p.aegisRechargeTimer =
        p.mods.AEGIS_CAPACITOR > 0
          ? Math.max(10, 24 - p.mods.AEGIS_CAPACITOR * 4)
          : 22;
      synthAudio.playPowerup();
      emitSonar(engine, p.x, p.y, 76, '#A78BFA', 0.45);
      spawnParticles(engine, p.x, p.y, '#A78BFA', 12, 130, true);
      spawnPopup(engine, p.x, p.y - 16, 'AEGIS CAPACITOR', '#A78BFA');
    }
  }

  // AUTO_DRONE orbiting sentinel fire
  if (p.mods.AUTO_DRONE > 0) {
    p.droneAngle += dt * 2.4;
    p.droneFireTimer -= dt;
    if (p.droneFireTimer <= 0) {
      const droneX = p.x + Math.cos(p.droneAngle) * 24;
      const droneY = p.y + Math.sin(p.droneAngle) * 18;
      const target = findNearestThreat(engine, droneX, droneY);
      if (target) {
        const ang = Math.atan2(target.y - droneY, target.x - droneX);
        engine.bullets.push({
          id: nextUid(engine, 'db'),
          x: droneX,
          y: droneY,
          vx: Math.cos(ang) * 760,
          vy: Math.sin(ang) * 760,
          pierceLeft: 1,
          hitIds: [],
          kind: 'RAPID',
        });
        synthAudio.playShoot('RAPID', p.comboMultiplier);
      }
      p.droneFireTimer = Math.max(0.28, 0.72 - p.mods.AUTO_DRONE * 0.16);
    }
  }

  if (input.dash) {
    input.dash = false;
    triggerDash(engine, input);
  }

  movePlayer(engine, input, dt);
  if (input.fire && p.fireCooldown <= 0) {
    fireWeapons(engine);
  }

  const isBossActive = engine.boss !== null;

  // Spawners (standard waves only so Boss stages stay tactically focused)
  if (!isBossActive) {
    // Spawners: Spider
    engine.spiderTimer -= dt;
    if (engine.spiderTimer <= 0 && engine.spiders.length === 0) {
      const fromLeft = Math.random() < 0.5;
      const spdX =
        (engine.difficulty === 'OVERCLOCK' ? 145 : 115) +
        Math.min(70, engine.wave * 6);
      engine.spiders.push({
        id: nextUid(engine, 'spd'),
        x: fromLeft ? -14 : CANVAS_WIDTH + 14,
        y: PLAYER_ZONE_TOP_Y + 30 + Math.random() * 80,
        vx: fromLeft ? spdX : -spdX,
        vy: (Math.random() < 0.5 ? 1 : -1) * 125,
        dirSwitchTimer: 0.45 + Math.random() * 0.5,
        radius: 11,
        phase: Math.random() * Math.PI * 2,
      });
      engine.spiderTimer = Math.max(4.5, 10 - engine.wave * 0.4);
    }

    // Spawners: Flea (triggers when player zone mushroom density is low)
    engine.fleaTimer -= dt;
    if (engine.fleaTimer <= 0 && engine.fleas.length === 0) {
      let zoneMushrooms = 0;
      engine.mushrooms.forEach((m) => {
        if (m.row >= PLAYER_ZONE_TOP_ROW) zoneMushrooms += 1;
      });
      const threshold = engine.wave >= 2 ? 5 : 3;
      if (zoneMushrooms < threshold) {
        const col = 1 + Math.floor(Math.random() * (COLS - 2));
        engine.fleas.push({
          id: nextUid(engine, 'flea'),
          x: (col + 0.5) * CELL,
          y: -12,
          vy: engine.difficulty === 'OVERCLOCK' ? 205 : 175,
          hp: 2,
          lastDropRow: 0,
        });
      }
      engine.fleaTimer = 3.2;
    }

    // Spawners: Scorpion
    engine.scorpionTimer -= dt;
    if (engine.scorpionTimer <= 0 && engine.scorpions.length === 0) {
      const fromLeft = Math.random() < 0.5;
      const row = 4 + Math.floor(Math.random() * 16);
      const spd =
        (engine.difficulty === 'OVERCLOCK' ? 195 : 155) +
        Math.min(60, engine.wave * 5);
      engine.scorpions.push({
        id: nextUid(engine, 'scrp'),
        x: fromLeft ? -18 : CANVAS_WIDTH + 18,
        y: (row + 0.5) * CELL,
        vx: fromLeft ? spd : -spd,
        lastPoisonCol: -1,
        phase: 0,
      });
      synthAudio.playScorpionSpawn();
      engine.scorpionTimer = Math.max(8.5, 17 - engine.wave * 0.7);
    }

    // Lone head spawner when centipede stays inside player zone too long
    const anyInPlayerZone = engine.chains.some((c) =>
      c.segments.some((s) => s.targetRow >= PLAYER_ZONE_TOP_ROW)
    );
    if (anyInPlayerZone) {
      engine.loneHeadTimer -= dt;
      if (engine.loneHeadTimer <= 0 && engine.chains.length < 6) {
        const fromLeft = Math.random() < 0.5;
        const row = PLAYER_ZONE_TOP_ROW + 1;
        engine.chains.push(
          createCentipedeChain(
            engine,
            1,
            fromLeft ? 0 : COLS - 1,
            row,
            fromLeft ? 1 : -1,
            10.5
          )
        );
        engine.loneHeadTimer = 11;
      }
    }
  } else {
    stepBoss(engine, dt);
  }

  // Update Spiders (slowed inside CRYO_TRAIL fields)
  for (let i = engine.spiders.length - 1; i >= 0; i -= 1) {
    const sp = engine.spiders[i];
    const slowed = engine.cryoNodes.some(
      (n) => Math.hypot(n.x - sp.x, n.y - sp.y) <= n.radius
    );
    const cryoScale = slowed ? 0.52 : 1;
    sp.phase += dt * 14 * cryoScale;
    sp.dirSwitchTimer -= dt;
    if (sp.dirSwitchTimer <= 0) {
      sp.dirSwitchTimer = 0.35 + Math.random() * 0.55;
      sp.vy = (Math.random() < 0.5 ? 1 : -1) * (105 + Math.random() * 75);
    }
    sp.x += sp.vx * enemyScale * cryoScale * dt;
    sp.y += sp.vy * enemyScale * cryoScale * dt;
    if (sp.y < PLAYER_ZONE_TOP_Y - 12) {
      sp.y = PLAYER_ZONE_TOP_Y - 12;
      sp.vy = Math.abs(sp.vy);
    } else if (sp.y > CANVAS_HEIGHT - 12) {
      sp.y = CANVAS_HEIGHT - 12;
      sp.vy = -Math.abs(sp.vy);
    }

    // Spider eats mushrooms it crosses
    const c = Math.floor(sp.x / CELL);
    const r = Math.floor(sp.y / CELL);
    const key = cellKey(c, r);
    if (engine.mushrooms.has(key)) {
      engine.mushrooms.delete(key);
    }

    if (sp.x < -28 || sp.x > CANVAS_WIDTH + 28) {
      engine.spiders.splice(i, 1);
    }
  }

  // Update Fleas (slowed inside CRYO_TRAIL fields)
  for (let i = engine.fleas.length - 1; i >= 0; i -= 1) {
    const fl = engine.fleas[i];
    const slowed = engine.cryoNodes.some(
      (n) => Math.hypot(n.x - fl.x, n.y - fl.y) <= n.radius
    );
    fl.y += fl.vy * enemyScale * (slowed ? 0.55 : 1) * dt;
    const row = Math.floor(fl.y / CELL);
    if (row > fl.lastDropRow && row >= 2 && row < ROWS - 2) {
      fl.lastDropRow = row;
      if (Math.random() < 0.36) {
        const col = Math.floor(fl.x / CELL);
        placeMushroom(engine, col, row);
      }
    }
    if (fl.y > CANVAS_HEIGHT + 20) {
      engine.fleas.splice(i, 1);
    }
  }

  // Update Scorpions
  for (let i = engine.scorpions.length - 1; i >= 0; i -= 1) {
    const sc = engine.scorpions[i];
    sc.phase += dt * 16;
    sc.x += sc.vx * enemyScale * dt;
    const col = Math.floor(sc.x / CELL);
    const row = Math.floor(sc.y / CELL);
    if (col !== sc.lastPoisonCol && col >= 0 && col < COLS) {
      sc.lastPoisonCol = col;
      const m = getMushroomAt(engine, col, row);
      if (m && !m.poisoned) {
        m.poisoned = true;
        m.hitFlash = 0.8;
      }
    }
    if (sc.x < -30 || sc.x > CANVAS_WIDTH + 30) {
      engine.scorpions.splice(i, 1);
    }
  }

  // Update Powerups (with MAGNET_CORE & BASTION chassis attraction + duration bonus)
  const magnetRank = p.mods.MAGNET_CORE;
  const chassisMagnet = SHIP_CHASSIS[p.chassis].magnetBonusRange;
  const magnetRange =
    magnetRank > 0 || chassisMagnet > 0
      ? 120 + magnetRank * 115 + chassisMagnet
      : 0;
  const coreDuration = POWERUP_DURATION_SEC + magnetRank * 2;
  for (let i = engine.powerups.length - 1; i >= 0; i -= 1) {
    const pw = engine.powerups[i];
    if (magnetRange > 0) {
      const mdx = p.x - pw.x;
      const mdy = p.y - pw.y;
      const mdist = Math.hypot(mdx, mdy);
      if (mdist > 1 && mdist <= magnetRange) {
        const pull = 175 + magnetRank * 75;
        pw.x += (mdx / mdist) * pull * dt;
        pw.y += (mdy / mdist) * pull * dt;
      } else {
        pw.y += pw.vy * dt;
      }
    } else {
      pw.y += pw.vy * dt;
    }
    pw.ttl -= dt;
    if (pw.y > CANVAS_HEIGHT - 14) {
      pw.y = CANVAS_HEIGHT - 14;
      pw.vy = 0;
    }
    const dist = Math.hypot(pw.x - p.x, pw.y - p.y);
    if (dist < p.radius + 14) {
      if (pw.type === 'RAPID_FIRE') {
        p.rapidFireTimer = coreDuration;
      } else if (pw.type === 'SHIELD') {
        p.shieldTimer = coreDuration;
      } else {
        p.speedBoostTimer = coreDuration;
      }
      addScore(engine, 50);
      synthAudio.playPowerup();
      spawnParticles(engine, pw.x, pw.y, POWERUP_META[pw.type].color, 12, 130, true);
      spawnPopup(
        engine,
        pw.x,
        pw.y - 12,
        `${POWERUP_META[pw.type].shortLabel} ${coreDuration}S`,
        POWERUP_META[pw.type].color
      );
      engine.powerups.splice(i, 1);
      continue;
    }
    if (pw.ttl <= 0) {
      engine.powerups.splice(i, 1);
    }
  }

  // Update Centipede chains (slowed inside CRYO_TRAIL fields)
  for (let cIdx = 0; cIdx < engine.chains.length; cIdx += 1) {
    const chain = engine.chains[cIdx];
    const headPos =
      chain.segments.length > 0
        ? getSegmentWorldPos(chain.segments[0], chain.progress)
        : null;
    const cryoSlow =
      headPos !== null &&
      engine.cryoNodes.some(
        (n) => Math.hypot(n.x - headPos.x, n.y - headPos.y) <= n.radius
      );
    chain.progress +=
      chain.speedCellsPerSec * enemyScale * (cryoSlow ? 0.5 : 1) * dt;
    while (chain.progress >= 1) {
      chain.progress -= 1;
      stepChain(engine, chain);
    }
    for (let s = 0; s < chain.segments.length; s += 1) {
      if (chain.segments[s].hitFlash > 0) {
        chain.segments[s].hitFlash = Math.max(0, chain.segments[s].hitFlash - dt * 6);
      }
    }
  }

  // Update Boss Projectiles
  for (let i = engine.bossProjectiles.length - 1; i >= 0; i -= 1) {
    const bp = engine.bossProjectiles[i];
    bp.x += bp.vx * dt;
    bp.y += bp.vy * dt;

    if (
      bp.x < -16 ||
      bp.x > CANVAS_WIDTH + 16 ||
      bp.y < -16 ||
      bp.y > CANVAS_HEIGHT + 16
    ) {
      engine.bossProjectiles.splice(i, 1);
      continue;
    }

    // Mushrooms absorb boss projectiles as destructible cover
    const bCol = Math.floor(bp.x / CELL);
    const bRow = Math.floor(bp.y / CELL);
    const mKey = cellKey(bCol, bRow);
    const m = engine.mushrooms.get(mKey);
    if (m) {
      m.hp -= 1;
      m.hitFlash = 0.7;
      if (m.hp <= 0) {
        engine.mushrooms.delete(mKey);
      }
      spawnParticles(engine, bp.x, bp.y, bp.color, 5, 85, false);
      engine.bossProjectiles.splice(i, 1);
      continue;
    }

    // Check collision with Player
    if (p.invulnerableTimer <= 0) {
      const hitDist = p.shieldTimer > 0 ? p.radius + bp.radius + 5 : p.radius + bp.radius - 1;
      if (Math.hypot(bp.x - p.x, bp.y - p.y) < hitDist) {
        engine.bossProjectiles.splice(i, 1);
        if (p.shieldTimer > 0) {
          synthAudio.playShieldDeflect();
          spawnParticles(engine, bp.x, bp.y, '#38BDF8', 8, 120, false);
        } else {
          const gameOver = handlePlayerDeath(engine, callbacks);
          if (gameOver) return;
        }
      }
    }
  }

  // Update Bullets & Collisions
  for (let bIdx = engine.bullets.length - 1; bIdx >= 0; bIdx -= 1) {
    const b = engine.bullets[bIdx];
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (
      b.y < -12 ||
      b.y > CANVAS_HEIGHT + 12 ||
      b.x < -12 ||
      b.x > CANVAS_WIDTH + 12
    ) {
      engine.bullets.splice(bIdx, 1);
      continue;
    }

    let bulletSpent = false;

    // 1. Check Centipede segments
    outerSeg: for (let cIdx = 0; cIdx < engine.chains.length; cIdx += 1) {
      const chain = engine.chains[cIdx];
      for (let sIdx = 0; sIdx < chain.segments.length; sIdx += 1) {
        const seg = chain.segments[sIdx];
        if (b.hitIds.includes(seg.id)) continue;
        const pos = getSegmentWorldPos(seg, chain.progress);
        if (Math.hypot(b.x - pos.x, b.y - pos.y) < 11.5) {
          b.hitIds.push(seg.id);
          engine.shotsHit += 1;
          engine.waveShotsHit += 1;
          hitCentipedeSegment(engine, cIdx, sIdx);
          b.pierceLeft -= 1;
          if (b.pierceLeft <= 0) {
            bulletSpent = true;
            break outerSeg;
          }
          break;
        }
      }
    }
    if (bulletSpent) {
      engine.bullets.splice(bIdx, 1);
      continue;
    }

    // 2. Check Spiders
    for (let i = engine.spiders.length - 1; i >= 0; i -= 1) {
      const sp = engine.spiders[i];
      if (b.hitIds.includes(sp.id)) continue;
      if (Math.hypot(b.x - sp.x, b.y - sp.y) < sp.radius + 5) {
        b.hitIds.push(sp.id);
        engine.shotsHit += 1;
        engine.waveShotsHit += 1;
        engine.enemiesDestroyed += 1;
        registerKillCombo(engine, 16);
        const distToPlayer = Math.hypot(sp.x - p.x, sp.y - p.y);
        const basePts = distToPlayer < 80 ? 900 : distToPlayer < 160 ? 600 : 300;
        const awarded = addScore(engine, basePts);
        synthAudio.playSpecialKill(basePts, p.comboMultiplier);
        spawnParticles(engine, sp.x, sp.y, '#22E58A', 15, 160, true);
        spawnPopup(engine, sp.x, sp.y - 10, `+${awarded}`, '#22E58A');
        maybeDropPowerup(engine, sp.x, sp.y, basePts >= 600 ? 0.5 : 0.3);
        const spX = sp.x;
        const spY = sp.y;
        engine.spiders.splice(i, 1);
        if (p.mods.CHAIN_ARC > 0) {
          triggerChainArc(engine, spX, spY, p.mods.CHAIN_ARC);
        }
        b.pierceLeft -= 1;
        if (b.pierceLeft <= 0) {
          bulletSpent = true;
          break;
        }
      }
    }
    if (bulletSpent) {
      engine.bullets.splice(bIdx, 1);
      continue;
    }

    // 3. Check Scorpions
    for (let i = engine.scorpions.length - 1; i >= 0; i -= 1) {
      const sc = engine.scorpions[i];
      if (b.hitIds.includes(sc.id)) continue;
      if (Math.abs(b.x - sc.x) < 14 && Math.abs(b.y - sc.y) < 11) {
        b.hitIds.push(sc.id);
        engine.shotsHit += 1;
        engine.waveShotsHit += 1;
        engine.enemiesDestroyed += 1;
        registerKillCombo(engine, 20);
        const awarded = addScore(engine, 1000);
        synthAudio.playSpecialKill(1000, p.comboMultiplier);
        spawnParticles(engine, sc.x, sc.y, '#F5A623', 18, 175, true);
        spawnPopup(engine, sc.x, sc.y - 12, `+${awarded}`, '#F5A623');
        maybeDropPowerup(engine, sc.x, sc.y, 0.75);
        const scX = sc.x;
        const scY = sc.y;
        engine.scorpions.splice(i, 1);
        if (p.mods.CHAIN_ARC > 0) {
          triggerChainArc(engine, scX, scY, p.mods.CHAIN_ARC);
        }
        b.pierceLeft -= 1;
        if (b.pierceLeft <= 0) {
          bulletSpent = true;
          break;
        }
      }
    }
    if (bulletSpent) {
      engine.bullets.splice(bIdx, 1);
      continue;
    }

    // 4. Check Fleas
    for (let i = engine.fleas.length - 1; i >= 0; i -= 1) {
      const fl = engine.fleas[i];
      if (b.hitIds.includes(fl.id)) continue;
      if (Math.hypot(b.x - fl.x, b.y - fl.y) < 11) {
        b.hitIds.push(fl.id);
        engine.shotsHit += 1;
        engine.waveShotsHit += 1;
        fl.hp -= 1;
        if (fl.hp <= 0) {
          engine.enemiesDestroyed += 1;
          registerKillCombo(engine, 10);
          const awarded = addScore(engine, 200);
          synthAudio.playSpecialKill(200, p.comboMultiplier);
          spawnParticles(engine, fl.x, fl.y, '#38BDF8', 12, 145, true);
          spawnPopup(engine, fl.x, fl.y - 10, `+${awarded}`, '#38BDF8');
          maybeDropPowerup(engine, fl.x, fl.y, 0.28);
          const flX = fl.x;
          const flY = fl.y;
          engine.fleas.splice(i, 1);
          if (p.mods.CHAIN_ARC > 0) {
            triggerChainArc(engine, flX, flY, p.mods.CHAIN_ARC);
          }
        } else {
          fl.vy = 320;
          synthAudio.playMushroomHit(2);
          spawnParticles(engine, fl.x, fl.y, '#38BDF8', 5, 90, false);
        }
        b.pierceLeft -= 1;
        if (b.pierceLeft <= 0) {
          bulletSpent = true;
          break;
        }
      }
    }
    if (bulletSpent) {
      engine.bullets.splice(bIdx, 1);
      continue;
    }

    // 4b. Check Boss Segments & Command Core
    if (engine.boss) {
      const boss = engine.boss;
      for (let sIdx = 0; sIdx < boss.segments.length; sIdx += 1) {
        const seg = boss.segments[sIdx];
        if (!seg.alive || b.hitIds.includes(seg.id)) continue;
        if (Math.hypot(b.x - seg.x, b.y - seg.y) < seg.radius + 5) {
          b.hitIds.push(seg.id);
          engine.shotsHit += 1;
          engine.waveShotsHit += 1;
          seg.hp -= 1;
          seg.hitFlash = 1;
          if (seg.hp <= 0) {
            seg.alive = false;
            engine.enemiesDestroyed += 1;
            registerKillCombo(engine, 24);
            const awarded = addScore(engine, 500);
            synthAudio.playBossSegmentBreak();
            triggerHitStop(engine, 0.028);
            triggerShake(engine, 3.8, 0.16);
            spawnParticles(engine, seg.x, seg.y, '#F5A623', 18, 175, true);
            spawnPopup(engine, seg.x, seg.y - 12, `+${awarded}`, '#F5A623');
            maybeDropPowerup(engine, seg.x, seg.y, 0.65);
          } else {
            p.overdriveCharge = Math.min(100, p.overdriveCharge + 1.5);
            synthAudio.playMushroomHit(Math.max(1, Math.min(3, seg.hp)));
            spawnParticles(engine, b.x, b.y, '#38BDF8', 4, 80, false);
          }
          b.pierceLeft -= 1;
          if (b.pierceLeft <= 0) {
            bulletSpent = true;
            break;
          }
        }
      }
      if (bulletSpent) {
        engine.bullets.splice(bIdx, 1);
        continue;
      }

      if (!b.hitIds.includes(boss.id)) {
        if (Math.hypot(b.x - boss.x, b.y - boss.y) < boss.radius + 5) {
          b.hitIds.push(boss.id);
          engine.shotsHit += 1;
          engine.waveShotsHit += 1;
          const segmentsAlive = boss.segments.some((s) => s.alive);
          const coreVulnerable = !segmentsAlive || boss.phase === 'VENT_BARRAGE';

          if (!coreVulnerable) {
            synthAudio.playBossDeflect();
            spawnParticles(engine, b.x, b.y, '#38BDF8', 6, 115, false);
            if (Math.random() < 0.28) {
              spawnPopup(engine, boss.x, boss.y - 26, 'SHIELDED', '#38BDF8');
            }
          } else {
            boss.coreHp -= 1;
            boss.coreHitFlash = 1;
            p.comboTimer = Math.max(p.comboTimer, 2.0);
            if (p.overdriveTimer <= 0) {
              p.overdriveCharge = Math.min(100, p.overdriveCharge + 2.2);
            }
            if (boss.coreHp <= 0) {
              engine.bullets.splice(bIdx, 1);
              defeatBoss(engine, callbacks);
              return;
            }
            synthAudio.playSegmentPop(true, p.comboMultiplier);
            spawnParticles(engine, b.x, b.y, '#FF4D6D', 7, 130, false);
          }
          bulletSpent = true;
        }
      }
    }
    if (bulletSpent) {
      engine.bullets.splice(bIdx, 1);
      continue;
    }

    // 5. Check Mushrooms & Volatile Spore Pods
    const mCol = Math.floor(b.x / CELL);
    const mRow = Math.floor(b.y / CELL);
    const mKey = cellKey(mCol, mRow);
    const m = engine.mushrooms.get(mKey);
    if (m && !b.hitIds.includes(mKey)) {
      b.hitIds.push(mKey);
      engine.shotsHit += 1;
      engine.waveShotsHit += 1;
      m.hp -= 1;
      m.hitFlash = 1;
      if (m.hp <= 0) {
        engine.mushrooms.delete(mKey);
        const mx = (m.col + 0.5) * CELL;
        const my = (m.row + 0.5) * CELL;
        if (m.volatile) {
          addScore(engine, 60);
          detonateVolatilePod(engine, mx, my, 1);
        } else {
          addScore(engine, 1);
          spawnParticles(
            engine,
            mx,
            my,
            m.poisoned ? '#F5A623' : '#94A3B8',
            7,
            95,
            false
          );
          if (p.mods.SPORE_DETONATOR > 0) {
            triggerSporeDetonation(engine, mx, my, p.mods.SPORE_DETONATOR);
          }
        }
      }
      synthAudio.playMushroomHit(Math.max(0, m.hp));
      b.pierceLeft -= 1;
      if (b.pierceLeft <= 0) {
        engine.bullets.splice(bIdx, 1);
      }
    }
  }

  // Check Wave Clear (standard Centipede waves)
  if (!engine.boss && engine.chains.length === 0) {
    const healed = healAllMushrooms(engine);
    const accuracyPct =
      engine.waveShotsFired > 0
        ? Math.min(100, Math.round((engine.waveShotsHit / engine.waveShotsFired) * 100))
        : 100;
    engine.player.statPointsAvailable += 2;
    synthAudio.playWaveClear();
    callbacks.onHudUpdate(getHudSnapshot(engine));
    callbacks.onWaveClear({
      waveCleared: engine.wave,
      healedMushrooms: healed.count,
      healBonus: healed.bonus,
      accuracyPct,
      maxComboReached: engine.player.maxComboReached,
      draftChoices: generateDraftChoices(engine),
      statPointsEarned: 2,
    });
    return;
  }

  // Check Player Collision with Enemies (or Aegis Shield Deflection)
  if (p.invulnerableTimer <= 0) {
    let hitChainIdx = -1;
    let hitSegIdx = -1;
    let hitSpiderIdx = -1;
    let hitFleaIdx = -1;

    for (let cIdx = 0; cIdx < engine.chains.length && hitChainIdx === -1; cIdx += 1) {
      const chain = engine.chains[cIdx];
      for (let sIdx = 0; sIdx < chain.segments.length; sIdx += 1) {
        const pos = getSegmentWorldPos(chain.segments[sIdx], chain.progress);
        const hitRadius = p.shieldTimer > 0 ? p.radius + 11 : p.radius + 7.5;
        if (Math.hypot(pos.x - p.x, pos.y - p.y) < hitRadius) {
          hitChainIdx = cIdx;
          hitSegIdx = sIdx;
          break;
        }
      }
    }
    if (hitChainIdx === -1) {
      for (let i = 0; i < engine.spiders.length; i += 1) {
        const sp = engine.spiders[i];
        const hitRadius = p.shieldTimer > 0 ? p.radius + sp.radius + 2 : p.radius + sp.radius - 2;
        if (Math.hypot(sp.x - p.x, sp.y - p.y) < hitRadius) {
          hitSpiderIdx = i;
          break;
        }
      }
    }
    if (hitChainIdx === -1 && hitSpiderIdx === -1) {
      for (let i = 0; i < engine.fleas.length; i += 1) {
        const fl = engine.fleas[i];
        const hitRadius = p.shieldTimer > 0 ? p.radius + 11 : p.radius + 7.5;
        if (Math.hypot(fl.x - p.x, fl.y - p.y) < hitRadius) {
          hitFleaIdx = i;
          break;
        }
      }
    }

    let hitBossBody = false;
    if (engine.boss && hitChainIdx === -1 && hitSpiderIdx === -1 && hitFleaIdx === -1) {
      const b = engine.boss;
      if (Math.hypot(b.x - p.x, b.y - p.y) < p.radius + b.radius - 2) {
        hitBossBody = true;
      } else {
        for (const seg of b.segments) {
          if (seg.alive && Math.hypot(seg.x - p.x, seg.y - p.y) < p.radius + seg.radius - 1) {
            hitBossBody = true;
            break;
          }
        }
      }
    }

    const collided =
      hitChainIdx !== -1 || hitSpiderIdx !== -1 || hitFleaIdx !== -1 || hitBossBody;
    if (collided) {
      if (p.shieldTimer > 0) {
        // Shield deflects & vaporizes the hazard while remaining active for its 10s window
        synthAudio.playShieldDeflect();
        spawnParticles(engine, p.x, p.y, '#38BDF8', 14, 175, true);
        p.invulnerableTimer = 0.45;
        triggerShake(engine, 2.5, 0.08);
        if (hitChainIdx !== -1) {
          hitCentipedeSegment(engine, hitChainIdx, hitSegIdx);
        } else if (hitSpiderIdx !== -1) {
          const sp = engine.spiders[hitSpiderIdx];
          const awarded = addScore(engine, 600);
          engine.enemiesDestroyed += 1;
          spawnParticles(engine, sp.x, sp.y, '#22E58A', 14, 160, true);
          spawnPopup(engine, sp.x, sp.y - 10, `DEFLECT +${awarded}`, '#38BDF8');
          engine.spiders.splice(hitSpiderIdx, 1);
        } else if (hitFleaIdx !== -1) {
          const fl = engine.fleas[hitFleaIdx];
          const awarded = addScore(engine, 200);
          engine.enemiesDestroyed += 1;
          spawnParticles(engine, fl.x, fl.y, '#38BDF8', 12, 145, true);
          spawnPopup(engine, fl.x, fl.y - 10, `DEFLECT +${awarded}`, '#38BDF8');
          engine.fleas.splice(hitFleaIdx, 1);
        } else if (hitBossBody) {
          spawnPopup(engine, p.x, p.y - 14, 'AEGIS DEFLECT', '#38BDF8');
        }
      } else {
        const gameOver = handlePlayerDeath(engine, callbacks);
        if (gameOver) return;
      }
    }
  }

  callbacks.onHudUpdate(getHudSnapshot(engine));
}
