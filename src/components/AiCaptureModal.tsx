import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckSquare,
  FileUp,
  Loader2,
  Maximize2,
  Minimize2,
  PenTool,
  Sparkles,
  X,
} from 'lucide-react';
import type { ExtractionProposalResponse, ProfileSpec } from '../domain/types';

type DraftSegment = ProfileSpec['segments'][number];
type DraftBend = ProfileSpec['bends'][number];
import { TemplateThumbnailSvg } from './CadSection2DEditor';
import {
  TabletSketchPad,
  type SketchExportPayload,
  type SketchVectorHints,
} from './TabletSketchPad';

interface AiCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onApplyProposal: (partial: Partial<ProfileSpec> & { profileName?: string }) => void;
}

type CaptureTab = 'upload' | 'sketch';

const ALLOWED_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'application/pdf'];
const MAX_FILE_BYTES = 8 * 1024 * 1024;

export const AiCaptureModal: React.FC<AiCaptureModalProps> = ({
  open,
  onClose,
  onApplyProposal,
}) => {
  const proposalSectionRef = useRef<HTMLDivElement | null>(null);
  const [captureTab, setCaptureTab] = useState<CaptureTab>('upload');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [textInput, setTextInput] = useState(
    'Una U de 5×10×5 cm, largo 2 metros, 10 piezas en chapa galvanizada 1 mm'
  );
  const [sketchNote, setSketchNote] = useState('');
  const [filePreview, setFilePreview] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    dataUrl: string;
  } | null>(null);
  const [sourceThumbUrl, setSourceThumbUrl] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [proposal, setProposal] = useState<ExtractionProposalResponse | null>(null);
  const [confirmedMap, setConfirmedMap] = useState<Record<string, boolean>>({});

  // Local inline-editable draft of proposed geometry so user can fix digits or flip bend signs before applying
  const [draftName, setDraftName] = useState('');
  const [draftSegments, setDraftSegments] = useState<DraftSegment[]>([]);
  const [draftBends, setDraftBends] = useState<DraftBend[]>([]);

  const hydrateProposal = (data: ExtractionProposalResponse, thumbUrl: string | null) => {
    setProposal(data);
    setSourceThumbUrl(thumbUrl);
    setDraftName(data.proposedSpecPartial.profileName || 'Perfil desde bosquejo');

    const segs = data.proposedSpecPartial.segments || [];
    const expectedBends = Math.max(0, segs.length - 1);
    const bends =
      data.proposedSpecPartial.bends && data.proposedSpecPartial.bends.length === expectedBends
        ? data.proposedSpecPartial.bends
        : Array.from({ length: expectedBends }, (_, idx) => ({
            id: `b${idx + 1}`,
            turnDeg: 90,
            innerRadiusMm: 1,
          }));

    setDraftSegments(segs);
    setDraftBends(bends);

    const initConfirm: Record<string, boolean> = {};
    for (const f of data.fields) {
      initConfirm[f.fieldPath] = !f.needsConfirmation && f.status !== 'UNKNOWN';
    }
    setConfirmedMap(initConfirm);

    window.setTimeout(() => {
      proposalSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  // Live vector preview reflects inline edits in real time
  const previewProfileSpec = useMemo<ProfileSpec | null>(() => {
    if (draftSegments.length === 0) return null;
    return {
      schemaVersion: 1,
      unit: 'mm',
      startHeadingDeg: 0,
      measurementMode: proposal?.proposedSpecPartial.measurementMode || 'exterior',
      thicknessMm: proposal?.proposedSpecPartial.thicknessMm || 1,
      segments: draftSegments,
      bends: draftBends.slice(0, Math.max(0, draftSegments.length - 1)),
      lengthMm: proposal?.proposedSpecPartial.lengthMm || 2000,
      quantity: proposal?.proposedSpecPartial.quantity || 1,
      materialSkuId: 'galv-100',
      visibleFace: proposal?.proposedSpecPartial.visibleFace || 'A',
      grainDirection: 'any',
    };
  }, [draftSegments, draftBends, proposal]);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_MIMES.includes(file.type)) {
      setErrorMsg('Formato no admitido. Subí únicamente PNG, SVG, JPG, WebP o PDF.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg('El archivo excede el límite de seguridad de 8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (file.type === 'image/svg+xml') {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const w = Math.max(400, Math.min(1200, img.naturalWidth || 800));
          const h = Math.max(300, Math.min(1200, img.naturalHeight || 600));
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            const pngUrl = canvas.toDataURL('image/png');
            setFilePreview({
              name: file.name,
              mimeType: 'image/png',
              base64: pngUrl.split(',')[1] || '',
              dataUrl: pngUrl,
            });
            return;
          }
          setErrorMsg('No se pudo procesar el SVG. Probá exportarlo como PNG.');
        };
        img.onerror = () => {
          setErrorMsg('No se pudo leer el archivo SVG seleccionado.');
        };
        img.src = dataUrl;
        return;
      }
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      setFilePreview({
        name: file.name,
        mimeType: file.type,
        base64,
        dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const runExtraction = async (
    body: {
      sourceType: 'upload' | 'tablet_sketch';
      textDescription?: string;
      sketchAnnotations?: string[];
      sketchVectorHints?: SketchVectorHints;
      fileBase64?: string;
      mimeType?: string;
      fileName?: string;
    },
    thumbUrl: string | null
  ) => {
    setLoading(true);
    setErrorMsg(null);
    setProposal(null);
    setConfirmedMap({});

    try {
      const resp = await fetch('/api/v1/extractions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setErrorMsg(
          json?.error?.message ||
            'No se pudo procesar la extracción asistida. Continuá cargando cotas manualmente.'
        );
        if (json?.error?.fallback) {
          hydrateProposal(json.error.fallback, thumbUrl);
        }
        return;
      }

      hydrateProposal(json.data as ExtractionProposalResponse, thumbUrl);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Error de red: ${err.message}. Podés editar el perfil manualmente.`
          : 'Error de red consultando el asistente.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleExtractUpload = () => {
    runExtraction(
      {
        sourceType: 'upload',
        textDescription: textInput,
        fileBase64: filePreview?.base64,
        mimeType: filePreview?.mimeType,
        fileName: filePreview?.name,
      },
      filePreview?.mimeType.startsWith('image/') ? filePreview.dataUrl : null
    );
  };

  const handleInterpretSketch = (payload: SketchExportPayload) => {
    runExtraction(
      {
        sourceType: 'tablet_sketch',
        textDescription: sketchNote.trim() || undefined,
        sketchAnnotations: payload.annotationsSummary,
        sketchVectorHints: payload.vectorHints || undefined,
        fileBase64: payload.base64,
        mimeType: payload.mimeType,
        fileName: payload.fileName,
      },
      payload.dataUrl
    );
  };

  const handleDirectGridConvert = (payload: SketchExportPayload) => {
    const hints = payload.vectorHints;
    if (!hints || hints.segmentsMm.length === 0) return;

    const segments: DraftSegment[] = hints.segmentsMm.map((lengthMm, idx) => ({
      id: `s${idx + 1}`,
      lengthMm,
    }));
    const bends: DraftBend[] = hints.bendsTurnDeg
      .slice(0, Math.max(0, segments.length - 1))
      .map((turnDeg, idx) => ({
        id: `b${idx + 1}`,
        turnDeg,
        innerRadiusMm: 1,
      }));

    const directProposal: ExtractionProposalResponse = {
      provider: 'manual_fallback',
      summary: `Perfil convertido directo desde cuadrícula (1 cuadro = ${hints.gridScaleMm} mm). Revisá medidas y ángulos abajo.`,
      ambiguities: [
        'Revisá largo de pieza, cantidad y espesor de chapa en el Paso 3.',
      ],
      proposedSpecPartial: {
        profileName: `Perfil en cuadrícula (${segments.length} lados)`,
        segments,
        bends,
      },
      fields: [],
    };
    setErrorMsg(null);
    hydrateProposal(directProposal, payload.dataUrl);
  };

  const updateDraftSegment = (idx: number, nextVal: number) => {
    if (!Number.isFinite(nextVal) || nextVal <= 0) return;
    setDraftSegments((prev) => prev.map((s, i) => (i === idx ? { ...s, lengthMm: nextVal } : s)));
  };

  const updateDraftBend = (idx: number, nextDeg: number) => {
    if (!Number.isFinite(nextDeg)) return;
    const clamped = Math.max(-175, Math.min(175, nextDeg));
    setDraftBends((prev) => prev.map((b, i) => (i === idx ? { ...b, turnDeg: clamped } : b)));
  };

  const criticalFields = proposal?.fields.filter((f) => f.needsConfirmation) || [];
  const allCriticalConfirmed =
    proposal !== null &&
    criticalFields.every((f) => confirmedMap[f.fieldPath] === true);

  const canApply =
    proposal !== null &&
    allCriticalConfirmed &&
    (draftSegments.length > 0 || Object.keys(proposal.proposedSpecPartial).length > 0);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 ${
        isFullscreen ? 'p-0' : 'p-2 sm:p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-capture-title"
    >
      <div
        className={`bg-white border-slate-200 flex flex-col overflow-hidden shadow-2xl ${
          isFullscreen
            ? 'w-full h-[100dvh] rounded-none border-0'
            : 'w-full max-w-5xl max-h-[94dvh] rounded-xl border'
        }`}
      >
        {/* Header — Single-row compact chrome */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h2 id="ai-capture-title" className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              Subir diseño o dibujar bosquejo
            </h2>
            {!isFullscreen && (
              <p className="text-xs text-slate-500 hidden sm:block">
                Cargá una foto/plano o dibujalo a mano en la cuadrícula para convertirlo en perfil editable.
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setCaptureTab('upload');
                  setIsFullscreen(false);
                }}
                className={`ui-press inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  captureTab === 'upload'
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileUp className="w-3.5 h-3.5" />
                Subir archivo
              </button>
              <button
                type="button"
                onClick={() => setCaptureTab('sketch')}
                className={`ui-press inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  captureTab === 'sketch'
                    ? 'bg-white text-[#1D4ED8] shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                Dibujar a mano
              </button>
            </div>

            {captureTab === 'sketch' && (
              <button
                type="button"
                onClick={() => setIsFullscreen((v) => !v)}
                title={isFullscreen ? 'Salir de pantalla completa' : 'Expandir a pantalla completa'}
                aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                className="ui-press inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
                <span className="hidden md:inline">
                  {isFullscreen ? 'Reducir' : 'Pantalla completa'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar asistente"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div
          className={`p-3.5 sm:p-5 overflow-y-auto space-y-4 ${
            isFullscreen ? 'flex-1 flex flex-col' : ''
          }`}
        >
          {captureTab === 'upload' ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Descripción en lenguaje natural (es-UY)
                  </label>
                  <textarea
                    rows={4}
                    value={textInput}
                    onChange={(e) => setTextInput(e.target.value)}
                    placeholder="Ej.: Perfil Z de 40×80×40 mm, largo 2,40 m, 8 piezas en galvanizado 1,25 mm"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Subir diseño o foto (PNG, SVG, JPG, WebP, PDF · máx. 8 MB)
                  </label>
                  <label className="flex flex-col items-center justify-center h-[106px] border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/70 cursor-pointer px-4 text-center">
                    <FileUp className="w-5 h-5 text-slate-500 mb-1" />
                    <span className="text-xs font-medium text-slate-700">
                      {filePreview ? filePreview.name : 'Seleccionar PNG, SVG, foto o PDF'}
                    </span>
                    <span className="text-[11px] text-slate-500 mt-0.5">
                      O cambiá arriba a «Dibujar a mano» para bocetar con lápiz en tablet
                    </span>
                    <input
                      type="file"
                      accept=".png,.svg,.jpg,.jpeg,.webp,.pdf"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                  {filePreview && filePreview.mimeType.startsWith('image/') && (
                    <img
                      src={filePreview.dataUrl}
                      alt="Vista previa del croquis subido"
                      className="max-h-28 rounded border border-slate-200 object-contain"
                    />
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleExtractUpload}
                  disabled={loading}
                  className="ui-press inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg bg-[#1D4ED8] text-white text-sm font-medium hover:bg-[#1E40AF] disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  {loading ? 'Analizando croquis...' : 'Extraer propuesta con IA'}
                </button>
                <button
                  type="button"
                  onClick={() => setCaptureTab('sketch')}
                  className="text-xs font-medium text-[#1D4ED8] hover:underline"
                >
                  Prefiero dibujarlo a mano ahora →
                </button>
              </div>
            </>
          ) : (
            <div className={`space-y-2.5 ${isFullscreen && !proposal ? 'flex-1 flex flex-col min-h-0' : ''}`}>
              <TabletSketchPad
                onInterpret={handleInterpretSketch}
                onDirectGridConvert={handleDirectGridConvert}
                loading={loading}
                isFullscreen={isFullscreen && !proposal}
              />
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
                <label
                  htmlFor="sketch-optional-note"
                  className="text-xs font-medium text-slate-600 shrink-0"
                >
                  Nota opcional:
                </label>
                <input
                  id="sketch-optional-note"
                  type="text"
                  value={sketchNote}
                  onChange={(e) => setSketchNote(e.target.value)}
                  placeholder="Ej.: largo 2,5 m, 6 piezas, galvanizado 1 mm (podés dejarlo vacío si lo anotaste en el dibujo)"
                  className="flex-1 h-9 rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-900 shrink-0">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
              <div>
                <p className="font-semibold">Modo asistido no disponible o con error</p>
                <p className="mt-0.5">{errorMsg}</p>
              </div>
            </div>
          )}

          {/* Side-by-Side Editable Review Panel (Original Sketch vs. Live Editable Vector Profile) */}
          {proposal && (
            <div
              ref={proposalSectionRef}
              className="space-y-3 border-t border-slate-200 pt-4 shrink-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">{proposal.summary}</div>
                  {draftSegments.length > 0 && (
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 mt-0.5">
                      {draftSegments.length} tramos · {draftBends.length} pliegues ·{' '}
                      {draftSegments.map((s) => `${s.lengthMm}`).join('×')} mm
                    </div>
                  )}
                </div>

                {criticalFields.length > 0 && !allCriticalConfirmed && (
                  <button
                    type="button"
                    onClick={() => {
                      const allTrue: Record<string, boolean> = { ...confirmedMap };
                      for (const f of proposal.fields) {
                        allTrue[f.fieldPath] = true;
                      }
                      setConfirmedMap(allTrue);
                    }}
                    className="ui-press px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-[#1D4ED8] text-xs font-semibold hover:bg-blue-100 whitespace-nowrap"
                  >
                    Confirmar todas las cotas
                  </button>
                )}
              </div>

              {/* Split Visual Comparison + Inline Geometry Corrections */}
              {(previewProfileSpec || sourceThumbUrl) && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                  {sourceThumbUrl && (
                    <div className="md:col-span-5 flex flex-col gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500">
                        Bosquejo original
                      </span>
                      <div className="h-44 rounded-lg border border-slate-200 bg-white p-1.5 flex items-center justify-center overflow-hidden">
                        <img
                          src={sourceThumbUrl}
                          alt="Bosquejo original enviado"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                    </div>
                  )}

                  <div
                    className={`${
                      sourceThumbUrl ? 'md:col-span-7' : 'md:col-span-12'
                    } flex flex-col gap-2.5`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-500">
                        Perfil interpretado (editable en vivo)
                      </span>
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        aria-label="Nombre del perfil"
                        className="h-7 px-2 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-900 w-48 focus:border-[#1D4ED8] focus:outline-none"
                      />
                    </div>

                    {previewProfileSpec && (
                      <div className="h-28 rounded-lg border border-slate-200 bg-white p-2 flex items-center justify-center">
                        <TemplateThumbnailSvg
                          spec={previewProfileSpec}
                          strokeColor="#1D4ED8"
                          className="w-full h-full"
                        />
                      </div>
                    )}

                    {/* Quick Inline Segment & Bend Editors */}
                    {draftSegments.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {draftSegments.map((seg, idx) => (
                            <label
                              key={seg.id}
                              className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px]"
                            >
                              <span className="font-mono font-semibold text-slate-500">
                                {seg.id}
                              </span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min={5}
                                step={5}
                                value={seg.lengthMm}
                                onChange={(e) =>
                                  updateDraftSegment(idx, Number(e.target.value))
                                }
                                className="w-14 text-right font-mono tabular-nums font-bold text-slate-900 focus:outline-none"
                              />
                              <span className="font-mono text-slate-400">mm</span>
                            </label>
                          ))}
                        </div>

                        {draftBends.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {draftBends.map((bend, idx) => (
                              <div
                                key={bend.id}
                                className="inline-flex items-center gap-1 bg-white border border-amber-200 rounded-lg px-2 py-1 text-[11px]"
                              >
                                <span className="font-mono font-semibold text-[#B45309]">
                                  B{idx + 1}
                                </span>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={-175}
                                  max={175}
                                  step={5}
                                  value={bend.turnDeg}
                                  onChange={(e) =>
                                    updateDraftBend(idx, Number(e.target.value))
                                  }
                                  className="w-12 text-right font-mono tabular-nums font-bold text-slate-900 focus:outline-none"
                                />
                                <span className="font-mono text-slate-400">°</span>
                                <button
                                  type="button"
                                  onClick={() => updateDraftBend(idx, -bend.turnDeg)}
                                  title="Invertir sentido del pliegue (±)"
                                  aria-label={`Invertir sentido del pliegue B${idx + 1}`}
                                  className="ui-press ml-0.5 px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-[#B45309] font-mono text-[10px] font-semibold inline-flex items-center gap-0.5"
                                >
                                  <ArrowLeftRight className="w-2.5 h-2.5" />±
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {proposal.ambiguities.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                  <p className="font-semibold">Dudas / Datos a confirmar antes de cotizar:</p>
                  {proposal.ambiguities.map((amb, idx) => (
                    <p key={idx}>• {amb}</p>
                  ))}
                </div>
              )}

              {proposal.fields.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                      <tr>
                        <th className="py-2 px-3">Confirmar</th>
                        <th className="py-2 px-3">Campo</th>
                        <th className="py-2 px-3">Origen</th>
                        <th className="py-2 px-3 text-right">Valor propuesto</th>
                        <th className="py-2 px-3 text-right">Confianza</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {proposal.fields.map((f) => (
                        <tr key={f.fieldPath}>
                          <td className="py-2 px-3">
                            <input
                              type="checkbox"
                              checked={Boolean(confirmedMap[f.fieldPath])}
                              onChange={(e) =>
                                setConfirmedMap((prev) => ({
                                  ...prev,
                                  [f.fieldPath]: e.target.checked,
                                }))
                              }
                              aria-label={`Confirmar ${f.label}`}
                              className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8]"
                            />
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-900">{f.label}</td>
                          <td className="py-2 px-3 text-slate-500">{f.rawText || '—'}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                            {f.value === null ? 'Sin definir' : `${f.value} ${f.unit || ''}`}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                            {Math.round((f.confidence || 0) * 100)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-t border-slate-200 bg-slate-50 shrink-0">
          <span className="text-xs text-slate-500">
            {proposal && !allCriticalConfirmed
              ? 'Confirmá las cotas críticas para abrir el perfil en el editor 2D.'
              : 'Al aplicar, podrás seguir ajustando el perfil en el editor 2D.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!canApply}
              onClick={() => {
                if (!proposal) return;
                onApplyProposal({
                  ...proposal.proposedSpecPartial,
                  profileName: draftName.trim() || proposal.proposedSpecPartial.profileName,
                  ...(draftSegments.length > 0
                    ? {
                        segments: draftSegments,
                        bends: draftBends.slice(0, Math.max(0, draftSegments.length - 1)),
                      }
                    : {}),
                });
                onClose();
              }}
              className="ui-press inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Crear perfil en el editor
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
