import React, { useState } from 'react';
import {
  Check,
  Compass,
  Eraser,
  FlipHorizontal2,
  LampDesk,
  PenTool,
  Redo2,
  Ruler,
  Stamp,
  Undo2,
} from 'lucide-react';
import type { MeasurementMode } from '../domain/types';
import {
  CAD_CURSOR_COMPAS,
  CAD_CURSOR_GOMA_REDO,
  CAD_CURSOR_GOMA_UNDO,
  CAD_CURSOR_GRAFO,
} from '../utils/cadCursors';

// Deterministic public static URLs (immune to Vite content-hash mismatch & dev middleware quirks)
const DESK_CONCRETE_URL = '/assets/desk/concrete_drafting_desk_1797691904679.jpg';
const TOOL_LAMP_URL = '/assets/desk/tool_architect_lamp_v1.png';
const TOOL_CALIPER_URL = '/assets/desk/tool_vernier_caliper_v4.png';
const TOOL_PENS_URL = '/assets/desk/tool_rapidograph_pens_v2.png';
const TOOL_ERASER_URL = '/assets/desk/tool_bicolor_eraser_v3.png';
const TOOL_RULER_URL = '/assets/desk/tool_steel_ruler_v3.png';
const TOOL_COMPASS_URL = '/assets/desk/tool_drafting_compass_v4.png';
const TOOL_SAMPLE_URL = '/assets/desk/tool_bent_metal_profile_v4.png';
const TOOL_STAMP_URL = '/assets/desk/tool_stamp_v1.png';
const TOOL_GLOVE_URL = '/assets/desk/tool_work_glove_v1.png';

export type DeskCameraStage =
  | 'entering'
  | 'overview'
  | 'focused'
  | 'exiting-pullback'
  | 'exiting-right';

interface DraftingDeskBenchProps {
  children: React.ReactNode;
  cameraStage?: DeskCameraStage;
  onExitFocus?: () => void;
  drawMode: boolean;
  onToggleDrawMode: () => void;
  angleSnap5: boolean;
  onToggleAngleSnap: () => void;
  precisionStepMm: 1 | 5 | 10;
  onCyclePrecisionStep: () => void;
  measurementMode: MeasurementMode;
  onCycleMeasurementMode?: () => void;
  canUndo: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onMirrorProfile?: () => void;
  onApproveAndNext?: () => void;
  canApprove?: boolean;
  isStamping?: boolean;
  eraserFlash?: 'undo' | 'redo' | null;
}

const MEASUREMENT_INFO: Record<
  MeasurementMode,
  { label: string; shortTag: string; detail: string }
> = {
  exterior: {
    label: 'Exterior',
    shortTag: 'EXTERIOR',
    detail: 'Medís cada lado por afuera de la chapa. Clic para cambiar a Interior o Tangencial.',
  },
  interior: {
    label: 'Interior',
    shortTag: 'INTERIOR',
    detail: 'Medís el hueco libre por adentro del perfil. Clic para cambiar a Tangencial o Exterior.',
  },
  tangent: {
    label: 'Tangencial',
    shortTag: 'TANGENCIAL',
    detail: 'Medís los tramos rectos al eje sin descontar radios. Clic para cambiar a Exterior.',
  },
};

/**
 * Resilient tool image renderer: hides raw broken-image alt text on transient load errors
 * and renders a subtle machined SVG icon fallback inside the tool footprint.
 */
