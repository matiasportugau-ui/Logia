import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Eye, EyeOff, Layers, ShieldCheck } from 'lucide-react';
import type { CanonicalGeometryResult, CutPlanResult, ProfileSpec } from '../domain/types';

function fmtUy(n: number, dec = 2): string {
  return new Intl.NumberFormat('es-UY', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(n);
}

export const FlatPatternView: React.FC<{
  spec: ProfileSpec;
  geo: CanonicalGeometryResult;
}> = ({ spec, geo }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [techTableOpen, setTechTableOpen] = useState(false);
  const [showContour, setShowContour] = useState(true);
  const [showBends, setShowBends] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showShopNote, setShowShopNote] = useState(true);
  const [contourFill, setContourFill] = useState('#F8FAFC');
  const [bendHighlight, setBendHighlight] = useState('#FEF3C7');
  const [dimColor, setDimColor] = useState('#0F172A');
  const [customNote, setCustomNote] = useState<string | null>(null);

  if (!geo.valid || geo.flatWidthMm <= 0) {
    return (
      <div className="flex items-center justify-center h-full min-h-[300px] bg-white p-6 text-sm text-slate-600">
        Corregí los errores geométricos para visualizar el desarrollo plano.
      </div>
    );
  }

  const W = geo.flatWidthMm;
  const sumRequestedMm = geo.segments.reduce((acc, s) => acc + s.inputLengthMm, 0);
  const isAProtected = spec.visibleFace === 'A';
  const protectedColor = isAProtected ? '#1D4ED8' : '#EA580C';
  const oppositeFace = isAProtected ? 'B' : 'A';
  const defaultNote = `Cara ${spec.visibleFace} protegida arriba · Opuesta: Cara ${oppositeFace} · Largo ${spec.lengthMm} mm`;
  const effectiveShopNote = customNote ?? defaultNote;

  const svgW = 760;
  const svgH = 290;
  const padX = 48;
  const stripY = 78;
  const stripH = 112;
  const scaleX = (svgW - padX * 2) / W;

  let cursorMm = 0;

  const handleExportSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const serializer = new XMLSerializer();
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${serializer.serializeToString(svg)}`;
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `desarrollo-chapa-${Math.round(W)}x${spec.lengthMm}mm.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full min-h-[300px] bg-white p-4 space-y-3 overflow-y-auto thin-scroll">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Desarrollo de Chapa (Pieza sin plegar)
          </h3>
          <p className="text-xs text-slate-500">
            Así queda la chapa plana antes de doblarla. Revisá tus medidas y qué cara queda protegida.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLayersOpen((v) => !v)}
            className={`ui-press inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium whitespace-nowrap ${
              layersOpen
                ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Capas SVG
          </button>
          <button
            type="button"
            onClick={handleExportSvg}
            className="ui-press inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar .svg
          </button>
        </div>
      </div>

      {/* Client-Friendly Visual Verification Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="text-[11px] text-slate-500">Chapa total a cortar</div>
          <div className="font-mono tabular-nums font-bold text-slate-900 text-sm mt-0.5">
            {fmtUy(W, 1)} × {spec.lengthMm} mm
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Ancho desarrollado × Largo de pieza
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="text-[11px] text-slate-500">Chequeo de tus lados</div>
          <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 truncate" title={geo.segments.map((s) => Math.round(s.inputLengthMm)).join(' + ')}>
            {geo.segments.map((s) => Math.round(s.inputLengthMm)).join(' + ')} = {fmtUy(sumRequestedMm, 0)} mm
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {geo.bends.length > 0
              ? `Ajustado automáticamente por ${geo.bends.length} ${geo.bends.length === 1 ? 'doblez' : 'dobleces'}`
              : 'Pieza recta sin dobleces'}
          </div>
        </div>

        <div
          className={`rounded-lg border p-2.5 ${
            isAProtected
              ? 'border-blue-200 bg-blue-50/70'
              : 'border-orange-200 bg-orange-50/70'
          }`}
        >
          <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-700">
            <ShieldCheck
              className={`w-3.5 h-3.5 ${isAProtected ? 'text-[#1D4ED8]' : 'text-[#EA580C]'}`}
            />
            Cara a proteger
          </div>
          <div
            className={`font-bold text-sm mt-0.5 ${
              isAProtected ? 'text-[#1D4ED8]' : 'text-[#C2410C]'
            }`}
          >
            Cara {spec.visibleFace} (Protegida ✓)
          </div>
          <div className="text-[10px] text-slate-600 mt-0.5">
            Queda arriba libre de marcas · Opuesta: Cara {oppositeFace}
          </div>
        </div>
      </div>

      {/* Collapsible Editable SVG Layer Controls */}
      {layersOpen && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
          <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
            <button
              type="button"
              onClick={() => setShowContour((v) => !v)}
              className="inline-flex items-center gap-1.5 font-medium text-slate-800"
            >
              {showContour ? <Eye className="w-3.5 h-3.5 text-[#1D4ED8]" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
              Chapa
            </button>
            <input
              type="color"
              value={contourFill}
              onChange={(e) => setContourFill(e.target.value)}
              aria-label="Color relleno de chapa"
              className="w-6 h-5 rounded border border-slate-200 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
            <button
              type="button"
              onClick={() => setShowBends((v) => !v)}
              className="inline-flex items-center gap-1.5 font-medium text-slate-800"
            >
              {showBends ? <Eye className="w-3.5 h-3.5 text-[#B45309]" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
              Pliegues
            </button>
            <input
              type="color"
              value={bendHighlight}
              onChange={(e) => setBendHighlight(e.target.value)}
              aria-label="Color zona de pliegue"
              className="w-6 h-5 rounded border border-slate-200 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
            <button
              type="button"
              onClick={() => setShowDimensions((v) => !v)}
              className="inline-flex items-center gap-1.5 font-medium text-slate-800"
            >
              {showDimensions ? <Eye className="w-3.5 h-3.5 text-[#1D4ED8]" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
              Cotas
            </button>
            <input
              type="color"
              value={dimColor}
              onChange={(e) => setDimColor(e.target.value)}
              aria-label="Color cotas"
              className="w-6 h-5 rounded border border-slate-200 cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-md px-2 py-1">
            <button
              type="button"
              onClick={() => setShowShopNote((v) => !v)}
              className="text-slate-700 shrink-0"
              title="Mostrar/ocultar rótulo"
            >
              {showShopNote ? <Eye className="w-3.5 h-3.5 text-[#1D4ED8]" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
            </button>
            <input
              type="text"
              value={effectiveShopNote}
              onChange={(e) => setCustomNote(e.target.value)}
              maxLength={80}
              placeholder="Rótulo de taller..."
              className="w-full text-[11px] text-slate-800 focus:outline-none"
            />
          </div>
        </div>
      )}

      <div className="flex-1 flex items-center justify-center bg-slate-50 border border-slate-200 rounded-md p-2 overflow-x-auto">
        <svg
          ref={svgRef}
          xmlns="http://www.w3.org/2000/svg"
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full max-w-[760px] h-auto"
        >
          {/* Layer 1: Overall Sheet Dimension */}
          {showDimensions && (
            <g id="layer-dimensions">
              <line x1={padX} y1={30} x2={padX + W * scaleX} y2={30} stroke={dimColor} strokeWidth={1.3} />
              <line x1={padX} y1={24} x2={padX} y2={40} stroke={dimColor} strokeWidth={1.3} />
              <line x1={padX + W * scaleX} y1={24} x2={padX + W * scaleX} y2={40} stroke={dimColor} strokeWidth={1.3} />
              <text
                x={svgW / 2}
                y={20}
                textAnchor="middle"
                fontSize={12}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={700}
                fill={dimColor}
              >
                Ancho total chapa: {fmtUy(W, 1)} mm × Largo: {spec.lengthMm} mm
              </text>
            </g>
          )}

          {/* Layer 2: Protected Face Film Ribbon + Outer Blank Contour */}
          {showContour && (
            <g id="layer-contour">
              {/* Top protective film edge marker */}
              <rect
                x={padX}
                y={stripY - 8}
                width={W * scaleX}
                height={8}
                rx={2}
                fill={protectedColor}
              />
              <text
                x={svgW / 2}
                y={stripY - 14}
                textAnchor="middle"
                fontSize={10.5}
                fontFamily="Inter, sans-serif"
                fontWeight={700}
                fill={protectedColor}
              >
                ▲ CARA {spec.visibleFace} PROTEGIDA (SIN MARCAS) ▲
              </text>
              <rect
                x={padX}
                y={stripY}
                width={W * scaleX}
                height={stripH}
                fill={contourFill}
                stroke="#0F172A"
                strokeWidth={1.5}
              />
            </g>
          )}

          {/* Layer 3 & 4: Straight Segments & Fold Lines */}
          {geo.segments.map((seg, idx) => {
            const xStart = padX + cursorMm * scaleX;
            const segW = seg.tangentLengthMm * scaleX;
            cursorMm += seg.tangentLengthMm;
            const bend = geo.bends[idx];
            const bendX = padX + cursorMm * scaleX;
            const bendW = bend ? bend.bendAllowanceMm * scaleX : 0;
            const bendCenterX = bend ? padX + bend.flatCenterMm * scaleX : 0;
            if (bend) cursorMm += bend.bendAllowanceMm;

            return (
              <g key={seg.id}>
                {showContour && (
                  <g id={`layer-segment-${seg.id}`}>
                    <rect
                      x={xStart}
                      y={stripY}
                      width={Math.max(0.5, segW)}
                      height={stripH}
                      fill={contourFill}
                      stroke="#CBD5E1"
                      strokeWidth={0.75}
                    />
                    {showDimensions && segW > 34 && (
                      <>
                        <text
                          x={xStart + segW / 2}
                          y={stripY + stripH / 2 - 4}
                          textAnchor="middle"
                          fontSize={11}
                          fontFamily="Inter, sans-serif"
                          fontWeight={700}
                          fill={dimColor}
                        >
                          Lado {idx + 1}
                        </text>
                        <text
                          x={xStart + segW / 2}
                          y={stripY + stripH / 2 + 13}
                          textAnchor="middle"
                          fontSize={11.5}
                          fontFamily="IBM Plex Mono, monospace"
                          fontWeight={700}
                          fill="#1D4ED8"
                        >
                          {fmtUy(seg.inputLengthMm, 0)} mm
                        </text>
                      </>
                    )}
                  </g>
                )}

                {bend && showBends && (
                  <g id={`layer-bend-b${idx + 1}`}>
                    <rect
                      x={bendX}
                      y={stripY}
                      width={Math.max(2, bendW)}
                      height={stripH}
                      fill={bendHighlight}
                      stroke="#D97706"
                      strokeWidth={0.75}
                    />
                    <line
                      x1={bendCenterX}
                      y1={stripY - 10}
                      x2={bendCenterX}
                      y2={stripY + stripH + 10}
                      stroke="#B45309"
                      strokeWidth={1.6}
                      strokeDasharray="4 3"
                    />
                    {showDimensions && (
                      <>
                        <text
                          x={bendCenterX}
                          y={stripY + stripH + 26}
                          textAnchor="middle"
                          fontSize={10.5}
                          fontFamily="IBM Plex Mono, monospace"
                          fontWeight={700}
                          fill="#B45309"
                        >
                          Doblez {idx + 1} ({bend.turnDeg > 0 ? '+' : ''}{bend.turnDeg}°)
                        </text>
                        <text
                          x={bendCenterX}
                          y={stripY + stripH + 40}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#64748B"
                        >
                          a {fmtUy(bend.flatCenterMm, 1)} mm
                        </text>
                      </>
                    )}
                  </g>
                )}
              </g>
            );
          })}

          {/* Layer 5: Editable Workshop Annotation */}
          {showShopNote && effectiveShopNote.trim() && (
            <g id="layer-shop-note">
              <text
                x={svgW / 2}
                y={svgH - 10}
                textAnchor="middle"
                fontSize={10}
                fontFamily="IBM Plex Mono, monospace"
                fill="#475569"
              >
                {effectiveShopNote}
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Plain-Language Sequence Strip */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
        <span className="font-semibold text-slate-700 mr-1">Secuencia:</span>
        {geo.segments.map((seg, i) => (
          <React.Fragment key={seg.id}>
            <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono font-semibold text-slate-900">
              Lado {i + 1}: {fmtUy(seg.inputLengthMm, 1)} mm
            </span>
            {geo.bends[i] && (
              <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 font-mono text-[10px] font-semibold text-amber-800">
                Doblez {i + 1} ({geo.bends[i].turnDeg > 0 ? '+' : ''}{geo.bends[i].turnDeg}°)
              </span>
            )}
          </React.Fragment>
        ))}
      </div>

      {/* Collapsible Advanced Bend Allowance Mathematical Breakdown Table */}
      <div className="border border-slate-200 rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => setTechTableOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 text-left"
        >
          <span>
            Detalle técnico de taller (BA, OSSB, Factor K {geo.kFactorUsed.toFixed(2)})
          </span>
          {techTableOpen ? (
            <ChevronDown className="w-4 h-4 text-slate-500" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-500" />
          )}
        </button>

        {techTableOpen && (
          <div className="overflow-x-auto p-3 border-t border-slate-200 bg-white">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-1.5 pr-3 font-medium">ID Geom.</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Giro</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Áng. interior</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Ri (mm)</th>
                  <th className="py-1.5 pr-3 font-medium text-right">BA (mm)</th>
                  <th className="py-1.5 pr-3 font-medium text-right">OSSB (mm)</th>
                  <th className="py-1.5 pr-3 font-medium text-right">BD (mm)</th>
                  <th className="py-1.5 font-medium text-right">Pos. centro (mm)</th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums divide-y divide-slate-100">
                {geo.bends.map((b, i) => (
                  <tr key={b.id}>
                    <td className="py-1.5 pr-3 font-semibold text-slate-900">B{i + 1}</td>
                    <td className="py-1.5 pr-3 text-right">
                      {b.turnDeg > 0 ? '+' : ''}
                      {fmtUy(b.turnDeg, 1)}°
                    </td>
                    <td className="py-1.5 pr-3 text-right">{fmtUy(b.interiorAngleDeg, 1)}°</td>
                    <td className="py-1.5 pr-3 text-right">{fmtUy(b.innerRadiusMm, 2)}</td>
                    <td className="py-1.5 pr-3 text-right">{fmtUy(b.bendAllowanceMm, 4)}</td>
                    <td className="py-1.5 pr-3 text-right">{fmtUy(b.ossbMm, 4)}</td>
                    <td className="py-1.5 pr-3 text-right">{fmtUy(b.bendDeductionMm, 4)}</td>
                    <td className="py-1.5 text-right">{fmtUy(b.flatCenterMm, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export const CoilNestingView: React.FC<{ cutPlan: CutPlanResult }> = ({ cutPlan }) => {
  if (!cutPlan.valid) {
    return (
      <div className="flex items-center justify-center h-full min-h-[300px] bg-white p-6 text-sm text-[#B91C1C]">
        {cutPlan.error || 'No se pudo generar el plan de corte.'}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-[300px] bg-white p-4 space-y-3 overflow-y-auto thin-scroll">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Plan de Corte en Guillotina (Bobina {cutPlan.coilWidthMm} mm)
          </h3>
          <p className="text-xs text-slate-500">{cutPlan.heuristicNote}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-700">
          <span>Paneles: {cutPlan.panelCount}</span>
          <span className="text-slate-300">·</span>
          <span>Rendimiento: {fmtUy(cutPlan.yieldPct, 2)}%</span>
          <span className="text-slate-300">·</span>
          <span>Bruto: {fmtUy(cutPlan.grossAreaM2, 3)} m²</span>
          <span className="text-slate-300">·</span>
          <span>Cortes long.: {cutPlan.physicalLongitudinalCuts}</span>
        </div>
      </div>

      <div className="space-y-3 overflow-y-auto pr-1">
        {cutPlan.panels.map((panel) => {
          const svgW = 740;
          const svgH = 92;
          const pad = 16;
          const drawW = svgW - pad * 2;
          const scaleX = drawW / panel.coilWidthMm;

          return (
            <div key={panel.panelIndex} className="border border-slate-200 rounded-md p-3 bg-slate-50">
              <div className="flex flex-wrap items-center justify-between text-xs mb-2">
                <span className="font-semibold text-slate-900">
                  Panel #{panel.panelIndex} · Largo {panel.panelLengthMm} mm × Ancho bobina {panel.coilWidthMm} mm
                </span>
                <span className="font-mono tabular-nums text-slate-600">
                  {panel.strips.length} tiras · {panel.physicalLongitudinalCuts} cortes long. · Retazo{' '}
                  {fmtUy(panel.remnantWidthMm, 1)} mm ({panel.remnantRecoverable ? 'recuperable' : 'desperdicio'})
                </span>
              </div>

              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto bg-white border border-slate-200 rounded">
                <rect x={pad} y={14} width={drawW} height={58} fill="#F8FAFC" stroke="#94A3B8" strokeWidth={1} />
                {panel.strips.map((strip) => {
                  const sx = pad + strip.xStartMm * scaleX;
                  const sw = strip.widthMm * scaleX;
                  return (
                    <g key={strip.stripIndex}>
                      <rect
                        x={sx}
                        y={16}
                        width={Math.max(1, sw - 1)}
                        height={54}
                        fill="#DBEAFE"
                        stroke="#1D4ED8"
                        strokeWidth={1.1}
                      />
                      {sw > 38 && (
                        <text
                          x={sx + sw / 2}
                          y={47}
                          textAnchor="middle"
                          fontSize={10}
                          fontFamily="IBM Plex Mono, monospace"
                          fontWeight={600}
                          fill="#1E3A8A"
                        >
                          T{strip.stripIndex} ({fmtUy(strip.widthMm, 1)})
                        </text>
                      )}
                    </g>
                  );
                })}
                {panel.remnantWidthMm > 1 && (
                  <g>
                    <rect
                      x={pad + (panel.coilWidthMm - panel.remnantWidthMm) * scaleX}
                      y={16}
                      width={Math.max(2, panel.remnantWidthMm * scaleX)}
                      height={54}
                      fill={panel.remnantRecoverable ? '#FEF3C7' : '#FEE2E2'}
                      stroke={panel.remnantRecoverable ? '#D97706' : '#DC2626'}
                      strokeWidth={1}
                    />
                    {panel.remnantWidthMm * scaleX > 46 && (
                      <text
                        x={pad + (panel.coilWidthMm - panel.remnantWidthMm / 2) * scaleX}
                        y={47}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontFamily="IBM Plex Mono, monospace"
                        fill={panel.remnantRecoverable ? '#92400E' : '#991B1B'}
                      >
                        {fmtUy(panel.remnantWidthMm, 1)}
                      </text>
                    )}
                  </g>
                )}
              </svg>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 text-xs font-mono tabular-nums">
        <div>
          <span className="block font-sans text-slate-500">Área Neta</span>
          <span className="font-semibold text-slate-900">{fmtUy(cutPlan.netAreaM2, 4)} m²</span>
        </div>
        <div>
          <span className="block font-sans text-slate-500">Área Bruta Bobina</span>
          <span className="font-semibold text-slate-900">{fmtUy(cutPlan.grossAreaM2, 4)} m²</span>
        </div>
        <div>
          <span className="block font-sans text-slate-500">Retazo Recuperable</span>
          <span className="font-semibold text-[#B45309]">{fmtUy(cutPlan.recoverableRemnantAreaM2, 4)} m²</span>
        </div>
        <div>
          <span className="block font-sans text-slate-500">Merma / Desperdicio</span>
          <span className="font-semibold text-slate-700">{fmtUy(cutPlan.scrapAreaM2, 4)} m²</span>
        </div>
      </div>
    </div>
  );
};
