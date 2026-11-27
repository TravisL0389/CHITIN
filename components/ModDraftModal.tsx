'use client';

import { motion } from 'motion/react';
import { ArrowRight, Cpu, Crosshair, Play, Zap } from 'lucide-react';
import { TACTICAL_MODS } from '@/data/mods';
import { isBossWave } from '@/lib/game-engine';
import { ModCategory, ModId, WaveSummary } from '@/types/game';

interface ModDraftModalProps {
  open: boolean;
  waveSummary: WaveSummary | null;
  reducedMotion: boolean;
  onSelectMod: (modId: ModId) => void;
  onContinueWave: () => void;
}

function CategoryIcon({
  category,
  color,
}: {
  category: ModCategory;
  color: string;
}) {
  if (category === 'ORDNANCE') {
    return <Crosshair className="h-4 w-4 shrink-0" style={{ color }} />;
  }
  if (category === 'MOBILITY') {
    return <Zap className="h-4 w-4 shrink-0" style={{ color }} />;
  }
  return <Cpu className="h-4 w-4 shrink-0" style={{ color }} />;
}

function formatCategoryLabel(category: ModCategory): string {
  if (category === 'ORDNANCE') return 'Ordnance';
  if (category === 'MOBILITY') return 'Mobility';
  return 'Reef Tech';
}

