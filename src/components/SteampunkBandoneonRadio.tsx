import React, { useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Pause,
  Play,
  Radio,
  Repeat,
  RotateCcw,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  useBandoneonRadio,
  type BandoneonMeterFrame,
} from '../services/useBandoneonRadio';

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Floating Steampunk Bandoneon Radio docked bottom-left (mirroring Lurgia on bottom-right).
 * Streams "La Jefa del Acero" continuously across all app portals and tabs, animating
 * GPU-only SVG bellows, vacuum tubes, brass gears, and analog VU needle at 60fps while playing.
 */
export const SteampunkBandoneonRadio: React.FC = () => {
  const radio = useBandoneonRadio();

  // Direct DOM refs for 60fps GPU-only SVG animation without triggering React re-renders
  const miniBellowsRef = useRef<SVGGElement | null>(null);
  const miniTubeGlowRef = useRef<SVGCircleElement | null>(null);

  const bellowsGroupRef = useRef<SVGGElement | null>(null);
  const leftHeadRef = useRef<SVGGElement | null>(null);
  const rightHeadRef = useRef<SVGGElement | null>(null);
  const vuNeedleRef = useRef<SVGGElement | null>(null);
  const leftTubeGlowRef = useRef<SVGEllipseElement | null>(null);
  const rightTubeGlowRef = useRef<SVGEllipseElement | null>(null);
  const gearLeftRef = useRef<SVGGElement | null>(null);
  const gearRightRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    const applyFrame = (f: BandoneonMeterFrame) => {
      const expand = f.active ? 1 + f.bellows * 0.14 : 1;
      const headOffset = f.active ? f.bellows * 8.5 : 0;
      const needleDeg = f.active ? -46 + f.vu * 88 : -46;
      const tubeOpacity = f.active ? 0.35 + f.glow * 0.65 : 0.1;

      if (miniBellowsRef.current) {
        miniBellowsRef.current.style.transform = `scaleX(${1 + f.bellows * 0.18})`;
      }
      if (miniTubeGlowRef.current) {
        miniTubeGlowRef.current.style.opacity = String(f.active ? 0.45 + f.glow * 0.55 : 0.18);
      }
      if (bellowsGroupRef.current) {
        bellowsGroupRef.current.style.transform = `scaleX(${expand})`;
      }
      if (leftHeadRef.current) {
        leftHeadRef.current.style.transform = `translateX(${-headOffset}px)`;
      }
      if (rightHeadRef.current) {
        rightHeadRef.current.style.transform = `translateX(${headOffset}px)`;
      }
      if (vuNeedleRef.current) {
        vuNeedleRef.current.style.transform = `rotate(${needleDeg}deg)`;
      }
      if (leftTubeGlowRef.current) {
        leftTubeGlowRef.current.style.opacity = String(tubeOpacity);
      }
      if (rightTubeGlowRef.current) {
        rightTubeGlowRef.current.style.opacity = String(tubeOpacity * 0.94);
      }
      if (gearLeftRef.current) {
        gearLeftRef.current.style.transform = `rotate(${f.gearDeg}deg)`;
      }
      if (gearRightRef.current) {
        gearRightRef.current.style.transform = `rotate(${-f.gearDeg * 1.35}deg)`;
      }
    };

    return radio.subscribeMeter(applyFrame);
  }, [radio.subscribeMeter]);

  const effectiveVolPct = radio.muted ? 0 : Math.round(radio.volume * 100);
  const progressPct =
    radio.duration > 0 ? Math.min(100, Math.max(0, (radio.currentTime / radio.duration) * 100)) : 0;
  const knobAngleDeg = -135 + (effectiveVolPct / 100) * 270;

  const duckLabel =
    radio.isDucked && radio.isPlaying
      ? radio.duckReason === 'listening'
        ? 'Atenuado mientras Lurgia escucha'
        : 'Atenuado mientras Lurgia habla'
      : null;

  return (
    <aside
      aria-label="Radio Bandoneón Steampunk"
      className="fixed bottom-4 left-4 z-40 flex flex-col items-start gap-2 select-none"
    >
      {/* Expanded Mechanical Bandoneon Radio Console */}
      {radio.expanded && (
        <section
          aria-label="Consola Radio Bandoneón Steampunk"
          className="w-[calc(100vw-24px)] sm:w-[356px] rounded-xl border border-[#C89B54]/35 bg-[#0E141D]/96 text-[#F3ECE1] shadow-[0_24px_56px_-16px_rgba(0,0,0,0.72)] backdrop-blur-md overflow-hidden"
        >
          {/* Top Brass-Hairline Title Bar */}
          <div className="px-4 py-3 border-b border-[#C89B54]/20 bg-gradient-to-b from-[#171F2C] to-[#0E141D] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight text-[#F3ECE1] truncate">
                {radio.trackTitle}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[#B8A994] mt-0.5 truncate">
                <span>Radio Bandoneón</span>
                <span aria-hidden="true">·</span>
                <span>{radio.eqMode === 'vintage' ? 'Válvula Vintage' : 'Estudio Hi-Fi'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{radio.trackMeta}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => radio.setExpanded(false)}
              aria-label="Minimizar Radio Bandoneón"
              className="w-10 h-10 -mr-1.5 inline-flex items-center justify-center rounded-lg text-[#B8A994] hover:text-[#F3ECE1] hover:bg-white/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8AE63] transition-colors shrink-0"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>

          {/* Interactive Mechanical Steampunk Bandoneon SVG Instrument */}
          <div className="px-4 pt-3 pb-2 bg-[#0B1017]">
            <div className="relative rounded-lg border border-[#C89B54]/25 bg-gradient-to-b from-[#141A24] via-[#10141C] to-[#0A0E14] px-2 pt-2 pb-1.5 overflow-hidden">
              <svg
                viewBox="0 0 320 144"
                role="img"
                aria-label="Instrumento mecánico Radio Bandoneón Steampunk con fuelles y medidor VU"
                className="w-full h-auto block cursor-pointer"
                onClick={() => void radio.togglePlay()}
              >
                <defs>
                  {/* Burnished Brass Gradients */}
                  <linearGradient id="brassH" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#7C5A2B" />
                    <stop offset="28%" stopColor="#D8AE63" />
                    <stop offset="52%" stopColor="#F0D08B" />
                    <stop offset="76%" stopColor="#B88943" />
                    <stop offset="100%" stopColor="#6D4D23" />
                  </linearGradient>
                  <linearGradient id="brassV" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#E4BF76" />
                    <stop offset="48%" stopColor="#B58640" />
                    <stop offset="100%" stopColor="#5D411D" />
                  </linearGradient>
                  {/* Dark Ebony Wood / Leather */}
                  <linearGradient id="ebonyWood" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#2A201C" />
                    <stop offset="55%" stopColor="#1A1311" />
                    <stop offset="100%" stopColor="#100B0A" />
                  </linearGradient>
                  <linearGradient id="bellowsShade" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#3B2B23" />
                    <stop offset="50%" stopColor="#221814" />
                    <stop offset="100%" stopColor="#140E0C" />
                  </linearGradient>
                  {/* Warm Analog VU Backlight */}
                  <radialGradient id="vuFace" cx="50%" cy="82%" r="72%">
                    <stop offset="0%" stopColor={radio.isPlaying ? '#FFF1CF' : '#D9CCB5'} />
                    <stop offset="65%" stopColor={radio.isPlaying ? '#E8C588' : '#B7A78D'} />
                    <stop offset="100%" stopColor="#8F7752" />
                  </radialGradient>
                  {/* Vacuum Tube Glass & Filament Glow */}
                  <radialGradient id="tubeAmber" cx="50%" cy="55%" r="55%">
                    <stop offset="0%" stopColor="#FFF0B8" />
                    <stop offset="42%" stopColor="#F59E0B" />
                    <stop offset="78%" stopColor="#EA7619" stopOpacity="0.55" />
                    <stop offset="100%" stopColor="#EA7619" stopOpacity="0" />
                  </radialGradient>
                  <linearGradient id="glassTube" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
                    <stop offset="28%" stopColor="#FFFFFF" stopOpacity="0.06" />
                    <stop offset="76%" stopColor="#000000" stopOpacity="0.2" />
                    <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.22" />
                  </linearGradient>
                </defs>

                {/* Steampunk Brass Bridge Rail & Meshing Gears */}
                <rect x="64" y="34" width="192" height="6" rx="2" fill="url(#brassH)" opacity="0.85" />
                <rect x="78" y="122" width="164" height="5" rx="2" fill="url(#brassH)" opacity="0.65" />

                {/* Left Meshing Gear */}
                <g
                  ref={gearLeftRef}
                  style={{ transformOrigin: '104px 37px', willChange: 'transform' }}
                >
                  <circle cx="104" cy="37" r="10.5" fill="#1C1512" stroke="#C89B54" strokeWidth="2.2" strokeDasharray="3.2 2.4" />
                  <circle cx="104" cy="37" r="5.5" fill="url(#brassV)" />
                  <circle cx="104" cy="37" r="2.2" fill="#0E141D" />
                </g>

                {/* Right Meshing Gear */}
                <g
                  ref={gearRightRef}
                  style={{ transformOrigin: '216px 37px', willChange: 'transform' }}
                >
                  <circle cx="216" cy="37" r="8.5" fill="#1C1512" stroke="#D8AE63" strokeWidth="2" strokeDasharray="2.8 2.2" />
                  <circle cx="216" cy="37" r="4.5" fill="url(#brassV)" />
                  <circle cx="216" cy="37" r="1.8" fill="#0E141D" />
                </g>

                {/* Left Vacuum Tube */}
                <g>
                  <rect x="74" y="30" width="18" height="8" rx="1.5" fill="url(#brassH)" />
                  <path
                    d="M76 30 V16 C76 10 90 10 90 16 V30 Z"
                    fill="#161210"
                    stroke="#C89B54"
                    strokeWidth="0.9"
                    strokeOpacity="0.6"
                  />
                  <ellipse
                    ref={leftTubeGlowRef}
                    cx="83"
                    cy="21"
                    rx="7.5"
                    ry="9.5"
                    fill="url(#tubeAmber)"
                    style={{ opacity: 0.1, willChange: 'opacity' }}
                  />
                  <path d="M80 28 V18 L83 15 L86 18 V28" fill="none" stroke="#F59E0B" strokeWidth="1" opacity="0.7" />
                  <path d="M76 30 V16 C76 10 90 10 90 16 V30 Z" fill="url(#glassTube)" />
                </g>

                {/* Right Vacuum Tube */}
                <g>
                  <rect x="228" y="30" width="18" height="8" rx="1.5" fill="url(#brassH)" />
                  <path
                    d="M230 30 V16 C230 10 244 10 244 16 V30 Z"
                    fill="#161210"
                    stroke="#C89B54"
                    strokeWidth="0.9"
                    strokeOpacity="0.6"
                  />
                  <ellipse
                    ref={rightTubeGlowRef}
                    cx="237"
                    cy="21"
                    rx="7.5"
                    ry="9.5"
                    fill="url(#tubeAmber)"
                    style={{ opacity: 0.1, willChange: 'opacity' }}
                  />
                  <path d="M234 28 V18 L237 15 L240 18 V28" fill="none" stroke="#F59E0B" strokeWidth="1" opacity="0.7" />
                  <path d="M230 30 V16 C230 10 244 10 244 16 V30 Z" fill="url(#glassTube)" />
                </g>

                {/* Central Analog VU Meter Bezel */}
                <g>
                  <rect
                    x="118"
                    y="6"
                    width="84"
                    height="44"
                    rx="7"
                    fill="#11161F"
                    stroke="url(#brassH)"
                    strokeWidth="2.2"
                  />
                  <rect x="122" y="10" width="76" height="36" rx="4.5" fill="url(#vuFace)" />
                  {/* Scale Arc */}
                  <path
                    d="M130 38 A34 34 0 0 1 174 22"
                    fill="none"
                    stroke="#2B2118"
                    strokeWidth="1.4"
                  />
                  <path
                    d="M174 22 A34 34 0 0 1 190 38"
                    fill="none"
                    stroke="#B91C1C"
                    strokeWidth="1.8"
                  />
                  {/* Scale Tick Marks */}
                  <line x1="133" y1="35" x2="136" y2="37" stroke="#2B2118" strokeWidth="1" />
                  <line x1="143" y1="26" x2="145" y2="29" stroke="#2B2118" strokeWidth="1" />
                  <line x1="160" y1="21" x2="160" y2="24.5" stroke="#2B2118" strokeWidth="1.2" />
                  <line x1="175" y1="25" x2="173" y2="28" stroke="#B91C1C" strokeWidth="1.1" />
                  <line x1="186" y1="35" x2="183" y2="37" stroke="#B91C1C" strokeWidth="1.1" />
                  <text x="160" y="34" textAnchor="middle" fill="#3B2B1B" fontSize="6.5" fontWeight="700" fontFamily="IBM Plex Mono, monospace">
                    VU
                  </text>
                  <text x="132" y="21" fill="#3B2B1B" fontSize="5" fontFamily="IBM Plex Mono, monospace">
                    -20
                  </text>
                  <text x="180" y="21" fill="#991B1B" fontSize="5" fontWeight="700" fontFamily="IBM Plex Mono, monospace">
                    +3
                  </text>

                  {/* Pivoting VU Needle */}
                  <g
                    ref={vuNeedleRef}
                    style={{
                      transformOrigin: '160px 44px',
                      transform: 'rotate(-46deg)',
                      willChange: 'transform',
                    }}
                  >
                    <line x1="160" y1="44" x2="160" y2="14" stroke="#1E140E" strokeWidth="1.4" strokeLinecap="round" />
                    <line x1="160" y1="21" x2="160" y2="14" stroke="#EA7619" strokeWidth="1.5" strokeLinecap="round" />
                  </g>
                  <circle cx="160" cy="44" r="3.4" fill="url(#brassV)" stroke="#1C1410" strokeWidth="0.9" />
                </g>

                {/* Breathing Leather Bandoneon Accordion Bellows (GPU scaleX around center) */}
                <g
                  ref={bellowsGroupRef}
                  style={{ transformOrigin: '160px 92px', willChange: 'transform' }}
                >
                  <rect x="92" y="59" width="136" height="66" rx="2" fill="url(#bellowsShade)" />
                  {/* 9 Accordion Pleats with Metallic Brass Rib Edges */}
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => {
                    const x = 96 + idx * 14.5;
                    return (
                      <g key={idx}>
                        <polygon
                          points={`${x},59 ${x + 7.2},63 ${x + 7.2},121 ${x},125`}
                          fill="#2D211B"
                          stroke="#0D0908"
                          strokeWidth="0.8"
                        />
                        <polygon
                          points={`${x + 7.2},63 ${x + 14.5},59 ${x + 14.5},125 ${x + 7.2},121`}
                          fill="#1B1310"
                          stroke="#0D0908"
                          strokeWidth="0.8"
                        />
                        {/* Brass diamond corner clips on top and bottom folds */}
                        <polygon
                          points={`${x + 5.2},60 ${x + 9.2},60 ${x + 7.2},65`}
                          fill="#D8AE63"
                          opacity="0.85"
                        />
                        <polygon
                          points={`${x + 5.2},124 ${x + 9.2},124 ${x + 7.2},119`}
                          fill="#B58640"
                          opacity="0.8"
                        />
                      </g>
                    );
                  })}
                  {/* Center Speaker Brass Grille Medallion over Bellows */}
                  <circle cx="160" cy="92" r="15" fill="#12161E" stroke="url(#brassH)" strokeWidth="2.2" />
                  <circle cx="160" cy="92" r="10.5" fill="none" stroke="#C89B54" strokeWidth="0.8" strokeDasharray="2 2" />
                  <line x1="151" y1="88" x2="169" y2="88" stroke="#C89B54" strokeWidth="1" opacity="0.65" />
                  <line x1="149.5" y1="92" x2="170.5" y2="92" stroke="#D8AE63" strokeWidth="1.2" opacity="0.8" />
                  <line x1="151" y1="96" x2="169" y2="96" stroke="#C89B54" strokeWidth="1" opacity="0.65" />
                </g>

                {/* Left Ebony & Brass Bandoneon End-Plate (Cabezal Izquierdo) */}
                <g ref={leftHeadRef} style={{ willChange: 'transform' }}>
                  <rect
                    x="22"
                    y="48"
                    width="72"
                    height="88"
                    rx="7"
                    fill="url(#ebonyWood)"
                    stroke="url(#brassV)"
                    strokeWidth="2.4"
                  />
                  {/* Brass Filigree Corner Protectors */}
                  <path d="M24 58 V50 H34" fill="none" stroke="#F0D08B" strokeWidth="2" />
                  <path d="M24 126 V134 H34" fill="none" stroke="#B88943" strokeWidth="2" />
                  <rect x="86" y="51" width="6" height="82" fill="url(#brassV)" />

                  {/* Mother-of-Pearl Bandoneon Buttons (Left Hand Bass) */}
                  {[
                    [40, 68],
                    [56, 64],
                    [72, 68],
                    [40, 84],
                    [56, 80],
                    [72, 84],
                    [40, 100],
                    [56, 96],
                    [72, 100],
                    [48, 114],
                    [64, 114],
                  ].map(([cx, cy], idx) => (
                    <g key={idx}>
                      <circle cx={cx} cy={cy} r="5.1" fill="#0B0908" stroke="#B88943" strokeWidth="1.1" />
                      <circle
                        cx={cx}
                        cy={cy}
                        r="3.6"
                        fill={radio.isPlaying && idx % 3 === 0 ? '#FFF7E6' : '#E7DEC8'}
                      />
                    </g>
                  ))}
                  {/* Hand Strap Silhouette */}
                  <rect x="17" y="72" width="5" height="40" rx="2.5" fill="#4A3224" stroke="#B88943" strokeWidth="0.8" />
                </g>

                {/* Right Ebony & Brass Bandoneon End-Plate (Cabezal Derecho) */}
                <g ref={rightHeadRef} style={{ willChange: 'transform' }}>
                  <rect
                    x="226"
                    y="48"
                    width="72"
                    height="88"
                    rx="7"
                    fill="url(#ebonyWood)"
                    stroke="url(#brassV)"
                    strokeWidth="2.4"
                  />
                  {/* Brass Filigree Corner Protectors */}
                  <path d="M296 58 V50 H286" fill="none" stroke="#F0D08B" strokeWidth="2" />
                  <path d="M296 126 V134 H286" fill="none" stroke="#B88943" strokeWidth="2" />
                  <rect x="228" y="51" width="6" height="82" fill="url(#brassV)" />

                  {/* Mother-of-Pearl Bandoneon Buttons (Right Hand Melody) */}
                  {[
                    [248, 68],
                    [264, 64],
                    [280, 68],
                    [248, 84],
                    [264, 80],
                    [280, 84],
                    [248, 100],
                    [264, 96],
                    [280, 100],
                    [256, 114],
                    [272, 114],
                  ].map(([cx, cy], idx) => (
                    <g key={idx}>
                      <circle cx={cx} cy={cy} r="5.1" fill="#0B0908" stroke="#B88943" strokeWidth="1.1" />
                      <circle
                        cx={cx}
                        cy={cy}
                        r="3.6"
                        fill={radio.isPlaying && idx % 2 === 1 ? '#FFF7E6' : '#E7DEC8'}
                      />
                    </g>
                  ))}
                  {/* Hand Strap Silhouette */}
                  <rect x="298" y="72" width="5" height="40" rx="2.5" fill="#4A3224" stroke="#B88943" strokeWidth="0.8" />
                </g>
              </svg>
            </div>
          </div>

          {/* Notices: Auto-Ducking, Autoplay Unlock, or Error */}
          {(duckLabel || radio.autoplayBlocked || radio.errorMessage) && (
            <div className="px-4 py-1.5 space-y-1.5 text-xs">
              {duckLabel && (
                <div className="flex items-center gap-2 text-[#FDBA74]">
                  <Volume1 className="w-3.5 h-3.5 shrink-0" />
                  <span>{duckLabel}</span>
                </div>
              )}
              {radio.autoplayBlocked && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-[#EA7619]/40 bg-[#EA7619]/12 px-2.5 py-1.5 text-[#FDE68A]">
                  <span>El navegador requiere un clic para activar el sonido.</span>
                  <button
                    type="button"
                    onClick={() => void radio.play()}
                    className="px-2.5 py-1 rounded bg-[#EA7619] text-white font-semibold hover:bg-[#D4630B] whitespace-nowrap shrink-0"
                  >
                    Activar audio
                  </button>
                </div>
              )}
              {radio.errorMessage && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-red-400/35 bg-red-950/50 px-2.5 py-1.5 text-red-200">
                  <span>{radio.errorMessage}</span>
                  <button
                    type="button"
                    onClick={() => void radio.play()}
                    className="underline font-semibold whitespace-nowrap shrink-0"
                  >
                    Reintentar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Analog Seek Tuner Bar + Tabular Clock */}
          <div className="px-4 pt-2 pb-2">
            <div className="relative flex items-center h-6">
              <div className="w-full h-1.5 rounded-full bg-[#1C2431] border border-[#C89B54]/25 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#B88943] via-[#D8AE63] to-[#EA7619] transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                aria-label="Posición de la pista"
                min={0}
                max={radio.duration > 0 ? radio.duration : 100}
                step={0.5}
                value={radio.duration > 0 ? radio.currentTime : 0}
                disabled={radio.duration <= 0}
                onChange={(e) => radio.seek(Number(e.target.value))}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#B8A994] mt-0.5">
              <span>{formatClock(radio.currentTime)}</span>
              <span>{radio.duration > 0 ? formatClock(radio.duration) : '--:--'}</span>
            </div>
          </div>

          {/* Primary Transport & Vintage EQ Controls */}
          <div className="px-4 py-2.5 border-t border-white/8 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void radio.togglePlay()}
                aria-label={radio.isPlaying ? 'Pausar música' : 'Reproducir música'}
                className={`ui-press inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8AE63] ${
                  radio.isPlaying
                    ? 'bg-[#EA7619] text-white hover:bg-[#D4630B]'
                    : 'bg-[#D8AE63] text-[#0E141D] hover:bg-[#E5C17A]'
                }`}
              >
                {radio.isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : radio.isPlaying ? (
                  <Pause className="w-4 h-4 shrink-0" />
                ) : (
                  <Play className="w-4 h-4 shrink-0" />
                )}
                <span>{radio.isPlaying ? 'Pausar' : 'Reproducir'}</span>
              </button>

              <button
                type="button"
                onClick={() => void radio.restart()}
                aria-label="Reiniciar pista"
                title="Reiniciar desde el principio"
                className="ui-press w-10 h-10 inline-flex items-center justify-center rounded-lg border border-white/12 bg-white/5 text-[#D6C9B5] hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8AE63] shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={radio.toggleLoop}
                aria-label={radio.loop ? 'Desactivar repetición continua' : 'Activar repetición continua'}
                aria-pressed={radio.loop}
                title={radio.loop ? 'Repetir activado' : 'Repetir desactivado'}
                className={`ui-press w-10 h-10 inline-flex items-center justify-center rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8AE63] shrink-0 ${
                  radio.loop
                    ? 'border-[#D8AE63]/70 bg-[#D8AE63]/18 text-[#F0D08B]'
                    : 'border-white/12 bg-white/5 text-[#9B8E7C] hover:text-white'
                }`}
              >
                <Repeat className="w-4 h-4" />
              </button>
            </div>

            {/* Interactive Segmented EQ Mode Switch: Hi-Fi | Radio Vintage */}
            <div
              role="group"
              aria-label="Ecualización de audio"
              className="inline-flex items-center p-0.5 rounded-lg bg-[#090D13] border border-[#C89B54]/25 shrink-0"
            >
              <button
                type="button"
                onClick={() => radio.setEqMode('hifi')}
                aria-pressed={radio.eqMode === 'hifi'}
                className={`px-2.5 h-8 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8AE63] ${
                  radio.eqMode === 'hifi'
                    ? 'bg-[#263142] text-white'
                    : 'text-[#9B8E7C] hover:text-[#F3ECE1]'
                }`}
              >
                Hi-Fi
              </button>
              <button
                type="button"
                onClick={() => radio.setEqMode('vintage')}
                aria-pressed={radio.eqMode === 'vintage'}
                className={`px-2.5 h-8 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8AE63] ${
                  radio.eqMode === 'vintage'
                    ? 'bg-[#B88943] text-[#0E141D]'
                    : 'text-[#9B8E7C] hover:text-[#F3ECE1]'
                }`}
              >
                Vintage
              </button>
            </div>
          </div>

          {/* Brass Volume Dial & Slider Row */}
          <div className="px-4 py-2.5 border-t border-white/8 bg-[#0B1017] flex items-center gap-3">
            <button
              type="button"
              onClick={radio.toggleMute}
              aria-label={radio.muted ? 'Activar sonido' : 'Silenciar'}
              className="w-9 h-9 inline-flex items-center justify-center rounded-md text-[#D6C9B5] hover:text-white hover:bg-white/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8AE63] shrink-0"
            >
              {radio.muted || effectiveVolPct === 0 ? (
                <VolumeX className="w-4 h-4 text-[#EA7619]" />
              ) : effectiveVolPct < 45 ? (
                <Volume1 className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>

            <input
              type="range"
              aria-label="Volumen de la radio"
              min={0}
              max={100}
              step={1}
              value={effectiveVolPct}
              onChange={(e) => radio.setVolume(Number(e.target.value) / 100)}
              className="flex-1 h-1.5 accent-[#D8AE63] cursor-pointer"
            />

            {/* Visual Knurled Brass Volume Knob */}
            <svg
              viewBox="0 0 28 28"
              aria-hidden="true"
              className="w-7 h-7 shrink-0"
            >
              <circle cx="14" cy="14" r="12" fill="#1C1714" stroke="#B88943" strokeWidth="1.8" strokeDasharray="2.2 1.6" />
              <g
                style={{
                  transformOrigin: '14px 14px',
                  transform: `rotate(${knobAngleDeg}deg)`,
                  transition: 'transform 120ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              >
                <circle cx="14" cy="14" r="8.5" fill="#2A211B" stroke="#D8AE63" strokeWidth="1" />
                <line x1="14" y1="14" x2="14" y2="6.5" stroke="#F0D08B" strokeWidth="2" strokeLinecap="round" />
              </g>
            </svg>

            <span className="w-9 text-right text-[11px] font-mono tabular-nums text-[#D6C9B5] shrink-0">
              {effectiveVolPct}%
            </span>
          </div>
        </section>
      )}

      {/* Minimized Floating Mini-Bandoneon Dock (Always Accessible Bottom-Left) */}
      <div className="inline-flex items-center gap-1.5 p-1.5 rounded-xl border border-[#C89B54]/40 bg-[#0E141D]/95 text-[#F3ECE1] shadow-[0_14px_34px_-10px_rgba(0,0,0,0.65)] backdrop-blur-md">
        <button
          type="button"
          onClick={() => void radio.togglePlay()}
          aria-label={radio.isPlaying ? 'Pausar La Jefa del Acero' : 'Reproducir La Jefa del Acero'}
          className={`ui-press w-10 h-10 inline-flex items-center justify-center rounded-lg shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8AE63] ${
            radio.isPlaying
              ? 'bg-[#EA7619] text-white hover:bg-[#D4630B]'
              : 'bg-[#D8AE63] text-[#0E141D] hover:bg-[#E5C17A]'
          }`}
        >
          {radio.isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : radio.isPlaying ? (
            <Pause className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4 translate-x-0.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => radio.setExpanded((prev) => !prev)}
          aria-expanded={radio.expanded}
          aria-label={radio.expanded ? 'Minimizar Radio Bandoneón' : 'Expandir Radio Bandoneón'}
          className="flex items-center gap-2.5 pr-2.5 pl-1 py-1 rounded-lg hover:bg-white/6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8AE63] text-left transition-colors"
        >
          {/* Mini Breathing Bandoneon Emblem */}
          <svg viewBox="0 0 46 28" aria-hidden="true" className="w-10 h-6 shrink-0">
            {/* Warm Tube Filament Light */}
            <circle
              ref={miniTubeGlowRef}
              cx="23"
              cy="5"
              r="3.2"
              fill="#EA7619"
              style={{ opacity: 0.18, willChange: 'opacity' }}
            />
            {/* Breathing Mini Bellows */}
            <g
              ref={miniBellowsRef}
              style={{ transformOrigin: '23px 16px', willChange: 'transform' }}
            >
              <rect x="12" y="10" width="22" height="13" rx="1" fill="#2A1E18" />
              <path
                d="M14 10 V23 M17.5 10 V23 M21 10 V23 M24.5 10 V23 M28 10 V23 M31.5 10 V23"
                stroke="#C89B54"
                strokeWidth="0.9"
                strokeOpacity="0.7"
              />
            </g>
            {/* Left & Right Brass End-Plates */}
            <rect x="4" y="8" width="9" height="17" rx="2" fill="#1C1411" stroke="#D8AE63" strokeWidth="1.4" />
            <circle cx="8.5" cy="13.5" r="1.3" fill="#F3ECE1" />
            <circle cx="8.5" cy="19.5" r="1.3" fill="#F3ECE1" />
            <rect x="33" y="8" width="9" height="17" rx="2" fill="#1C1411" stroke="#D8AE63" strokeWidth="1.4" />
            <circle cx="37.5" cy="13.5" r="1.3" fill="#F3ECE1" />
            <circle cx="37.5" cy="19.5" r="1.3" fill="#F3ECE1" />
          </svg>

          <div className="min-w-0 hidden sm:block">
            <div className="text-xs font-semibold text-[#F3ECE1] leading-tight whitespace-nowrap">
              {radio.trackTitle}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-[#B8A994] font-mono tabular-nums mt-0.5 whitespace-nowrap">
              {radio.isDucked && radio.isPlaying ? (
                <span className="text-[#FDBA74]">Atenuado · Lurgia</span>
              ) : radio.isPlaying ? (
                <>
                  <span>{radio.eqMode === 'vintage' ? 'Vintage' : 'Hi-Fi'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatClock(radio.currentTime)}</span>
                </>
              ) : (
                <>
                  <Radio className="w-2.5 h-2.5 text-[#D8AE63]" />
                  <span>Bandoneón Radio</span>
                </>
              )}
            </div>
          </div>

          {radio.expanded ? (
            <ChevronDown className="w-4 h-4 text-[#B8A994] shrink-0" />
          ) : (
            <ChevronUp className="w-4 h-4 text-[#B8A994] shrink-0" />
          )}
        </button>
      </div>
    </aside>
  );
};
