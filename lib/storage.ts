import { GameSettings, HighScoreEntry } from '@/types/game';

const SCORES_KEY = 'chitin_arcade_high_scores_v1';
const SETTINGS_KEY = 'chitin_arcade_settings_v1';
const MAX_SCORES = 5;

const DEFAULT_SETTINGS: GameSettings = {
  muted: false,
  scanlines: true,
  difficulty: 'STANDARD',
  gpuQuality: 'AUTO',
  chassis: 'VANGUARD',
  visualStyle: 'STARFOX_SNES',
};

export function loadHighScores(): HighScoreEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SCORES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is HighScoreEntry =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as HighScoreEntry).score === 'number' &&
          typeof (item as HighScoreEntry).initials === 'string'
      )
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_SCORES);
  } catch {
    return [];
  }
}

export function isQualifyingHighScore(score: number): boolean {
  if (score <= 0) return false;
  const scores = loadHighScores();
  if (scores.length < MAX_SCORES) return true;
  return score > scores[scores.length - 1].score;
}

export function saveHighScore(entry: Omit<HighScoreEntry, 'id' | 'dateIso'>): HighScoreEntry[] {
  const cleanInitials =
    entry.initials
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 3) || 'ACE';

  const newEntry: HighScoreEntry = {
    ...entry,
    initials: cleanInitials,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    dateIso: new Date().toISOString(),
  };

  const next = [...loadHighScores(), newEntry]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SCORES);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SCORES_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }

  return next;
}

export function clearHighScores(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SCORES_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadSettings(): GameSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      scanlines:
        typeof parsed.scanlines === 'boolean'
          ? parsed.scanlines
          : DEFAULT_SETTINGS.scanlines,
      difficulty:
        parsed.difficulty === 'OVERCLOCK' || parsed.difficulty === 'STANDARD'
          ? parsed.difficulty
          : DEFAULT_SETTINGS.difficulty,
      gpuQuality:
        parsed.gpuQuality === 'AUTO' ||
        parsed.gpuQuality === 'HIGH' ||
        parsed.gpuQuality === 'LITE'
          ? parsed.gpuQuality
          : DEFAULT_SETTINGS.gpuQuality,
      chassis:
        parsed.chassis === 'VANGUARD' ||
        parsed.chassis === 'MANTIS' ||
        parsed.chassis === 'BASTION'
          ? parsed.chassis
          : DEFAULT_SETTINGS.chassis,
      visualStyle:
        parsed.visualStyle === 'STARFOX_SNES' || parsed.visualStyle === 'MODERN_PBR'
          ? parsed.visualStyle
          : DEFAULT_SETTINGS.visualStyle,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: GameSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}
