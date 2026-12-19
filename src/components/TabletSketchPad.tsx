import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGesture } from '@use-gesture/react';
import {
  Check,
  Delete,
  Eraser,
  Grid3X3,
  Keyboard,
  Magnet,
  Minus,
  Pencil,
  PenTool,
  Redo2,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Waypoints,
  X,
  Zap,
} from 'lucide-react';

type SketchTool = 'freehand' | 'polyline' | 'line' | 'note' | 'eraser';
type GridScaleMm = 10 | 25 | 50;

interface CanvasPoint {
  x: number;
  y: number;
  pressure: number;
}

interface SketchStroke {
  id: string;
  kind: 'freehand' | 'line' | 'polyline';
  points: CanvasPoint[];
  color: string;
  width: number;
}

interface SketchAnnotation {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
}

interface SketchSnapshot {
  strokes: SketchStroke[];
  annotations: SketchAnnotation[];
}

export interface SketchVectorHints {
  gridScaleMm: GridScaleMm;
  segmentsMm: number[];
  bendsTurnDeg: number[];
  isCleanGridPolyline: boolean;
}

export interface SketchExportPayload {
  base64: string;
  dataUrl: string;
  mimeType: 'image/png';
  fileName: string;
  annotationsSummary: string[];
  strokeCount: number;
  vectorHints: SketchVectorHints | null;
}

interface TabletSketchPadProps {
  onInterpret: (payload: SketchExportPayload) => void;
  onDirectGridConvert: (payload: SketchExportPayload) => void;
  loading?: boolean;
  isFullscreen?: boolean;
}

const GRID_STEP = 24;
const MAGNET_VERTEX_RADIUS = 16;

const INK_COLORS = [
  { hex: '#0F172A', label: 'Perfil (negro)' },
  { hex: '#1D4ED8', label: 'Cotas (azul)' },
  { hex: '#B45309', label: 'Ángulos (ámbar)' },
] as const;

const QUICK_ANNOTATIONS = [
  '90°',
  '45°',
  '135°',
  '50 mm',
  '100 mm',
  'L=2 m',
  'Chapa 1 mm',
  'Cara vista',
];

const KEYPAD_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0'] as const;

function normalizeDeg(deg: number): number {
  let d = deg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/** Ramer-Douglas-Peucker simplification for turning a freehand stroke into clean segments. */
function simplifyPoints(pts: CanvasPoint[], epsilon: number): CanvasPoint[] {
  if (pts.length <= 2) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  let maxDist = 0;
  let maxIdx = 0;

  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const denom = Math.hypot(dx, dy);

  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const dist =
      denom < 0.001
        ? Math.hypot(p.x - first.x, p.y - first.y)
        : Math.abs(dy * p.x - dx * p.y + last.x * first.y - last.y * first.x) / denom;
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPoints(pts.slice(0, maxIdx + 1), epsilon);
    const right = simplifyPoints(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function snapCoord(v: number): number {
  return Math.round(v / GRID_STEP) * GRID_STEP;
}

/** Quantize a segment direction to the nearest clean 15°/45°/90° angle when close. */
function quantizeEndpoint(origin: CanvasPoint, rawEnd: CanvasPoint, snapGrid: boolean): CanvasPoint {
  let target = snapGrid
    ? { x: snapCoord(rawEnd.x), y: snapCoord(rawEnd.y), pressure: rawEnd.pressure }
    : { ...rawEnd };

  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const len = Math.hypot(dx, dy);
  if (len < 6) return target;

  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const nearest45 = Math.round(angleDeg / 45) * 45;
  if (Math.abs(normalizeDeg(angleDeg - nearest45)) <= 10) {
    const rad = (nearest45 * Math.PI) / 180;
    const snappedLen = snapGrid ? Math.max(GRID_STEP, Math.round(len / GRID_STEP) * GRID_STEP) : len;
    target = {
      x: snapGrid ? snapCoord(origin.x + Math.cos(rad) * snappedLen) : origin.x + Math.cos(rad) * snappedLen,
      y: snapGrid ? snapCoord(origin.y + Math.sin(rad) * snappedLen) : origin.y + Math.sin(rad) * snappedLen,
      pressure: rawEnd.pressure,
    };
  }
  return target;
}

function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Extract an ordered open polyline chain from drawn profile strokes (default black ink or longest chain)
 * to provide geometric hints to Gemini Vision and enable instant direct-from-grid conversion.
 */
function extractSketchVectorHints(
  strokes: SketchStroke[],
  gridScaleMm: GridScaleMm
): SketchVectorHints | null {
  if (strokes.length === 0) return null;

  // Prefer primary profile ink (#0F172A); if user drew only in another color, use all strokes
  const primaryStrokes = strokes.filter((s) => s.color === '#0F172A');
  const sourceStrokes = primaryStrokes.length > 0 ? primaryStrokes : strokes;

  // Convert each stroke into a simplified point sequence
  const chains: Array<{ pts: CanvasPoint[]; clean: boolean }> = [];
  for (const s of sourceStrokes) {
    if (s.points.length < 2) continue;
    if (s.kind === 'line' || s.kind === 'polyline') {
      chains.push({ pts: [...s.points], clean: true });
    } else {
      const simplified = simplifyPoints(s.points, GRID_STEP * 0.45);
      if (simplified.length >= 2) {
        chains.push({ pts: simplified, clean: false });
      }
    }
  }
  if (chains.length === 0) return null;

  // Stitch connected chains whose endpoints touch within magnetic tolerance
  const merged = [...chains];
  let didMerge = true;
  while (didMerge && merged.length > 1) {
    didMerge = false;
    outer: for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const a = merged[i];
        const b = merged[j];
        const aStart = a.pts[0];
        const aEnd = a.pts[a.pts.length - 1];
        const bStart = b.pts[0];
        const bEnd = b.pts[b.pts.length - 1];

        let combined: CanvasPoint[] | null = null;
        if (Math.hypot(aEnd.x - bStart.x, aEnd.y - bStart.y) <= MAGNET_VERTEX_RADIUS) {
          combined = [...a.pts, ...b.pts.slice(1)];
        } else if (Math.hypot(aEnd.x - bEnd.x, aEnd.y - bEnd.y) <= MAGNET_VERTEX_RADIUS) {
          combined = [...a.pts, ...[...b.pts].reverse().slice(1)];
        } else if (Math.hypot(aStart.x - bEnd.x, aStart.y - bEnd.y) <= MAGNET_VERTEX_RADIUS) {
          combined = [...b.pts, ...a.pts.slice(1)];
        } else if (Math.hypot(aStart.x - bStart.x, aStart.y - bStart.y) <= MAGNET_VERTEX_RADIUS) {
          combined = [...[...b.pts].reverse(), ...a.pts.slice(1)];
        }

        if (combined) {
          merged.splice(j, 1);
          merged[i] = { pts: combined, clean: a.clean && b.clean };
          didMerge = true;
          break outer;
        }
      }
    }
  }

  // Pick the longest total-length chain as the primary cross-section profile
  const best = merged.reduce((acc, cur) => {
    const lenOf = (pts: CanvasPoint[]) =>
      pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
    return lenOf(cur.pts) > lenOf(acc.pts) ? cur : acc;
  }, merged[0]);

  const pts = best.pts;
  if (pts.length < 2) return null;

  // Build segments & signed turns in CAD Y-up coordinates (canvas Y grows downward, so dyCad = -(y2 - y1))
  const segmentsMm: number[] = [];
  const headingsDeg: number[] = [];

  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x;
    const dyCad = -(pts[i].y - pts[i - 1].y);
    const distPx = Math.hypot(dx, dyCad);
    if (distPx < 8) continue;

    const rawMm = (distPx / GRID_STEP) * gridScaleMm;
    const roundedMm = Math.max(5, Math.round(rawMm / 5) * 5);
    segmentsMm.push(roundedMm);
    headingsDeg.push((Math.atan2(dyCad, dx) * 180) / Math.PI);
  }

  if (segmentsMm.length === 0) return null;

  const bendsTurnDeg: number[] = [];
  for (let i = 1; i < headingsDeg.length; i++) {
    let delta = normalizeDeg(headingsDeg[i] - headingsDeg[i - 1]);
    delta = Math.round(delta / 5) * 5;
    if (Math.abs(delta) < 5) delta = delta >= 0 ? 5 : -5;
    if (Math.abs(delta) >= 175) delta = delta >= 0 ? 170 : -170;
    bendsTurnDeg.push(delta);
  }

  // Clean grid polyline: all segments came from polyline/line/snapped strokes and no separate floating strokes
  const isCleanGridPolyline = best.clean && segmentsMm.length >= 2;

  return {
    gridScaleMm,
    segmentsMm: segmentsMm.slice(0, 16),
    bendsTurnDeg: bendsTurnDeg.slice(0, 15),
    isCleanGridPolyline,
  };
}

