'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { RealityNode3D, RealitySceneLayout } from '@/lib/reality-layout';
import { useTheme } from './ThemeProvider';

interface ProjectedPoint {
  node: RealityNode3D;
  sx: number;
  sy: number;
  depth: number;
  scale: number;
}

function projectPoint(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  camX: number,
  camY: number,
  zoom: number,
  width: number,
  height: number
): { sx: number; sy: number; depth: number; scale: number } {
  const tx = x - camX;
  const ty = y - camY;
  const tz = z;

  // Rotate around Y (yaw)
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const rx = tx * cosY - tz * sinY;
  const rz1 = tx * sinY + tz * cosY;

  // Rotate around X (pitch)
  const cosX = Math.cos(pitch);
  const sinX = Math.sin(pitch);
  const ry = ty * cosX - rz1 * sinX;
  const rz = ty * sinX + rz1 * cosX;

  const cameraDist = 11.5 / Math.max(0.35, zoom);
  const denom = Math.max(2.2, cameraDist + rz);
  const fovScale = Math.min(width, height) * 0.72;
  const scale = fovScale / denom;

  return {
    sx: width / 2 + rx * scale,
    sy: height / 2 - ry * scale,
    depth: rz,
    scale,
  };
}

function hexToRgbNorm(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function RealityExplorerCanvas({
  layout,
  selectedBranchId,
  selectedEventSeq,
  fitTrigger,
  hideAfterSeq = null,
  divergenceHighlightSeqs = null,
  onSelectNode,
}: {
  layout: RealitySceneLayout;
  selectedBranchId: string;
  selectedEventSeq: number;
  fitTrigger: number;
  hideAfterSeq?: number | null;
  divergenceHighlightSeqs?: Set<number> | null;
  onSelectNode: (branchId: string, sequenceIndex: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement>(null);
  const [webglActive, setWebglActive] = useState(true);
  const { effectiveTheme } = useTheme();
  const isLight = effectiveTheme === 'light';

  const cameraRef = useRef({
    yaw: 0.24,
    pitch: 0.22,
    camX: 0,
    camY: 0,
    zoom: 1.0,
    targetYaw: 0.24,
    targetPitch: 0.22,
    targetCamX: 0,
    targetCamY: 0,
    targetZoom: 1.0,
  });

  // Resn-inspired ghost trace of previous active branch on switch
  const prevBranchRef = useRef<string>(selectedBranchId);
  const ghostRef = useRef<{ branchId: string; alpha: number } | null>(null);
  const projectedRef = useRef<ProjectedPoint[]>([]);
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number; moved: boolean }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });

  // Trigger ghost trace & gentle camera framing when branch or selected event changes
  useEffect(() => {
    if (prevBranchRef.current && prevBranchRef.current !== selectedBranchId) {
      ghostRef.current = { branchId: prevBranchRef.current, alpha: 0.72 };
      prevBranchRef.current = selectedBranchId;
    }
    const targetNode = layout.nodes.find(
      (n) => n.branchId === selectedBranchId && n.sequenceIndex === selectedEventSeq
    );
    if (targetNode) {
      cameraRef.current.targetCamX = targetNode.x * 0.35;
      cameraRef.current.targetCamY = targetNode.y * 0.35;
    }
  }, [selectedBranchId, selectedEventSeq, layout]);

  // Fit all branches on explicit trigger
  useEffect(() => {
    const cx = (layout.bounds.minX + layout.bounds.maxX) / 2;
    const cy = (layout.bounds.minY + layout.bounds.maxY) / 2;
    cameraRef.current.targetCamX = cx;
    cameraRef.current.targetCamY = cy;
    cameraRef.current.targetYaw = 0.24;
    cameraRef.current.targetPitch = 0.22;
    cameraRef.current.targetZoom = 1.0;
  }, [fitTrigger, layout.bounds]);

  useEffect(() => {
    const container = containerRef.current;
    const glCanvas = glCanvasRef.current;
    const hudCanvas = hudCanvasRef.current;
    if (!container || !glCanvas || !hudCanvas) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let isVisible = true;
    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    observer.observe(container);

    // Initialize lightweight WebGL backdrop & 3D spatial anchor grid (flat shaded, zero gradients)
    let gl: WebGLRenderingContext | null = null;
    let glProgram: WebGLProgram | null = null;
    let glBuffer: WebGLBuffer | null = null;

    try {
      gl = glCanvas.getContext('webgl', { antialias: true, alpha: true });
      if (!gl) {
        setWebglActive(false);
      } else {
        const vsSrc = `
          attribute vec2 aPos;
          void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
        `;
        const fsSrc = `
          precision mediump float;
          uniform vec3 uColor;
          void main() { gl_FragColor = vec4(uColor, 1.0); }
        `;
        const compile = (type: number, src: string) => {
          const s = gl!.createShader(type)!;
          gl!.shaderSource(s, src);
          gl!.compileShader(s);
          return s;
        };
        const vs = compile(gl.VERTEX_SHADER, vsSrc);
        const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
        glProgram = gl.createProgram()!;
        gl.attachShader(glProgram, vs);
        gl.attachShader(glProgram, fs);
        gl.linkProgram(glProgram);
        gl.deleteShader(vs);
        gl.deleteShader(fs);

        glBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, glBuffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
          gl.STATIC_DRAW
        );
      }
    } catch {
      setWebglActive(false);
      gl = null;
    }

    let rafId = 0;
    const renderFrame = () => {
      if (!isVisible || document.hidden) {
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }

      const rect = container.getBoundingClientRect();
      const width = Math.max(280, Math.floor(rect.width));
      const height = Math.max(260, Math.floor(rect.height));
      const isMobile = width < 640;
      const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2);

      if (glCanvas.width !== Math.floor(width * dpr) || glCanvas.height !== Math.floor(height * dpr)) {
        glCanvas.width = Math.floor(width * dpr);
        glCanvas.height = Math.floor(height * dpr);
        hudCanvas.width = Math.floor(width * dpr);
        hudCanvas.height = Math.floor(height * dpr);
      }

      const cam = cameraRef.current;
      const lerp = reducedMotion ? 1 : 0.14;
      cam.yaw += (cam.targetYaw - cam.yaw) * lerp;
      cam.pitch += (cam.targetPitch - cam.pitch) * lerp;
      cam.camX += (cam.targetCamX - cam.camX) * lerp;
      cam.camY += (cam.targetCamY - cam.camY) * lerp;
      cam.zoom += (cam.targetZoom - cam.zoom) * lerp;

      if (ghostRef.current) {
        ghostRef.current.alpha = reducedMotion ? 0 : Math.max(0, ghostRef.current.alpha - 0.016);
        if (ghostRef.current.alpha <= 0.01) ghostRef.current = null;
      }

      const bgHex = isLight ? '#EDEDE4' : '#080B10';
      const gridStroke = isLight ? 'rgba(138, 136, 122, 0.35)' : 'rgba(43, 51, 64, 0.55)';
      const nodeBgHex = isLight ? '#FFFFFF' : '#1A2029';
      const labelHex = isLight ? '#080B10' : '#EDEDE4';
      const mutedHex = isLight ? '#4A5260' : '#89919E';

      const mapColorForTheme = (hex: string): string => {
        if (!isLight) return hex;
        if (hex.toUpperCase() === '#EDEDE4') return '#080B10';
        if (hex.toUpperCase() === '#BDFF69') return '#2B5E00';
        if (hex.toUpperCase() === '#8C80FF') return '#4338CA';
        if (hex.toUpperCase() === '#FF7657') return '#B43218';
        return hex;
      };

      // 1. Flat WebGL clear (zero gradients)
      if (gl && glProgram && glBuffer) {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        const [r, g, b] = hexToRgbNorm(bgHex);
        gl.clearColor(r, g, b, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }

      // 2. Crisp 3D-projected geometry on overlay 2D canvas
      const ctx = hudCanvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);
        if (!gl) {
          ctx.fillStyle = bgHex;
          ctx.fillRect(0, 0, width, height);
        }

        // Subtle 3D architectural floor grid (flat lines)
        ctx.strokeStyle = gridStroke;
        ctx.lineWidth = 1;
        for (let gx = -6; gx <= 6; gx += 2) {
          const p1 = projectPoint(gx, -3.5, -4, cam.yaw, cam.pitch, cam.camX, cam.camY, cam.zoom, width, height);
          const p2 = projectPoint(gx, -3.5, 4, cam.yaw, cam.pitch, cam.camX, cam.camY, cam.zoom, width, height);
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.stroke();
        }
        for (let gz = -4; gz <= 4; gz += 2) {
          const p1 = projectPoint(-6, -3.5, gz, cam.yaw, cam.pitch, cam.camX, cam.camY, cam.zoom, width, height);
          const p2 = projectPoint(6, -3.5, gz, cam.yaw, cam.pitch, cam.camX, cam.camY, cam.zoom, width, height);
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.stroke();
        }

        const projectedMap = new Map<string, ProjectedPoint>();
        const projectedList: ProjectedPoint[] = layout.nodes.map((node) => {
          const p = projectPoint(
            node.x,
            node.y,
            node.z,
            cam.yaw,
            cam.pitch,
            cam.camX,
            cam.camY,
            cam.zoom,
            width,
            height
          );
          const item: ProjectedPoint = { node, ...p };
          projectedMap.set(node.key, item);
          return item;
        });
        projectedRef.current = projectedList;

        // Draw chronological & causal edges
        for (const edge of layout.edges) {
          const a = projectedMap.get(edge.fromKey);
          const b = projectedMap.get(edge.toKey);
          if (!a || !b) continue;

          const isSelectedBranch = edge.branchId === selectedBranchId;
          const isMaskedPostFork =
            isSelectedBranch &&
            hideAfterSeq !== null &&
            (a.node.sequenceIndex > hideAfterSeq || b.node.sequenceIndex > hideAfterSeq);
          if (isMaskedPostFork && edge.kind === 'CAUSAL_DEPENDENCY') continue;

          const isGhostBranch = ghostRef.current?.branchId === edge.branchId;
          ctx.save();
          ctx.strokeStyle = isMaskedPostFork ? mutedHex : mapColorForTheme(edge.color);
          ctx.lineWidth = edge.kind === 'CAUSAL_DEPENDENCY' ? 2.2 : isSelectedBranch ? 3 : 1.5;
          ctx.globalAlpha = isMaskedPostFork
            ? 0.4
            : isSelectedBranch
              ? 1
              : isGhostBranch
                ? (ghostRef.current?.alpha ?? 0.35)
                : 0.34;
          if (isMaskedPostFork || edge.dashed || edge.kind === 'CAUSAL_DEPENDENCY') {
            ctx.setLineDash(edge.kind === 'CAUSAL_DEPENDENCY' ? [4, 4] : [7, 5]);
          }
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          if (edge.kind === 'CAUSAL_DEPENDENCY') {
            const mx = (a.sx + b.sx) / 2;
            const my = Math.min(a.sy, b.sy) - 28;
            ctx.quadraticCurveTo(mx, my, b.sx, b.sy);
          } else {
            ctx.lineTo(b.sx, b.sy);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Depth-sort nodes back-to-front
        const sortedNodes = [...projectedList].sort((a, b) => b.depth - a.depth);
        for (const item of sortedNodes) {
          const { node, sx, sy } = item;
          const isSelectedBranch = node.branchId === selectedBranchId;
          const isMaskedNode =
            isSelectedBranch && hideAfterSeq !== null && node.sequenceIndex > hideAfterSeq;
          const isDimmedByDivergence =
            isSelectedBranch &&
            divergenceHighlightSeqs !== null &&
            !divergenceHighlightSeqs.has(node.sequenceIndex);
          const isActiveNode = isSelectedBranch && node.sequenceIndex === selectedEventSeq;
          const radius = isActiveNode ? 11 : isSelectedBranch ? 8.5 : 6.5;

          const drawColor = isMaskedNode ? mutedHex : mapColorForTheme(node.color);
          const activeFill = isMaskedNode ? mutedHex : isLight && node.color.toUpperCase() === '#BDFF69' ? '#BDFF69' : drawColor;
          const drawShape = isMaskedNode ? 'CIRCLE' : node.shape;

          ctx.save();
          ctx.globalAlpha = isDimmedByDivergence ? 0.22 : isSelectedBranch ? 1 : 0.45;
          ctx.fillStyle = isActiveNode ? activeFill : nodeBgHex;
          ctx.strokeStyle = drawColor;
          ctx.lineWidth = isActiveNode ? 3 : 2;

          if (drawShape === 'DIAMOND') {
            ctx.beginPath();
            ctx.moveTo(sx, sy - radius - 1);
            ctx.lineTo(sx + radius + 1, sy);
            ctx.lineTo(sx, sy + radius + 1);
            ctx.lineTo(sx - radius - 1, sy);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else if (drawShape === 'OCTAGON') {
            const r = radius + 1;
            const k = r * 0.42;
            ctx.beginPath();
            ctx.moveTo(sx - k, sy - r);
            ctx.lineTo(sx + k, sy - r);
            ctx.lineTo(sx + r, sy - k);
            ctx.lineTo(sx + r, sy + k);
            ctx.lineTo(sx + k, sy + r);
            ctx.lineTo(sx - k, sy + r);
            ctx.lineTo(sx - r, sy + k);
            ctx.lineTo(sx - r, sy - k);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(sx, sy, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          if (isSelectedBranch) {
            ctx.fillStyle = isMaskedNode ? mutedHex : labelHex;
            ctx.font = '600 10px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(isMaskedNode ? '?' : `#${node.sequenceIndex + 1}`, sx, sy - radius - 7);
          }
          ctx.restore();
        }
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      if (gl) {
        if (glBuffer) gl.deleteBuffer(glBuffer);
        if (glProgram) gl.deleteProgram(glProgram);
      }
    };
  }, [layout, selectedBranchId, selectedEventSeq, hideAfterSeq, divergenceHighlightSeqs, isLight]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY, moved: false };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    cameraRef.current.targetYaw += dx * 0.008;
    cameraRef.current.targetPitch = Math.max(
      -0.75,
      Math.min(0.85, cameraRef.current.targetPitch + dy * 0.008)
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved || !hudCanvasRef.current) return;

    const rect = hudCanvasRef.current.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    let closest: ProjectedPoint | null = null;
    let bestDist = 28;
    for (const item of projectedRef.current) {
      const dist = Math.hypot(item.sx - px, item.sy - py);
      if (dist < bestDist) {
        bestDist = dist;
        closest = item;
      }
    }
    if (closest) {
      const isMasked =
        closest.node.branchId === selectedBranchId &&
        hideAfterSeq !== null &&
        closest.node.sequenceIndex > hideAfterSeq;
      if (!isMasked) {
        onSelectNode(closest.node.branchId, closest.node.sequenceIndex);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
      className="relative h-full w-full cursor-grab active:cursor-grabbing select-none touch-none overflow-hidden bg-fm-page"
      role="img"
      aria-label="Interactive 3D timeline of recorded and counterfactual Solana branches"
    >
      <canvas ref={glCanvasRef} className="absolute inset-0 h-full w-full" />
      <canvas ref={hudCanvasRef} className="absolute inset-0 h-full w-full" />
      {!webglActive && (
        <span className="sr-only">2D fallback spatial canvas active</span>
      )}
    </div>
  );
}
