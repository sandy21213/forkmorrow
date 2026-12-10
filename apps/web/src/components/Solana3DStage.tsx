'use client';

import React, { useRef } from 'react';
import { motion, useMotionValue, useSpring } from 'framer-motion';

/**
 * Flat geometric dot-grid backdrop (zero CSS gradients).
 */
export function SolanaBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden fm-dot-bg opacity-65"
    />
  );
}

/**
 * Crisp arcade-poster card with optional subtle tilt and solid offset shadow (zero gradients).
 */
export function Tilt3DCard({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
  glowColor?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);

  const rotateX = useSpring(rawX, { stiffness: 260, damping: 24 });
  const rotateY = useSpring(rawY, { stiffness: 260, damping: 24 });

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    rawX.set((0.5 - py) * 5);
    rawY.set((px - 0.5) * 6);
  };

  const handleLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        rotateX,
        rotateY,
        transformPerspective: 1000,
      }}
      className={`relative rounded-2xl border border-[#2B3340] bg-[#1A2029] shadow-[5px_5px_0_0_#080B10] transition-colors ${className}`}
    >
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}

/**
 * Flat geometric fork emblem that shifts solid fill color by active scenario.
 */
export function Multiverse3DOrb({
  mode,
}: {
  mode: 'REALITY' | 'SKIP' | 'SCALE_50';
}) {
  const ringClass =
    mode === 'REALITY'
      ? 'border-[#EDEDE4]'
      : mode === 'SCALE_50'
        ? 'border-[#8C80FF]'
        : 'border-[#BDFF69]';

  const coreFill =
    mode === 'REALITY'
      ? 'bg-[#EDEDE4]'
      : mode === 'SCALE_50'
        ? 'bg-[#8C80FF]'
        : 'bg-[#BDFF69]';

  return (
    <div
      aria-hidden="true"
      className="relative h-16 w-16 sm:h-20 sm:w-20 shrink-0 flex items-center justify-center"
    >
      <div
        className={`absolute inset-0 rounded-full border-2 border-dashed ${ringClass} spin-slow`}
      />
      <div className="absolute inset-2 rounded-full border-2 border-[#34354A]" />
      <motion.div
        key={mode}
        initial={{ scale: 0.8, rotate: 45 }}
        animate={{ scale: 1, rotate: 45 }}
        transition={{ type: 'spring', stiffness: 360, damping: 22 }}
        className={`h-7 w-7 sm:h-8 sm:w-8 rounded-lg border-2 border-[#101018] ${coreFill} shadow-[3px_3px_0_0_#101018]`}
      />
    </div>
  );
}
