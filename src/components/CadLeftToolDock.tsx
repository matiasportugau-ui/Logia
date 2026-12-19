import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronRight,
  Compass,
  Eraser,
  FlipHorizontal2,
  Magnet,
  Maximize2,
  MousePointer2,
  PenTool,
  Redo2,
  Ruler,
  Scissors,
  SlidersHorizontal,
  Stamp,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MeasurementMode } from '../domain/types';
import {
  CAD_CURSOR_COMPAS,
  CAD_CURSOR_GOMA_REDO,
  CAD_CURSOR_GOMA_UNDO,
  CAD_CURSOR_GRAFO,
} from '../utils/cadCursors';

export type LeftToolId =
  | 'draw'
  | 'history'
  | 'compass'
  | 'ruler'
  | 'caliper'
  | 'transform'
  | 'view'
  | 'approve';

interface CadLeftToolDockProps {
  drawMode: boolean;
  onSetDrawMode: (next: boolean) => void;
  drawOrigin: 'A' | 'B';
  onSetDrawOrigin: (origin: 'A' | 'B') => void;
  onFinishDrawStroke: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onRemoveLast?: () => void;
  canRemoveLast: boolean;
  angleSnap5: boolean;
  onSetAngleSnap5: (next: boolean) => void;
  precisionStepMm: 1 | 5 | 10;
  onSetPrecisionStepMm: (step: 1 | 5 | 10) => void;
  measurementMode: MeasurementMode;
  onSetMeasurementMode?: (mode: MeasurementMode) => void;
  onMirrorProfile?: () => void;
  onInvertProfile?: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
  onApproveAndNext?: () => void;
  canApprove: boolean;
  isStamping: boolean;
}

const MEASUREMENT_MODES: Array<{
  id: MeasurementMode;
  short: string;
  label: string;
  desc: string;
}> = [
  {
    id: 'exterior',
    short: 'EXT',
    label: 'Exterior',
    desc: 'Mide por fuera de la chapa.',
  },
  {
    id: 'interior',
    short: 'INT',
    label: 'Interior',
    desc: 'Mide el hueco interno libre.',
  },
  {
    id: 'tangent',
    short: 'TAN',
    label: 'Tangencial',
    desc: 'Mide tramos rectos al eje.',
  },
];

/**
 * Compact vertical left CAD rail (48px minimized) whose functional icons
 * expand cleanly to the right on hover or click/tap, revealing real interactive controls
 * and replacing all perimeter desk cutouts when Sidebar Visualization Mode is active.
 */
