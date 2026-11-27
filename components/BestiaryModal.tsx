'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';
import { BESTIARY_ENTRIES } from '@/data/bestiary';
import BestiaryPreviewCanvas from '@/components/BestiaryPreviewCanvas';

interface BestiaryModalProps {
  open: boolean;
  onClose: () => void;
}

export default function BestiaryModal({ open, onClose }: BestiaryModalProps) {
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
      aria-labelledby="bestiary-title"
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-black/84 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-2xl max-h-[88dvh] flex-col overflow-hidden rounded-lg border border-white/10 bg-[#12161F] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-white/[0.08] px-4 py-3.5 sm:px-6 sm:py-4">
          <div>
            <h2
              id="bestiary-title"
              className="font-display text-2xl font-bold tracking-tight text-[#F4F6FB]"
            >
              Field Guide & Scoring
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-[#94A3B8]">
              Threat silhouettes, point values, and tactical counters.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Field Guide"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-white/10 text-[#94A3B8] hover:bg-white/5 hover:text-[#F4F6FB] transition-colors focus-visible:outline-2 focus-visible:outline-[#22E58A]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-4 py-4 sm:px-6 sm:py-5">
          <div className="divide-y divide-white/[0.07]">
            {BESTIARY_ENTRIES.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col sm:flex-row items-start gap-4 py-4 first:pt-0 last:pb-0"
              >
                <BestiaryPreviewCanvas entityId={entry.id} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h3 className="text-base font-semibold text-[#F4F6FB]">
                      {entry.name}
                    </h3>
                    <span
                      className="font-mono text-xs font-medium tabular-nums"
                      style={{ color: entry.accentColor }}
                    >
                      {entry.points}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-[#8B95A7]">
                    <span>{entry.classification}</span>
                    <span aria-hidden="true">·</span>
                    <span>{entry.threatLevel}</span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-[#CBD5E1]">
                    {entry.behavior}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#94A3B8]">
                    Tactic: {entry.tactic}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="shrink-0 flex justify-end border-t border-white/[0.08] px-4 py-3 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-md bg-[#1E2432] px-4 text-xs font-semibold text-[#F4F6FB] hover:bg-[#283042] transition-colors focus-visible:outline-2 focus-visible:outline-[#22E58A]"
          >
            Close Guide
          </button>
        </div>
      </div>
    </div>
  );
}
