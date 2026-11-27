'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';
import { CONTROL_BINDINGS } from '@/data/bestiary';

interface ControlsModalProps {
  open: boolean;
  onClose: () => void;
}

export default function ControlsModal({ open, onClose }: ControlsModalProps) {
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
      aria-labelledby="controls-title"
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
              id="controls-title"
              className="font-display text-2xl font-bold tracking-tight text-[#F4F6FB]"
            >
              Controls & Inputs
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-[#94A3B8]">
              Play with keyboard, mouse pointer, or direct touchscreen drag.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Controls"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-white/10 text-[#94A3B8] hover:bg-white/5 hover:text-[#F4F6FB] transition-colors focus-visible:outline-2 focus-visible:outline-[#22E58A]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-4 py-4 sm:px-6 sm:py-5">
          <div className="divide-y divide-white/[0.07]">
            {CONTROL_BINDINGS.map((row) => (
              <div
                key={row.input}
                className="flex flex-col items-start gap-1 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <span className="font-mono text-xs font-semibold text-[#22E58A] shrink-0">
                  {row.input}
                </span>
                <span className="text-left sm:text-right text-sm text-[#CBD5E1]">
                  {row.action}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-md border border-white/[0.08] bg-[#0B0D12] p-3.5 text-xs leading-relaxed text-[#94A3B8]">
            Rapid kills raise your{' '}
            <span className="font-mono font-semibold text-[#22E58A]">
              Combo Multiplier
            </span>{' '}
            up to 8x and charge{' '}
            <span className="font-mono font-semibold text-[#FDE047]">
              Overdrive Surge
            </span>{' '}
            automatically at 100%. Extra interceptor life awarded every{' '}
            <span className="font-mono font-semibold text-[#F4F6FB] tabular-nums">
              12,000
            </span>{' '}
            points; Overclock mode applies a{' '}
            <span className="font-mono font-semibold text-[#F5A623] tabular-nums">
              1.25x
            </span>{' '}
            score multiplier.
          </div>
        </div>

        <div className="shrink-0 flex justify-end border-t border-white/[0.08] px-4 py-3 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-md bg-[#1E2432] px-4 text-xs font-semibold text-[#F4F6FB] hover:bg-[#283042] transition-colors focus-visible:outline-2 focus-visible:outline-[#22E58A]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