export const TabletSketchPad: React.FC<TabletSketchPadProps> = ({
  onInterpret,
  onDirectGridConvert,
  loading = false,
  isFullscreen = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePointersRef = useRef<Set<number>>(new Set());
  const activeStrokeRef = useRef<SketchStroke | null>(null);
  const draggingNoteIdRef = useRef<string | null>(null);

  const [canvasSize, setCanvasSize] = useState({ width: 820, height: 460 });
  const [tool, setTool] = useState<SketchTool>('freehand');
  const [inkColor, setInkColor] = useState<string>(INK_COLORS[0].hex);
  const [showGrid, setShowGrid] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [gridScaleMm, setGridScaleMm] = useState<GridScaleMm>(25);
  const [stylusOnly, setStylusOnly] = useState(false);

  // Camera zoom & pan for comfortable tablet sketching
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const twoFingerPanRef = useRef<{ x: number; y: number } | null>(null);

  const [strokes, setStrokes] = useState<SketchStroke[]>([]);
  const [annotations, setAnnotations] = useState<SketchAnnotation[]>([]);
  const [undoStack, setUndoStack] = useState<SketchSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<SketchSnapshot[]>([]);

  // Active chained polyline vertices while using 'polyline' tool
  const [activePolylinePts, setActivePolylinePts] = useState<CanvasPoint[]>([]);
  const [hoverWorldPt, setHoverWorldPt] = useState<CanvasPoint | null>(null);
  const [livePreviewStroke, setLivePreviewStroke] = useState<SketchStroke | null>(null);

  // Annotation popover (numeric pad + quick chips + optional free text)
  const [pendingNote, setPendingNote] = useState<{
    x: number;
    y: number;
    editingId?: string;
  } | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [useFreeKeyboard, setUseFreeKeyboard] = useState(false);

  // Multi-touch Pinch-to-Zoom & 2-Finger Pan via @use-gesture/react
  useGesture(
    {
      onPinch: ({ offset: [scale], origin: [ox, oy], first, last }) => {
        activeStrokeRef.current = null;
        setLivePreviewStroke(null);
        setZoom(Math.min(3, Math.max(0.7, Number(scale.toFixed(2)))));
        if (first) {
          twoFingerPanRef.current = { x: ox, y: oy };
        } else if (twoFingerPanRef.current) {
          const dx = ox - twoFingerPanRef.current.x;
          const dy = oy - twoFingerPanRef.current.y;
          if (Math.hypot(dx, dy) < 80) {
            setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
          }
          twoFingerPanRef.current = { x: ox, y: oy };
        }
        if (last) {
          twoFingerPanRef.current = null;
        }
      },
      onWheel: ({ delta: [, dy], event }) => {
        if (!dy) return;
        event.preventDefault();
        setZoom((z) => {
          const factor = dy > 0 ? 0.93 : 1.07;
          return Math.min(3, Math.max(0.7, Number((z * factor).toFixed(2))));
        });
      },
    },
    {
      target: containerRef,
      eventOptions: { passive: false },
      pinch: { scaleBounds: { min: 0.7, max: 3 }, from: () => [zoom, 0] },
    }
  );

  // Clean up pointer tracking globally on release
  useEffect(() => {
    const onGlobalPointerEnd = (e: PointerEvent) => {
      activePointersRef.current.delete(e.pointerId);
    };
    window.addEventListener('pointerup', onGlobalPointerEnd);
    window.addEventListener('pointercancel', onGlobalPointerEnd);
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerEnd);
      window.removeEventListener('pointercancel', onGlobalPointerEnd);
    };
  }, []);

  // Measure container responsively
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 100 && rect.height > 100) {
        setCanvasSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };
    updateSize();
    const obs = new ResizeObserver(updateSize);
    obs.observe(el);
    return () => obs.disconnect();
  }, [isFullscreen]);

  const pushSnapshot = useCallback(
    (curStrokes: SketchStroke[], curNotes: SketchAnnotation[]) => {
      setUndoStack((prev) => [...prev.slice(-30), { strokes: curStrokes, annotations: curNotes }]);
      setRedoStack([]);
    },
    []
  );

  const commitActivePolyline = useCallback(() => {
    if (activePolylinePts.length >= 2) {
      pushSnapshot(strokes, annotations);
      setStrokes((prev) => [
        ...prev,
        {
          id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'polyline',
          points: activePolylinePts,
          color: inkColor,
          width: 3,
        },
      ]);
    }
    setActivePolylinePts([]);
  }, [activePolylinePts, annotations, inkColor, pushSnapshot, strokes]);

  const switchTool = (nextTool: SketchTool) => {
    if (tool === 'polyline' && nextTool !== 'polyline' && activePolylinePts.length > 0) {
      commitActivePolyline();
    }
    setTool(nextTool);
    if (nextTool !== 'note') setPendingNote(null);
  };

  const handleUndo = () => {
    if (activePolylinePts.length > 0) {
      setActivePolylinePts((pts) => pts.slice(0, -1));
      return;
    }
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, { strokes, annotations }]);
      setStrokes(last.strokes);
      setAnnotations(last.annotations);
      return prev.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, { strokes, annotations }]);
      setStrokes(next.strokes);
      setAnnotations(next.annotations);
      return prev.slice(0, -1);
    });
  };

  const handleClear = () => {
    if (strokes.length === 0 && annotations.length === 0 && activePolylinePts.length === 0) return;
    pushSnapshot(strokes, annotations);
    setStrokes([]);
    setAnnotations([]);
    setActivePolylinePts([]);
    setPendingNote(null);
  };

  const resetCamera = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // All existing stroke endpoints for magnetic vertex chaining when snapToGrid is active
  const magnetVertices = useMemo<CanvasPoint[]>(() => {
    const verts: CanvasPoint[] = [];
    for (const s of strokes) {
      if (s.points.length >= 2) {
        verts.push(s.points[0], s.points[s.points.length - 1]);
      }
    }
    return verts;
  }, [strokes]);

  const snapPointWithMagnet = useCallback(
    (raw: CanvasPoint): { pt: CanvasPoint; snappedToVertex: boolean } => {
      if (snapToGrid) {
        for (const v of magnetVertices) {
          if (Math.hypot(v.x - raw.x, v.y - raw.y) <= MAGNET_VERTEX_RADIUS / zoom) {
            return { pt: { x: v.x, y: v.y, pressure: raw.pressure }, snappedToVertex: true };
          }
        }
        return {
          pt: { x: snapCoord(raw.x), y: snapCoord(raw.y), pressure: raw.pressure },
          snappedToVertex: false,
        };
      }
      return { pt: raw, snappedToVertex: false };
    },
    [magnetVertices, snapToGrid, zoom]
  );

  // Convert screen pointer coordinates into world sheet coordinates
  const screenToWorld = useCallback(
    (clientX: number, clientY: number, pressure = 0.5): CanvasPoint => {
      const el = containerRef.current;
      if (!el) return { x: 0, y: 0, pressure };
      const rect = el.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - pan.x) / zoom,
        y: (sy - pan.y) / zoom,
        pressure,
      };
    },
    [pan.x, pan.y, zoom]
  );

  const worldToScreen = useCallback(
    (wx: number, wy: number) => ({
      x: wx * zoom + pan.x,
      y: wy * zoom + pan.y,
    }),
    [pan.x, pan.y, zoom]
  );

  // Combined strokes including an in-progress polyline (so direct convert & hints always see everything)
  const allStrokesForExport = useMemo(() => {
    if (activePolylinePts.length >= 2) {
      return [
        ...strokes,
        {
          id: 'active_poly',
          kind: 'polyline' as const,
          points: activePolylinePts,
          color: inkColor,
          width: 3,
        },
      ];
    }
    return strokes;
  }, [activePolylinePts, inkColor, strokes]);

  const liveVectorHints = useMemo(
    () => extractSketchVectorHints(allStrokesForExport, gridScaleMm),
    [allStrokesForExport, gridScaleMm]
  );

  // Draw helper shared by live interactive canvas and clean 2x PNG exporter
  const renderScene = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      opts: {
        includeGrid: boolean;
        faintGridForAi?: boolean;
        includeAnnotationsOnCanvas: boolean;
        applyCamera: boolean;
        previewStroke?: SketchStroke | null;
        inProgressPolyline?: CanvasPoint[];
        cursorWorld?: CanvasPoint | null;
      }
    ) => {
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      if (opts.applyCamera) {
        ctx.translate(pan.x, pan.y);
        ctx.scale(zoom, zoom);
      }

      // Compute visible world bounds so grid tiles seamlessly under zoom/pan
      const worldLeft = opts.applyCamera ? -pan.x / zoom : 0;
      const worldTop = opts.applyCamera ? -pan.y / zoom : 0;
      const worldRight = opts.applyCamera ? (width - pan.x) / zoom : width;
      const worldBottom = opts.applyCamera ? (height - pan.y) / zoom : height;

      if (opts.includeGrid) {
        const startX = Math.floor(worldLeft / GRID_STEP) * GRID_STEP;
        const startY = Math.floor(worldTop / GRID_STEP) * GRID_STEP;

        ctx.strokeStyle = opts.faintGridForAi ? '#F1F5F9' : '#E2E8F0';
        ctx.lineWidth = 1 / (opts.applyCamera ? zoom : 1);
        ctx.beginPath();
        for (let x = startX; x <= worldRight; x += GRID_STEP) {
          ctx.moveTo(x + 0.5, worldTop);
          ctx.lineTo(x + 0.5, worldBottom);
        }
        for (let y = startY; y <= worldBottom; y += GRID_STEP) {
          ctx.moveTo(worldLeft, y + 0.5);
          ctx.lineTo(worldRight, y + 0.5);
        }
        ctx.stroke();

        if (!opts.faintGridForAi) {
          const majorStep = GRID_STEP * 5;
          const mStartX = Math.floor(worldLeft / majorStep) * majorStep;
          const mStartY = Math.floor(worldTop / majorStep) * majorStep;
          ctx.strokeStyle = '#CBD5E1';
          ctx.beginPath();
          for (let x = mStartX; x <= worldRight; x += majorStep) {
            ctx.moveTo(x + 0.5, worldTop);
            ctx.lineTo(x + 0.5, worldBottom);
          }
          for (let y = mStartY; y <= worldBottom; y += majorStep) {
            ctx.moveTo(worldLeft, y + 0.5);
            ctx.lineTo(worldRight, y + 0.5);
          }
          ctx.stroke();
        }
      }

      const drawDimensionTag = (x: number, y: number, label: string, bg = 'rgba(15, 23, 42, 0.9)') => {
        ctx.save();
        ctx.font = '600 11px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = bg;
        ctx.fillRect(x - tw / 2 - 5, y - 9, tw + 10, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x, y);
        ctx.restore();
      };

      const drawStroke = (s: SketchStroke, isPreview = false) => {
        if (s.points.length === 0) return;
        ctx.save();
        ctx.strokeStyle = s.color;
        ctx.fillStyle = s.color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (isPreview && s.kind === 'line') {
          ctx.setLineDash([6, 4]);
        }

        if (s.points.length === 1) {
          ctx.beginPath();
          ctx.arc(s.points[0].x, s.points[0].y, Math.max(1.8, s.width / 2), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          return;
        }

        if (s.kind === 'line' || s.kind === 'polyline') {
          ctx.lineWidth = s.width;
          ctx.beginPath();
          ctx.moveTo(s.points[0].x, s.points[0].y);
          for (let i = 1; i < s.points.length; i++) {
            ctx.lineTo(s.points[i].x, s.points[i].y);
          }
          ctx.stroke();

          ctx.setLineDash([]);
          for (const pt of s.points) {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 3.4, 0, Math.PI * 2);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.lineWidth = 1.8;
            ctx.strokeStyle = s.color;
            ctx.stroke();
          }

          if (isPreview && s.kind === 'line' && s.points.length === 2) {
            const [p0, p1] = s.points;
            const dx = p1.x - p0.x;
            const dyCad = -(p1.y - p0.y);
            const distPx = Math.hypot(dx, dyCad);
            if (distPx > 12) {
              const deg = Math.round((Math.atan2(dyCad, dx) * 180) / Math.PI);
              const mm = Math.max(5, Math.round(((distPx / GRID_STEP) * gridScaleMm) / 5) * 5);
              drawDimensionTag((p0.x + p1.x) / 2, (p0.y + p1.y) / 2 - 14, `${mm} mm · ${deg}°`);
            }
          }
        } else {
          for (let i = 1; i < s.points.length; i++) {
            const prev = s.points[i - 1];
            const curr = s.points[i];
            const midX = (prev.x + curr.x) / 2;
            const midY = (prev.y + curr.y) / 2;
            const pressureFactor = curr.pressure > 0 ? 0.65 + curr.pressure * 0.8 : 1;
            ctx.lineWidth = Math.max(1.6, Math.min(6, s.width * pressureFactor));
            ctx.beginPath();
            if (i === 1) {
              ctx.moveTo(prev.x, prev.y);
              ctx.lineTo(midX, midY);
            } else {
              const prevPrev = s.points[i - 2];
              const prevMidX = (prevPrev.x + prev.x) / 2;
              const prevMidY = (prevPrev.y + prev.y) / 2;
              ctx.moveTo(prevMidX, prevMidY);
              ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
            }
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      const strokesToDraw = opts.applyCamera ? strokes : allStrokesForExport;
      for (const s of strokesToDraw) {
        drawStroke(s, false);
      }

      if (opts.previewStroke) {
        drawStroke(opts.previewStroke, true);
      }

      // Draw active in-progress chained polyline with live leg mm + corner bend angles
      const poly = opts.inProgressPolyline || [];
      if (opts.applyCamera && poly.length > 0) {
        ctx.save();
        ctx.strokeStyle = inkColor;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(poly[0].x, poly[0].y);
        for (let i = 1; i < poly.length; i++) {
          ctx.lineTo(poly[i].x, poly[i].y);
        }
        ctx.stroke();

        // Rubberband preview from last vertex to cursor
        if (opts.cursorWorld) {
          const last = poly[poly.length - 1];
          const previewEnd = snapToGrid
            ? quantizeEndpoint(last, opts.cursorWorld, true)
            : opts.cursorWorld;
          const distPx = Math.hypot(previewEnd.x - last.x, previewEnd.y - last.y);
          if (distPx > 8) {
            ctx.save();
            ctx.strokeStyle = '#1D4ED8';
            ctx.lineWidth = 2.4;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.moveTo(last.x, last.y);
            ctx.lineTo(previewEnd.x, previewEnd.y);
            ctx.stroke();
            ctx.restore();

            const mm = Math.max(5, Math.round(((distPx / GRID_STEP) * gridScaleMm) / 5) * 5);
            let turnLabel = '';
            if (poly.length >= 2) {
              const prev = poly[poly.length - 2];
              const h1 = (Math.atan2(-(last.y - prev.y), last.x - prev.x) * 180) / Math.PI;
              const h2 = (Math.atan2(-(previewEnd.y - last.y), previewEnd.x - last.x) * 180) / Math.PI;
              const turn = Math.round(normalizeDeg(h2 - h1) / 5) * 5;
              turnLabel = ` · ${turn > 0 ? '+' : ''}${turn}°`;
            }
            drawDimensionTag(
              (last.x + previewEnd.x) / 2,
              (last.y + previewEnd.y) / 2 - 14,
              `${mm} mm${turnLabel}`,
              'rgba(29, 78, 216, 0.92)'
            );
          }
        }

        // Segment lengths on committed polyline legs
        for (let i = 1; i < poly.length; i++) {
          const p0 = poly[i - 1];
          const p1 = poly[i];
          const distPx = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          const mm = Math.max(5, Math.round(((distPx / GRID_STEP) * gridScaleMm) / 5) * 5);
          drawDimensionTag((p0.x + p1.x) / 2, (p0.y + p1.y) / 2 - 12, `${mm} mm`);
        }

        // Nodes on polyline vertices
        for (let i = 0; i < poly.length; i++) {
          const pt = poly[i];
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, i === poly.length - 1 ? 5.2 : 3.6, 0, Math.PI * 2);
          ctx.fillStyle = i === poly.length - 1 ? '#1D4ED8' : '#FFFFFF';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#1D4ED8';
          ctx.stroke();
        }
        ctx.restore();
      }

      // Snap magnetic cursor dot
      if (opts.applyCamera && opts.cursorWorld && snapToGrid && tool !== 'eraser' && tool !== 'note') {
        const snapped = snapPointWithMagnet(opts.cursorWorld);
        ctx.save();
        ctx.beginPath();
        ctx.arc(snapped.pt.x, snapped.pt.y, snapped.snappedToVertex ? 7.5 : 5, 0, Math.PI * 2);
        ctx.fillStyle = snapped.snappedToVertex
          ? 'rgba(29, 78, 216, 0.35)'
          : 'rgba(29, 78, 216, 0.2)';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#1D4ED8';
        ctx.stroke();
        ctx.restore();
      }

      if (opts.includeAnnotationsOnCanvas) {
        for (const note of annotations) {
          ctx.save();
          ctx.font = '700 16px "IBM Plex Mono", sans-serif';
          const textW = ctx.measureText(note.text).width;
          const padX = 9;
          const boxW = textW + padX * 2;
          const boxH = 28;
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = note.color;
          ctx.lineWidth = 2;
          ctx.fillRect(note.x - boxW / 2, note.y - boxH / 2, boxW, boxH);
          ctx.strokeRect(note.x - boxW / 2, note.y - boxH / 2, boxW, boxH);
          ctx.fillStyle = note.color;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(note.text, note.x, note.y + 0.5);
          ctx.restore();
        }
      }

      ctx.restore();
    },
    [
      allStrokesForExport,
      annotations,
      gridScaleMm,
      inkColor,
      pan.x,
      pan.y,
      snapPointWithMagnet,
      snapToGrid,
      strokes,
      tool,
      zoom,
    ]
  );

  // Redraw live interactive canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvasSize.width * dpr;
    canvas.height = canvasSize.height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderScene(ctx, canvasSize.width, canvasSize.height, {
      includeGrid: showGrid,
      includeAnnotationsOnCanvas: false,
      applyCamera: true,
      previewStroke: livePreviewStroke,
      inProgressPolyline: activePolylinePts,
      cursorWorld: hoverWorldPt,
    });
  }, [
    activePolylinePts,
    canvasSize,
    hoverWorldPt,
    livePreviewStroke,
    renderScene,
    showGrid,
  ]);

  const eraseAt = (pt: CanvasPoint) => {
    const eraseRadius = 18 / zoom;
    const hitStroke = strokes.some((s) => {
      if (s.points.length === 1) {
        return Math.hypot(s.points[0].x - pt.x, s.points[0].y - pt.y) <= eraseRadius;
      }
      for (let i = 1; i < s.points.length; i++) {
        const d = distanceToSegment(
          pt.x,
          pt.y,
          s.points[i - 1].x,
          s.points[i - 1].y,
          s.points[i].x,
          s.points[i].y
        );
        if (d <= eraseRadius) return true;
      }
      return false;
    });

    const hitNote = annotations.some(
      (n) => Math.abs(n.x - pt.x) <= 44 / zoom && Math.abs(n.y - pt.y) <= 18 / zoom
    );

    if (hitStroke || hitNote) {
      pushSnapshot(strokes, annotations);
      if (hitStroke) {
        setStrokes((prev) =>
          prev.filter((s) => {
            if (s.points.length === 1) {
              return Math.hypot(s.points[0].x - pt.x, s.points[0].y - pt.y) > eraseRadius;
            }
            for (let i = 1; i < s.points.length; i++) {
              const d = distanceToSegment(
                pt.x,
                pt.y,
                s.points[i - 1].x,
                s.points[i - 1].y,
                s.points[i].x,
                s.points[i].y
              );
              if (d <= eraseRadius) return false;
            }
            return true;
          })
        );
      }
      if (hitNote) {
        setAnnotations((prev) =>
          prev.filter((n) => Math.abs(n.x - pt.x) > 44 / zoom || Math.abs(n.y - pt.y) > 18 / zoom)
        );
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (stylusOnly && e.pointerType === 'touch') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    activePointersRef.current.add(e.pointerId);
    if (activePointersRef.current.size > 1) {
      // Multi-touch active (2-finger pinch/pan): cancel single-finger drawing cleanly
      activeStrokeRef.current = null;
      setLivePreviewStroke(null);
      return;
    }

    const pt = screenToWorld(
      e.clientX,
      e.clientY,
      e.pointerType === 'pen' ? Math.max(0.2, e.pressure || 0.5) : 0.5
    );

    if (tool === 'note') {
      setPendingNote({ x: pt.x, y: pt.y });
      setNoteDraft('');
      setUseFreeKeyboard(false);
      return;
    }

    if (tool === 'polyline') {
      const snapped = snapPointWithMagnet(pt).pt;
      if (activePolylinePts.length === 0) {
        setActivePolylinePts([snapped]);
      } else {
        const last = activePolylinePts[activePolylinePts.length - 1];
        const nextPt = snapToGrid ? quantizeEndpoint(last, snapped, true) : snapped;
        if (Math.hypot(nextPt.x - last.x, nextPt.y - last.y) < 8) {
          // Tapping the same final vertex finishes the polyline cleanly
          commitActivePolyline();
        } else {
          setActivePolylinePts((prev) => [...prev, nextPt]);
        }
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'eraser') {
      eraseAt(pt);
      return;
    }

    const startPt = snapPointWithMagnet(pt).pt;
    const nextStroke: SketchStroke = {
      id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: tool === 'line' ? 'line' : 'freehand',
      points: tool === 'line' ? [startPt, startPt] : [startPt],
      color: inkColor,
      width: tool === 'line' ? 3 : 2.8,
    };

    activeStrokeRef.current = nextStroke;
    setLivePreviewStroke(nextStroke);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (stylusOnly && e.pointerType === 'touch') return;
    if (activePointersRef.current.size > 1) return;

    const pt = screenToWorld(
      e.clientX,
      e.clientY,
      e.pointerType === 'pen' ? Math.max(0.2, e.pressure || 0.5) : 0.5
    );
    setHoverWorldPt(pt);

    if (tool === 'eraser' && e.buttons > 0) {
      eraseAt(pt);
      return;
    }

    const current = activeStrokeRef.current;
    if (!current) return;

    if (current.kind === 'line') {
      const endPt = snapToGrid ? quantizeEndpoint(current.points[0], pt, true) : pt;
      const updated: SketchStroke = { ...current, points: [current.points[0], endPt] };
      activeStrokeRef.current = updated;
      setLivePreviewStroke(updated);
    } else {
      const last = current.points[current.points.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) < 2 / zoom) return;
      const updated: SketchStroke = {
        ...current,
        points: [...current.points, pt],
      };
      activeStrokeRef.current = updated;
      setLivePreviewStroke(updated);
    }
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const current = activeStrokeRef.current;
    if (!current) return;
    activeStrokeRef.current = null;
    setLivePreviewStroke(null);

    if (current.kind === 'line') {
      const [p0, p1] = current.points;
      if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 6) return;
      pushSnapshot(strokes, annotations);
      setStrokes((prev) => [...prev, current]);
      return;
    }

    // Freehand stroke: when Snap to Grid is enabled, simplify + quantize 45°/90° legs + snap corners
    if (snapToGrid && current.points.length >= 2) {
      const simplified = simplifyPoints(current.points, GRID_STEP * 0.55);
      const rectified: CanvasPoint[] = [snapPointWithMagnet(simplified[0]).pt];
      for (let i = 1; i < simplified.length; i++) {
        const prev = rectified[rectified.length - 1];
        const nextPt = quantizeEndpoint(prev, simplified[i], true);
        if (Math.hypot(nextPt.x - prev.x, nextPt.y - prev.y) >= 8) {
          rectified.push(nextPt);
        }
      }
      if (rectified.length >= 2) {
        pushSnapshot(strokes, annotations);
        setStrokes((prev) => [
          ...prev,
          { ...current, kind: 'polyline', points: rectified, width: 3 },
        ]);
        return;
      }
    }

    pushSnapshot(strokes, annotations);
    setStrokes((prev) => [...prev, current]);
  };

  const commitAnnotation = (textValue: string) => {
    const clean = textValue.trim();
    if (!clean || !pendingNote) {
      setPendingNote(null);
      return;
    }
    pushSnapshot(strokes, annotations);
    if (pendingNote.editingId) {
      setAnnotations((prev) =>
        prev.map((a) => (a.id === pendingNote.editingId ? { ...a, text: clean } : a))
      );
    } else {
      setAnnotations((prev) => [
        ...prev,
        {
          id: `nt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          x: pendingNote.x,
          y: pendingNote.y,
          text: clean,
          color: inkColor,
        },
      ]);
    }
    setPendingNote(null);
    setNoteDraft('');
  };

  const appendUnitAndCommit = (unit: ' mm' | ' cm' | '°') => {
    const clean = noteDraft.trim().replace(/(mm|cm|°)$/i, '').trim();
    if (!clean) return;
    commitAnnotation(`${clean}${unit}`);
  };

  const removeAnnotation = (id: string) => {
    pushSnapshot(strokes, annotations);
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
  };

  const handleNotePointerDown = (e: React.PointerEvent<HTMLDivElement>, note: SketchAnnotation) => {
    e.stopPropagation();
    draggingNoteIdRef.current = note.id;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleNotePointerMove = (e: React.PointerEvent<HTMLDivElement>, id: string) => {
    if (draggingNoteIdRef.current !== id) return;
    e.stopPropagation();
    const w = screenToWorld(e.clientX, e.clientY);
    setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, x: w.x, y: w.y } : a)));
  };

  const handleNotePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    draggingNoteIdRef.current = null;
  };

  const buildExportPayload = (): SketchExportPayload | null => {
    const activeStrokes = allStrokesForExport;
    if (activeStrokes.length === 0 && annotations.length === 0) return null;

    // Commit any active polyline into permanent strokes before exporting
    if (activePolylinePts.length >= 2) {
      commitActivePolyline();
    }

    const exportCanvas = document.createElement('canvas');
    const scale = 2;
    exportCanvas.width = canvasSize.width * scale;
    exportCanvas.height = canvasSize.height * scale;
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) return null;

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    renderScene(ctx, canvasSize.width, canvasSize.height, {
      includeGrid: showGrid,
      faintGridForAi: true,
      includeAnnotationsOnCanvas: true,
      applyCamera: false,
      previewStroke: null,
      inProgressPolyline: [],
      cursorWorld: null,
    });

    const dataUrl = exportCanvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1] || '';

    return {
      base64,
      dataUrl,
      mimeType: 'image/png',
      fileName: `bosquejo-tablet-${Date.now()}.png`,
      annotationsSummary: annotations.map((a) => a.text),
      strokeCount: activeStrokes.length,
      vectorHints: extractSketchVectorHints(activeStrokes, gridScaleMm),
    };
  };

  const handleExportAndInterpret = () => {
    const payload = buildExportPayload();
    if (payload) onInterpret(payload);
  };

  const handleDirectConvert = () => {
    const payload = buildExportPayload();
    if (payload && payload.vectorHints) {
      onDirectGridConvert(payload);
    }
  };

  const hasDrawing = strokes.length > 0 || annotations.length > 0 || activePolylinePts.length >= 2;
  const canDirectConvert = Boolean(liveVectorHints?.isCleanGridPolyline && annotations.length === 0);

  // Position floating annotation keypad inside container bounds
  const pendingNoteScreenPos = pendingNote
    ? worldToScreen(pendingNote.x, pendingNote.y)
    : null;

  return (
    <div className={`flex flex-col gap-2 ${isFullscreen ? 'flex-1 min-h-0' : ''}`}>
      {/* Tablet Sketch Toolbar — >= 44px touch targets, single-line controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl border border-slate-200 bg-slate-50/90 shrink-0">
        {/* Drawing Tools */}
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['freehand', 'Lápiz libre', PenTool],
              ['polyline', 'Polilínea', Waypoints],
              ['line', 'Línea', Minus],
              ['note', 'Cota / Nota', Type],
              ['eraser', 'Borrador', Eraser],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = tool === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => switchTool(id)}
                className={`ui-press inline-flex items-center gap-1.5 min-h-[42px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            );
          })}

          {tool === 'polyline' && activePolylinePts.length >= 2 && (
            <button
              type="button"
              onClick={commitActivePolyline}
              className="ui-press inline-flex items-center gap-1 min-h-[42px] px-3 rounded-lg bg-[#15803D] text-white text-xs font-semibold hover:bg-green-700 whitespace-nowrap shrink-0"
            >
              <Check className="w-4 h-4" />
              Terminar trazo
            </button>
          )}
        </div>

        {/* Grid, Snap, Scale, Palm Rejection, Colors & History */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            title="Mostrar u ocultar cuadrícula"
            className={`ui-press inline-flex items-center gap-1 min-h-[42px] px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 ${
              showGrid
                ? 'border-slate-900 bg-slate-100 text-slate-900'
                : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
            }`}
          >
            <Grid3X3 className="w-4 h-4" />
            <span className="hidden lg:inline">Grilla</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSnapToGrid((v) => {
                const next = !v;
                if (next) setShowGrid(true);
                return next;
              });
            }}
            title="Adherir trazos y extremos a la cuadrícula (45°/90°)"
            className={`ui-press inline-flex items-center gap-1 min-h-[42px] px-2.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 ${
              snapToGrid
                ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Magnet className="w-4 h-4" />
            <span>Adherir</span>
          </button>

          {/* Grid Scale Selector */}
          <div
            className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg text-[11px]"
            title="Escala de cada cuadro de la cuadrícula"
          >
            {([10, 25, 50] as GridScaleMm[]).map((scaleMm) => (
              <button
                key={scaleMm}
                type="button"
                onClick={() => setGridScaleMm(scaleMm)}
                className={`min-h-[34px] px-2 rounded-md font-mono tabular-nums font-medium whitespace-nowrap transition-colors ${
                  gridScaleMm === scaleMm
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {scaleMm}
              </button>
            ))}
            <span className="px-1.5 text-[10px] font-mono text-slate-500 whitespace-nowrap">
              mm/c
            </span>
          </div>

          <button
            type="button"
            onClick={() => setStylusOnly((v) => !v)}
            title="Rechazo de palma: acepta solo lápiz óptico (Apple Pencil / S-Pen)"
            className={`ui-press inline-flex items-center gap-1 min-h-[42px] px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 ${
              stylusOnly
                ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Pencil className="w-4 h-4" />
            <span className="hidden xl:inline">Solo lápiz</span>
          </button>

          {/* 3 Technical Ink Swatches */}
          <div className="inline-flex items-center gap-1 px-1.5 min-h-[42px] rounded-lg border border-slate-200 bg-white">
            {INK_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setInkColor(c.hex)}
                title={c.label}
                aria-label={c.label}
                className={`w-6 h-6 rounded-full border-2 transition-transform ${
                  inkColor === c.hex
                    ? 'border-slate-900 scale-110 ring-2 ring-blue-200'
                    : 'border-white hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          {/* Undo / Redo / Clear / Reset Zoom */}
          <div className="inline-flex items-center gap-0.5 pl-1 border-l border-slate-200">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0 && activePolylinePts.length === 0}
              title="Deshacer"
              aria-label="Deshacer"
              className="ui-press min-h-[42px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-200/70 text-slate-700 disabled:opacity-30"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              title="Rehacer"
              aria-label="Rehacer"
              className="ui-press min-h-[42px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-200/70 text-slate-700 disabled:opacity-30"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
              <button
                type="button"
                onClick={resetCamera}
                title="Restablecer zoom"
                aria-label="Restablecer zoom"
                className="ui-press min-h-[42px] px-2 flex items-center gap-1 rounded-lg hover:bg-slate-200/70 text-slate-700 text-[11px] font-mono tabular-nums"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {Math.round(zoom * 100)}%
              </button>
            )}
            <button
              type="button"
              onClick={handleClear}
              disabled={!hasDrawing}
              title="Limpiar hoja"
              aria-label="Limpiar hoja"
              className="ui-press min-h-[42px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-red-50 text-slate-600 hover:text-[#B91C1C] disabled:opacity-30"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Tablet Drawing Sheet (Pinch-to-Zoom + 2-Finger Pan + Pressure Ink) */}
      <div
        ref={containerRef}
        className={`relative w-full rounded-xl border border-slate-300 bg-white overflow-hidden select-none touch-none shadow-inner ${
          isFullscreen ? 'flex-1 min-h-[360px]' : 'h-[400px] sm:h-[470px]'
        }`}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onPointerLeave={() => setHoverWorldPt(null)}
          className={`w-full h-full block touch-none ${
            tool === 'eraser'
              ? 'cursor-cell'
              : tool === 'note'
              ? 'cursor-text'
              : 'cursor-crosshair'
          }`}
        />

        {/* Quiet empty-sheet prompt */}
        {!hasDrawing && !pendingNote && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
            <p className="text-sm font-semibold text-slate-500">
              {tool === 'polyline'
                ? 'Tocá cada esquina del perfil para encadenar tramos'
                : 'Dibujá el corte del perfil con lápiz óptico o dedo'}
            </p>
            <p className="text-xs text-slate-400 mt-1 max-w-md">
              Pellizcá con dos dedos para acercar · Tocá «Cota / Nota» para sumar medidas o ángulos sin abrir el teclado · Escala actual: 1 cuadro = {gridScaleMm} mm.
            </p>
          </div>
        )}

        {/* Placed Draggable & Tap-to-Edit Technical Annotations */}
        {annotations.map((note) => {
          const pos = worldToScreen(note.x, note.y);
          return (
            <div
              key={note.id}
              onPointerDown={(e) => handleNotePointerDown(e, note)}
              onPointerMove={(e) => handleNotePointerMove(e, note.id)}
              onPointerUp={handleNotePointerUp}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setPendingNote({ x: note.x, y: note.y, editingId: note.id });
                setNoteDraft(note.text);
                setUseFreeKeyboard(false);
              }}
              style={{
                left: `${pos.x}px`,
                top: `${pos.y}px`,
                borderColor: note.color,
                color: note.color,
              }}
              title="Arrastrá para mover · Doble toque para editar"
              className="absolute -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 bg-white/95 border-2 rounded-md px-2 py-0.5 shadow-sm font-mono tabular-nums text-xs font-bold cursor-grab active:cursor-grabbing select-none"
            >
              <span>{note.text}</span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  removeAnnotation(note.id);
                }}
                aria-label={`Quitar nota ${note.text}`}
                className="text-slate-400 hover:text-[#B91C1C] p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        {/* Floating Tablet Numeric Keypad & Quick Chips Popover (Zero system keyboard popup!) */}
        {pendingNote && pendingNoteScreenPos && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: `${Math.min(Math.max(156, pendingNoteScreenPos.x), Math.max(156, canvasSize.width - 156))}px`,
              top: `${Math.min(Math.max(145, pendingNoteScreenPos.y), Math.max(145, canvasSize.height - 155))}px`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20 w-[296px] rounded-xl border border-slate-300 bg-white p-2.5 shadow-2xl space-y-2"
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
              <span>{pendingNote.editingId ? 'Editar cota o nota' : 'Cota, ángulo o nota'}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setUseFreeKeyboard((v) => !v)}
                  title={useFreeKeyboard ? 'Usar teclado numérico' : 'Escribir texto libre'}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium border ${
                    useFreeKeyboard
                      ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Keyboard className="w-3 h-3" />
                  {useFreeKeyboard ? 'Numérico' : 'Texto'}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingNote(null)}
                  className="text-slate-400 hover:text-slate-700 p-1"
                  aria-label="Cerrar"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {useFreeKeyboard ? (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitAnnotation(noteDraft);
                    } else if (e.key === 'Escape') {
                      setPendingNote(null);
                    }
                  }}
                  placeholder="Ej: Cara vista exterior, L=2,4 m"
                  className="flex-1 min-w-0 h-10 rounded-lg border border-slate-300 px-2.5 text-xs font-mono text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => commitAnnotation(noteDraft)}
                  disabled={!noteDraft.trim()}
                  className="px-3 h-10 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-[#1E40AF] disabled:opacity-40 whitespace-nowrap"
                >
                  Fijar
                </button>
              </div>
            ) : (
              <>
                {/* Display bar + Backspace */}
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 h-10 rounded-lg border border-slate-300 bg-slate-50 px-3 flex items-center justify-end font-mono tabular-nums text-base font-bold text-slate-900">
                    {noteDraft || <span className="text-slate-400 text-xs font-normal">Ingresá valor…</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => setNoteDraft((v) => v.slice(0, -1))}
                    aria-label="Borrar último dígito"
                    className="ui-press h-10 w-10 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-700"
                  >
                    <Delete className="w-4 h-4" />
                  </button>
                </div>

                {/* Touch Numeric Grid + Unit Commit Buttons */}
                <div className="grid grid-cols-4 gap-1">
                  <div className="col-span-3 grid grid-cols-3 gap-1">
                    {KEYPAD_KEYS.map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setNoteDraft((v) => (v.length < 10 ? v + k : v))}
                        className="ui-press h-10 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 font-mono text-sm font-semibold text-slate-900"
                      >
                        {k}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setNoteDraft('')}
                      className="ui-press h-10 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-600"
                    >
                      C
                    </button>
                  </div>

                  {/* Direct Unit Commit Column */}
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      disabled={!noteDraft.trim()}
                      onClick={() => appendUnitAndCommit(' mm')}
                      className="ui-press flex-1 rounded-lg bg-[#1D4ED8] text-white font-mono text-xs font-bold hover:bg-[#1E40AF] disabled:opacity-35"
                    >
                      mm
                    </button>
                    <button
                      type="button"
                      disabled={!noteDraft.trim()}
                      onClick={() => appendUnitAndCommit(' cm')}
                      className="ui-press flex-1 rounded-lg bg-slate-900 text-white font-mono text-xs font-bold hover:bg-slate-800 disabled:opacity-35"
                    >
                      cm
                    </button>
                    <button
                      type="button"
                      disabled={!noteDraft.trim()}
                      onClick={() => appendUnitAndCommit('°')}
                      className="ui-press flex-1 rounded-lg bg-[#B45309] text-white font-mono text-sm font-bold hover:bg-amber-700 disabled:opacity-35"
                    >
                      °
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Instant Sheet-Metal Quick Chips */}
            <div className="flex flex-wrap gap-1 pt-0.5 border-t border-slate-100">
              {QUICK_ANNOTATIONS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => commitAnnotation(chip)}
                  className="ui-press px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-[11px] font-mono text-slate-700"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Compact Live Geometry Status Strip inside bottom of sheet */}
        {liveVectorHints && (
          <div className="pointer-events-none absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-600 bg-white/90 border border-slate-200 rounded-md px-2.5 py-1">
            <span className="truncate font-mono tabular-nums">
              Trazo detectado: {liveVectorHints.segmentsMm.length} lados (
              {liveVectorHints.segmentsMm.join('×')} mm)
              {liveVectorHints.bendsTurnDeg.length > 0
                ? ` · giros ${liveVectorHints.bendsTurnDeg
                    .map((d) => `${d > 0 ? '+' : ''}${d}°`)
                    .join(', ')}`
                : ''}
            </span>
            <span className="font-mono text-[10px] text-slate-500 shrink-0">
              1 c = {gridScaleMm} mm
            </span>
          </div>
        )}
      </div>

      {/* Bottom Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 shrink-0">
        <span className="text-xs text-slate-500">
          {tool === 'polyline'
            ? 'Polilínea: tocá cada vértice y pulsá «Terminar trazo» (o doble toque en el último punto).'
            : snapToGrid
            ? 'Adherir activo: corrige ángulos de 45°/90° y une extremos cercanos automáticamente.'
            : 'Modo libre: trazá y anotá cotas a mano alzada; la IA leerá tus números y forma.'}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          {canDirectConvert && (
            <button
              type="button"
              onClick={handleDirectConvert}
              disabled={loading}
              title="Convierte la polilínea adherida a la cuadrícula al instante usando la escala actual"
              className="ui-press inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs font-semibold hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap"
            >
              <Zap className="w-4 h-4 text-[#B45309]" />
              Pasar trazo directo
            </button>
          )}

          <button
            type="button"
            onClick={handleExportAndInterpret}
            disabled={!hasDrawing || loading}
            className="ui-press inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] disabled:opacity-45 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            {loading ? 'Interpretando bosquejo...' : 'Interpretar bosquejo con IA'}
          </button>
        </div>
      </div>
    </div>
  );
};
