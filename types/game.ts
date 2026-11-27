export type GameState =
  | 'TITLE_MENU'
  | 'CHASSIS_SELECT'
  | 'PLAYING'
  | 'PAUSED'
  | 'ROUND_SUMMARY'
  | 'GAME_OVER';

export type DifficultyMode = 'STANDARD' | 'OVERCLOCK';

export type PowerupType = 'RAPID_FIRE' | 'SHIELD' | 'SPEED_BOOST';

export interface ActivePowerupEffect {
  type: PowerupType;
  remaining: number; // seconds remaining (starts at 10)
  duration: number; // 10 seconds
}

export type ShipChassisId = 'VANGUARD' | 'MANTIS' | 'BASTION';

export type BossArchetype =
  | 'APEX_CARAPACE'
  | 'ABYSSAL_HYDRA'
  | 'PRISM_LEVIATHAN';

export interface ShipChassisDefinition {
  id: ShipChassisId;
  name: string;
  roleTag: string;
  summary: string;
  speedMult: number;
  fireRateMult: number;
  dashCooldownSec: number;
  basePierce: number;
  spreadMode: 'SINGLE' | 'PIERCE' | 'TRIPLE';
  magnetBonusRange: number;
  accentColor: string;
  speedLabel: string;
  fireRateLabel: string;
}

export interface Mushroom {
  col: number;
  row: number;
  hp: number; // 1 to 4
  maxHp: number;
  poisoned: boolean;
  volatile?: boolean;
  hitFlash: number; // 0 to 1
  healFlash: number; // 0 to 1
}

