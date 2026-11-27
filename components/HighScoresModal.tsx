'use client';

import { useEffect } from 'react';
import { Trash2, X } from 'lucide-react';
import { HighScoreEntry } from '@/types/game';

interface HighScoresModalProps {
  open: boolean;
  scores: HighScoreEntry[];
  onClose: () => void;
  onClearScores: () => void;
}

export default function HighScoresModal({
  open,
  scores,
  onClose,
  onClearScores,
}: HighScoresModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="scores-title"
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-black/84 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-lg max-h-[88dvh] flex-col overflow-hidden rounded-lg border border-white/10 bg-[#12161F] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-white/[0.08] px-4 py-3.5 sm:px-6 sm:py-4">
          <div>
            <h2
              id="scores-title"
              className="font-display text-2xl font-bold tracking-tight text-[#F4F6FB]"
            >
              Local High Scores
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-[#94A3B8]">
              Top five runs saved in this browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close High Scores"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-white/10 text-[#94A3B8] hover:bg-white/5 hover:text-[#F4F6FB] transition-colors focus-visible:outline-2 focus-visible:outline-[#22E58A]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-4 py-4 sm:px-6 sm:py-5">
          {scores.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-[#CBD5E1]">No recorded runs yet.</p>
              <p className="mt-1 text-xs text-[#8B95A7]">
                Complete a game to register your initials on the board.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.08] text-xs font-medium text-[#8B95A7]">
                    <th className="py-2 pr-3">Rank</th>
                    <th className="py-2 pr-3">Pilot</th>
                    <th className="py-2 pr-3">Mode</th>
                    <th className="py-2 pr-3 text-right">Wave</th>
                    <th className="py-2 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {scores.map((entry, idx) => (
                    <tr key={entry.id}>
                      <td className="py-3 pr-3 font-mono text-xs text-[#8B95A7] tabular-nums">
                        0{idx + 1}
                      </td>
                      <td className="py-3 pr-3 font-mono font-semibold text-[#F4F6FB]">
                        {entry.initials}
                      </td>
                      <td className="py-3 pr-3 text-xs text-[#94A3B8]">
                        {entry.difficulty === 'OVERCLOCK'
                          ? 'Overclock'
                          : 'Standard'}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono text-xs text-[#CBD5E1] tabular-nums">
                        {entry.wave}
                      </td>
                      <td className="py-3 text-right font-mono font-semibold text-[#22E58A] tabular-nums">
                        {entry.score.toLocaleString('en-US')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="shrink-0 flex items-center justify-between border-t border-white/[0.08] px-4 py-3 sm:px-6 sm:py-4">
          {scores.length > 0 ? (
            <button
              type="button"
              onClick={onClearScores}
              className="inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-xs font-medium text-[#FF4D5E] hover:bg-[#FF4D5E]/10 transition-colors focus-visible:outline-2 focus-visible:outline-[#FF4D5E]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Board</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-md bg-[#1E2432] px-4 text-xs font-semibold text-[#F4F6FB] hover:bg-[#283042] transition-colors focus-visible:outline-2 focus-visible:outline-[#22E58A]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
