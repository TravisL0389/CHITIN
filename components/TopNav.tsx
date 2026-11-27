'use client';

import { GameState } from '@/types/game';

interface TopNavProps {
  gameState: GameState;
  visualStyle: 'STARFOX_SNES' | 'MODERN_PBR';
  onToggleVisualStyle: () => void;
  onPrimaryAction: () => void;
  onOpenBestiary: () => void;
  onOpenControls: () => void;
  onOpenScores: () => void;
}

export default function TopNav({
  gameState,
  visualStyle,
  onToggleVisualStyle,
  onPrimaryAction,
  onOpenBestiary,
  onOpenControls,
  onOpenScores,
}: TopNavProps) {
  const primaryLabel =
    gameState === 'PLAYING'
      ? 'Pause'
      : gameState === 'PAUSED'
      ? 'Resume'
      : gameState === 'GAME_OVER'
      ? 'Play Again'
      : gameState === 'ROUND_SUMMARY'
      ? 'Next Wave'
      : gameState === 'CHASSIS_SELECT'
      ? 'Launch'
      : 'Start Game';

  return (
    <header className="w-full shrink-0 border-b border-white/[0.08] bg-[#0B0D12] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-12 sm:h-14 max-w-[1200px] items-center justify-between gap-4 sm:gap-8 px-3 sm:px-6">
        <span className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#F4F6FB] whitespace-nowrap shrink-0 select-none">
          CHITIN
        </span>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-[#94A3B8]"
        >
          <button
            type="button"
            onClick={onOpenBestiary}
            className="hover:text-[#F4F6FB] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#22E58A]"
          >
            Field Guide
          </button>
          <button
            type="button"
            onClick={onOpenControls}
            className="hover:text-[#F4F6FB] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#22E58A]"
          >
            Controls
          </button>
          <button
            type="button"
            onClick={onOpenScores}
            className="hover:text-[#F4F6FB] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#22E58A]"
          >
            High Scores
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleVisualStyle}
            className="flex h-9 sm:h-10 items-center justify-center rounded-md border border-white/15 bg-[#12161F] px-3 text-xs font-semibold text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap shrink-0"
            title="Toggle Visual Preset (Star Fox SNES vs Modern PBR)"
          >
            <span className="font-mono text-[11px] text-[#22E58A]">
              {visualStyle === 'STARFOX_SNES' ? 'SNES \'93' : 'Modern PBR'}
            </span>
          </button>

          <button
            type="button"
            onClick={onPrimaryAction}
            className="flex h-9 sm:h-10 items-center justify-center rounded-md bg-[#22E58A] px-4 text-xs font-semibold text-[#0B0D12] hover:bg-[#3DF09B] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22E58A]"
          >
            {primaryLabel}
          </button>
        </div>
      </div>
    </header>
  );
}