const DeskToolImg: React.FC<{
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  FallbackIcon?: React.FC<{ className?: string }>;
}> = ({ src, alt, className = '', fallbackLabel, FallbackIcon }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        aria-label={alt}
        className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded border border-white/20 bg-[#0B111A]/90 text-slate-200 text-[9px] font-mono font-semibold shadow-md"
      >
        {FallbackIcon ? <FallbackIcon className="w-3.5 h-3.5 text-slate-300 shrink-0" /> : null}
        {fallbackLabel ? <span>{fallbackLabel}</span> : null}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

const LeaderCallout: React.FC<{
  label: string;
  sub?: string;
  direction: 'right' | 'left' | 'up-right' | 'up-left';
  accent?: 'orange' | 'blue' | 'red' | 'green' | 'slate';
  active?: boolean;
  className?: string;
}> = ({ label, sub, direction, accent = 'slate', active = false, className = '' }) => {
  const accentText =
    accent === 'orange'
      ? 'text-orange-300 border-[#EA580C]/75'
      : accent === 'blue'
      ? 'text-sky-300 border-[#3B82F6]/70'
      : accent === 'green'
      ? 'text-emerald-300 border-[#16A34A]/75'
      : accent === 'red'
      ? 'text-rose-300 border-[#DC2626]/70'
      : 'text-slate-100 border-white/25';

  const lineColor =
    accent === 'orange' && active
      ? 'bg-[#EA580C]'
      : accent === 'blue' && active
      ? 'bg-[#3B82F6]'
      : accent === 'green' && active
      ? 'bg-[#16A34A]'
      : 'bg-[#0B111A]/80';

  const dotColor =
    accent === 'orange' && active
      ? 'bg-[#EA580C] ring-2 ring-[#EA580C]/30'
      : accent === 'blue' && active
      ? 'bg-[#3B82F6] ring-2 ring-[#3B82F6]/30'
      : accent === 'green'
      ? 'bg-[#16A34A] ring-2 ring-[#16A34A]/30'
      : accent === 'red'
      ? 'bg-[#DC2626]'
      : 'bg-[#0B111A]';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none hidden lg:flex items-center select-none ${
        direction === 'left' || direction === 'up-left' ? 'flex-row-reverse' : 'flex-row'
      } ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
      <span className={`h-px w-3.5 xl:w-5 shrink-0 ${lineColor}`} />
      <span
        className={`px-1.5 xl:px-2 py-0.5 rounded-[2px] border bg-[#0B111A]/94 backdrop-blur-xs font-mono tabular-nums text-[8.5px] xl:text-[9px] leading-none font-bold tracking-[0.04em] whitespace-nowrap shadow-[0_3px_10px_rgba(2,6,23,0.4)] transition-colors ${accentText}`}
      >
        {label}
        {sub ? <span className="text-slate-400 font-medium hidden xl:inline"> · {sub}</span> : null}
      </span>
    </div>
  );
};

function getCameraStageStyle(stage: DeskCameraStage): React.CSSProperties {
  switch (stage) {
    case 'entering':
      return {
        transform: 'perspective(1400px) translate3d(0px, 28px, 0px) rotateX(9.5deg) scale(0.91)',
        opacity: 0.25,
        transition: 'transform 640ms cubic-bezier(0.16, 1, 0.3, 1), opacity 460ms ease',
      };
    case 'focused':
      return {
        transform: 'perspective(1400px) translate3d(0px, -2px, 0px) rotateX(0deg) scale(1.14)',
        opacity: 1,
        transition: 'transform 430ms cubic-bezier(0.16, 1, 0.3, 1), opacity 320ms ease',
      };
    case 'exiting-pullback':
      return {
        transform: 'perspective(1400px) translate3d(0px, 10px, 0px) rotateX(5.5deg) scale(0.89)',
        opacity: 1,
        transition: 'transform 290ms cubic-bezier(0.16, 1, 0.3, 1), opacity 260ms ease',
      };
    case 'exiting-right':
      return {
        transform: 'perspective(1400px) translate3d(135px, -8px, 0px) rotateY(-13deg) scale(0.83)',
        opacity: 0,
        transition: 'transform 340ms cubic-bezier(0.4, 0, 0.2, 1), opacity 290ms ease',
      };
    case 'overview':
    default:
      return {
        transform: 'perspective(1400px) translate3d(0px, 0px, 0px) rotateX(0deg) scale(1)',
        opacity: 1,
        transition: 'transform 560ms cubic-bezier(0.16, 1, 0.3, 1), opacity 400ms ease',
      };
  }
}

/**
 * Photorealistic Architectural Concrete Drafting Workbench framing the white technical sheet.
 * Includes:
 * - Articulated upper-left architect desk lamp casting a directional overhead spotlight cone
 * - True alpha-transparent physical drafting instruments grounded with unified upper-left shadows
 * - Ergonomic mobile studio tray (< md) keeping real cutout tools accessible in the thumb zone
 * - Volumetric POV camera rig (entering -> overview <-> focused -> exiting-pullback -> exiting-right)
 */
export const DraftingDeskBench: React.FC<DraftingDeskBenchProps> = ({
  children,
  cameraStage = 'overview',
  onExitFocus,
  drawMode,
  onToggleDrawMode,
  angleSnap5,
  onToggleAngleSnap,
  precisionStepMm,
  onCyclePrecisionStep,
  measurementMode,
  onCycleMeasurementMode,
  canUndo,
  canRedo = false,
  onUndo,
  onRedo,
  onMirrorProfile,
  onApproveAndNext,
  canApprove = true,
  isStamping = false,
  eraserFlash = null,
}) => {
  const [lampBright, setLampBright] = useState(true);
  const modeInfo = MEASUREMENT_INFO[measurementMode];
  const isFocused = cameraStage === 'focused';
  const cameraStyle = getCameraStageStyle(cameraStage);

  return (
    <div className="relative flex-1 flex flex-col min-h-[340px] overflow-hidden select-none bg-[#0E1319]">
      <div
        className="relative flex-1 min-h-[280px] overflow-hidden"
        onDoubleClick={() => {
          if (isFocused && onExitFocus) onExitFocus();
        }}
      >
        {/* Subtle workshop room backdrop visible during volumetric POV pullback / right-exit */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_24%_18%,rgba(148,163,184,0.16),transparent_60%)]"
        />

        {/* ==================== VOLUMETRIC POV CAMERA STAGE ==================== */}
        <div
          style={{
            ...cameraStyle,
            transformOrigin: '50% 50%',
            willChange: 'transform, opacity',
            backgroundImage: `radial-gradient(circle at 22% 16%, rgba(255,252,240,0.20), transparent 54%), url(${DESK_CONCRETE_URL})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
          onClick={(ev) => {
            if (ev.target === ev.currentTarget && isFocused && onExitFocus) {
              onExitFocus();
            }
          }}
          className="relative w-full h-full shadow-[0_24px_60px_rgba(2,6,23,0.58)]"
        >
          {/* Ambient concrete vignette calibrated to upper-left overhead lamp */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-500"
            style={{
              background: lampBright
                ? isFocused
                  ? 'radial-gradient(ellipse 68% 66% at 48% 46%, rgba(255,250,235,0.11) 0%, transparent 56%, rgba(15,23,42,0.34) 100%)'
                  : 'radial-gradient(ellipse 74% 72% at 44% 44%, rgba(255,250,235,0.08) 0%, transparent 58%, rgba(15,23,42,0.28) 100%)'
                : 'radial-gradient(ellipse 80% 78% at 50% 50%, transparent 45%, rgba(15,23,42,0.38) 100%)',
            }}
          />

          {/* ==================== WHITE TECHNICAL DRAFTING SHEET APERTURE (#FDFDFB) ==================== */}
          {/* Calibrated concrete apron ensures Ruler, Compass, Lamp & Stamp sit OUTSIDE the Cajetín & Tape */}
          <div className="relative z-10 w-full h-full p-2.5 sm:p-3.5 md:px-[60px] md:py-[52px] lg:px-[64px] lg:py-[52px] xl:px-[78px] xl:py-[56px] pointer-events-none">
            <div className="relative w-full h-full bg-[#FDFDFB] border border-slate-900/40 shadow-[2px_2px_0_#E6E6DF,7px_16px_38px_rgba(2,6,23,0.44),0_2px_6px_rgba(2,6,23,0.20)] overflow-hidden pointer-events-auto">
              {children}
            </div>

            {/* Translucent Architectural Drafting Tape Strips anchoring top sheet corners onto concrete */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1.5 left-2.5 sm:top-2.5 sm:left-3 md:top-[44px] md:left-[50px] lg:left-[54px] xl:top-[48px] xl:left-[66px] w-8 sm:w-9 h-2.5 sm:h-3 -rotate-45 bg-[#EFECE1]/80 border border-slate-900/12 shadow-[0_1px_2px_rgba(2,6,23,0.24)] z-20"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1.5 right-2.5 sm:top-2.5 sm:right-3 md:top-[44px] md:right-[50px] lg:right-[54px] xl:top-[48px] xl:right-[66px] w-8 sm:w-9 h-2.5 sm:h-3 rotate-45 bg-[#EFECE1]/80 border border-slate-900/12 shadow-[0_1px_2px_rgba(2,6,23,0.24)] z-20"
            />
          </div>

          {/* ==================== OVERHEAD VOLUMETRIC CONICAL LAMP BEAM ==================== */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 z-[16] transition-opacity duration-500 lamp-beam-ignite ${
              lampBright ? (isFocused ? 'opacity-100' : 'opacity-90') : 'opacity-20'
            }`}
          >
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 56% 52% at 47% 46%, rgba(255, 250, 230, 0.22) 0%, rgba(255, 247, 214, 0.09) 46%, transparent 78%)',
                mixBlendMode: 'soft-light',
              }}
            />
            <svg
              viewBox="0 0 1000 700"
              preserveAspectRatio="none"
              className="hidden md:block w-full h-full opacity-65"
            >
              <defs>
                <linearGradient id="lamp-beam-cone" x1="12%" y1="14%" x2="72%" y2="76%">
                  <stop offset="0%" stopColor="#FFF7D6" stopOpacity="0.34" />
                  <stop offset="35%" stopColor="#FFFBEB" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#FFFBEB" stopOpacity="0" />
                </linearGradient>
                <filter id="lamp-beam-soft" x="-15%" y="-15%" width="130%" height="130%">
                  <feGaussianBlur stdDeviation="24" />
                </filter>
              </defs>
              <polygon
                points="118,86 155,62 840,390 480,695"
                fill="url(#lamp-beam-cone)"
                filter="url(#lamp-beam-soft)"
              />
            </svg>
          </div>

          {/* ==================== TRANSPARENT CUTOUT TOOLS ON CONCRETE APRON (md+) ==================== */}

          {/* 0. TOP-LEFT: Articulated Metal Architect Desk Lamp */}
          <div className="hidden md:flex items-start absolute -top-3.5 -left-5 lg:-top-4 lg:-left-4 z-30 pointer-events-none">
            <button
              type="button"
              onClick={() => setLampBright((v) => !v)}
              aria-label={
                lampBright
                  ? 'Lámpara de arquitecto encendida (clic para atenuar)'
                  : 'Lámpara de arquitecto tenue (clic para iluminar plano)'
              }
              className="group relative pointer-events-auto cursor-pointer focus-visible:outline-none"
            >
              {lampBright && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-[46%] top-[44%] w-24 h-24 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-100/35 blur-xl"
                />
              )}
              <DeskToolImg
                src={TOOL_LAMP_URL}
                alt="Lámpara articulada de taller"
                fallbackLabel="Luz"
                FallbackIcon={LampDesk}
                className={`w-[126px] lg:w-[144px] xl:w-[172px] h-auto object-contain -rotate-3 pointer-events-none transition-all duration-300 ease-out group-hover:scale-[1.03] ${
                  lampBright
                    ? 'drop-shadow-[10px_16px_18px_rgba(2,6,23,0.52)] brightness-105'
                    : 'drop-shadow-[6px_10px_12px_rgba(2,6,23,0.38)] brightness-90 saturate-75'
                }`}
              />
              <div className="pointer-events-none absolute left-[76%] top-12 w-56 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 -translate-x-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 z-40">
                <div className="text-[11px] font-semibold leading-tight text-amber-200">
                  Lámpara cenital · {lampBright ? 'Luz directa activa' : 'Luz ambiente suave'}
                </div>
                <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                  Ilumina el plano desde arriba. Clic para alternar la intensidad del foco.
                </div>
              </div>
            </button>
          </div>

          {/* 1. TOP PERIMETER: Brushed Stainless Vernier Caliper */}
          {onCycleMeasurementMode && (
            <div className="hidden md:flex items-start absolute top-0.5 left-[27%] lg:left-[25%] xl:left-[23%] z-20 pointer-events-none">
              <button
                type="button"
                onClick={onCycleMeasurementMode}
                aria-label={`Calibre de acotación (${modeInfo.label})`}
                className="group relative pointer-events-auto cursor-pointer focus-visible:outline-none"
              >
                <DeskToolImg
                  src={TOOL_CALIPER_URL}
                  alt="Calibre vernier"
                  fallbackLabel={modeInfo.shortTag}
                  FallbackIcon={Ruler}
                  className="w-[126px] lg:w-[146px] xl:w-[184px] h-auto object-contain pointer-events-none drop-shadow-[7px_11px_13px_rgba(2,6,23,0.42)] transition-transform duration-200 ease-out group-hover:scale-[1.06] group-hover:translate-y-0.5 group-hover:drop-shadow-[10px_16px_20px_rgba(2,6,23,0.50)]"
                />
                <div className="pointer-events-none absolute left-full top-3 ml-2 w-60 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 -translate-x-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 z-30">
                  <div className="text-[11px] font-semibold leading-tight">
                    Calibre · Modo actual: {modeInfo.label}
                  </div>
                  <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                    {modeInfo.detail}
                  </div>
                </div>
              </button>
              <LeaderCallout
                label="CALIBRE"
                sub={modeInfo.shortTag}
                direction="right"
                className="mt-2 -ml-1"
              />
            </div>
          )}

          {/* 1B. TOP-RIGHT: Workshop Rubber Stamp ("APROBADO" -> Pullback + Exit Right to Chapas) */}
          {onApproveAndNext && (
            <div className="hidden md:flex items-start absolute top-0.5 right-3 lg:right-4 xl:right-6 z-20 pointer-events-none">
              <LeaderCallout
                label="APROBADO"
                sub="PASAR A CHAPAS →"
                direction="left"
                accent="green"
                active={canApprove}
                className="mt-2.5 -mr-0.5"
              />
              <button
                type="button"
                onClick={onApproveAndNext}
                aria-label="Sello Aprobado: aceptar plano y pasar a Chapa"
                className={`group relative pointer-events-auto focus-visible:outline-none ${
                  canApprove ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                }`}
              >
                <DeskToolImg
                  src={TOOL_STAMP_URL}
                  alt="Sello Aprobado"
                  fallbackLabel="APROBADO →"
                  FallbackIcon={Stamp}
                  className={`w-[42px] lg:w-[48px] xl:w-[58px] h-auto object-contain pointer-events-none drop-shadow-[7px_11px_14px_rgba(2,6,23,0.44)] transition-transform duration-150 ease-out ${
                    isStamping
                      ? 'translate-y-4 -translate-x-4 scale-90 -rotate-6'
                      : 'group-hover:scale-110 group-hover:translate-y-0.5 group-active:translate-y-1.5 group-active:scale-95'
                  }`}
                />
                <div className="pointer-events-none absolute right-full top-2 mr-2 w-56 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 translate-x-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 z-30">
                  <div className="text-[11px] font-semibold leading-tight text-emerald-300">
                    Sello · Aprobar y pasar a Chapas →
                  </div>
                  <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                    {canApprove
                      ? 'Estampa «APROBADO» en el plano y pasa directo a elegir la chapa.'
                      : 'Corregí las medidas inválidas antes de sellar el plano.'}
                  </div>
                </div>
              </button>
            </div>
          )}

          {/* 2. LEFT UPPER: Bicolor Technical Eraser seated over the outer left sheet border */}
          {(onUndo || onRedo) && (
            <div className="hidden md:flex items-center absolute left-[18px] lg:left-[22px] xl:left-[30px] top-[102px] xl:top-[106px] z-20 pointer-events-none">
              <div
                className={`relative w-[38px] lg:w-[44px] xl:w-[50px] pointer-events-auto transition-transform duration-200 ${
                  eraserFlash
                    ? 'translate-x-2 -translate-y-1 -rotate-3 scale-105'
                    : '-rotate-12'
                }`}
              >
                <DeskToolImg
                  src={TOOL_ERASER_URL}
                  alt="Goma técnica bicolor"
                  fallbackLabel="GOMA"
                  FallbackIcon={Eraser}
                  className="w-full h-auto object-contain pointer-events-none drop-shadow-[5px_9px_10px_rgba(2,6,23,0.42)]"
                />

                {/* Top Blue Half -> Deshacer */}
                {onUndo && (
                  <button
                    type="button"
                    onClick={onUndo}
                    disabled={!canUndo}
                    style={{ cursor: canUndo ? CAD_CURSOR_GOMA_UNDO : 'not-allowed' }}
                    aria-label="Deshacer último cambio (Goma azul)"
                    className={`group absolute inset-x-0 top-0 h-[48%] rounded-t transition-transform duration-150 focus-visible:outline-none ${
                      canUndo ? 'hover:scale-105' : 'opacity-70'
                    }`}
                  >
                    <span className="sr-only">Deshacer</span>
                    <LeaderCallout
                      label="GOMA AZUL"
                      sub="DESHACER"
                      direction="right"
                      accent="blue"
                      active={canUndo}
                      className="absolute left-full top-3 -ml-0.5 rotate-12"
                    />
                    <div className="pointer-events-none absolute left-full top-0 ml-2 w-52 rotate-12 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 -translate-x-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 z-30">
                      <div className="text-[11px] font-semibold leading-tight text-sky-300">
                        Goma azul · Deshacer
                      </div>
                      <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                        {canUndo
                          ? 'Vuelve un paso atrás en el dibujo (Ctrl+Z).'
                          : 'No hay pasos previos para deshacer.'}
                      </div>
                    </div>
                  </button>
                )}

                {/* Bottom Red Half -> Rehacer */}
                {onRedo && (
                  <button
                    type="button"
                    onClick={onRedo}
                    disabled={!canRedo}
                    style={{ cursor: canRedo ? CAD_CURSOR_GOMA_REDO : 'not-allowed' }}
                    aria-label="Rehacer cambio (Goma roja)"
                    className={`group absolute inset-x-0 bottom-0 h-[52%] rounded-b transition-transform duration-150 focus-visible:outline-none ${
                      canRedo ? 'hover:scale-105' : 'opacity-70'
                    }`}
                  >
                    <span className="sr-only">Rehacer</span>
                    <LeaderCallout
                      label="GOMA ROJA"
                      sub="REHACER"
                      direction="right"
                      accent="red"
                      active={canRedo}
                      className="absolute left-full top-4 -ml-0.5 rotate-12"
                    />
                    <div className="pointer-events-none absolute left-full bottom-0 ml-2 w-52 rotate-12 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 -translate-x-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 z-30">
                      <div className="text-[11px] font-semibold leading-tight text-rose-300">
                        Goma roja · Rehacer
                      </div>
                      <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                        {canRedo
                          ? 'Recupera el último trazo deshecho (Ctrl+Shift+Z).'
                          : 'No hay cambios deshechos para rehacer.'}
                      </div>
                    </div>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 3. LEFT LOWER: Bent Sheet-Metal Sample */}
          {onMirrorProfile && (
            <div className="hidden md:flex items-center absolute left-1 bottom-[58px] lg:bottom-[64px] z-20 pointer-events-none">
              <button
                type="button"
                onClick={onMirrorProfile}
                aria-label="Muestra de chapa plegada para espejar perfil"
                className="group relative pointer-events-auto cursor-pointer focus-visible:outline-none"
              >
                <DeskToolImg
                  src={TOOL_SAMPLE_URL}
                  alt="Muestra de chapa"
                  fallbackLabel="ESPEJAR"
                  FallbackIcon={FlipHorizontal2}
                  className="w-[58px] lg:w-[68px] xl:w-[82px] h-auto object-contain pointer-events-none drop-shadow-[8px_12px_14px_rgba(2,6,23,0.44)] transition-transform duration-200 ease-out group-hover:scale-110 group-hover:-translate-y-0.5 group-hover:drop-shadow-[11px_16px_20px_rgba(2,6,23,0.52)]"
                />
                <div className="pointer-events-none absolute left-full bottom-1 ml-2 w-52 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 -translate-x-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 z-30">
                  <div className="text-[11px] font-semibold leading-tight">
                    Espejar perfil (Invertir lados)
                  </div>
                  <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                    Voltea el dibujo de izquierda a derecha manteniendo todas las medidas.
                  </div>
                </div>
              </button>
              <LeaderCallout
                label="PERFIL"
                sub="ESPEJAR"
                direction="right"
                className="mt-3 -ml-2"
              />
            </div>
          )}

          {/* 4. RIGHT PERIMETER: Rapidograph & Mechanical Pencil */}
          <div className="hidden md:flex items-center absolute right-0.5 top-[40%] -translate-y-1/2 z-20 pointer-events-none">
            <LeaderCallout
              label={drawMode ? 'GRAFO ACTIVO' : 'GRAFOS'}
              sub={drawMode ? 'TRAZANDO' : 'DIBUJAR'}
              direction="left"
              accent={drawMode ? 'orange' : 'slate'}
              active={drawMode}
              className="-mr-1 self-start mt-6"
            />
            <button
              type="button"
              onClick={onToggleDrawMode}
              style={{ cursor: CAD_CURSOR_GRAFO }}
              aria-label={drawMode ? 'Cortar trazo y salir de dibujo con grafo' : 'Activar dibujo con grafo técnico'}
              className="group relative pointer-events-auto focus-visible:outline-none"
            >
              <div
                className={`transition-all duration-200 ease-out group-hover:scale-[1.07] ${
                  drawMode
                    ? '-translate-x-2 -rotate-3 drop-shadow-[0_0_12px_rgba(234,88,12,0.72)]'
                    : 'rotate-2 drop-shadow-[7px_11px_14px_rgba(2,6,23,0.42)] group-hover:drop-shadow-[10px_15px_18px_rgba(2,6,23,0.50)]'
                }`}
              >
                <DeskToolImg
                  src={TOOL_PENS_URL}
                  alt="Grafos técnicos"
                  fallbackLabel="GRAFO"
                  FallbackIcon={PenTool}
                  className="w-[46px] lg:w-[54px] xl:w-[64px] h-auto object-contain pointer-events-none"
                />
              </div>
              <div className="pointer-events-none absolute right-full top-1/2 -translate-y-1/2 mr-2 w-56 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 translate-x-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 z-30">
                <div
                  className={`text-[11px] font-semibold leading-tight ${
                    drawMode ? 'text-orange-400' : ''
                  }`}
                >
                  {drawMode ? 'Grafo activo · Dibujando tramos' : 'Grafos · Dibujar tramos'}
                </div>
                <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                  {drawMode
                    ? 'Clic en la lámina para agregar lados. Clic derecho, doble clic o Esc corta el trazo.'
                    : 'Clic para activar el dibujo continuo sobre la lámina blanca.'}
                </div>
              </div>
            </button>
          </div>

          {/* 4B. RIGHT-LOWER: Pointing Leather Work Glove ("Agarrá y pasá a Chapas →") */}
          {onApproveAndNext && (
            <div className="hidden md:flex items-center absolute bottom-[62px] lg:bottom-[68px] right-0.5 z-20 pointer-events-none">
              <LeaderCallout
                label="PASAR A CHAPAS →"
                direction="left"
                accent="green"
                active={canApprove}
                className="-mr-1.5 mb-1"
              />
              <button
                type="button"
                onClick={onApproveAndNext}
                aria-label="Guante de obra: aprobar plano y pasar al paso de Chapas"
                className={`group relative pointer-events-auto focus-visible:outline-none ${
                  canApprove ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                }`}
              >
                <DeskToolImg
                  src={TOOL_GLOVE_URL}
                  alt="Guante de obra"
                  fallbackLabel="CHAPAS →"
                  FallbackIcon={Check}
                  className={`w-[74px] lg:w-[86px] xl:w-[104px] h-auto object-contain pointer-events-none drop-shadow-[8px_12px_14px_rgba(2,6,23,0.46)] transition-transform duration-200 ease-out ${
                    isStamping
                      ? 'translate-x-3 scale-95'
                      : 'group-hover:translate-x-1.5 group-hover:scale-105 group-active:translate-x-2.5 group-active:scale-95'
                  }`}
                />
                <div className="pointer-events-none absolute right-full top-1/2 -translate-y-1/2 mr-2 w-56 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 translate-x-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 z-30">
                  <div className="text-[11px] font-semibold leading-tight text-amber-300">
                    Pasar a Chapas →
                  </div>
                  <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                    {canApprove
                      ? 'Aprobá el dibujo sin bajar hasta el final y elegí material, espesor y desarrollo.'
                      : 'Corregí las medidas inválidas para avanzar a Chapas.'}
                  </div>
                </div>
              </button>
            </div>
          )}

          {/* 5. BOTTOM-LEFT APRON: Steel Metric Ruler positioned cleanly below sheet edge */}
          <div className="hidden md:flex items-end absolute bottom-1 left-[9%] lg:left-[8%] z-20 w-[25%] xl:w-[29%] max-w-[260px] min-w-[140px] pointer-events-none">
            <button
              type="button"
              onClick={onCyclePrecisionStep}
              aria-label={`Regla metálica · Paso actual ${precisionStepMm} mm`}
              className="group relative w-full pointer-events-auto cursor-pointer focus-visible:outline-none"
            >
              <DeskToolImg
                src={TOOL_RULER_URL}
                alt="Regla milimetrada"
                fallbackLabel={`REGLA ${precisionStepMm}MM`}
                FallbackIcon={Ruler}
                className="w-full h-auto object-contain pointer-events-none drop-shadow-[6px_10px_13px_rgba(2,6,23,0.40)] transition-transform duration-200 ease-out group-hover:scale-[1.04] group-hover:-translate-y-0.5 group-hover:drop-shadow-[10px_15px_18px_rgba(2,6,23,0.50)]"
              />
              <div className="pointer-events-none absolute bottom-full left-2 mb-2 w-56 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 translate-y-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 z-30">
                <div className="text-[11px] font-semibold leading-tight">
                  Regla milimetrada · Paso {precisionStepMm} mm
                </div>
                <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                  Ajusta el salto al arrastrar vértices (1 mm, 5 mm o 10 mm). Clic para alternar.
                </div>
              </div>
            </button>
            <LeaderCallout
              label="REGLA"
              sub={`PASO ${precisionStepMm} MM`}
              direction="right"
              className="mb-2 ml-1 shrink-0"
            />
          </div>

          {/* 6. BOTTOM-RIGHT APRON: Bow Compass seated cleanly on concrete below the ISO Cajetín */}
          <div className="hidden md:flex items-end absolute bottom-0.5 right-4 lg:right-5 xl:right-8 z-20 pointer-events-none">
            <LeaderCallout
              label="COMPÁS"
              sub={angleSnap5 ? 'IMÁN 5°' : 'LIBRE'}
              direction="left"
              accent={angleSnap5 ? 'blue' : 'slate'}
              active={angleSnap5}
              className="mb-2.5 -mr-1"
            />
            <button
              type="button"
              onClick={onToggleAngleSnap}
              style={{ cursor: CAD_CURSOR_COMPAS }}
              aria-label={`Compás de precisión (${angleSnap5 ? 'Imán 5° activo' : 'Ángulo libre'})`}
              className="group relative pointer-events-auto focus-visible:outline-none"
            >
              <DeskToolImg
                src={TOOL_COMPASS_URL}
                alt="Compás técnico"
                fallbackLabel={angleSnap5 ? '5° IMÁN' : 'LIBRE'}
                FallbackIcon={Compass}
                className={`w-[120px] lg:w-[144px] xl:w-[178px] h-auto object-contain -rotate-3 pointer-events-none transition-all duration-200 ease-out group-hover:scale-110 group-hover:-translate-y-1 ${
                  angleSnap5
                    ? 'drop-shadow-[0_0_10px_rgba(59,130,246,0.58)]'
                    : 'drop-shadow-[7px_11px_13px_rgba(2,6,23,0.40)] group-hover:drop-shadow-[11px_16px_19px_rgba(2,6,23,0.50)]'
                }`}
              />
              <div className="pointer-events-none absolute bottom-full right-0 mb-2 w-56 rounded-md bg-[#0B111A]/95 backdrop-blur-md border border-white/15 text-white px-2.5 py-2 text-left shadow-xl opacity-0 translate-y-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 z-30">
                <div className="text-[11px] font-semibold leading-tight">
                  Compás · {angleSnap5 ? 'Imán cada 5° activo' : 'Ángulo libre'}
                </div>
                <div className="text-[10px] text-slate-300 leading-snug mt-0.5">
                  {angleSnap5
                    ? 'Traba los dobleces cada 5° para ángulos prolijos. Clic para soltar a libre.'
                    : 'Permite cualquier ángulo al arrastrar. Clic para fijar saltos de 5°.'}
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* ==================== MOBILE STUDIO INSTRUMENT TRAY (< md) ==================== */}
      {/* Ergonomic bottom thumb-zone dock bringing real physical tool cutouts onto phones */}
      <div className="md:hidden flex items-center justify-between gap-1.5 px-2 py-1.5 bg-[#0B111A] border-t border-white/12 text-white shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto thin-scroll pr-1">
          <button
            type="button"
            onClick={onToggleDrawMode}
            className={`ui-press inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded border text-[10px] font-mono font-bold whitespace-nowrap shrink-0 transition-colors ${
              drawMode
                ? 'border-[#EA580C] bg-[#EA580C]/20 text-orange-300'
                : 'border-white/12 bg-white/5 text-slate-200'
            }`}
          >
            <DeskToolImg
              src={TOOL_PENS_URL}
              alt=""
              FallbackIcon={PenTool}
              className="h-6 w-auto object-contain"
            />
            <span>{drawMode ? 'TRAZO' : 'GRAFO'}</span>
          </button>

          {onUndo && (
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Deshacer"
              className="ui-press inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2 rounded border border-white/12 bg-white/5 text-sky-300 disabled:opacity-30 shrink-0"
            >
              <Undo2 className="w-4 h-4" />
            </button>
          )}

          {onRedo && (
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Rehacer"
              className="ui-press inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2 rounded border border-white/12 bg-white/5 text-rose-300 disabled:opacity-30 shrink-0"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleAngleSnap}
            className={`ui-press inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded border text-[10px] font-mono font-bold whitespace-nowrap shrink-0 ${
              angleSnap5
                ? 'border-[#3B82F6] bg-[#1D4ED8]/30 text-sky-200'
                : 'border-white/12 bg-white/5 text-slate-300'
            }`}
          >
            <DeskToolImg
              src={TOOL_COMPASS_URL}
              alt=""
              FallbackIcon={Compass}
              className="w-7 h-auto object-contain"
            />
            <span>{angleSnap5 ? '5°' : 'LIBRE'}</span>
          </button>

          <button
            type="button"
            onClick={onCyclePrecisionStep}
            className="ui-press inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded border border-white/12 bg-white/5 text-slate-200 text-[10px] font-mono font-bold whitespace-nowrap shrink-0"
          >
            <DeskToolImg
              src={TOOL_RULER_URL}
              alt=""
              FallbackIcon={Ruler}
              className="w-8 h-auto object-contain"
            />
            <span>{precisionStepMm}mm</span>
          </button>

          {onCycleMeasurementMode && (
            <button
              type="button"
              onClick={onCycleMeasurementMode}
              className="ui-press inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded border border-white/12 bg-white/5 text-slate-200 text-[10px] font-mono font-bold whitespace-nowrap shrink-0"
            >
              <DeskToolImg
                src={TOOL_CALIPER_URL}
                alt=""
                FallbackIcon={Ruler}
                className="w-7 h-auto object-contain"
              />
              <span>{modeInfo.shortTag.slice(0, 3)}</span>
            </button>
          )}

          {onMirrorProfile && (
            <button
              type="button"
              onClick={onMirrorProfile}
              aria-label="Espejar perfil"
              className="ui-press inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2 rounded border border-white/12 bg-white/5 text-slate-200 shrink-0"
            >
              <DeskToolImg
                src={TOOL_SAMPLE_URL}
                alt=""
                FallbackIcon={FlipHorizontal2}
                className="w-6 h-auto object-contain"
              />
            </button>
          )}
        </div>

        {onApproveAndNext && (
          <button
            type="button"
            onClick={onApproveAndNext}
            disabled={!canApprove || isStamping}
            className="ui-press inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded border border-[#16A34A] bg-[#15803D] text-white text-[10px] font-mono font-bold tracking-wide whitespace-nowrap shrink-0 disabled:opacity-40 shadow-sm"
          >
            <DeskToolImg
              src={TOOL_STAMP_URL}
              alt=""
              FallbackIcon={Stamp}
              className="h-5 w-auto object-contain"
            />
            <span>APROBADO →</span>
          </button>
        )}
      </div>
    </div>
  );
};