export default function ModDraftModal({
  open,
  waveSummary,
  reducedMotion,
  onSelectMod,
  onContinueWave,
}: ModDraftModalProps) {
  if (!open || !waveSummary) return null;

  const nextWave = waveSummary.waveCleared + 1;
  const nextIsBoss = isBossWave(nextWave);
  const hasChoices = waveSummary.draftChoices.length > 0;
  const formattedCombo = waveSummary.maxComboReached
    .toFixed(2)
    .replace(/\.00$/, '.0');

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mod-draft-title"
      initial={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
      transition={{ duration: reducedMotion ? 0.05 : 0.18 }}
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-black/84 p-3 sm:p-4"
    >
      <motion.div
        initial={
          reducedMotion
            ? { opacity: 1 }
            : { opacity: 0, y: 14, scale: 0.98 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={
          reducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 8, scale: 0.985 }
        }
        transition={{
          duration: reducedMotion ? 0.05 : 0.24,
          ease: [0.16, 1, 0.3, 1],
        }}
        className="flex w-full max-w-4xl max-h-[88dvh] flex-col overflow-hidden rounded-xl border border-white/10 bg-[#10151E] shadow-[0_28px_80px_rgba(0,0,0,0.75)]"
      >
        {/* Fixed Header & Wave Summary Telemetry */}
        <div className="shrink-0 flex flex-col gap-3 sm:gap-4 border-b border-white/[0.08] px-4 py-4 sm:px-7 sm:py-5 md:flex-row md:items-end md:justify-between">
          <div>
            <p
              className={`text-xs font-medium ${
                waveSummary.wasBossWave ? 'text-[#F5A623]' : 'text-[#22E58A]'
              }`}
            >
              {waveSummary.wasBossWave
                ? 'Apex Leviathan Defeated'
                : 'Sector Secured'}
            </p>
            <h2
              id="mod-draft-title"
              className="mt-1 font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#F4F6FB]"
            >
              Wave {String(waveSummary.waveCleared).padStart(2, '0')} Cleared
            </h2>
            {hasChoices && (
              <p className="mt-1 text-xs sm:text-sm text-[#94A3B8]">
                Choose one tactical upgrade to install before Wave{' '}
                <span className="font-mono font-semibold text-[#F4F6FB] tabular-nums">
                  {String(nextWave).padStart(2, '0')}
                </span>
                .
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-6 rounded-lg border border-white/[0.08] bg-[#0B0F17] px-3 py-2 sm:px-4 sm:py-2.5 text-xs">
            <div>
              <div className="text-[#8B95A7]">Healed</div>
              <div className="mt-0.5 font-mono text-xs sm:text-sm font-semibold text-[#F4F6FB] tabular-nums">
                {waveSummary.healedMushrooms} (+{waveSummary.healBonus})
              </div>
            </div>
            <div>
              <div className="text-[#8B95A7]">Accuracy</div>
              <div className="mt-0.5 font-mono text-xs sm:text-sm font-semibold text-[#22E58A] tabular-nums">
                {waveSummary.accuracyPct}%
              </div>
            </div>
            <div>
              <div className="text-[#8B95A7]">Peak Combo</div>
              <div className="mt-0.5 font-mono text-xs sm:text-sm font-semibold text-[#FDE047] tabular-nums">
                {formattedCombo}x
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Draft Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-4 py-4 sm:px-7 sm:py-5">
          {/* Upcoming Boss Alert */}
          {nextIsBoss && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-[#FF4D6D]/35 bg-[#FF4D6D]/[0.07] px-4 py-2.5 text-xs text-[#FECDD3]">
              <span className="font-medium">
                Boss Stage Incoming · Wave {String(nextWave).padStart(2, '0')}:
                shatter outer armor nodes or strike when the Command Core vents.
              </span>
            </div>
          )}

          {/* 1-of-3 Card Draft Grid */}
          {hasChoices ? (
            <div>
              <div className="mb-3 flex items-center justify-between text-xs text-[#8B95A7]">
                <span className="font-medium text-[#CBD5E1]">
                  Available Upgrades
                </span>
                <span className="hidden sm:inline font-mono tabular-nums">
                  Click a card or press 1, 2, or 3
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4">
                {waveSummary.draftChoices.map((choice, idx) => {
                  const mod = TACTICAL_MODS[choice.id];
                  return (
                    <motion.button
                      key={choice.id}
                      type="button"
                      onClick={() => onSelectMod(choice.id)}
                      initial={
                        reducedMotion
                          ? { opacity: 1 }
                          : { opacity: 0, y: 16, scale: 0.97 }
                      }
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{
                        duration: reducedMotion ? 0.05 : 0.24,
                        delay: reducedMotion ? 0 : 0.06 * idx,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      whileHover={
                        reducedMotion ? undefined : { y: -3 }
                      }
                      whileTap={
                        reducedMotion ? undefined : { scale: 0.985 }
                      }
                      className="group relative flex min-h-[156px] md:min-h-[210px] flex-col justify-between overflow-hidden rounded-lg border border-white/10 bg-[#151C28] p-4 sm:p-5 text-left transition-colors hover:border-white/25 hover:bg-[#192231] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22E58A]"
                    >
                      {/* Subtle Top Hairline Accent */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] opacity-75 transition-opacity group-hover:opacity-100"
                        style={{ backgroundColor: mod.accentColor }}
                      />

                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                            <CategoryIcon
                              category={mod.category}
                              color={mod.accentColor}
                            />
                            <span>{formatCategoryLabel(mod.category)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-[#CBD5E1]">
                              Rank {choice.nextRank}/{choice.maxRank}
                            </span>
                          </div>

                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-white/15 bg-[#0B0F17] font-mono text-xs font-bold text-[#CBD5E1] transition-colors group-hover:border-[#22E58A] group-hover:text-[#22E58A]">
                            {idx + 1}
                          </span>
                        </div>

                        <h3 className="mt-3 sm:mt-4 font-display text-xl font-bold tracking-tight text-[#F4F6FB] group-hover:text-white">
                          {mod.name}
                        </h3>

                        <p className="mt-1.5 sm:mt-2 text-xs sm:text-sm leading-relaxed text-[#CBD5E1]">
                          {mod.summary}
                        </p>
                      </div>

                      <div className="mt-4 sm:mt-5 flex items-center justify-between border-t border-white/[0.07] pt-3">
                        {/* Rank Segment Indicator */}
                        <div
                          className="flex items-center gap-1.5"
                          aria-label={`Upgrade rank ${choice.nextRank} of ${choice.maxRank}`}
                        >
                          {Array.from({ length: choice.maxRank }).map(
                            (_, rankIdx) => {
                              const filled = rankIdx < choice.nextRank;
                              const isNew = rankIdx === choice.nextRank - 1;
                              return (
                                <span
                                  key={rankIdx}
                                  className="h-1.5 w-5 rounded-xs transition-opacity"
                                  style={{
                                    backgroundColor: filled
                                      ? mod.accentColor
                                      : 'rgba(255,255,255,0.12)',
                                    opacity: isNew ? 1 : filled ? 0.6 : 1,
                                  }}
                                />
                              );
                            }
                          )}
                        </div>

                        <span
                          className="inline-flex items-center gap-1.5 text-xs font-semibold transition-transform group-hover:translate-x-0.5 whitespace-nowrap shrink-0"
                          style={{ color: mod.accentColor }}
                        >
                          <span>Install</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <p className="text-sm text-[#CBD5E1]">
                All tactical systems are operating at maximum rank.
              </p>
              <button
                type="button"
                onClick={onContinueWave}
                className={`mt-4 flex h-11 min-w-[220px] items-center justify-center gap-2 rounded-md px-6 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  nextIsBoss
                    ? 'bg-[#FF4D6D] text-white hover:bg-[#FF6480]'
                    : 'bg-[#22E58A] text-[#0B0D12] hover:bg-[#3DF09B]'
                }`}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>
                  {nextIsBoss
                    ? `Engage Boss · Wave ${String(nextWave).padStart(2, '0')}`
                    : `Start Wave ${String(nextWave).padStart(2, '0')}`}
                </span>
              </button>
              <p className="mt-2.5 text-xs text-[#8B95A7]">
                Press Space or Enter to continue
              </p>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
