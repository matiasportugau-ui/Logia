import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useGesture } from '@use-gesture/react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  Lock,
  Magnet,
  Maximize2,
  Merge,
  Minus,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  invertProfileSpec,
  mirrorProfileSpec,
  solveProfileGeometry,
} from '../domain/geometry';
import type {
  CanonicalGeometryResult,
  MeasurementMode,
  Point2D,
  ProfileSpec,
} from '../domain/types';
import { DraftingDeskBench, type DeskCameraStage } from './DraftingDeskBench';
import { CadLeftToolDock } from './CadLeftToolDock';
import {
  CAD_CURSOR_COMPAS,
  CAD_CURSOR_GOMA_REDO,
  CAD_CURSOR_GOMA_UNDO,
  CAD_CURSOR_GRAFO,
} from '../utils/cadCursors';

type CadViewMode = 'sidebar' | 'bench';

function fmtUy(n: number, dec = 1): string {
  return new Intl.NumberFormat('es-UY', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(n);
}

function normalizeDeg(deg: number): number {
  let d = deg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/** Real vector thumbnail derived from the canonical geometry engine (never placeholder art). */
export const TemplateThumbnailSvg: React.FC<{
  spec: ProfileSpec;
  className?: string;
  strokeColor?: string;
}> = ({ spec, className = 'w-16 h-12', strokeColor }) => {
  const geo = useMemo(() => solveProfileGeometry(spec), [spec]);

  if (!geo.valid || geo.centerline.length < 2) {
    return (
      <svg viewBox="0 0 80 60" className={className} aria-hidden="true">
        <rect x="2" y="2" width="76" height="56" rx="4" fill="#F1F5F9" stroke="#CBD5E1" />
      </svg>
    );
  }

  const pad = Math.max(geo.bounds.width, geo.bounds.height) * 0.22 + 6;
  const vbMinX = geo.bounds.minX - pad;
  const vbMinY = -geo.bounds.maxY - pad;
  const vbW = geo.bounds.width + pad * 2;
  const vbH = geo.bounds.height + pad * 2;
  const strokeW = Math.max(geo.bounds.width, geo.bounds.height) * 0.055;

  const pointsAttr = geo.centerline.map((p) => `${p.x.toFixed(2)},${(-p.y).toFixed(2)}`).join(' ');

  return (
    <svg viewBox={`${vbMinX} ${vbMinY} ${vbW} ${vbH}`} className={className} aria-hidden="true">
      {strokeColor && (
        <polyline
          points={pointsAttr}
          fill="none"
          stroke="#0F172A"
          strokeWidth={strokeW * 1.45}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      <polyline
        points={pointsAttr}
        fill="none"
        stroke={strokeColor || '#0F172A'}
        strokeWidth={strokeColor ? strokeW * 0.9 : strokeW}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={geo.centerline[0].x}
        cy={-geo.centerline[0].y}
        r={strokeW * 0.85}
        fill="#1D4ED8"
      />
    </svg>
  );
};

/**
 * Dead-level 3D Liquid Glass / Planning wireframe extrusion derived from
 * the canonical geometry engine. Horizontal legs remain strictly horizontal (0° tilt)
 * and vertical legs strictly plumb, with realistic macOS-inspired translucent glass
 * gradients, specular Fresnel highlights, hollow X-Ray interior ribs, and soft ground sheen.
 */
export const Template3DXRaySvg: React.FC<{
  spec: ProfileSpec;
  className?: string;
  active?: boolean;
}> = ({ spec, className = 'w-full h-full', active = false }) => {
  const uid = useId().replace(/:/g, '');
  const geo = useMemo(() => solveProfileGeometry(spec), [spec]);

  if (!geo.valid || geo.segments.length < 1) {
    return (
      <svg viewBox="0 0 120 72" className={className} aria-hidden="true">
        <rect x="4" y="4" width="112" height="64" rx="6" fill="#F1F5F9" stroke="#CBD5E1" />
      </svg>
    );
  }

  // Extract ordered corner points of the cross-section centerline
  const corners: Point2D[] = [
    geo.segments[0].startPoint,
    ...geo.segments.map((s) => s.endPoint),
  ];

  const cx = (geo.bounds.minX + geo.bounds.maxX) / 2;
  const cy = (geo.bounds.minY + geo.bounds.maxY) / 2;
  const maxDim = Math.max(geo.bounds.width, geo.bounds.height, 40);
  const depth = maxDim * 0.92;

  // True level 3D cabinet projection: ZERO horizontal tilt (sy depends ONLY on y and z)
  // Horizontal flanges stay 100% level; vertical webs stay 100% plumb.
  const project = (x: number, y: number, z: number) => ({
    x: x - cx + z * 0.56,
    y: -(y - cy) - z * 0.34,
  });

  const frontPts = corners.map((p) => project(p.x, p.y, 0));
  const backPts = corners.map((p) => project(p.x, p.y, depth));
  const allPts = [...frontPts, ...backPts];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of allPts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const widthSpan = Math.max(maxX - minX, 24);
  const heightSpan = Math.max(maxY - minY, 24);
  const span = Math.max(widthSpan, heightSpan);
  const padX = widthSpan * 0.1 + span * 0.06;
  const padTop = heightSpan * 0.1 + span * 0.05;
  const padBottom = heightSpan * 0.16 + span * 0.07;

  const vbMinX = minX - padX;
  const vbMinY = minY - padTop;
  const vbW = widthSpan + padX * 2;
  const vbH = heightSpan + padTop + padBottom;

  const frontStrokeW = span * 0.025;
  const rimStrokeW = span * 0.013;
  const ribStrokeW = span * 0.012;
  const dash = `${(span * 0.036).toFixed(2)} ${(span * 0.028).toFixed(2)}`;

  // Build painter-sorted faces (back/top/lower-priority faces first so front glass refracts cleanly)
  const faces = frontPts.slice(0, -1).map((f0, idx) => {
    const f1 = frontPts[idx + 1];
    const b1 = backPts[idx + 1];
    const b0 = backPts[idx];
    const dx = corners[idx + 1].x - corners[idx].x;
    const dy = corners[idx + 1].y - corners[idx].y;
    const isHorizontal = Math.abs(dx) >= Math.abs(dy);
    const avgY = (f0.y + f1.y + b0.y + b1.y) / 4;
    const avgX = (f0.x + f1.x + b0.x + b1.x) / 4;
    const quad = `${f0.x.toFixed(2)},${f0.y.toFixed(2)} ${f1.x.toFixed(2)},${f1.y.toFixed(
      2
    )} ${b1.x.toFixed(2)},${b1.y.toFixed(2)} ${b0.x.toFixed(2)},${b0.y.toFixed(2)}`;
    // Specular highlight diagonal sheen strip across upper 42% of each glass panel
    const m0x = f0.x + (b0.x - f0.x) * 0.44;
    const m0y = f0.y + (b0.y - f0.y) * 0.44;
    const m1x = f1.x + (b1.x - f1.x) * 0.44;
    const m1y = f1.y + (b1.y - f1.y) * 0.44;
    const sheenQuad = `${f0.x.toFixed(2)},${f0.y.toFixed(2)} ${f1.x.toFixed(2)},${f1.y.toFixed(
      2
    )} ${m1x.toFixed(2)},${m1y.toFixed(2)} ${m0x.toFixed(2)},${m0y.toFixed(2)}`;
    return {
      idx,
      quad,
      sheenQuad,
      isHorizontal,
      sortKey: avgY - avgX * 0.15,
    };
  });
  faces.sort((a, b) => a.sortKey - b.sortKey);

  const frontPolyline = frontPts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  const backPolyline = backPts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');

  const shadowCx = (minX + maxX) / 2;
  const shadowCy = maxY + padBottom * 0.42;
  const shadowRx = widthSpan * 0.46;
  const shadowRy = Math.max(span * 0.05, padBottom * 0.34);

  return (
    <svg
      viewBox={`${vbMinX.toFixed(2)} ${vbMinY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`}
      preserveAspectRatio="xMidYMid meet"
      className={className}
      aria-hidden="true"
    >
      <defs>
        {/* Horizontal Liquid Glass surface: catches crisp overhead studio light */}
        <linearGradient id={`lg-h-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={active ? 0.86 : 0.78} />
          <stop offset="38%" stopColor={active ? '#BAE6FD' : '#E0F2FE'} stopOpacity={active ? 0.56 : 0.48} />
          <stop offset="100%" stopColor={active ? '#3B82F6' : '#64748B'} stopOpacity={active ? 0.24 : 0.18} />
        </linearGradient>

        {/* Vertical Liquid Glass surface: cool frosted translucent refraction */}
        <linearGradient id={`lg-v-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F0F9FF" stopOpacity={active ? 0.68 : 0.58} />
          <stop offset="48%" stopColor={active ? '#93C5FD' : '#CBD5E1'} stopOpacity={active ? 0.38 : 0.32} />
          <stop offset="100%" stopColor={active ? '#1D4ED8' : '#334155'} stopOpacity={active ? 0.22 : 0.16} />
        </linearGradient>

        {/* Specular liquid glass highlight gloss */}
        <linearGradient id={`lg-sheen-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.62} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.0} />
        </linearGradient>

        {/* Grounded level contact shadow */}
        <radialGradient id={`lg-shadow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#0F172A" stopOpacity={active ? 0.16 : 0.11} />
          <stop offset="70%" stopColor="#1E293B" stopOpacity={0.04} />
          <stop offset="100%" stopColor="#1E293B" stopOpacity={0} />
        </radialGradient>
      </defs>

      {/* Subtle grounded shadow ellipse keeping the profile anchored and level */}
      <ellipse cx={shadowCx} cy={shadowCy} rx={shadowRx} ry={shadowRy} fill={`url(#lg-shadow-${uid})`} />

      {/* Back X-Ray contour visible through the translucent Liquid Glass */}
      <polyline
        points={backPolyline}
        fill="none"
        stroke={active ? '#60A5FA' : '#94A3B8'}
        strokeOpacity={0.65}
        strokeWidth={ribStrokeW}
        strokeDasharray={dash}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Painter-sorted Liquid Glass translucent panels + specular gloss */}
      {faces.map((face) => (
        <g key={`lg-face-${face.idx}`}>
          <polygon
            points={face.quad}
            fill={`url(#${face.isHorizontal ? `lg-h-${uid}` : `lg-v-${uid}`})`}
            stroke={active ? '#60A5FA' : '#94A3B8'}
            strokeOpacity={0.32}
            strokeWidth={ribStrokeW * 0.7}
            strokeLinejoin="round"
          />
          <polygon points={face.sheenQuad} fill={`url(#lg-sheen-${uid})`} />
        </g>
      ))}

      {/* Longitudinal glass fold edges (crisp refracted ribs front-to-back) */}
      {frontPts.map((fp, idx) => {
        const bp = backPts[idx];
        const isOuterEdge = idx === 0 || idx === frontPts.length - 1;
        return (
          <g key={`lg-rib-${idx}`}>
            <line
              x1={fp.x}
              y1={fp.y}
              x2={bp.x}
              y2={bp.y}
              stroke="#FFFFFF"
              strokeOpacity={isOuterEdge ? 0.82 : 0.45}
              strokeWidth={ribStrokeW * 1.45}
              strokeLinecap="round"
            />
            <line
              x1={fp.x}
              y1={fp.y}
              x2={bp.x}
              y2={bp.y}
              stroke={active ? '#2563EB' : '#475569'}
              strokeOpacity={isOuterEdge ? 0.68 : 0.44}
              strokeWidth={isOuterEdge ? ribStrokeW * 1.05 : ribStrokeW * 0.85}
              strokeDasharray={isOuterEdge ? undefined : dash}
              strokeLinecap="round"
            />
          </g>
        );
      })}

      {/* Luminous macOS Liquid Glass white inner rim + crisp foreground profile edge */}
      <polyline
        points={frontPolyline}
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity={0.9}
        strokeWidth={frontStrokeW * 1.55}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points={frontPolyline}
        fill="none"
        stroke={active ? '#1D4ED8' : '#1E293B'}
        strokeOpacity={0.88}
        strokeWidth={frontStrokeW}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Crisp specular glass highlight dots on foreground fold vertices */}
      {frontPts.map((fp, idx) => (
        <circle
          key={`lg-node-${idx}`}
          cx={fp.x}
          cy={fp.y}
          r={rimStrokeW * 1.15}
          fill="#FFFFFF"
          stroke={active ? '#1D4ED8' : '#3B82F6'}
          strokeWidth={rimStrokeW * 0.72}
        />
      ))}
    </svg>
  );
};

type PrecisionStepMm = 1 | 5 | 10;

interface DragVertexState {
  /** 0 = Punto A (start vertex), 1..segments.length = seg[idx-1].endPoint */
  vertexIdx: number;
  startHeadingDeg: number;
  prevSegHeadingDeg: number | null;
  nextSegHeadingDeg: number | null;
  frozenBounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    height: number;
  };
  gripOffset: Point2D;
  liveLengthMm: number;
  liveTurnDeg: number;
  shiftActive: boolean;
}

interface CadSection2DEditorProps {
  spec: ProfileSpec;
  geo: CanonicalGeometryResult;
  materialColorHex: string;
  profileName?: string;
  selectedSegmentIdx: number | null;
  selectedBendIdx: number | null;
  onSelectSegment: (idx: number | null) => void;
  onSelectBend: (idx: number | null) => void;
  onAddSegmentByPoint: (lengthMm: number, turnDeg: number) => void;
  onUpdateSpec?: (next: ProfileSpec, pushUndo?: boolean) => void;
  onPushUndo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onRemoveLast?: () => void;
  onApproveAndNext?: () => void;
}

export const CadSection2DEditor: React.FC<CadSection2DEditorProps> = ({
  spec,
  geo,
  materialColorHex,
  profileName = 'Perfil a medida',
  selectedSegmentIdx,
  selectedBendIdx,
  onSelectSegment,
  onSelectBend,
  onAddSegmentByPoint,
  onUpdateSpec,
  onPushUndo,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onRemoveLast,
  onApproveAndNext,
}) => {
  const draftingUid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const gestureContainerRef = useRef<HTMLDivElement | null>(null);
  const activePointersRef = useRef<Set<number>>(new Set());
  const lastTapVertexRef = useRef<{ vIdx: number; time: number } | null>(null);
  const dragStartClientRef = useRef<{ x: number; y: number; vertexIdx: number; moved: boolean } | null>(null);
  const lastDrawPointRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lockNoticeTimerRef = useRef<number | null>(null);
  const eraserTimerRef = useRef<number | null>(null);
  const approveTimerRef = useRef<number | null>(null);
  const exitRightTimerRef = useRef<number | null>(null);
  const exitCompleteTimerRef = useRef<number | null>(null);
  const wheelHintTimerRef = useRef<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [drawMode, setDrawMode] = useState(false);
  const [drawOrigin, setDrawOrigin] = useState<'A' | 'B'>('B');
  const [selectedStartPoint, setSelectedStartPoint] = useState(false);
  const [precisionStepMm, setPrecisionStepMm] = useState<PrecisionStepMm>(5); // Default 0.5 cm = 5 mm
  const [angleSnap5, setAngleSnap5] = useState(true); // On-screen 5° snap toggle (vital for phones without Shift)
  const [hoverWorld, setHoverWorld] = useState<Point2D | null>(null);
  const [shiftHeld, setShiftHeld] = useState(false);
  const [dragVertex, setDragVertex] = useState<DragVertexState | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [eraserFlash, setEraserFlash] = useState<'undo' | 'redo' | null>(null);
  const [isStamping, setIsStamping] = useState(false);
  const [wheelHintVisible, setWheelHintVisible] = useState(false);
  const [benchViewMode, setBenchViewMode] = useState<CadViewMode>(() => {
    try {
      const saved = window.localStorage.getItem('bmc_cad_view_mode');
      return saved === 'bench' ? 'bench' : 'sidebar';
    } catch {
      return 'sidebar';
    }
  });
  const handleChangeViewMode = (mode: CadViewMode) => {
    setBenchViewMode(mode);
    try {
      window.localStorage.setItem('bmc_cad_view_mode', mode);
    } catch {
      // ignore storage failure
    }
    window.dispatchEvent(new CustomEvent('lurgia:cad-mode-changed', { detail: { mode } }));
  };

  useEffect(() => {
    const handler = (ev: Event) => {
      const mode = (ev as CustomEvent<{ mode?: CadViewMode }>).detail?.mode;
      if (mode === 'sidebar' || mode === 'bench') {
        handleChangeViewMode(mode);
      }
    };
    window.addEventListener('lurgia:set-cad-view-mode', handler);
    return () => window.removeEventListener('lurgia:set-cad-view-mode', handler);
  }, []);
  const [cameraStage, setCameraStage] = useState<DeskCameraStage>(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return reduced ? 'overview' : 'entering';
  });

  const focusCameraOnSheet = () => {
    setCameraStage((prev) =>
      prev === 'exiting-pullback' || prev === 'exiting-right' ? prev : 'focused'
    );
  };

  const exitFocusToOverview = () => {
    setCameraStage((prev) =>
      prev === 'exiting-pullback' || prev === 'exiting-right' ? prev : 'overview'
    );
  };

  const triggerWheelHint = () => {
    setWheelHintVisible(true);
    if (wheelHintTimerRef.current !== null) {
      window.clearTimeout(wheelHintTimerRef.current);
    }
    wheelHintTimerRef.current = window.setTimeout(() => {
      wheelHintTimerRef.current = null;
      setWheelHintVisible(false);
    }, 1800);
  };

  // Volumetric POV desk approach when entering Step 2
  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setCameraStage('overview');
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setCameraStage((prev) => (prev === 'entering' ? 'overview' : prev));
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, []);

  const lockedSet = useMemo(
    () => new Set<number>(spec.lockedVertexIndices ?? []),
    [spec.lockedVertexIndices]
  );

  const showLockNotice = (msg: string) => {
    setLockNotice(msg);
    if (lockNoticeTimerRef.current !== null) {
      window.clearTimeout(lockNoticeTimerRef.current);
    }
    lockNoticeTimerRef.current = window.setTimeout(() => {
      lockNoticeTimerRef.current = null;
      setLockNotice(null);
    }, 1800);
  };

  const triggerEraserAction = (dir: 'undo' | 'redo') => {
    if (dir === 'undo' && (!onUndo || !canUndo)) return;
    if (dir === 'redo' && (!onRedo || !canRedo)) return;
    if (dir === 'undo') onUndo?.();
    else onRedo?.();
    setEraserFlash(dir);
    if (eraserTimerRef.current !== null) {
      window.clearTimeout(eraserTimerRef.current);
    }
    eraserTimerRef.current = window.setTimeout(() => {
      eraserTimerRef.current = null;
      setEraserFlash(null);
    }, 650);
  };

  const handleApproveSheet = () => {
    if (!onApproveAndNext || isStamping) return;
    if (!geo.valid) {
      showLockNotice('Corregí las medidas inválidas antes de aprobar el plano');
      return;
    }
    setDrawMode(false);
    setSelectedStartPoint(false);
    onSelectSegment(null);
    onSelectBend(null);
    setIsStamping(true);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (approveTimerRef.current !== null) window.clearTimeout(approveTimerRef.current);
    if (exitRightTimerRef.current !== null) window.clearTimeout(exitRightTimerRef.current);
    if (exitCompleteTimerRef.current !== null) window.clearTimeout(exitCompleteTimerRef.current);

    if (reduced) {
      approveTimerRef.current = window.setTimeout(() => {
        approveTimerRef.current = null;
        setIsStamping(false);
        onApproveAndNext();
      }, 45);
      return;
    }

    // 1. Stamp hits paper -> 2. Pull back POV onto whole desk -> 3. Glide right to Chapas
    approveTimerRef.current = window.setTimeout(() => {
      approveTimerRef.current = null;
      setCameraStage('exiting-pullback');
    }, 180);

    exitRightTimerRef.current = window.setTimeout(() => {
      exitRightTimerRef.current = null;
      setCameraStage('exiting-right');
    }, 470);

    exitCompleteTimerRef.current = window.setTimeout(() => {
      exitCompleteTimerRef.current = null;
      setIsStamping(false);
      onApproveAndNext();
    }, 790);
  };

  useEffect(() => {
    return () => {
      if (lockNoticeTimerRef.current !== null) {
        window.clearTimeout(lockNoticeTimerRef.current);
      }
      if (eraserTimerRef.current !== null) {
        window.clearTimeout(eraserTimerRef.current);
      }
      if (approveTimerRef.current !== null) {
        window.clearTimeout(approveTimerRef.current);
      }
      if (exitRightTimerRef.current !== null) {
        window.clearTimeout(exitRightTimerRef.current);
      }
      if (exitCompleteTimerRef.current !== null) {
        window.clearTimeout(exitCompleteTimerRef.current);
      }
      if (wheelHintTimerRef.current !== null) {
        window.clearTimeout(wheelHintTimerRef.current);
      }
    };
  }, []);

  const toggleVertexLock = (vIdx: number) => {
    if (!onUpdateSpec) return;
    const next = new Set<number>(spec.lockedVertexIndices ?? []);
    const willLock = !next.has(vIdx);
    if (willLock) next.add(vIdx);
    else next.delete(vIdx);
    const sorted = Array.from(next).sort((a, b) => a - b);
    onUpdateSpec(
      {
        ...spec,
        lockedVertexIndices: sorted,
      },
      true
    );
    const label =
      vIdx === 0
        ? 'Punto A'
        : vIdx === spec.segments.length
        ? 'Punto B'
        : `Pliegue B${vIdx}`;
    showLockNotice(
      willLock
        ? `${label} bloqueado · Doble clic para desbloquear`
        : `${label} desbloqueado`
    );
  };

  // Multi-touch Pinch-to-Zoom on unified sheet surface (mouse wheel handled separately for Ctrl+Wheel)
  useGesture(
    {
      onPinch: ({ offset: [scale] }) => {
        setDragVertex(null);
        setIsPanning(false);
        focusCameraOnSheet();
        setZoom(Math.min(3.5, Math.max(0.6, Number(scale.toFixed(2)))));
      },
    },
    {
      target: gestureContainerRef,
      eventOptions: { passive: false },
      pinch: { scaleBounds: { min: 0.6, max: 3.5 }, from: () => [zoom, 0] },
    }
  );

  // Ctrl/Cmd + Wheel scales the entire physical sheet (grid + ISO frame + drawing); plain wheel scrolls page cleanly
  useEffect(() => {
    const el = gestureContainerRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if (ev.ctrlKey || ev.metaKey) {
        ev.preventDefault();
        ev.stopPropagation();
        focusCameraOnSheet();
        setWheelHintVisible(false);
        setZoom((z) => {
          const factor = ev.deltaY > 0 ? 0.9 : 1.11;
          return Math.min(3.5, Math.max(0.6, Number((z * factor).toFixed(2))));
        });
      } else if (Math.abs(ev.deltaY) > 2) {
        triggerWheelHint();
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Track Shift, Escape (cut stroke or exit focus), Ctrl+Z undo, and Ctrl + '+'/'-'/'0' unified sheet zoom
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(true);
      if (e.key === 'Escape') {
        if (drawMode || dragVertex) {
          setDrawMode(false);
          setHoverWorld(null);
          setDragVertex(null);
        } else if (cameraStage === 'focused') {
          exitFocusToOverview();
        }
      }
      if (e.metaKey || e.ctrlKey) {
        if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
          e.preventDefault();
          focusCameraOnSheet();
          setZoom((z) => Math.min(3.5, Number((z * 1.18).toFixed(2))));
        } else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          setZoom((z) => Math.max(0.6, Number((z / 1.18).toFixed(2))));
        } else if (e.key === '0' || e.code === 'Numpad0') {
          e.preventDefault();
          setZoom(1);
          setPan({ x: 0, y: 0 });
          exitFocusToOverview();
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          if (onRedo && canRedo) {
            e.preventDefault();
            onRedo();
          }
        } else if (onUndo && canUndo) {
          e.preventDefault();
          onUndo();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(false);
    };
    const onGlobalPointerEnd = (e: PointerEvent) => {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size === 0) {
        setIsPanning(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerup', onGlobalPointerEnd);
    window.addEventListener('pointercancel', onGlobalPointerEnd);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerup', onGlobalPointerEnd);
      window.removeEventListener('pointercancel', onGlobalPointerEnd);
    };
  }, [onUndo, onRedo, canUndo, canRedo, drawMode, dragVertex, cameraStage]);

  const activeBounds = dragVertex ? dragVertex.frozenBounds : geo.bounds;
  const activeCameraScale =
    benchViewMode === 'sidebar'
      ? 1
      : cameraStage === 'focused'
      ? 1.14
      : cameraStage === 'entering'
      ? 0.91
      : cameraStage === 'exiting-pullback'
      ? 0.89
      : cameraStage === 'exiting-right'
      ? 0.83
      : 1;

  // Base viewBox reserves lower-right breathing room so nodes like B1 never tuck behind the ISO Cajetín
  const viewBox = useMemo(() => {
    const baseW = Math.max(activeBounds.width, 90);
    const baseH = Math.max(activeBounds.height, 90);
    const span = Math.max(baseW * 1.82, baseH * 1.88);
    const cx = (activeBounds.minX + activeBounds.maxX) / 2 + span * 0.045;
    const cy = -(activeBounds.minY + activeBounds.maxY) / 2 + span * 0.045;
    return {
      minX: cx - span * 0.65,
      minY: cy - span * 0.45,
      width: span * 1.3,
      height: span * 0.9,
      span,
    };
  }, [activeBounds]);

  const screenToCadMm = (clientX: number, clientY: number): Point2D | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    const svgX = viewBox.minX + nx * viewBox.width;
    const svgY = viewBox.minY + ny * viewBox.height;
    return { x: svgX, y: -svgY };
  };

  const snapLength = (dist: number, forceShift: boolean): number => {
    const step = forceShift ? Math.max(5, precisionStepMm) : precisionStepMm;
    return Math.max(5, Math.round(dist / step) * step);
  };

  const computeProposedDrawSegment = (target: Point2D, useShift: boolean) => {
    if (drawOrigin === 'A') {
      const firstSeg = geo.segments[0];
      if (!firstSeg) return null;
      const origin = firstSeg.startPoint;
      const dx = target.x - origin.x;
      const dy = target.y - origin.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 6) return null;
      // Segment enters old Punto A from target -> heading into A is atan2(-dy, -dx)
      const incomingHeadingDeg = (Math.atan2(-dy, -dx) * 180) / Math.PI;
      let turnAtA = normalizeDeg(firstSeg.headingDeg - incomingHeadingDeg);
      turnAtA = useShift ? Math.round(turnAtA / 5) * 5 : Math.round(turnAtA);
      if (Math.abs(turnAtA) < 5) turnAtA = turnAtA >= 0 ? 15 : -15;
      if (Math.abs(turnAtA) >= 175) turnAtA = turnAtA >= 0 ? 135 : -135;
      const snappedStartHeadingDeg = normalizeDeg(firstSeg.headingDeg - turnAtA);
      const outwardRad = ((snappedStartHeadingDeg + 180) * Math.PI) / 180;
      const snappedLen = snapLength(dist, useShift);
      return {
        origin,
        end: {
          x: origin.x + Math.cos(outwardRad) * snappedLen,
          y: origin.y + Math.sin(outwardRad) * snappedLen,
        },
        lengthMm: snappedLen,
        turnDeg: turnAtA,
        startHeadingDeg: snappedStartHeadingDeg,
      };
    }

    const lastSeg = geo.segments[geo.segments.length - 1];
    if (!lastSeg) return null;
    const origin = lastSeg.endPoint;
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 6) return null;
    const newHeadingDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    let delta = normalizeDeg(newHeadingDeg - lastSeg.headingDeg);
    if (useShift) {
      delta = Math.round(delta / 5) * 5;
    } else {
      delta = Math.round(delta);
    }
    if (Math.abs(delta) < 5) delta = delta >= 0 ? 15 : -15;
    if (Math.abs(delta) >= 175) delta = delta >= 0 ? 135 : -135;
    const snappedLen = snapLength(dist, useShift);
    const snappedRad = ((lastSeg.headingDeg + delta) * Math.PI) / 180;
    return {
      origin,
      end: {
        x: origin.x + Math.cos(snappedRad) * snappedLen,
        y: origin.y + Math.sin(snappedRad) * snappedLen,
      },
      lengthMm: snappedLen,
      turnDeg: delta,
      startHeadingDeg: spec.startHeadingDeg || 0,
    };
  };

  const prependSegmentFromA = (
    lengthMm: number,
    nextStartHeadingDeg: number,
    turnAtOldA: number
  ) => {
    if (!onUpdateSpec || spec.segments.length >= 20) return;
    const nextSegs = [{ id: 's1', lengthMm }, ...spec.segments].map((s, i) => ({
      ...s,
      id: `s${i + 1}`,
    }));
    const nextBends = [
      {
        id: 'b1',
        turnDeg: turnAtOldA,
        innerRadiusMm: Math.max(1, spec.thicknessMm),
      },
      ...spec.bends,
    ].map((b, i) => ({ ...b, id: `b${i + 1}` }));
    const shiftedLocks = (spec.lockedVertexIndices ?? []).map((v) => v + 1);
    onUpdateSpec(
      {
        ...spec,
        startHeadingDeg: normalizeDeg(nextStartHeadingDeg),
        segments: nextSegs,
        bends: nextBends,
        lockedVertexIndices: shiftedLocks,
      },
      true
    );
  };

  const removeFirstSegmentFromA = () => {
    if (!onUpdateSpec || spec.segments.length <= 1 || spec.bends.length === 0) return;
    const firstTurn = spec.bends[0].turnDeg;
    const nextStartHeading = normalizeDeg((spec.startHeadingDeg || 0) + firstTurn);
    const nextSegs = spec.segments.slice(1).map((s, i) => ({ ...s, id: `s${i + 1}` }));
    const nextBends = spec.bends.slice(1).map((b, i) => ({ ...b, id: `b${i + 1}` }));
    const shiftedLocks = (spec.lockedVertexIndices ?? [])
      .filter((v) => v > 0)
      .map((v) => v - 1);
    onUpdateSpec(
      {
        ...spec,
        startHeadingDeg: nextStartHeading,
        segments: nextSegs,
        bends: nextBends,
        lockedVertexIndices: shiftedLocks,
      },
      true
    );
    setSelectedStartPoint(true);
    onSelectSegment(null);
    onSelectBend(null);
  };

  const proposedDraw =
    drawMode && hoverWorld && geo.valid && !dragVertex
      ? computeProposedDrawSegment(hoverWorld, angleSnap5 || shiftHeld)
      : null;

  const finishDrawStroke = () => {
    setDrawMode(false);
    setHoverWorld(null);
    lastDrawPointRef.current = null;
    showLockNotice('Trazo finalizado');
  };

  const splitBendNode = (bendIdx: number) => {
    if (!onUpdateSpec || spec.segments.length >= 20) return;
    const bend = spec.bends[bendIdx];
    const segA = spec.segments[bendIdx];
    const segB = spec.segments[bendIdx + 1];
    if (!bend || !segA || !segB) return;

    const origTurn = bend.turnDeg;
    let turn1 = Math.round(origTurn / 2);
    if (Math.abs(turn1) < 5) turn1 = origTurn >= 0 ? 15 : -15;
    let turn2 = origTurn - turn1;
    if (Math.abs(turn2) < 5) {
      turn1 = origTurn >= 0 ? Math.min(135, origTurn + 15) : Math.max(-135, origTurn - 15);
      turn2 = origTurn - turn1;
    }

    const insertLen = Math.max(
      20,
      Math.min(40, Math.round(Math.min(segA.lengthMm, segB.lengthMm) * 0.4))
    );

    const nextSegs = [
      ...spec.segments.slice(0, bendIdx + 1),
      { id: 's_mid', lengthMm: insertLen },
      ...spec.segments.slice(bendIdx + 1),
    ].map((s, i) => ({ ...s, id: `s${i + 1}` }));

    const nextBends = [
      ...spec.bends.slice(0, bendIdx),
      { ...bend, turnDeg: turn1 },
      { id: 'b_mid', turnDeg: turn2, innerRadiusMm: bend.innerRadiusMm },
      ...spec.bends.slice(bendIdx + 1),
    ].map((b, i) => ({ ...b, id: `b${i + 1}` }));

    const nextLocks = (spec.lockedVertexIndices ?? []).map((v) =>
      v > bendIdx + 1 ? v + 1 : v
    );

    onUpdateSpec(
      {
        ...spec,
        segments: nextSegs,
        bends: nextBends,
        lockedVertexIndices: nextLocks,
      },
      true
    );
    onSelectBend(null);
    onSelectSegment(bendIdx + 1);
    showLockNotice(`Nodo B${bendIdx + 1} separado · Tramo intermedio ${insertLen} mm`);
  };

  const mergeBendNode = (bendIdx: number) => {
    if (!onUpdateSpec || spec.segments.length <= 1) return;
    const segA = spec.segments[bendIdx];
    const segB = spec.segments[bendIdx + 1];
    if (!segA || !segB) return;

    const mergedLen = Math.round((segA.lengthMm + segB.lengthMm) * 10) / 10;
    const nextSegs = [
      ...spec.segments.slice(0, bendIdx),
      { id: segA.id, lengthMm: mergedLen },
      ...spec.segments.slice(bendIdx + 2),
    ].map((s, i) => ({ ...s, id: `s${i + 1}` }));

    const nextBends = [
      ...spec.bends.slice(0, bendIdx),
      ...spec.bends.slice(bendIdx + 1),
    ].map((b, i) => ({ ...b, id: `b${i + 1}` }));

    const removedVertex = bendIdx + 1;
    const nextLocks = (spec.lockedVertexIndices ?? [])
      .filter((v) => v !== removedVertex)
      .map((v) => (v > removedVertex ? v - 1 : v));

    onUpdateSpec(
      {
        ...spec,
        segments: nextSegs,
        bends: nextBends,
        lockedVertexIndices: nextLocks,
      },
      true
    );
    onSelectBend(null);
    onSelectSegment(bendIdx);
    showLockNotice(`Líneas unidas en ${nextSegs[bendIdx]?.id ?? 'tramo'}`);
  };

  const splitSegmentWithBend = (segIdx: number, turnDeg = 45) => {
    if (!onUpdateSpec || spec.segments.length >= 20) return;
    const seg = spec.segments[segIdx];
    if (!seg || seg.lengthMm < 20) {
      showLockNotice('El tramo necesita al menos 20 mm para dividirse');
      return;
    }

    const len1 = Math.max(10, Math.round(seg.lengthMm / 2));
    const len2 = Math.max(10, Math.round(seg.lengthMm - len1));

    const nextSegs = [
      ...spec.segments.slice(0, segIdx),
      { id: 's_a', lengthMm: len1 },
      { id: 's_b', lengthMm: len2 },
      ...spec.segments.slice(segIdx + 1),
    ].map((s, i) => ({ ...s, id: `s${i + 1}` }));

    const nextBends = [
      ...spec.bends.slice(0, segIdx),
      {
        id: 'b_new',
        turnDeg,
        innerRadiusMm: Math.max(1, spec.thicknessMm),
      },
      ...spec.bends.slice(segIdx),
    ].map((b, i) => ({ ...b, id: `b${i + 1}` }));

    const nextLocks = (spec.lockedVertexIndices ?? []).map((v) =>
      v >= segIdx + 1 ? v + 1 : v
    );

    onUpdateSpec(
      {
        ...spec,
        segments: nextSegs,
        bends: nextBends,
        lockedVertexIndices: nextLocks,
      },
      true
    );
    onSelectSegment(null);
    onSelectBend(segIdx);
    showLockNotice(`Tramo ${seg.id} dividido con nuevo nodo B${segIdx + 1}`);
  };

  const startVertexDrag = (e: React.PointerEvent<SVGGElement>, vertexIdx: number) => {
    activePointersRef.current.add(e.pointerId);
    if (activePointersRef.current.size > 1) {
      setDragVertex(null);
      return;
    }
    focusCameraOnSheet();
    if (!onUpdateSpec || drawMode || !geo.valid) return;
    e.stopPropagation();

    // Mobile/Touch double-tap to lock/unlock vertex (desktop also has onDoubleClick)
    const now = Date.now();
    if (
      e.pointerType !== 'mouse' &&
      lastTapVertexRef.current &&
      lastTapVertexRef.current.vIdx === vertexIdx &&
      now - lastTapVertexRef.current.time < 320
    ) {
      lastTapVertexRef.current = null;
      toggleVertexLock(vertexIdx);
      return;
    }
    lastTapVertexRef.current = { vIdx: vertexIdx, time: now };

    if (vertexIdx === 0) {
      setSelectedStartPoint(true);
      onSelectBend(null);
      onSelectSegment(null);
    } else if (vertexIdx <= spec.bends.length) {
      // Intermediate node: allow drag, or on click without drag open node actions
      dragStartClientRef.current = {
        x: e.clientX,
        y: e.clientY,
        vertexIdx,
        moved: false,
      };
      setSelectedStartPoint(false);
      onSelectSegment(null);
      onSelectBend(vertexIdx - 1);
    } else {
      setSelectedStartPoint(false);
      onSelectBend(null);
      onSelectSegment(vertexIdx - 1);
    }

    if (lockedSet.has(vertexIdx)) {
      const label =
        vertexIdx === 0
          ? 'Punto A'
          : vertexIdx === spec.segments.length
          ? 'Punto B'
          : `Nodo B${vertexIdx}`;
      showLockNotice(`${label} bloqueado · Doble clic para desbloquear`);
      return;
    }

    const seg = vertexIdx === 0 ? geo.segments[0] : geo.segments[vertexIdx - 1];
    if (!seg) return;
    const handlePt = vertexIdx === 0 ? seg.startPoint : seg.endPoint;

    onPushUndo?.();
    svgRef.current?.setPointerCapture?.(e.pointerId);

    const startWorld = screenToCadMm(e.clientX, e.clientY);
    const gripOffset: Point2D = startWorld
      ? { x: handlePt.x - startWorld.x, y: handlePt.y - startWorld.y }
      : { x: 0, y: 0 };

    const prevSegHeadingDeg =
      vertexIdx > 1 ? geo.segments[vertexIdx - 2].headingDeg : null;
    const nextSegHeadingDeg =
      vertexIdx === 0 && geo.segments.length > 1 ? geo.segments[1].headingDeg : null;
    const initialTurn =
      vertexIdx === 0
        ? spec.startHeadingDeg || 0
        : vertexIdx > 1
        ? spec.bends[vertexIdx - 2]?.turnDeg ?? 0
        : spec.startHeadingDeg || 0;

    setDragVertex({
      vertexIdx,
      startHeadingDeg: seg.headingDeg,
      prevSegHeadingDeg,
      nextSegHeadingDeg,
      frozenBounds: { ...geo.bounds },
      gripOffset,
      liveLengthMm:
        vertexIdx === 0
          ? spec.segments[0].lengthMm
          : spec.segments[vertexIdx - 1].lengthMm,
      liveTurnDeg: initialTurn,
      shiftActive: angleSnap5 || e.shiftKey,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    activePointersRef.current.add(e.pointerId);
    if (activePointersRef.current.size > 1) {
      // Multi-touch active (e.g. 2-finger pinch): pause single-finger draw/pan
      setDragVertex(null);
      setIsPanning(false);
      return;
    }
    focusCameraOnSheet();
    if (drawMode && geo.valid) {
      // Right-click or double-click cuts/finishes stroke immediately without adding extra segment
      if (e.button === 2 || e.detail >= 2) {
        finishDrawStroke();
        return;
      }
      const pt = screenToCadMm(e.clientX, e.clientY);
      if (pt) {
        const activeEndpoint =
          drawOrigin === 'A'
            ? geo.segments[0]?.startPoint
            : geo.segments[geo.segments.length - 1]?.endPoint;
        if (
          activeEndpoint &&
          Math.hypot(pt.x - activeEndpoint.x, pt.y - activeEndpoint.y) < 8
        ) {
          finishDrawStroke();
          return;
        }
        const now = Date.now();
        if (
          lastDrawPointRef.current &&
          now - lastDrawPointRef.current.time < 340 &&
          Math.hypot(pt.x - lastDrawPointRef.current.x, pt.y - lastDrawPointRef.current.y) < 8
        ) {
          finishDrawStroke();
          return;
        }

        const next = computeProposedDrawSegment(pt, angleSnap5 || e.shiftKey || shiftHeld);
        if (next) {
          lastDrawPointRef.current = { x: next.end.x, y: next.end.y, time: now };
          if (drawOrigin === 'A') {
            prependSegmentFromA(next.lengthMm, next.startHeadingDeg, next.turnDeg);
          } else {
            onAddSegmentByPoint(next.lengthMm, next.turnDeg);
          }
          return;
        }
      }
    }
    setSelectedStartPoint(false);
    onSelectSegment(null);
    onSelectBend(null);
    setIsPanning(true);
    setPanStart({ x: e.clientX, y: e.clientY });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointersRef.current.size > 1) return;
    if (
      dragStartClientRef.current &&
      !dragStartClientRef.current.moved &&
      Math.hypot(
        e.clientX - dragStartClientRef.current.x,
        e.clientY - dragStartClientRef.current.y
      ) > 5
    ) {
      dragStartClientRef.current.moved = true;
      if (dragStartClientRef.current.vertexIdx >= 1) {
        onSelectBend(null);
        onSelectSegment(dragStartClientRef.current.vertexIdx - 1);
      }
    }
    const useSnap5 = angleSnap5 || e.shiftKey || shiftHeld;
    if (dragVertex && onUpdateSpec) {
      const rawPt = screenToCadMm(e.clientX, e.clientY);
      if (!rawPt) return;

      // Relative delta grip offset prevents fat-finger jump/occlusion on phones
      const pt: Point2D = {
        x: rawPt.x + dragVertex.gripOffset.x,
        y: rawPt.y + dragVertex.gripOffset.y,
      };

      if (dragVertex.vertexIdx === 0) {
        const seg0 = geo.segments[0];
        if (!seg0) return;
        const anchorB1 = seg0.endPoint;
        const dx = anchorB1.x - pt.x;
        const dy = anchorB1.y - pt.y;
        const rawDist = Math.hypot(dx, dy);
        const newLen = snapLength(rawDist, false);
        const rawHeadingDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
        let nextStartHeading = normalizeDeg(
          useSnap5 ? Math.round(rawHeadingDeg / 5) * 5 : Math.round(rawHeadingDeg)
        );

        let nextBends = spec.bends;
        if (spec.bends.length > 0 && dragVertex.nextSegHeadingDeg !== null) {
          let compensatedTurn = normalizeDeg(
            dragVertex.nextSegHeadingDeg - nextStartHeading
          );
          if (Math.abs(compensatedTurn) < 5) {
            compensatedTurn = compensatedTurn >= 0 ? 5 : -5;
            nextStartHeading = normalizeDeg(dragVertex.nextSegHeadingDeg - compensatedTurn);
          } else if (Math.abs(compensatedTurn) >= 175) {
            compensatedTurn = compensatedTurn >= 0 ? 170 : -170;
            nextStartHeading = normalizeDeg(dragVertex.nextSegHeadingDeg - compensatedTurn);
          }
          nextBends = spec.bends.map((b, idx) =>
            idx === 0 ? { ...b, turnDeg: compensatedTurn } : b
          );
        }

        const nextSegs = spec.segments.map((s, idx) =>
          idx === 0 ? { ...s, lengthMm: newLen } : s
        );
        const nextSpec: ProfileSpec = {
          ...spec,
          startHeadingDeg: nextStartHeading,
          segments: nextSegs,
          bends: nextBends,
        };

        // Keep B1 visually anchored on the scaled sheet so Punto A moves smoothly under cursor/finger
        const nextSolved = solveProfileGeometry(nextSpec);
        const svgEl = svgRef.current;
        if (nextSolved.valid && nextSolved.segments[0] && svgEl) {
          const rect = svgEl.getBoundingClientRect();
          const nextB1 = nextSolved.segments[0].endPoint;
          const deltaX = nextB1.x - anchorB1.x;
          const deltaY = nextB1.y - anchorB1.y;
          if ((Math.abs(deltaX) > 1e-4 || Math.abs(deltaY) > 1e-4) && rect.width > 0 && rect.height > 0) {
            const shiftPanX = -(deltaX / viewBox.width) * (rect.width / activeCameraScale);
            const shiftPanY = (deltaY / viewBox.height) * (rect.height / activeCameraScale);
            setPan((prev) => ({ x: prev.x + shiftPanX, y: prev.y + shiftPanY }));
          }
        }

        if (
          (newLen !== dragVertex.liveLengthMm || nextStartHeading !== dragVertex.liveTurnDeg) &&
          typeof navigator !== 'undefined' &&
          'vibrate' in navigator
        ) {
          navigator.vibrate?.(5);
        }

        onUpdateSpec(nextSpec, false);
        setDragVertex((prev) =>
          prev
            ? {
                ...prev,
                liveLengthMm: newLen,
                liveTurnDeg: nextStartHeading,
                shiftActive: useSnap5,
              }
            : null
        );
        return;
      }

      const segIdx = dragVertex.vertexIdx - 1;
      const seg = geo.segments[segIdx];
      if (!seg) return;

      const origin = seg.startPoint;
      const dx = pt.x - origin.x;
      const dy = pt.y - origin.y;
      const rawDist = Math.hypot(dx, dy);
      const newLen = snapLength(rawDist, false);
      const rawHeadingDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

      if (segIdx === 0) {
        const nextHeading = useSnap5 ? Math.round(rawHeadingDeg / 5) * 5 : Math.round(rawHeadingDeg);
        if (
          (newLen !== dragVertex.liveLengthMm || nextHeading !== dragVertex.liveTurnDeg) &&
          typeof navigator !== 'undefined' &&
          'vibrate' in navigator
        ) {
          navigator.vibrate?.(5);
        }
        const nextSegs = spec.segments.map((s, idx) =>
          idx === 0 ? { ...s, lengthMm: newLen } : s
        );
        onUpdateSpec(
          {
            ...spec,
            startHeadingDeg: normalizeDeg(nextHeading),
            segments: nextSegs,
          },
          false
        );
        setDragVertex((prev) =>
          prev
            ? {
                ...prev,
                liveLengthMm: newLen,
                liveTurnDeg: normalizeDeg(nextHeading),
                shiftActive: useSnap5,
              }
            : null
        );
      } else if (dragVertex.prevSegHeadingDeg !== null) {
        let nextTurn = normalizeDeg(rawHeadingDeg - dragVertex.prevSegHeadingDeg);
        nextTurn = useSnap5 ? Math.round(nextTurn / 5) * 5 : Math.round(nextTurn);
        if (Math.abs(nextTurn) < 5) nextTurn = nextTurn >= 0 ? 5 : -5;
        if (Math.abs(nextTurn) >= 175) nextTurn = nextTurn >= 0 ? 170 : -170;

        if (
          (newLen !== dragVertex.liveLengthMm || nextTurn !== dragVertex.liveTurnDeg) &&
          typeof navigator !== 'undefined' &&
          'vibrate' in navigator
        ) {
          navigator.vibrate?.(5);
        }

        const nextSegs = spec.segments.map((s, idx) =>
          idx === segIdx ? { ...s, lengthMm: newLen } : s
        );
        const nextBends = spec.bends.map((b, idx) =>
          idx === segIdx - 1 ? { ...b, turnDeg: nextTurn } : b
        );
        onUpdateSpec(
          {
            ...spec,
            segments: nextSegs,
            bends: nextBends,
          },
          false
        );
        setDragVertex((prev) =>
          prev
            ? {
                ...prev,
                liveLengthMm: newLen,
                liveTurnDeg: nextTurn,
                shiftActive: useSnap5,
              }
            : null
        );
      }
      return;
    }

    if (drawMode) {
      setHoverWorld(screenToCadMm(e.clientX, e.clientY));
      return;
    }

    if (!isPanning) return;
    const dx = (e.clientX - panStart.x) / activeCameraScale;
    const dy = (e.clientY - panStart.y) / activeCameraScale;
    setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
    setPanStart({ x: e.clientX, y: e.clientY });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (dragVertex) {
      svgRef.current?.releasePointerCapture?.(e.pointerId);
      setDragVertex(null);
    }
    dragStartClientRef.current = null;
    if (activePointersRef.current.size === 0) {
      setIsPanning(false);
    }
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    exitFocusToOverview();
  };

  const cyclePrecisionStep = () => {
    setPrecisionStepMm((prev) => (prev === 1 ? 5 : prev === 5 ? 10 : 1));
  };

  const cycleMeasurementMode = () => {
    if (!onUpdateSpec) return;
    const order: MeasurementMode[] = ['exterior', 'interior', 'tangent'];
    const idx = order.indexOf(spec.measurementMode);
    const nextMode = order[(idx + 1) % order.length];
    onUpdateSpec({ ...spec, measurementMode: nextMode }, true);
  };

  const labelFontSize = Math.max(3.2, viewBox.span * 0.025);
  const strokeThin = Math.max(0.45, viewBox.span * 0.003);
  const strokeFace = Math.max(0.9, viewBox.span * 0.0065);
  const hatchPitch = Math.max(2.4, viewBox.span * 0.022);

  const outlinePoints = geo.closedOutline.map((p) => `${p.x.toFixed(2)},${(-p.y).toFixed(2)}`).join(' ');
  const faceAPoints = geo.faceA.map((p) => `${p.x.toFixed(2)},${(-p.y).toFixed(2)}`).join(' ');
  const centerPoints = geo.centerline.map((p) => `${p.x.toFixed(2)},${(-p.y).toFixed(2)}`).join(' ');

  const selectedSegment =
    selectedSegmentIdx !== null ? spec.segments[selectedSegmentIdx] ?? null : null;
  const selectedBend =
    selectedBendIdx !== null ? spec.bends[selectedBendIdx] ?? null : null;

  const updateSegmentValue = (idx: number, nextLen: number) => {
    if (!onUpdateSpec || !Number.isFinite(nextLen) || nextLen <= 0) return;
    const nextSegs = spec.segments.map((s, i) =>
      i === idx ? { ...s, lengthMm: nextLen } : s
    );
    onUpdateSpec({ ...spec, segments: nextSegs }, true);
  };

  const updateBendValue = (
    idx: number,
    patch: Partial<{ turnDeg: number; innerRadiusMm: number }>
  ) => {
    if (!onUpdateSpec) return;
    const nextBends = spec.bends.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    onUpdateSpec({ ...spec, bends: nextBends }, true);
  };

  return (
    <div className="relative flex flex-col h-full min-h-[360px] bg-[#121924] overflow-hidden">
      {/* Anodized Obsidian Instrument CAD Toolbar */}
      <div className="flex items-center justify-between gap-1.5 px-2 sm:px-3 py-1.5 border-b border-slate-800 bg-[#121924] text-slate-200 text-xs shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto thin-scroll">
          <button
            type="button"
            onClick={() => setDrawMode(false)}
            className={`ui-press inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-[28px] px-2.5 py-1 rounded-md font-semibold whitespace-nowrap shrink-0 transition-colors ${
              !drawMode
                ? 'bg-white text-[#0B111A] shadow-xs'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
            <span className="md:hidden">Editar</span>
            <span className="hidden md:inline">Arrastrar / Editar</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (drawMode) {
                finishDrawStroke();
              } else {
                setDrawMode(true);
                focusCameraOnSheet();
              }
            }}
            className={`ui-press inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-[28px] px-2.5 py-1 rounded-md font-semibold whitespace-nowrap shrink-0 transition-colors ${
              drawMode
                ? 'bg-[#EA580C] text-white shadow-xs'
                : 'text-slate-200 bg-white/6 border border-white/15 hover:bg-white/12'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span className="md:hidden">Trazar</span>
            <span className="hidden md:inline">Dibujar tramo</span>
          </button>

          {drawMode && (
            <>
              <div
                className="inline-flex items-center p-0.5 bg-white/8 border border-white/12 rounded-md text-[11px] shrink-0"
                title="Elegir desde qué extremo partir el nuevo pliegue"
              >
                {(['A', 'B'] as const).map((origin) => (
                  <button
                    key={origin}
                    type="button"
                    onClick={() => setDrawOrigin(origin)}
                    className={`px-2 py-1 sm:py-0.5 rounded-xs font-semibold transition-colors whitespace-nowrap ${
                      drawOrigin === origin
                        ? 'bg-white text-[#0B111A] shadow-xs'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Desde {origin}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={finishDrawStroke}
                className="ui-press inline-flex items-center gap-1 min-h-[34px] sm:min-h-[28px] px-2 py-1 rounded-md border border-rose-500/40 bg-rose-500/15 text-rose-200 font-semibold hover:bg-rose-500/25 whitespace-nowrap shrink-0"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span className="lg:hidden">Cortar</span>
                <span className="hidden lg:inline">Cortar trazo (Esc)</span>
              </button>
            </>
          )}

          {benchViewMode === 'bench' && onRemoveLast && (
            <button
              type="button"
              onClick={onRemoveLast}
              disabled={spec.segments.length <= 1}
              title="Eliminar último tramo"
              className="ui-press inline-flex items-center gap-1 min-h-[34px] sm:min-h-[28px] px-2 py-1 rounded-md border border-white/15 bg-white/6 text-slate-300 hover:text-rose-300 hover:bg-white/10 disabled:opacity-30 whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Quitar último</span>
            </button>
          )}

          {benchViewMode === 'bench' && (onUndo || onRedo) && (
            <div className="hidden md:inline-flex items-center gap-0.5 pl-1.5 border-l border-white/15 shrink-0">
              <button
                type="button"
                onClick={() => triggerEraserAction('undo')}
                disabled={!canUndo}
                style={{ cursor: canUndo ? CAD_CURSOR_GOMA_UNDO : undefined }}
                title="Deshacer (Ctrl+Z)"
                className="ui-press inline-flex items-center justify-center min-h-[28px] min-w-[28px] p-1 rounded-md hover:bg-white/10 text-slate-200 disabled:opacity-30"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => triggerEraserAction('redo')}
                disabled={!canRedo}
                style={{ cursor: canRedo ? CAD_CURSOR_GOMA_REDO : undefined }}
                title="Rehacer (Ctrl+Shift+Z)"
                className="ui-press inline-flex items-center justify-center min-h-[28px] min-w-[28px] p-1 rounded-md hover:bg-white/10 text-slate-200 disabled:opacity-30"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {benchViewMode === 'bench' && onUpdateSpec && (
            <div className="hidden lg:inline-flex items-center gap-0.5 pl-1.5 border-l border-white/15 shrink-0">
              <button
                type="button"
                onClick={() => onUpdateSpec(mirrorProfileSpec(spec), true)}
                title="Espejar perfil"
                className="ui-press p-1 rounded-md hover:bg-white/10 text-slate-200"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onUpdateSpec(invertProfileSpec(spec), true)}
                title="Invertir sentido A↔B"
                className="ui-press p-1 rounded-md hover:bg-white/10 text-slate-200"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Right Controls: Visualization Mode Switcher + Zoom */}
        <div className="flex items-center justify-end gap-1.5 shrink-0">
          {benchViewMode === 'bench' && (
            <>
              <div
                className="hidden md:inline-flex items-center p-0.5 bg-white/8 border border-white/10 rounded-md text-[11px] shrink-0"
                title="Paso de ajuste al arrastrar"
              >
                {(
                  [
                    [1, '1 mm'],
                    [5, '0,5 cm'],
                    [10, '1 cm'],
                  ] as [PrecisionStepMm, string][]
                ).map(([stepVal, label]) => (
                  <button
                    key={stepVal}
                    type="button"
                    onClick={() => setPrecisionStepMm(stepVal)}
                    className={`px-1.5 py-0.5 rounded-xs font-mono font-semibold transition-colors whitespace-nowrap ${
                      precisionStepMm === stepVal
                        ? 'bg-white text-[#0B111A] shadow-xs'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setAngleSnap5((v) => !v)}
                title="Fijar ángulos cada 5° al arrastrar"
                className={`hidden md:inline-flex ui-press items-center gap-1 min-h-[28px] px-2 py-0.5 rounded-md border text-[11px] font-mono font-semibold whitespace-nowrap transition-colors ${
                  angleSnap5
                    ? 'border-[#3B82F6] bg-[#1D4ED8] text-white'
                    : 'border-white/15 bg-white/6 text-slate-300 hover:bg-white/12'
                }`}
              >
                <Magnet className="w-3 h-3" />
                {angleSnap5 ? '5°' : 'Libre'}
              </button>
            </>
          )}

          {/* Visualization Mode Switcher: Barra Lateral Vertical vs Tablero Físico */}
          <div
            role="group"
            aria-label="Opción de visualización de herramientas"
            className="inline-flex items-center p-0.5 bg-white/8 border border-white/12 rounded-md text-[11px] shrink-0"
          >
            <button
              type="button"
              onClick={() => handleChangeViewMode('sidebar')}
              className={`px-2 py-1 sm:py-0.5 rounded-xs font-semibold whitespace-nowrap transition-colors ${
                benchViewMode === 'sidebar'
                  ? 'bg-white text-[#0B111A] shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
              title="Barra vertical izquierda desplegable (sin accesorios perimetrales)"
            >
              Barra izq.
            </button>
            <button
              type="button"
              onClick={() => handleChangeViewMode('bench')}
              className={`px-2 py-1 sm:py-0.5 rounded-xs font-semibold whitespace-nowrap transition-colors ${
                benchViewMode === 'bench'
                  ? 'bg-white text-[#0B111A] shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
              title="Tablero de taller con accesorios reales en el perímetro"
            >
              Tablero
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (benchViewMode === 'bench') focusCameraOnSheet();
              setZoom((z) => Math.min(3.5, Number((z * 1.22).toFixed(2))));
            }}
            aria-label="Acercar hoja (Ctrl +)"
            title="Acercar hoja (Ctrl + rueda)"
            className="hidden sm:inline-flex items-center justify-center min-h-[28px] min-w-[28px] p-1 rounded-md hover:bg-white/10 text-slate-200"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="hidden md:inline font-mono tabular-nums text-[11px] font-semibold text-slate-300 px-0.5 min-w-[36px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() =>
              setZoom((z) => Math.max(0.6, Number((z / 1.22).toFixed(2))))
            }
            aria-label="Alejar hoja (Ctrl -)"
            title="Alejar hoja (Ctrl + rueda)"
            className="hidden sm:inline-flex items-center justify-center min-h-[28px] min-w-[28px] p-1 rounded-md hover:bg-white/10 text-slate-200"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetView}
            aria-label="Encuadrar mesa completa (Esc)"
            title="Volver a vista general y encuadrar plano (Esc)"
            className={`inline-flex items-center gap-1 min-h-[34px] sm:min-h-[28px] px-2 py-1 rounded-md font-semibold whitespace-nowrap transition-colors ${
              benchViewMode === 'bench' && cameraStage === 'focused'
                ? 'bg-white text-[#0B111A] hover:bg-slate-100'
                : 'hover:bg-white/10 text-slate-200'
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Encuadrar</span>
          </button>
        </div>
      </div>

      {/* Main CAD Workspace: Left Vertical Expandable Toolbar OR Concrete Workbench Perimeter */}
      {(() => {
        const sheetSurface = (
        <div
          ref={gestureContainerRef}
          className={`relative w-full h-full min-h-[280px] overflow-hidden bg-[#F1F1EC] transition-shadow duration-200 ${
            eraserFlash === 'undo'
              ? 'ring-2 ring-inset ring-sky-400/55'
              : eraserFlash === 'redo'
              ? 'ring-2 ring-inset ring-rose-400/55'
              : ''
          }`}
        >
        {/* Unified Physical Drafting Sheet Layer (White Paper + Millimeter Grid + ISO Frame + Vector Ink + Cajetín) */}
        <div
          style={{
            transform: `translate3d(${pan.x.toFixed(1)}px, ${pan.y.toFixed(1)}px, 0) scale(${zoom})`,
            transformOrigin: 'center center',
            willChange: 'transform',
          }}
          className={`relative w-full h-full drafting-paper-bg ${
            isPanning || dragVertex
              ? ''
              : 'transition-transform duration-150 ease-out'
          }`}
        >
          {/* Technical ISO Inner Double Sheet Border Frame + Architectural Crop Marks */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-1.5 sm:inset-2 border border-slate-900/22"
          >
            <span className="absolute -top-px -left-px w-2.5 h-2.5 border-t-[1.5px] border-l-[1.5px] border-slate-900/55" />
            <span className="absolute -top-px -right-px w-2.5 h-2.5 border-t-[1.5px] border-r-[1.5px] border-slate-900/55" />
            <span className="absolute -bottom-px -left-px w-2.5 h-2.5 border-b-[1.5px] border-l-[1.5px] border-slate-900/55" />
            <span className="absolute -bottom-px -right-px w-2.5 h-2.5 border-b-[1.5px] border-r-[1.5px] border-slate-900/55" />
          </div>

        {!geo.valid ? (
          <div className="flex flex-col items-center justify-center h-full p-6 text-center">
            <p className="text-sm font-semibold text-[#B91C1C]">Geometría inválida</p>
            <ul className="mt-2 space-y-1 text-xs text-slate-600 max-w-md">
              {geo.issues
                .filter((i) => i.severity === 'ERROR')
                .map((err, idx) => (
                  <li key={idx}>· {err.message}</li>
                ))}
            </ul>
            {canUndo && onUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Volver al paso válido anterior
              </button>
            )}
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`}
            style={{
              cursor:
                eraserFlash === 'undo'
                  ? CAD_CURSOR_GOMA_UNDO
                  : eraserFlash === 'redo'
                  ? CAD_CURSOR_GOMA_REDO
                  : dragVertex
                  ? angleSnap5
                    ? CAD_CURSOR_COMPAS
                    : 'grabbing'
                  : drawMode
                  ? CAD_CURSOR_GRAFO
                  : undefined,
            }}
            className={`w-full h-full select-none touch-none ${
              dragVertex
                ? ''
                : drawMode
                ? ''
                : isPanning
                ? 'cursor-grabbing'
                : 'cursor-grab'
            }`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onContextMenu={(ev) => {
              if (drawMode) {
                ev.preventDefault();
                finishDrawStroke();
              }
            }}
            onDoubleClick={(ev) => {
              if (drawMode) {
                ev.preventDefault();
                finishDrawStroke();
              }
            }}
            onPointerLeave={() => {
              if (!dragVertex) {
                setIsPanning(false);
                setHoverWorld(null);
              }
            }}
            role="img"
            aria-label="Tablero de dibujo técnico 2D a grafo con vértices arrastrables"
          >
            <defs>
              {/* 45-degree technical rapidograph section hatch */}
              <pattern
                id={`grafo-hatch-${draftingUid}`}
                width={hatchPitch}
                height={hatchPitch}
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2={hatchPitch}
                  stroke="#0F172A"
                  strokeWidth={strokeThin * 0.45}
                  strokeOpacity={0.44}
                />
              </pattern>

              {/* ISO/IRAM Technical Dimension Arrowheads */}
              <marker
                id={`dim-arrow-${draftingUid}`}
                viewBox="0 0 10 6"
                refX="9.5"
                refY="3"
                markerWidth="5.8"
                markerHeight="3.8"
                orient="auto-start-reverse"
              >
                <path d="M 0 0.7 L 10 3 L 0 5.3 z" fill="#334155" />
              </marker>
              <marker
                id={`dim-arrow-sel-${draftingUid}`}
                viewBox="0 0 10 6"
                refX="9.5"
                refY="3"
                markerWidth="6.4"
                markerHeight="4.2"
                orient="auto-start-reverse"
              >
                <path d="M 0 0.7 L 10 3 L 0 5.3 z" fill="#1D4ED8" />
              </marker>
            </defs>

            {/* Technical Origin Crosshair Axis */}
            <line
              x1={-viewBox.span}
              y1={0}
              x2={viewBox.span}
              y2={0}
              stroke="#CBD5E1"
              strokeWidth={strokeThin * 0.65}
              strokeDasharray={`${strokeThin * 5} ${strokeThin * 2.5} ${strokeThin * 1.2} ${strokeThin * 2.5}`}
            />
            <line
              x1={0}
              y1={-viewBox.span}
              x2={0}
              y2={viewBox.span}
              stroke="#CBD5E1"
              strokeWidth={strokeThin * 0.65}
              strokeDasharray={`${strokeThin * 5} ${strokeThin * 2.5} ${strokeThin * 1.2} ${strokeThin * 2.5}`}
            />

            {/* Closed Sheet-Metal Cross-Section: Subtle Metallic Base + 45° Rapidograph Hatch + Crisp Black Ink Contour */}
            <polygon
              points={outlinePoints}
              fill={materialColorHex}
              fillOpacity={0.22}
              stroke="none"
            />
            <polygon
              points={outlinePoints}
              fill={`url(#grafo-hatch-${draftingUid})`}
              stroke="#0F172A"
              strokeWidth={strokeThin * 1.45}
              strokeLinejoin="round"
            />

            {/* Dual Face Reference Rails: Soft Blue (Cara A) & Soft Orange (Cara B) */}
            {(() => {
              const faceBPoints = geo.faceB
                .map((p) => `${p.x.toFixed(2)},${(-p.y).toFixed(2)}`)
                .join(' ');
              const isAProtected = spec.visibleFace === 'A';
              return (
                <>
                  <polyline
                    points={faceAPoints}
                    fill="none"
                    stroke="#1D4ED8"
                    strokeWidth={isAProtected ? strokeFace * 1.15 : strokeFace * 0.65}
                    strokeOpacity={isAProtected ? 0.88 : 0.55}
                    strokeDasharray={
                      isAProtected ? undefined : `${strokeThin * 2.5} ${strokeThin * 1.8}`
                    }
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points={faceBPoints}
                    fill="none"
                    stroke="#EA580C"
                    strokeWidth={!isAProtected ? strokeFace * 1.15 : strokeFace * 0.65}
                    strokeOpacity={!isAProtected ? 0.88 : 0.55}
                    strokeDasharray={
                      !isAProtected ? undefined : `${strokeThin * 2.5} ${strokeThin * 1.8}`
                    }
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              );
            })()}

            {/* Neutral Axis Technical Dash-Dot Centerline */}
            <polyline
              points={centerPoints}
              fill="none"
              stroke="#475569"
              strokeWidth={strokeThin * 0.72}
              strokeDasharray={`${strokeThin * 4.5} ${strokeThin * 1.8} ${strokeThin * 1} ${strokeThin * 1.8}`}
            />

            {/* ISO/IRAM Technical Dimension Lines with Extension Ticks & Arrowheads */}
            {geo.segments.map((seg, idx) => {
              const isSelected = selectedSegmentIdx === idx;
              const ax = seg.startPoint.x;
              const ay = -seg.startPoint.y;
              const bx = seg.endPoint.x;
              const by = -seg.endPoint.y;
              const mx = (ax + bx) / 2;
              const my = (ay + by) / 2;
              const headingRad = (seg.headingDeg * Math.PI) / 180;
              const nx = -Math.sin(headingRad);
              const ny = -Math.cos(headingRad);
              const offsetDist = Math.max(12, viewBox.span * 0.082);
              const tickGap = Math.max(1.5, strokeThin * 2.5);
              const tickOverrun = Math.max(2, strokeThin * 3.5);

              const adx = ax + nx * offsetDist;
              const ady = ay + ny * offsetDist;
              const bdx = bx + nx * offsetDist;
              const bdy = by + ny * offsetDist;
              const lx = mx + nx * offsetDist;
              const ly = my + ny * offsetDist;
              const dimStroke = isSelected ? '#1D4ED8' : '#334155';
              const arrowUrl = isSelected
                ? `url(#dim-arrow-sel-${draftingUid})`
                : `url(#dim-arrow-${draftingUid})`;

              return (
                <g
                  key={seg.id}
                  onPointerDown={(ev) => ev.stopPropagation()}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    focusCameraOnSheet();
                    setSelectedStartPoint(false);
                    onSelectBend(null);
                    onSelectSegment(idx);
                  }}
                  className="cursor-pointer"
                >
                  {/* Generous invisible hit area for finger & mouse segment selection */}
                  <line
                    x1={ax}
                    y1={ay}
                    x2={bx}
                    y2={by}
                    stroke={isSelected ? '#1D4ED8' : 'transparent'}
                    strokeWidth={Math.max(strokeFace * 5.2, viewBox.span * 0.06)}
                    strokeOpacity={isSelected ? 0.25 : 0}
                    strokeLinecap="round"
                  />
                  {/* Extension lines perpendicular to segment ends */}
                  <line
                    x1={ax + nx * tickGap}
                    y1={ay + ny * tickGap}
                    x2={ax + nx * (offsetDist + tickOverrun)}
                    y2={ay + ny * (offsetDist + tickOverrun)}
                    stroke={dimStroke}
                    strokeWidth={strokeThin * 0.65}
                    strokeOpacity={isSelected ? 0.9 : 0.65}
                  />
                  <line
                    x1={bx + nx * tickGap}
                    y1={by + ny * tickGap}
                    x2={bx + nx * (offsetDist + tickOverrun)}
                    y2={by + ny * (offsetDist + tickOverrun)}
                    stroke={dimStroke}
                    strokeWidth={strokeThin * 0.65}
                    strokeOpacity={isSelected ? 0.9 : 0.65}
                  />
                  {/* Parallel dimension line with technical arrowheads */}
                  <line
                    x1={adx}
                    y1={ady}
                    x2={bdx}
                    y2={bdy}
                    stroke={dimStroke}
                    strokeWidth={strokeThin * 0.78}
                    markerStart={arrowUrl}
                    markerEnd={arrowUrl}
                  />
                  {/* Rapidograph technical dimension label with crisp paper halo */}
                  <text
                    x={lx}
                    y={ly}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={labelFontSize * 0.96}
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight={isSelected ? 700 : 600}
                    fill={isSelected ? '#1D4ED8' : '#0F172A'}
                    paintOrder="stroke"
                    stroke="#FDFDFB"
                    strokeWidth={labelFontSize * 0.36}
                    strokeLinejoin="round"
                  >
                    {seg.id} · {fmtUy(seg.inputLengthMm, 1)}
                  </text>
                </g>
              );
            })}

            {/* Unambiguous Cara A / Cara B Callout Badges on Longest Segment */}
            {geo.segments.length > 0 && (() => {
              const refSeg = geo.segments.reduce((best, s) =>
                s.tangentLengthMm > best.tangentLengthMm ? s : best
              , geo.segments[0]);
              const rad = (refSeg.headingDeg * Math.PI) / 180;
              // In SVG coordinates (y inverted): Cara A normal = (-sin(H), -cos(H))
              const nxA = -Math.sin(rad);
              const nyA = -Math.cos(rad);
              const nxB = -nxA;
              const nyB = -nyA;
              const halfT = Math.max(0.5, spec.thicknessMm / 2);
              const leaderOffset = Math.max(8, viewBox.span * 0.048);

              // Anchor Cara A at u=0.24 so it avoids midpoint segment dimension text at u=0.50
              const uA = 0.24;
              const axBase = refSeg.startPoint.x + (refSeg.endPoint.x - refSeg.startPoint.x) * uA;
              const ayBase = -(refSeg.startPoint.y + (refSeg.endPoint.y - refSeg.startPoint.y) * uA);
              const axSurf = axBase + nxA * halfT;
              const aySurf = ayBase + nyA * halfT;
              const axTag = axBase + nxA * (halfT + leaderOffset);
              const ayTag = ayBase + nyA * (halfT + leaderOffset);

              // Anchor Cara B at u=0.55 on the opposite side
              const uB = 0.55;
              const bxBase = refSeg.startPoint.x + (refSeg.endPoint.x - refSeg.startPoint.x) * uB;
              const byBase = -(refSeg.startPoint.y + (refSeg.endPoint.y - refSeg.startPoint.y) * uB);
              const bxSurf = bxBase + nxB * halfT;
              const bySurf = byBase + nyB * halfT;
              const bxTag = bxBase + nxB * (halfT + leaderOffset);
              const byTag = byBase + nyB * (halfT + leaderOffset);

              const pillW = labelFontSize * (spec.visibleFace === 'A' ? 5.6 : 4.2);
              const pillWB = labelFontSize * (spec.visibleFace === 'B' ? 5.6 : 4.2);
              const pillH = labelFontSize * 1.45;
              const pillR = strokeThin * 1.6;

              return (
                <g pointerEvents="none">
                  {/* Cara A Pointer & Pill */}
                  <line
                    x1={axSurf}
                    y1={aySurf}
                    x2={axTag}
                    y2={ayTag}
                    stroke="#1D4ED8"
                    strokeWidth={strokeThin * 1.1}
                  />
                  <circle cx={axSurf} cy={aySurf} r={strokeThin * 2.2} fill="#1D4ED8" />
                  <rect
                    x={axTag - pillW / 2}
                    y={ayTag - pillH / 2}
                    width={pillW}
                    height={pillH}
                    rx={pillR}
                    fill={spec.visibleFace === 'A' ? '#1D4ED8' : '#EFF6FF'}
                    stroke="#1D4ED8"
                    strokeWidth={strokeThin}
                  />
                  <text
                    x={axTag}
                    y={ayTag}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={labelFontSize * 0.78}
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight={700}
                    fill={spec.visibleFace === 'A' ? '#FFFFFF' : '#1E40AF'}
                  >
                    {spec.visibleFace === 'A' ? 'CARA A ✓' : 'CARA A'}
                  </text>

                  {/* Cara B Pointer & Pill */}
                  <line
                    x1={bxSurf}
                    y1={bySurf}
                    x2={bxTag}
                    y2={byTag}
                    stroke="#EA580C"
                    strokeWidth={strokeThin * 1.1}
                  />
                  <circle cx={bxSurf} cy={bySurf} r={strokeThin * 2.2} fill="#EA580C" />
                  <rect
                    x={bxTag - pillWB / 2}
                    y={byTag - pillH / 2}
                    width={pillWB}
                    height={pillH}
                    rx={pillR}
                    fill={spec.visibleFace === 'B' ? '#EA580C' : '#FFF7ED'}
                    stroke="#EA580C"
                    strokeWidth={strokeThin}
                  />
                  <text
                    x={bxTag}
                    y={byTag}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={labelFontSize * 0.78}
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight={700}
                    fill={spec.visibleFace === 'B' ? '#FFFFFF' : '#C2410C'}
                  >
                    {spec.visibleFace === 'B' ? 'CARA B ✓' : 'CARA B'}
                  </text>
                </g>
              );
            })()}

            {/* Selectable Bend Markers */}
            {geo.bends.map((b, idx) => {
              const isSelected = selectedBendIdx === idx;
              const isBendLocked = lockedSet.has(idx + 1);
              const bx = b.arcStart.x;
              const by = -b.arcStart.y;
              const sign = b.turnDeg > 0 ? '+' : '';
              return (
                <g
                  key={b.id}
                  onPointerDown={(ev) => ev.stopPropagation()}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    toggleVertexLock(idx + 1);
                  }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    focusCameraOnSheet();
                    setSelectedStartPoint(false);
                    onSelectSegment(null);
                    onSelectBend(idx);
                  }}
                  style={{ cursor: angleSnap5 ? CAD_CURSOR_COMPAS : 'pointer' }}
                >
                  {/* Generous invisible touch hit area on bend angle */}
                  <circle
                    cx={bx}
                    cy={by}
                    r={labelFontSize * 1.65}
                    fill="transparent"
                  />
                  <circle
                    cx={bx}
                    cy={by}
                    r={labelFontSize * 0.68}
                    fill={isBendLocked ? '#FEF3C7' : isSelected ? '#B45309' : '#FFFFFF'}
                    stroke="#B45309"
                    strokeWidth={strokeThin * 1.4}
                  />
                  <text
                    x={bx + labelFontSize * 0.95}
                    y={by - labelFontSize * 0.65}
                    fontSize={labelFontSize * 0.88}
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight={600}
                    fill="#B45309"
                  >
                    B{idx + 1} ({sign}
                    {b.turnDeg}°){isBendLocked ? ' 🔒' : ''}
                  </text>
                </g>
              );
            })}

            {/* Interactive, Draggable & Lockable Punto A Handle (vertexIdx = 0) */}
            {onUpdateSpec && !drawMode && geo.segments[0] && (
              <g
                onPointerDown={(ev) => startVertexDrag(ev, 0)}
                onDoubleClick={(ev) => {
                  ev.stopPropagation();
                  toggleVertexLock(0);
                }}
                style={{
                  cursor: lockedSet.has(0)
                    ? 'not-allowed'
                    : angleSnap5
                    ? CAD_CURSOR_COMPAS
                    : 'move',
                }}
              >
                {(() => {
                  const ptA = geo.segments[0].startPoint;
                  const ax = ptA.x;
                  const ay = -ptA.y;
                  const isALocked = lockedSet.has(0);
                  const isADragging = dragVertex?.vertexIdx === 0;
                  return (
                    <>
                      <circle
                        cx={ax}
                        cy={ay}
                        r={labelFontSize * 2.05}
                        fill={isALocked ? '#D97706' : '#0F172A'}
                        fillOpacity={
                          isADragging ? 0.24 : selectedStartPoint ? 0.16 : 0.08
                        }
                      />
                      {isALocked && (
                        <circle
                          cx={ax}
                          cy={ay}
                          r={labelFontSize * 1.2}
                          fill="none"
                          stroke="#D97706"
                          strokeWidth={strokeThin * 1.4}
                          strokeDasharray={`${strokeThin * 2.5} ${strokeThin * 2}`}
                        />
                      )}
                      <circle
                        cx={ax}
                        cy={ay}
                        r={labelFontSize * 0.72}
                        fill={
                          isALocked
                            ? '#FEF3C7'
                            : isADragging || selectedStartPoint
                            ? '#0F172A'
                            : '#FFFFFF'
                        }
                        stroke={isALocked ? '#B45309' : '#0F172A'}
                        strokeWidth={strokeThin * 1.8}
                      />
                      <text
                        x={ax - labelFontSize * 1.3}
                        y={ay + labelFontSize * 1.35}
                        fontSize={labelFontSize * 0.95}
                        fontFamily="IBM Plex Mono, monospace"
                        fontWeight={700}
                        fill={isALocked ? '#B45309' : '#0F172A'}
                      >
                        A{isALocked ? ' 🔒' : ''}
                      </text>
                      {isADragging && (
                        <text
                          x={ax + labelFontSize * 1.1}
                          y={ay + labelFontSize * 1.35}
                          fontSize={labelFontSize * 0.95}
                          fontFamily="IBM Plex Mono, monospace"
                          fontWeight={700}
                          fill="#1D4ED8"
                        >
                          {dragVertex.liveLengthMm} mm · {dragVertex.liveTurnDeg > 0 ? '+' : ''}
                          {dragVertex.liveTurnDeg}°
                        </text>
                      )}
                    </>
                  );
                })()}
              </g>
            )}

            {/* Draggable & Double-Click Lockable Vertex Handles (B1..Bn, Punto B) */}
            {onUpdateSpec &&
              !drawMode &&
              geo.segments.map((seg, idx) => {
                const vertexIdx = idx + 1;
                const isDraggingThis = dragVertex?.vertexIdx === vertexIdx;
                const isSegSelected = selectedSegmentIdx === idx;
                const isLocked = lockedSet.has(vertexIdx);
                const vx = seg.endPoint.x;
                const vy = -seg.endPoint.y;
                return (
                  <g
                    key={`drag-${seg.id}`}
                    onPointerDown={(ev) => startVertexDrag(ev, vertexIdx)}
                    onDoubleClick={(ev) => {
                      ev.stopPropagation();
                      toggleVertexLock(vertexIdx);
                    }}
                    style={{
                      cursor: isLocked
                        ? 'not-allowed'
                        : angleSnap5
                        ? CAD_CURSOR_COMPAS
                        : 'move',
                    }}
                  >
                    <circle
                      cx={vx}
                      cy={vy}
                      r={labelFontSize * 1.95}
                      fill={isLocked ? '#D97706' : '#1D4ED8'}
                      fillOpacity={
                        isDraggingThis ? 0.24 : isSegSelected || isLocked ? 0.14 : 0.08
                      }
                    />
                    {isLocked && (
                      <circle
                        cx={vx}
                        cy={vy}
                        r={labelFontSize * 1.15}
                        fill="none"
                        stroke="#D97706"
                        strokeWidth={strokeThin * 1.4}
                        strokeDasharray={`${strokeThin * 2.5} ${strokeThin * 2}`}
                      />
                    )}
                    <circle
                      cx={vx}
                      cy={vy}
                      r={labelFontSize * 0.65}
                      fill={
                        isLocked ? '#FEF3C7' : isDraggingThis ? '#1D4ED8' : '#FFFFFF'
                      }
                      stroke={isLocked ? '#B45309' : '#1D4ED8'}
                      strokeWidth={strokeThin * 1.8}
                    />
                    {isLocked && idx === geo.segments.length - 1 && (
                      <text
                        x={vx + labelFontSize * 1.05}
                        y={vy + labelFontSize * 1.25}
                        fontSize={labelFontSize * 0.88}
                        fontFamily="IBM Plex Mono, monospace"
                        fontWeight={700}
                        fill="#B45309"
                      >
                        B 🔒
                      </text>
                    )}
                    {isDraggingThis && (
                      <text
                        x={vx + labelFontSize * 1.1}
                        y={vy + labelFontSize * 1.3}
                        fontSize={labelFontSize * 0.95}
                        fontFamily="IBM Plex Mono, monospace"
                        fontWeight={700}
                        fill="#1D4ED8"
                      >
                        {dragVertex.liveLengthMm} mm · {dragVertex.liveTurnDeg > 0 ? '+' : ''}
                        {dragVertex.liveTurnDeg}°
                      </text>
                    )}
                  </g>
                );
              })}

            {/* Static A fallback only when read-only or in draw mode */}
            {(!onUpdateSpec || drawMode) && geo.centerline.length >= 2 && (
              <>
                <circle
                  cx={geo.centerline[0].x}
                  cy={-geo.centerline[0].y}
                  r={labelFontSize * 0.45}
                  fill={drawMode && drawOrigin === 'A' ? '#1D4ED8' : '#0F172A'}
                />
                <text
                  x={geo.centerline[0].x - labelFontSize * 1.1}
                  y={-geo.centerline[0].y + labelFontSize * 1.1}
                  fontSize={labelFontSize * 0.9}
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight={600}
                  fill={drawMode && drawOrigin === 'A' ? '#1D4ED8' : '#0F172A'}
                >
                  A
                </text>
              </>
            )}

            {/* Freehand Click-to-Draw Rubberband Preview */}
            {proposedDraw && (
              <g pointerEvents="none">
                <line
                  x1={proposedDraw.origin.x}
                  y1={-proposedDraw.origin.y}
                  x2={proposedDraw.end.x}
                  y2={-proposedDraw.end.y}
                  stroke="#1D4ED8"
                  strokeWidth={strokeFace}
                  strokeDasharray={`${strokeThin * 4} ${strokeThin * 2}`}
                />
                <circle
                  cx={proposedDraw.end.x}
                  cy={-proposedDraw.end.y}
                  r={labelFontSize * 0.55}
                  fill="#1D4ED8"
                />
                <text
                  x={(proposedDraw.origin.x + proposedDraw.end.x) / 2}
                  y={-(proposedDraw.origin.y + proposedDraw.end.y) / 2 - labelFontSize}
                  textAnchor="middle"
                  fontSize={labelFontSize * 0.95}
                  fontFamily="IBM Plex Mono, monospace"
                  fontWeight={600}
                  fill="#1D4ED8"
                >
                  {drawOrigin === 'A' ? 'Desde A: ' : '+'}
                  {proposedDraw.lengthMm} mm ({proposedDraw.turnDeg > 0 ? '+' : ''}
                  {proposedDraw.turnDeg}°)
                </text>
              </g>
            )}
          </svg>
        )}

        {/* Printed ISO Title Block (Cajetín Técnico) + Ink Stamp live directly ON the unified paper */}
        {isStamping && (
          <div className="pointer-events-none absolute top-4 right-5 z-30 stamp-slam select-none">
            <div className="border-2 border-[#15803D] bg-[#FDFDFB]/95 px-3 py-1.5 shadow-md">
              <div className="border border-[#15803D]/65 px-2.5 py-1 text-center font-mono">
                <div className="text-xs font-extrabold tracking-widest text-[#15803D]">
                  APROBADO ✓
                </div>
                <div className="text-[9px] font-semibold tracking-wide text-[#166534]">
                  PASANDO A CHAPAS →
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Compact ISO Title Block (< sm) */}
        <div className="pointer-events-none sm:hidden absolute bottom-2 right-2 border border-[#0B111A]/80 bg-[#FDFDFB]/96 font-mono tabular-nums text-[8.5px] leading-tight text-[#0B111A] shadow-xs">
          <div className="px-1.5 py-0.5 bg-[#0B111A] text-white text-[7.5px] font-bold uppercase tracking-wider">
            ISO · DES {fmtUy(geo.flatWidthMm, 1)} mm
          </div>
          <div className="px-1.5 py-0.5 flex items-center gap-1.5">
            <span>t {spec.thicknessMm.toFixed(2)}</span>
            <span className="text-slate-300">·</span>
            <span className={spec.visibleFace === 'A' ? 'text-[#1D4ED8] font-bold' : 'text-[#C2410C] font-bold'}>
              CARA {spec.visibleFace}
            </span>
          </div>
        </div>

        {/* Desktop & Tablet Compact ISO Title Block hugging bottom-right border clear of Compass */}
        <div className="pointer-events-none hidden sm:grid absolute bottom-2.5 right-2.5 grid-cols-2 border-[1.5px] border-[#0B111A]/85 bg-[#FDFDFB]/97 font-mono tabular-nums text-[8.5px] leading-tight text-[#0B111A] shadow-sm min-w-[184px]">
          <div className="col-span-2 px-2 py-0.5 bg-[#0B111A] text-white text-[7.5px] font-bold uppercase tracking-[0.1em] flex items-center justify-between gap-2">
            <span>NORMA ISO / IRAM</span>
            <span className="text-slate-300">PLANO TÉCNICO</span>
          </div>
          <div className="col-span-2 px-2 py-0.5 border-b border-slate-900/25 font-bold truncate max-w-[200px] text-[9.5px]">
            {profileName}
          </div>
          <div className="px-2 py-0.5 border-r border-slate-900/25">
            DES: <strong>{fmtUy(geo.flatWidthMm, 1)}</strong> mm
          </div>
          <div className="px-2 py-0.5">
            ESP: <strong>{spec.thicknessMm.toFixed(2)}</strong> mm
          </div>
          <div className="px-2 py-0.5 border-t border-r border-slate-900/25 uppercase font-semibold">
            {spec.measurementMode.slice(0, 3)}
          </div>
          <div
            className={`px-2 py-0.5 border-t border-slate-900/25 font-bold ${
              spec.visibleFace === 'A' ? 'text-[#1D4ED8]' : 'text-[#C2410C]'
            }`}
          >
            CARA {spec.visibleFace} ✓
          </div>
        </div>
        </div>
        {/* END Unified Scaled Paper Surface */}

        {/* Focused-view quick exit button (stays crisp outside scaled paper) */}
        {cameraStage === 'focused' && !isStamping && !dragVertex && (
          <button
            type="button"
            onClick={exitFocusToOverview}
            className="hidden md:inline-flex ui-press items-center gap-1.5 absolute top-2.5 left-3 z-30 border border-white/20 bg-[#0B111A]/92 backdrop-blur-xs px-2.5 py-1 rounded text-[10px] font-mono font-semibold text-white shadow-md hover:bg-[#1D4ED8]"
            title="Volver a ver todo el banco y herramientas (Esc)"
          >
            <Maximize2 className="w-3 h-3" />
            Esc · Vista tablero
          </button>
        )}

        {/* Top-of-Canvas Live Precision HUD while dragging or notifying about a locked vertex */}
        {dragVertex ? (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-30 pointer-events-none flex items-center gap-2 rounded-md border border-white/15 bg-[#0B111A]/95 text-white px-3 py-1.5 shadow-xl text-xs font-mono tabular-nums whitespace-nowrap">
            <span className="font-semibold text-sky-300">
              {dragVertex.vertexIdx === 0
                ? 'Punto A (s1)'
                : spec.segments[dragVertex.vertexIdx - 1]?.id}
            </span>
            <span>{dragVertex.liveLengthMm} mm</span>
            <span className="opacity-40">·</span>
            <span>
              {dragVertex.liveTurnDeg > 0 ? '+' : ''}
              {dragVertex.liveTurnDeg}°
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded-xs bg-white/12 text-sky-200">
              {dragVertex.shiftActive ? '5°' : 'Libre'}
            </span>
          </div>
        ) : (
          lockNotice && (
            <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-30 pointer-events-none flex items-center gap-1.5 rounded-md border border-amber-400/35 bg-[#0B111A]/95 text-amber-100 px-3 py-1.5 shadow-xl text-xs font-medium whitespace-nowrap">
              <Lock className="w-3 h-3 text-amber-300" />
              <span>{lockNotice}</span>
            </div>
          )
        )}

        {/* Subtle Wheel Hint when scrolling without Ctrl */}
        {wheelHintVisible && (
          <div className="pointer-events-none absolute top-11 left-1/2 -translate-x-1/2 z-30 rounded-md border border-white/15 bg-[#0B111A]/92 backdrop-blur-xs text-white px-3 py-1 text-[11px] font-medium shadow-md whitespace-nowrap">
            Usá <span className="font-mono font-bold">Ctrl + rueda</span> para acercar la hoja y cuadrícula
          </div>
        )}

        {/* Quiet Sheet Helper Caption — Positioned inside top-left paper margin so bottom Ruler apron stays 100% unobstructed */}
        {!dragVertex && !lockNotice && (benchViewMode === 'sidebar' || cameraStage !== 'focused') && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 sm:top-3 sm:left-3.5 max-w-[78%] sm:max-w-[65%]">
            <div className="inline-flex items-center gap-1.5 text-[9.5px] text-slate-600 bg-[#FDFDFB]/92 border border-slate-900/18 px-2 py-0.5 shadow-2xs">
              <span className="truncate sm:hidden">
                {drawMode
                  ? `Desde ${drawOrigin} · 2 toques corta`
                  : 'Tocá nodo · Pellizcá zoom'}
              </span>
              <span className="hidden sm:inline truncate">
                {drawMode
                  ? `Trazando desde ${drawOrigin} · Clic der. o Esc corta`
                  : benchViewMode === 'sidebar'
                  ? 'Arrastrá nodos · Ctrl + rueda acerca papel'
                  : 'Clic en nodo enfoca · Ctrl + rueda acerca papel'}
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[#1D4ED8] font-semibold shrink-0">
                A{spec.visibleFace === 'A' ? '✓' : ''}
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[#EA580C] font-semibold shrink-0">
                B{spec.visibleFace === 'B' ? '✓' : ''}
              </span>
            </div>
          </div>
        )}
        </div>
        );

        if (benchViewMode === 'sidebar') {
          return (
            <div className="relative flex flex-1 min-h-[364px] bg-[#F1F1EC]">
              <CadLeftToolDock
                drawMode={drawMode}
                onSetDrawMode={(next) => {
                  if (!next) {
                    if (drawMode) finishDrawStroke();
                  } else {
                    setDrawMode(true);
                  }
                }}
                drawOrigin={drawOrigin}
                onSetDrawOrigin={setDrawOrigin}
                onFinishDrawStroke={finishDrawStroke}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={onUndo ? () => triggerEraserAction('undo') : undefined}
                onRedo={onRedo ? () => triggerEraserAction('redo') : undefined}
                onRemoveLast={onRemoveLast}
                canRemoveLast={spec.segments.length > 1}
                angleSnap5={angleSnap5}
                onSetAngleSnap5={setAngleSnap5}
                precisionStepMm={precisionStepMm}
                onSetPrecisionStepMm={setPrecisionStepMm}
                measurementMode={spec.measurementMode}
                onSetMeasurementMode={
                  onUpdateSpec
                    ? (mode) => onUpdateSpec({ ...spec, measurementMode: mode }, true)
                    : undefined
                }
                onMirrorProfile={
                  onUpdateSpec
                    ? () => onUpdateSpec(mirrorProfileSpec(spec), true)
                    : undefined
                }
                onInvertProfile={
                  onUpdateSpec
                    ? () => onUpdateSpec(invertProfileSpec(spec), true)
                    : undefined
                }
                zoom={zoom}
                onZoomIn={() =>
                  setZoom((z) => Math.min(3.5, Number((z * 1.22).toFixed(2))))
                }
                onZoomOut={() =>
                  setZoom((z) => Math.max(0.6, Number((z / 1.22).toFixed(2))))
                }
                onResetView={resetView}
                onApproveAndNext={onApproveAndNext ? handleApproveSheet : undefined}
                canApprove={geo.valid}
                isStamping={isStamping}
              />
              <div className="relative flex-1 min-w-0 h-full overflow-hidden">
                {sheetSurface}
              </div>
            </div>
          );
        }

        return (
          <DraftingDeskBench
            cameraStage={cameraStage}
            onExitFocus={exitFocusToOverview}
            drawMode={drawMode}
            onToggleDrawMode={() => {
              if (drawMode) {
                finishDrawStroke();
              } else {
                setDrawMode(true);
                focusCameraOnSheet();
              }
            }}
            angleSnap5={angleSnap5}
            onToggleAngleSnap={() => setAngleSnap5((v) => !v)}
            precisionStepMm={precisionStepMm}
            onCyclePrecisionStep={cyclePrecisionStep}
            measurementMode={spec.measurementMode}
            onCycleMeasurementMode={onUpdateSpec ? cycleMeasurementMode : undefined}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={onUndo ? () => triggerEraserAction('undo') : undefined}
            onRedo={onRedo ? () => triggerEraserAction('redo') : undefined}
            onMirrorProfile={
              onUpdateSpec
                ? () => onUpdateSpec(mirrorProfileSpec(spec), true)
                : undefined
            }
            onApproveAndNext={onApproveAndNext ? handleApproveSheet : undefined}
            canApprove={geo.valid}
            isStamping={isStamping}
            eraserFlash={eraserFlash}
          >
            {sheetSurface}
          </DraftingDeskBench>
        );
      })()}

      {/* Precision Inspector — Docked below canvas on phones (< sm), anchored top-right in Sidebar mode or top-left in Bench mode */}
      {onUpdateSpec &&
        (selectedStartPoint || selectedSegment || selectedBend) &&
        !dragVertex && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className={`wizard-step-enter border-t-2 border-[#0B111A] bg-white p-3 space-y-2.5 text-xs sm:absolute sm:top-12 ${
              benchViewMode === 'sidebar' ? 'sm:right-3' : 'sm:left-3'
            } sm:z-30 sm:w-72 sm:max-h-[calc(100%-64px)] sm:overflow-y-auto thin-scroll sm:border sm:border-slate-300/95 sm:border-t-[3px] sm:border-t-[#0B111A] sm:rounded-lg sm:shadow-2xl`}
          >
            {selectedStartPoint && spec.segments[0] && (
              <>
                <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-900">
                      Punto A (Origen editable)
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleVertexLock(0)}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                        lockedSet.has(0)
                          ? 'bg-amber-50 border-amber-300 text-amber-800'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                      title="Bloquear o desbloquear Punto A (doble clic)"
                    >
                      {lockedSet.has(0) ? (
                        <>
                          <Lock className="w-3 h-3" />
                          Bloqueado
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3" />
                          Bloquear
                        </>
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedStartPoint(false)}
                    className="p-1 text-slate-400 hover:text-slate-700"
                    aria-label="Cerrar inspector"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {lockedSet.has(0) ? (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-[11px] text-amber-900 flex items-center justify-between gap-2">
                    <span>Punto A bloqueado para evitar cambios por error.</span>
                    <button
                      type="button"
                      onClick={() => toggleVertexLock(0)}
                      className="px-2 py-1 rounded bg-white border border-amber-300 font-semibold hover:bg-amber-100 shrink-0"
                    >
                      Desbloquear
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="text-[11px] text-slate-600">
                      Tramo inicial <strong>s1</strong> ({fmtUy(spec.segments[0].lengthMm, 1)} mm) · Rumbo{' '}
                      <span className="font-mono">{Math.round(spec.startHeadingDeg || 0)}°</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateSegmentValue(0, Math.max(5, spec.segments[0].lengthMm - precisionStepMm))
                        }
                        className="ui-press h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-mono font-semibold text-slate-700"
                        title={`Retraer ${precisionStepMm} mm`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        inputMode="decimal"
                        step={precisionStepMm === 1 ? 1 : 0.5}
                        value={spec.segments[0].lengthMm}
                        onChange={(e) =>
                          updateSegmentValue(0, Number(e.target.value.replace(',', '.')))
                        }
                        className="flex-1 min-w-0 h-8 rounded-lg border border-slate-300 px-2 text-right font-mono tabular-nums text-xs font-bold text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateSegmentValue(0, spec.segments[0].lengthMm + precisionStepMm)
                        }
                        className="ui-press h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-mono font-semibold text-slate-700"
                        title={`Estirar ${precisionStepMm} mm`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDrawOrigin('A');
                          setDrawMode(true);
                          setSelectedStartPoint(false);
                        }}
                        className="ui-press inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-[11px] font-semibold hover:bg-[#1E40AF]"
                      >
                        <PenTool className="w-3 h-3" />
                        Dibujar desde A
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const baseHeading = spec.startHeadingDeg || 0;
                          prependSegmentFromA(50, normalizeDeg(baseHeading - 90), 90);
                        }}
                        className="ui-press inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-[11px] font-semibold hover:bg-slate-50"
                      >
                        <Plus className="w-3 h-3" />
                        +50 mm · 90°
                      </button>
                    </div>

                    {spec.segments.length > 1 && (
                      <button
                        type="button"
                        onClick={removeFirstSegmentFromA}
                        className="ui-press w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-red-200 bg-red-50/70 text-[#B91C1C] text-[11px] font-semibold hover:bg-red-100/70"
                      >
                        <Trash2 className="w-3 h-3" />
                        Retirar tramo desde A
                      </button>
                    )}
                  </>
                )}
              </>
            )}

            {selectedSegment && selectedSegmentIdx !== null && (
              <>
                <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={selectedSegmentIdx <= 0}
                      onClick={() => onSelectSegment(selectedSegmentIdx - 1)}
                      className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                      aria-label="Tramo anterior"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-semibold text-slate-900 px-1">
                      Tramo {selectedSegment.id} ({selectedSegmentIdx + 1}/{spec.segments.length})
                    </span>
                    <button
                      type="button"
                      disabled={selectedSegmentIdx >= spec.segments.length - 1}
                      onClick={() => onSelectSegment(selectedSegmentIdx + 1)}
                      className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                      aria-label="Tramo siguiente"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleVertexLock(selectedSegmentIdx + 1)}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                        lockedSet.has(selectedSegmentIdx + 1)
                          ? 'bg-amber-50 border-amber-300 text-amber-800'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                      title="Bloquear vértice extremo de este tramo"
                    >
                      {lockedSet.has(selectedSegmentIdx + 1) ? (
                        <Lock className="w-3 h-3" />
                      ) : (
                        <Unlock className="w-3 h-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectSegment(null)}
                      className="p-1 text-slate-400 hover:text-slate-700"
                      aria-label="Cerrar inspector"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {lockedSet.has(selectedSegmentIdx + 1) ? (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-[11px] text-amber-900 flex items-center justify-between gap-2">
                    <span>Vértice bloqueado · desbloquealo para editar {selectedSegment.id}.</span>
                    <button
                      type="button"
                      onClick={() => toggleVertexLock(selectedSegmentIdx + 1)}
                      className="px-2 py-1 rounded bg-white border border-amber-300 font-semibold hover:bg-amber-100 shrink-0"
                    >
                      Desbloquear
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateSegmentValue(
                            selectedSegmentIdx,
                            Math.max(5, selectedSegment.lengthMm - 10)
                          )
                        }
                        className="ui-press h-9 px-2 rounded-lg border border-slate-200 hover:bg-slate-50 font-mono text-[11px] font-semibold text-slate-700"
                        title="Restar 1 cm"
                      >
                        -10
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSegmentValue(
                            selectedSegmentIdx,
                            Math.max(5, selectedSegment.lengthMm - precisionStepMm)
                          )
                        }
                        className="ui-press h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-mono text-xs font-semibold text-slate-700 flex items-center justify-center"
                        title={`Restar ${precisionStepMm} mm`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        inputMode="decimal"
                        step={precisionStepMm === 1 ? 1 : 0.5}
                        value={selectedSegment.lengthMm}
                        onChange={(e) =>
                          updateSegmentValue(
                            selectedSegmentIdx,
                            Number(e.target.value.replace(',', '.'))
                          )
                        }
                        className="flex-1 min-w-0 h-9 rounded-lg border border-slate-300 px-2 text-right font-mono tabular-nums text-sm font-bold text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateSegmentValue(
                            selectedSegmentIdx,
                            selectedSegment.lengthMm + precisionStepMm
                          )
                        }
                        className="ui-press h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-mono text-xs font-semibold text-slate-700 flex items-center justify-center"
                        title={`Sumar ${precisionStepMm} mm`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSegmentValue(selectedSegmentIdx, selectedSegment.lengthMm + 10)
                        }
                        className="ui-press h-9 px-2 rounded-lg border border-slate-200 hover:bg-slate-50 font-mono text-[11px] font-semibold text-slate-700"
                        title="Sumar 1 cm"
                      >
                        +10
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Paso ±{precisionStepMm} mm / ±10 mm</span>
                      <span className="font-mono">{fmtUy(selectedSegment.lengthMm / 10, 2)} cm</span>
                    </div>

                    {spec.segments.length < 20 && (
                      <button
                        type="button"
                        onClick={() => splitSegmentWithBend(selectedSegmentIdx, 45)}
                        className="ui-press w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-800"
                      >
                        <Scissors className="w-3.5 h-3.5 text-[#1D4ED8]" />
                        Dividir tramo (agregar nodo intermedio)
                      </button>
                    )}
                  </>
                )}
              </>
            )}

            {selectedBend && selectedBendIdx !== null && (
              <>
                <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={selectedBendIdx <= 0}
                      onClick={() => onSelectBend(selectedBendIdx - 1)}
                      className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                      aria-label="Pliegue anterior"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-semibold text-[#B45309] px-1">
                      Pliegue B{selectedBendIdx + 1} ({selectedBendIdx + 1}/{spec.bends.length})
                    </span>
                    <button
                      type="button"
                      disabled={selectedBendIdx >= spec.bends.length - 1}
                      onClick={() => onSelectBend(selectedBendIdx + 1)}
                      className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                      aria-label="Pliegue siguiente"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleVertexLock(selectedBendIdx + 1)}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                        lockedSet.has(selectedBendIdx + 1)
                          ? 'bg-amber-50 border-amber-300 text-amber-800'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                      title="Bloquear vértice del pliegue (doble clic)"
                    >
                      {lockedSet.has(selectedBendIdx + 1) ? (
                        <Lock className="w-3 h-3" />
                      ) : (
                        <Unlock className="w-3 h-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectBend(null)}
                      className="p-1 text-slate-400 hover:text-slate-700"
                      aria-label="Cerrar inspector"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {lockedSet.has(selectedBendIdx + 1) ? (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-[11px] text-amber-900 flex items-center justify-between gap-2">
                    <span>Pliegue B{selectedBendIdx + 1} bloqueado.</span>
                    <button
                      type="button"
                      onClick={() => toggleVertexLock(selectedBendIdx + 1)}
                      className="px-2 py-1 rounded bg-white border border-amber-300 font-semibold hover:bg-amber-100 shrink-0"
                    >
                      Desbloquear
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateBendValue(selectedBendIdx, {
                            turnDeg: Math.max(-175, selectedBend.turnDeg - 5),
                          })
                        }
                        className="ui-press h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-mono text-xs font-semibold text-slate-700"
                      >
                        -5°
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        step={5}
                        min={-175}
                        max={175}
                        value={selectedBend.turnDeg}
                        onChange={(e) =>
                          updateBendValue(selectedBendIdx, { turnDeg: Number(e.target.value) })
                        }
                        className="flex-1 min-w-0 h-9 rounded-lg border border-slate-300 px-2 text-center font-mono tabular-nums text-sm font-bold text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateBendValue(selectedBendIdx, {
                            turnDeg: Math.min(175, selectedBend.turnDeg + 5),
                          })
                        }
                        className="ui-press h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-mono text-xs font-semibold text-slate-700"
                      >
                        +5°
                      </button>
                      <input
                        type="number"
                        inputMode="decimal"
                        step={0.5}
                        min={0}
                        max={30}
                        value={selectedBend.innerRadiusMm}
                        onChange={(e) =>
                          updateBendValue(selectedBendIdx, {
                            innerRadiusMm: Number(e.target.value),
                          })
                        }
                        title="Radio interior (mm)"
                        className="w-16 h-9 rounded-lg border border-slate-300 px-1.5 text-right font-mono tabular-nums text-xs text-slate-900"
                      />
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {[-90, -45, 45, 90, 135].map((deg) => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() => updateBendValue(selectedBendIdx, { turnDeg: deg })}
                          className={`ui-press flex-1 py-1.5 rounded-md text-[11px] font-mono border ${
                            selectedBend.turnDeg === deg
                              ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] font-semibold'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {deg > 0 ? `+${deg}°` : `${deg}°`}
                        </button>
                      ))}
                    </div>

                    {/* Node Structural Alternatives: Split Corner into Intermediate Flange or Merge Lines */}
                    <div className="pt-2 border-t border-slate-100 space-y-1.5">
                      <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                        Alternativas del nodo B{selectedBendIdx + 1}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={spec.segments.length >= 20}
                          onClick={() => splitBendNode(selectedBendIdx)}
                          className="ui-press inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-blue-200 bg-blue-50/70 text-[#1D4ED8] text-[11px] font-semibold hover:bg-blue-100/70 disabled:opacity-40"
                          title="Separa las dos líneas de este nodo agregando un tramo intermedio editable"
                        >
                          <Scissors className="w-3.5 h-3.5 shrink-0" />
                          Separar nodo
                        </button>
                        <button
                          type="button"
                          disabled={spec.segments.length <= 1}
                          onClick={() => mergeBendNode(selectedBendIdx)}
                          className="ui-press inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-[11px] font-semibold hover:bg-slate-50 disabled:opacity-40"
                          title="Quita este pliegue y une las dos líneas en una sola recta"
                        >
                          <Merge className="w-3.5 h-3.5 shrink-0" />
                          Unir líneas
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}
    </div>
  );
};