export interface SonarRipple {
  x: number;
  y: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface PendingBlast {
  x: number;
  y: number;
  delay: number;
  depth: number;
}

export interface DynamicFlashLight {
  x: number;
  y: number;
  color: string;
  intensity: number;
  life: number;
  maxLife: number;
}

export interface CentipedeSegment {
  id: string;
  isHead: boolean;
  prevCol: number;
  prevRow: number;
  targetCol: number;
  targetRow: number;
  dir: 1 | -1;
  vDir: 1 | -1;
  poisonedDive: boolean;
  hitFlash: number;
}

export interface CentipedeChain {
  id: string;
  progress: number; // 0 to 1 interpolation between prev and target
  speedCellsPerSec: number;
  segments: CentipedeSegment[];
}

export interface Bullet {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pierceLeft: number;
  hitIds: string[];
  kind: 'STANDARD' | 'RAPID';
}

export interface Spider {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dirSwitchTimer: number;
  radius: number;
  phase: number;
}

export interface Flea {
  id: string;
  x: number;
  y: number;
  vy: number;
  hp: number;
  lastDropRow: number;
}

export interface Scorpion {
  id: string;
  x: number;
  y: number;
  vx: number;
  lastPoisonCol: number;
  phase: number;
}

export interface PowerupDrop {
  id: string;
  type: PowerupType;
  x: number;
  y: number;
  vy: number;
  ttl: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  shape: 'SQUARE' | 'RING' | 'SPARK';
}

export interface ScorePopup {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export type ModId =
  | 'TWIN_SPLIT'
  | 'PIERCING_BOLTS'
  | 'CHAIN_ARC'
  | 'DASH_SHOCKWAVE'
  | 'CRYO_TRAIL'
  | 'AEGIS_CAPACITOR'
  | 'SPORE_DETONATOR'
  | 'MAGNET_CORE'
  | 'AUTO_DRONE';

export type ModCategory = 'ORDNANCE' | 'MOBILITY' | 'REEF TECH';

export interface TacticalModDefinition {
  id: ModId;
  name: string;
  category: ModCategory;
  maxRank: number;
  summary: string;
  accentColor: string;
}

export interface ModDraftOption {
  id: ModId;
  nextRank: number;
  maxRank: number;
}

export interface EquippedModHud {
  id: ModId;
  name: string;
  category: ModCategory;
  rank: number;
  maxRank: number;
  accentColor: string;
}

export interface DashGhost {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  overdrive: boolean;
}

export interface CryoNode {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
}

export interface LightningArc {
  points: readonly [number, number][];
  color: string;
  life: number;
  maxLife: number;
}

export interface Player {
  x: number;
  y: number;
  radius: number;
  fireCooldown: number;
  rapidAlternator: boolean;
  invulnerableTimer: number;
  recoil: number;
  rapidFireTimer: number;
  shieldTimer: number;
  speedBoostTimer: number;
  dashTimer: number;
  dashCooldown: number;
  dashMaxCooldown: number;
  dashDirX: number;
  dashDirY: number;
  comboMultiplier: number;
  comboTimer: number;
  comboMaxTimer: number;
  maxComboReached: number;
  overdriveCharge: number; // 0 to 100
  overdriveTimer: number;
  overdriveDuration: number;
  droneAngle: number;
  droneFireTimer: number;
  aegisRechargeTimer: number;
  chassis: ShipChassisId;
  mods: Record<ModId, number>;
  statPointsAvailable: number;
  statUpgrades: {
    speed: number;
    fireRate: number;
    agility: number;
  };
}

export type BossPhase =
  | 'ENTERING'
  | 'SWEEP'
  | 'TELEGRAPH_SLAM'
  | 'DIVE_SWOOP'
  | 'RECOVER'
  | 'VENT_BARRAGE';

export type BossSegmentRole = 'WING_TURRET' | 'FLANK_SHIELD' | 'STINGER_NODE';

export interface BossSegment {
  id: string;
  role: BossSegmentRole;
  offsetX: number;
  offsetY: number;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
  alive: boolean;
}

export interface BossProjectile {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
}

export interface BossEntity {
  id: string;
  name: string;
  archetype: BossArchetype;
  tier: number; // 1 for wave 5, 2 for wave 10, etc.
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  coreHp: number;
  coreMaxHp: number;
  coreHitFlash: number;
  phase: BossPhase;
  phaseTimer: number;
  fireTimer: number;
  diveTargetX: number;
  regenUsed?: boolean;
  spiralAngle?: number;
  segments: BossSegment[];
}

export interface BossHudInfo {
  name: string;
  archetype: BossArchetype;
  tier: number;
  totalHp: number;
  totalMaxHp: number;
  segmentsAlive: number;
  segmentsTotal: number;
  phaseLabel: string;
  vulnerable: boolean;
}

export interface WaveSummary {
  waveCleared: number;
  healedMushrooms: number;
  healBonus: number;
  accuracyPct: number;
  wasBossWave?: boolean;
  maxComboReached: number;
  draftChoices: ModDraftOption[];
  statPointsEarned: number;
}

export interface HighScoreEntry {
  id: string;
  initials: string;
  score: number;
  wave: number;
  difficulty: DifficultyMode;
  dateIso: string;
}

export type GpuQualityPreference = 'AUTO' | 'HIGH' | 'LITE';

export interface GameSettings {
  muted: boolean;
  scanlines: boolean;
  difficulty: DifficultyMode;
  gpuQuality: GpuQualityPreference;
  chassis: ShipChassisId;
  visualStyle: 'STARFOX_SNES' | 'MODERN_PBR';
}

export interface HudSnapshot {
  score: number;
  highScore: number;
  wave: number;
  lives: number;
  nextExtraLifeAt: number;
  activePowerups: ActivePowerupEffect[];
  shotsFired: number;
  shotsHit: number;
  enemiesDestroyed: number;
  comboMultiplier: number;
  comboProgress: number; // 0 to 1
  overdriveCharge: number; // 0 to 100
  overdriveActive: boolean;
  overdriveTimer: number;
  dashReadyPct: number; // 0 to 100
  chassis: ShipChassisId;
  equippedMods: EquippedModHud[];
  boss: BossHudInfo | null;
}

export interface BestiaryEntry {
  id:
    | 'centipede'
    | 'mushroom'
    | 'spider'
    | 'flea'
    | 'scorpion'
    | 'boss'
    | 'powerup';
  name: string;
  classification: string;
  points: string;
  threatLevel: 'PRIMARY' | 'HAZARD' | 'APEX' | 'SUPPORT';
  behavior: string;
  tactic: string;
  accentColor: string;
}