export const CadLeftToolDock: React.FC<CadLeftToolDockProps> = ({
  drawMode,
  onSetDrawMode,
  drawOrigin,
  onSetDrawOrigin,
  onFinishDrawStroke,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onRemoveLast,
  canRemoveLast,
  angleSnap5,
  onSetAngleSnap5,
  precisionStepMm,
  onSetPrecisionStepMm,
  measurementMode,
  onSetMeasurementMode,
  onMirrorProfile,
  onInvertProfile,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetView,
  onApproveAndNext,
  canApprove,
  isStamping,
}) => {
  const dockRef = useRef<HTMLDivElement | null>(null);
  const closeHoverTimerRef = useRef<number | null>(null);
  const [hoveredTool, setHoveredTool] = useState<LeftToolId | null>(null);
  const [pinnedTool, setPinnedTool] = useState<LeftToolId | null>(null);

  const openTool = pinnedTool ?? hoveredTool;

  const cancelHoverClose = () => {
    if (closeHoverTimerRef.current !== null) {
      window.clearTimeout(closeHoverTimerRef.current);
      closeHoverTimerRef.current = null;
    }
  };

  const scheduleHoverClose = () => {
    cancelHoverClose();
    closeHoverTimerRef.current = window.setTimeout(() => {
      closeHoverTimerRef.current = null;
      setHoveredTool(null);
    }, 150);
  };

  useEffect(() => {
    const onOutsidePointer = (e: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setPinnedTool(null);
        setHoveredTool(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinnedTool(null);
        setHoveredTool(null);
      }
    };
    window.addEventListener('pointerdown', onOutsidePointer);
    window.addEventListener('keydown', onEsc);
    return () => {
      cancelHoverClose();
      window.removeEventListener('pointerdown', onOutsidePointer);
      window.removeEventListener('keydown', onEsc);
    };
  }, []);

  const handleMouseEnterTool = (id: LeftToolId) => {
    cancelHoverClose();
    setHoveredTool(id);
  };

  const handleClickTool = (id: LeftToolId) => {
    cancelHoverClose();
    setPinnedTool((prev) => (prev === id ? null : id));
    setHoveredTool(id);
  };

  const closeFlyouts = () => {
    cancelHoverClose();
    setPinnedTool(null);
    setHoveredTool(null);
  };

  const renderFlyoutCard = (
    id: LeftToolId,
    title: string,
    accentClass: string,
    alignBottom: boolean,
    content: React.ReactNode
  ) => {
    if (openTool !== id) return null;
    return (
      <div
        onMouseEnter={() => handleMouseEnterTool(id)}
        onMouseLeave={scheduleHoverClose}
        onPointerDown={(e) => e.stopPropagation()}
        className={`wizard-step-enter absolute left-full ml-1.5 z-40 w-[238px] sm:w-[254px] rounded-md border border-white/15 bg-[#0B111A]/97 backdrop-blur-md text-white shadow-[10px_14px_34px_rgba(2,6,23,0.48)] ${
          alignBottom ? 'bottom-0' : 'top-0'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={`text-[11px] font-mono font-bold uppercase tracking-wider truncate ${accentClass}`}>
              {title}
            </span>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              closeFlyouts();
            }}
            aria-label="Cerrar panel de herramienta"
            className="p-0.5 text-slate-400 hover:text-white rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="p-2.5 space-y-2 text-xs">{content}</div>
      </div>
    );
  };

  const measMeta = MEASUREMENT_MODES.find((m) => m.id === measurementMode) ?? MEASUREMENT_MODES[0];

  return (
    <aside
      ref={dockRef}
      aria-label="Barra vertical de herramientas CAD"
      onMouseLeave={scheduleHoverClose}
      className="relative z-30 flex flex-col justify-between w-12 bg-[#0B111A] border-r border-white/12 text-slate-200 select-none shrink-0"
    >
      {/* Upper Core Tools */}
      <div className="flex flex-col divide-y divide-white/8">
        {/* 1. GRAFO / EDITAR */}
        <div
          className="relative"
          onMouseEnter={() => handleMouseEnterTool('draw')}
        >
          <button
            type="button"
            onClick={() => handleClickTool('draw')}
            style={{ cursor: drawMode ? CAD_CURSOR_GRAFO : 'pointer' }}
            aria-label="Grafo y modo de edición"
            aria-expanded={openTool === 'draw'}
            className={`relative w-full h-11 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              drawMode
                ? 'bg-[#EA580C]/20 text-orange-300'
                : openTool === 'draw'
                ? 'bg-white/10 text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <span
              className={`absolute left-0 inset-y-1.5 w-[2.5px] rounded-r ${
                drawMode ? 'bg-[#EA580C]' : openTool === 'draw' ? 'bg-white' : 'bg-transparent'
              }`}
            />
            {drawMode ? (
              <PenTool className="w-4 h-4 text-[#FB923C]" />
            ) : (
              <MousePointer2 className="w-4 h-4" />
            )}
            <span className="font-mono text-[8px] font-bold uppercase tracking-tight leading-none opacity-80">
              {drawMode ? 'GRAFO' : 'EDIT'}
            </span>
          </button>

          {renderFlyoutCard(
            'draw',
            drawMode ? 'Grafo activo · Trazando' : 'Grafo y Edición',
            drawMode ? 'text-orange-300' : 'text-sky-300',
            false,
            <>
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-white/6 border border-white/10">
                <button
                  type="button"
                  onClick={() => onSetDrawMode(false)}
                  className={`ui-press inline-flex items-center justify-center gap-1 min-h-[34px] px-2 rounded text-[11px] font-semibold transition-colors ${
                    !drawMode
                      ? 'bg-white text-[#0B111A] shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <MousePointer2 className="w-3.5 h-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => onSetDrawMode(true)}
                  style={{ cursor: CAD_CURSOR_GRAFO }}
                  className={`ui-press inline-flex items-center justify-center gap-1 min-h-[34px] px-2 rounded text-[11px] font-semibold transition-colors ${
                    drawMode
                      ? 'bg-[#EA580C] text-white shadow-xs'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <PenTool className="w-3.5 h-3.5" />
                  Grafo
                </button>
              </div>

              {drawMode ? (
                <div className="space-y-1.5 pt-0.5">
                  <div className="text-[10px] text-slate-400">Extremo de trazado continuo:</div>
                  <div className="grid grid-cols-2 gap-1">
                    {(['A', 'B'] as const).map((orig) => (
                      <button
                        key={orig}
                        type="button"
                        onClick={() => onSetDrawOrigin(orig)}
                        className={`min-h-[32px] rounded border font-mono text-[11px] font-bold transition-colors ${
                          drawOrigin === orig
                            ? 'border-[#EA580C] bg-[#EA580C]/25 text-orange-200'
                            : 'border-white/12 bg-white/5 text-slate-300 hover:text-white'
                        }`}
                      >
                        Desde {orig}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onFinishDrawStroke();
                      closeFlyouts();
                    }}
                    className="ui-press w-full inline-flex items-center justify-center gap-1.5 min-h-[34px] rounded border border-rose-500/40 bg-rose-500/15 text-rose-200 text-[11px] font-semibold hover:bg-rose-500/25"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    Cortar trazo (Esc)
                  </button>
                </div>
              ) : (
                <p className="text-[10px] text-slate-400 leading-snug">
                  Activá <strong>Grafo</strong> para dibujar lados continuos o arrastrá nodos en modo Editar.
                </p>
              )}
            </>
          )}
        </div>

        {/* 2. GOMA / HISTORIAL (DESHACER / REHACER / QUITAR ÚLTIMO) */}
        {(onUndo || onRedo || onRemoveLast) && (
          <div
            className="relative"
            onMouseEnter={() => handleMouseEnterTool('history')}
          >
            <button
              type="button"
              onClick={() => handleClickTool('history')}
              style={{ cursor: canUndo ? CAD_CURSOR_GOMA_UNDO : 'pointer' }}
              aria-label="Goma técnica: deshacer y rehacer"
              aria-expanded={openTool === 'history'}
              className={`relative w-full h-11 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                openTool === 'history'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-300 hover:bg-white/8 hover:text-white'
              }`}
            >
              <span
                className={`absolute left-0 inset-y-1.5 w-[2.5px] rounded-r ${
                  openTool === 'history' ? 'bg-sky-400' : 'bg-transparent'
                }`}
              />
              <Eraser className="w-4 h-4 text-sky-300" />
              <span className="font-mono text-[8px] font-bold uppercase tracking-tight leading-none opacity-80">
                GOMA
              </span>
            </button>

            {renderFlyoutCard(
              'history',
              'Goma · Historial',
              'text-sky-300',
              false,
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={onUndo}
                    disabled={!canUndo}
                    style={{ cursor: canUndo ? CAD_CURSOR_GOMA_UNDO : 'not-allowed' }}
                    className="ui-press inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2 rounded border border-sky-400/35 bg-sky-500/12 text-sky-200 font-semibold hover:bg-sky-500/22 disabled:opacity-35"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    Deshacer
                  </button>
                  <button
                    type="button"
                    onClick={onRedo}
                    disabled={!canRedo}
                    style={{ cursor: canRedo ? CAD_CURSOR_GOMA_REDO : 'not-allowed' }}
                    className="ui-press inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2 rounded border border-rose-400/35 bg-rose-500/12 text-rose-200 font-semibold hover:bg-rose-500/22 disabled:opacity-35"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                    Rehacer
                  </button>
                </div>
                {onRemoveLast && (
                  <button
                    type="button"
                    onClick={onRemoveLast}
                    disabled={!canRemoveLast}
                    className="ui-press w-full inline-flex items-center justify-center gap-1.5 min-h-[34px] rounded border border-white/12 bg-white/5 text-slate-200 hover:text-rose-300 hover:border-rose-400/40 disabled:opacity-35"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Quitar último tramo
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* 3. COMPÁS (IMÁN 5° / ÁNGULO LIBRE) */}
        <div
          className="relative"
          onMouseEnter={() => handleMouseEnterTool('compass')}
        >
          <button
            type="button"
            onClick={() => handleClickTool('compass')}
            style={{ cursor: CAD_CURSOR_COMPAS }}
            aria-label={`Compás de ángulos (${angleSnap5 ? 'Imán 5°' : 'Libre'})`}
            aria-expanded={openTool === 'compass'}
            className={`relative w-full h-11 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              angleSnap5
                ? 'bg-[#1D4ED8]/22 text-sky-200'
                : openTool === 'compass'
                ? 'bg-white/10 text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <span
              className={`absolute left-0 inset-y-1.5 w-[2.5px] rounded-r ${
                angleSnap5 ? 'bg-[#3B82F6]' : openTool === 'compass' ? 'bg-white' : 'bg-transparent'
              }`}
            />
            <Compass className="w-4 h-4" />
            <span className="font-mono tabular-nums text-[8px] font-bold uppercase leading-none opacity-90">
              {angleSnap5 ? '5°' : 'LIB'}
            </span>
          </button>

          {renderFlyoutCard(
            'compass',
            'Compás · Ángulos',
            'text-sky-300',
            false,
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onSetAngleSnap5(true)}
                  className={`ui-press inline-flex items-center justify-center gap-1 min-h-[36px] rounded border font-mono text-[11px] font-bold transition-colors ${
                    angleSnap5
                      ? 'border-[#3B82F6] bg-[#1D4ED8] text-white'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  <Magnet className="w-3.5 h-3.5" />
                  Imán 5°
                </button>
                <button
                  type="button"
                  onClick={() => onSetAngleSnap5(false)}
                  className={`ui-press inline-flex items-center justify-center gap-1 min-h-[36px] rounded border font-mono text-[11px] font-bold transition-colors ${
                    !angleSnap5
                      ? 'border-white bg-white text-[#0B111A]'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  Libre 1°
                </button>
              </div>
              <p className="text-[10px] text-slate-400 leading-snug">
                {angleSnap5
                  ? 'Traba automáticamente los pliegues en múltiplos de 5° al arrastrar vértices.'
                  : 'Permite ajustar dobleces grado a grado sin imán.'}
              </p>
            </>
          )}
        </div>

        {/* 4. REGLA MILIMETRADA (PASO 1 / 5 / 10 MM) */}
        <div
          className="relative"
          onMouseEnter={() => handleMouseEnterTool('ruler')}
        >
          <button
            type="button"
            onClick={() => handleClickTool('ruler')}
            aria-label={`Regla milimetrada (${precisionStepMm} mm)`}
            aria-expanded={openTool === 'ruler'}
            className={`relative w-full h-11 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              openTool === 'ruler'
                ? 'bg-white/10 text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <span
              className={`absolute left-0 inset-y-1.5 w-[2.5px] rounded-r ${
                openTool === 'ruler' ? 'bg-white' : 'bg-transparent'
              }`}
            />
            <Ruler className="w-4 h-4" />
            <span className="font-mono tabular-nums text-[8px] font-bold leading-none opacity-85">
              {precisionStepMm}mm
            </span>
          </button>

          {renderFlyoutCard(
            'ruler',
            'Regla · Paso al arrastrar',
            'text-slate-200',
            false,
            <>
              <div className="grid grid-cols-3 gap-1">
                {([
                  [1, '1 mm'],
                  [5, '0,5 cm'],
                  [10, '1 cm'],
                ] as [1 | 5 | 10, string][]).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => onSetPrecisionStepMm(val)}
                    className={`ui-press min-h-[36px] rounded border font-mono text-[11px] font-bold transition-colors ${
                      precisionStepMm === val
                        ? 'border-white bg-white text-[#0B111A]'
                        : 'border-white/15 bg-white/5 text-slate-300 hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-400 leading-snug">
                Salto de medida cada vez que estirás un lado o tocás +/- en el editor.
              </p>
            </>
          )}
        </div>

        {/* 5. CALIBRE (EXTERIOR / INTERIOR / TANGENCIAL) */}
        {onSetMeasurementMode && (
          <div
            className="relative"
            onMouseEnter={() => handleMouseEnterTool('caliper')}
          >
            <button
              type="button"
              onClick={() => handleClickTool('caliper')}
              aria-label={`Calibre de acotación (${measMeta.label})`}
              aria-expanded={openTool === 'caliper'}
              className={`relative w-full h-11 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                openTool === 'caliper'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-300 hover:bg-white/8 hover:text-white'
              }`}
            >
              <span
                className={`absolute left-0 inset-y-1.5 w-[2.5px] rounded-r ${
                  openTool === 'caliper' ? 'bg-white' : 'bg-transparent'
                }`}
              />
              <SlidersHorizontal className="w-4 h-4" />
              <span className="font-mono text-[8px] font-bold uppercase leading-none opacity-85">
                {measMeta.short}
              </span>
            </button>

            {renderFlyoutCard(
              'caliper',
              'Calibre · Referencia de Cota',
              'text-slate-200',
              false,
              <div className="space-y-1">
                {MEASUREMENT_MODES.map((m) => {
                  const active = measurementMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSetMeasurementMode(m.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded border text-left transition-colors ${
                        active
                          ? 'border-[#3B82F6] bg-[#1D4ED8]/25 text-white'
                          : 'border-white/10 bg-white/4 text-slate-300 hover:bg-white/8'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold leading-tight">{m.label}</div>
                        <div className="text-[10px] text-slate-400 leading-tight mt-0.5">
                          {m.desc}
                        </div>
                      </div>
                      <span className="font-mono text-[9px] font-bold px-1.5 py-0.5 rounded bg-white/10 shrink-0">
                        {m.short}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 6. PERFIL (ESPEJAR / INVERTIR A↔B) */}
        {(onMirrorProfile || onInvertProfile) && (
          <div
            className="relative"
            onMouseEnter={() => handleMouseEnterTool('transform')}
          >
            <button
              type="button"
              onClick={() => handleClickTool('transform')}
              aria-label="Espejar o invertir perfil"
              aria-expanded={openTool === 'transform'}
              className={`relative w-full h-11 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                openTool === 'transform'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-300 hover:bg-white/8 hover:text-white'
              }`}
            >
              <span
                className={`absolute left-0 inset-y-1.5 w-[2.5px] rounded-r ${
                  openTool === 'transform' ? 'bg-white' : 'bg-transparent'
                }`}
              />
              <FlipHorizontal2 className="w-4 h-4" />
              <span className="font-mono text-[8px] font-bold uppercase leading-none opacity-80">
                GIRO
              </span>
            </button>

            {renderFlyoutCard(
              'transform',
              'Transformar Perfil',
              'text-slate-200',
              false,
              <div className="space-y-1.5">
                {onMirrorProfile && (
                  <button
                    type="button"
                    onClick={onMirrorProfile}
                    className="ui-press w-full inline-flex items-center justify-between gap-2 min-h-[36px] px-2.5 rounded border border-white/12 bg-white/5 text-slate-200 hover:bg-white/10"
                  >
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <FlipHorizontal2 className="w-3.5 h-3.5 text-sky-300" />
                      Espejar perfil (Izq ↔ Der)
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                )}
                {onInvertProfile && (
                  <button
                    type="button"
                    onClick={onInvertProfile}
                    className="ui-press w-full inline-flex items-center justify-between gap-2 min-h-[36px] px-2.5 rounded border border-white/12 bg-white/5 text-slate-200 hover:bg-white/10"
                  >
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <ArrowLeftRight className="w-3.5 h-3.5 text-amber-300" />
                      Invertir recorrido (A ↔ B)
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 7. VISTA Y ZOOM */}
        <div
          className="relative"
          onMouseEnter={() => handleMouseEnterTool('view')}
        >
          <button
            type="button"
            onClick={() => handleClickTool('view')}
            aria-label={`Zoom y encuadre (${Math.round(zoom * 100)}%)`}
            aria-expanded={openTool === 'view'}
            className={`relative w-full h-11 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              openTool === 'view'
                ? 'bg-white/10 text-white'
                : 'text-slate-300 hover:bg-white/8 hover:text-white'
            }`}
          >
            <span
              className={`absolute left-0 inset-y-1.5 w-[2.5px] rounded-r ${
                openTool === 'view' ? 'bg-white' : 'bg-transparent'
              }`}
            />
            <Maximize2 className="w-4 h-4" />
            <span className="font-mono tabular-nums text-[8px] font-bold leading-none opacity-85">
              {Math.round(zoom * 100)}%
            </span>
          </button>

          {renderFlyoutCard(
            'view',
            'Vista y Zoom de Hoja',
            'text-slate-200',
            true,
            <>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onZoomOut}
                  aria-label="Alejar"
                  className="ui-press inline-flex items-center justify-center min-h-[36px] min-w-[38px] rounded border border-white/12 bg-white/5 hover:bg-white/12"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <div className="flex-1 text-center font-mono tabular-nums font-bold text-xs text-white">
                  {Math.round(zoom * 100)}%
                </div>
                <button
                  type="button"
                  onClick={onZoomIn}
                  aria-label="Acercar"
                  className="ui-press inline-flex items-center justify-center min-h-[36px] min-w-[38px] rounded border border-white/12 bg-white/5 hover:bg-white/12"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onResetView();
                  closeFlyouts();
                }}
                className="ui-press w-full inline-flex items-center justify-center gap-1.5 min-h-[34px] rounded border border-white/15 bg-white/8 text-white font-semibold hover:bg-white/15"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Encuadrar plano (100%)
              </button>
            </>
          )}
        </div>
      </div>

      {/* Bottom Primary Action: APROBADO -> PASAR A CHAPAS */}
      {onApproveAndNext && (
        <div
          className="relative border-t border-white/12"
          onMouseEnter={() => handleMouseEnterTool('approve')}
        >
          <button
            type="button"
            onClick={() => {
              if (openTool === 'approve' && canApprove && !isStamping) {
                closeFlyouts();
                onApproveAndNext();
              } else {
                handleClickTool('approve');
              }
            }}
            aria-label="Aprobar plano y pasar a Chapas"
            aria-expanded={openTool === 'approve'}
            className={`relative w-full h-12 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              canApprove
                ? 'bg-[#15803D] text-white hover:bg-[#16A34A]'
                : 'bg-amber-950/70 text-amber-300 hover:bg-amber-900/70'
            }`}
          >
            {canApprove ? <Stamp className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            <span className="font-mono text-[8px] font-extrabold uppercase tracking-tight leading-none">
              {canApprove ? 'CHAPA→' : 'REV'}
            </span>
          </button>

          {renderFlyoutCard(
            'approve',
            canApprove ? 'Aprobar y pasar a Chapas' : 'Revisar geometría',
            canApprove ? 'text-emerald-300' : 'text-amber-300',
            true,
            <>
              <p className="text-[11px] text-slate-300 leading-snug">
                {canApprove
                  ? 'El plano está validado. Estampá APROBADO y elegí material, largo y cantidad en Chapas.'
                  : 'Hay lados o ángulos inválidos. Corregilos antes de pasar a Chapas.'}
              </p>
              <button
                type="button"
                disabled={!canApprove || isStamping}
                onClick={() => {
                  closeFlyouts();
                  onApproveAndNext();
                }}
                className="ui-press w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded bg-[#15803D] hover:bg-[#16A34A] text-white font-mono text-xs font-bold tracking-wide disabled:opacity-40 shadow-sm"
              >
                <Check className="w-4 h-4" />
                APROBADO · PASAR A CHAPAS →
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
