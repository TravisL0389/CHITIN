'use client';

import { useEffect, useRef } from 'react';
import { bestiary3DStudio } from '@/lib/bestiary-3d-studio';
import { BestiaryEntry } from '@/types/game';

interface BestiaryPreviewCanvasProps {
  entityId: BestiaryEntry['id'];
}

export default function BestiaryPreviewCanvas({
  entityId,
}: BestiaryPreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 64;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    const unsubscribe = bestiary3DStudio.subscribe(
      entityId,
      canvas,
      reducedMotion
    );
    return unsubscribe;
  }, [entityId]);

  return (
    <canvas
      ref={canvasRef}
      width={128}
      height={128}
      aria-hidden="true"
      className="h-16 w-16 shrink-0 rounded-md border border-white/10 bg-[#090D16]"
    />
  );
}
