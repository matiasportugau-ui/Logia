import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { solveProfileGeometry } from '../domain/geometry';
import type {
  CanonicalGeometryResult,
  QuoteRecord,
  RoleType,
  SalesOrder,
  TenantConfig,
} from '../domain/types';

function fmtUy(n: number, dec = 2): string {
  return new Intl.NumberFormat('es-UY', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(n);
}

/** Renders the canonical 2D cross-section directly as crisp vector lines inside the PDF box. */
function drawVectorCrossSection(
  pdf: jsPDF,
  geo: CanonicalGeometryResult,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
) {
  pdf.setDrawColor(226, 232, 240);
  pdf.setFillColor(248, 250, 252);
  pdf.rect(boxX, boxY, boxW, boxH, 'FD');

  if (!geo.valid || geo.closedOutline.length < 3) {
    pdf.setFontSize(8);
    pdf.setTextColor(185, 28, 28);
    pdf.text('Geometría no disponible', boxX + 6, boxY + boxH / 2);
    return;
  }

  const pad = 12;
  const availW = boxW - pad * 2;
  const availH = boxH - pad * 2;
  const scale = Math.min(availW / Math.max(geo.bounds.width, 1), availH / Math.max(geo.bounds.height, 1));
  const cx = boxX + boxW / 2;
  const cy = boxY + boxH / 2;
  const midX = (geo.bounds.minX + geo.bounds.maxX) / 2;
  const midY = (geo.bounds.minY + geo.bounds.maxY) / 2;

  const toPdf = (pt: { x: number; y: number }) => ({
    x: cx + (pt.x - midX) * scale,
    y: cy - (pt.y - midY) * scale, // Invert Y so +Y points upward as in CAD
  });

  // Draw sheet thickness outline as vector polyline
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.5);
  for (let i = 0; i < geo.closedOutline.length; i++) {
    const p1 = toPdf(geo.closedOutline[i]);
    const p2 = toPdf(geo.closedOutline[(i + 1) % geo.closedOutline.length]);
    pdf.line(p1.x, p1.y, p2.x, p2.y);
  }

  // Highlight Face A in technical blue
  pdf.setDrawColor(29, 78, 216);
  pdf.setLineWidth(0.75);
  for (let i = 0; i < geo.faceA.length - 1; i++) {
    const p1 = toPdf(geo.faceA[i]);
    const p2 = toPdf(geo.faceA[i + 1]);
    pdf.line(p1.x, p1.y, p2.x, p2.y);
  }

  // Segment dimension labels
  pdf.setFontSize(7);
  pdf.setTextColor(15, 23, 42);
  for (const seg of geo.segments) {
    const p1 = toPdf(seg.startPoint);
    const p2 = toPdf(seg.endPoint);
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    pdf.text(`${seg.id}:${fmtUy(seg.inputLengthMm, 1)}`, mx + 1.5, my - 1.5);
  }

  // Geometric Bend IDs (explicitly labeled B1, B2...)
  pdf.setTextColor(180, 83, 9);
  for (let i = 0; i < geo.bends.length; i++) {
    const b = geo.bends[i];
    const pt = toPdf(b.arcStart);
    const sign = b.turnDeg > 0 ? '+' : '';
    pdf.text(`B${i + 1}(${sign}${b.turnDeg}°)`, pt.x + 1.5, pt.y + 3);
  }

  pdf.setFontSize(6.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text('Escala indicativa — No medir sobre impresión · Azul = Cara A', boxX + 3, boxY + boxH - 2.5);
}

async function addHeaderAndQr(
  pdf: jsPDF,
  tenant: TenantConfig,
  docTitle: string,
  docCode: string,
  revision: number,
  hash: string,
  statusLabel: string,
  isSuperseded = false
) {
  pdf.setFillColor(15, 23, 42);
  pdf.rect(0, 0, 210, 26, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(14);
  pdf.text(tenant.name, 14, 11);
  pdf.setFontSize(8.5);
  pdf.setTextColor(203, 213, 225);
  pdf.text(`${tenant.plantName} · ${docTitle}`, 14, 17);
  pdf.text(`Doc: ${docCode} · Rev R${revision} · Hash: ${hash} · Estado: ${statusLabel}`, 14, 22.5);

  const qrPayload = JSON.stringify({
    tenant: tenant.slug,
    doc: docCode,
    rev: revision,
    hash,
    status: isSuperseded ? 'SUPERSEDED_DO_NOT_EXECUTE' : statusLabel,
  });
  const qrDataUrl = await QRCode.toDataURL(qrPayload, { margin: 1, width: 90 });
  pdf.addImage(qrDataUrl, 'PNG', 180, 2.5, 21, 21);

  if (tenant.isDemo) {
    pdf.setFillColor(254, 243, 199);
    pdf.setDrawColor(217, 119, 6);
    pdf.rect(14, 29, 182, 7, 'FD');
    pdf.setFontSize(7.5);
    pdf.setTextColor(146, 64, 14);
    pdf.text(
      'ENTORNO DEMO — Valores, tarifas y calibraciones ilustrativas. No válido como orden productiva sin homologación de planta.',
      16,
      33.5
    );
  }

  if (isSuperseded) {
    pdf.setFillColor(254, 226, 226);
    pdf.setDrawColor(185, 28, 28);
    pdf.rect(14, 38, 182, 8, 'FD');
    pdf.setFontSize(9);
    pdf.setTextColor(185, 28, 28);
    pdf.text('REVISIÓN OBSOLETA (SUPERSEDED) — PROHIBIDO FABRICAR CON ESTE DOCUMENTO', 18, 43.2);
  }
}

export async function generateQuotePdf(
  tenant: TenantConfig,
  quote: QuoteRecord,
  activeRole: RoleType
): Promise<void> {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const primaryLine = quote.lines[0];
  await addHeaderAndQr(
    pdf,
    tenant,
    'PRESUPUESTO COMERCIAL VERSIONADO',
    quote.quoteNumber,
    quote.revision,
    primaryLine?.canonicalHash || 'multi',
    quote.status,
    quote.status === 'SUPERSEDED'
  );

  let y = 42;
  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(9);
  pdf.text(`Proyecto: ${quote.projectName}`, 14, y);
  pdf.text(`Vigencia hasta: ${quote.validUntil}`, 130, y);
  y += 5;
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`Cliente: ${quote.customer.name} (${quote.customer.company || 'Particular'}) · Tel: ${quote.customer.phone}`, 14, y);
  y += 4.5;
  pdf.text(
    `Modalidad: ${quote.customer.deliveryMode === 'envio' ? `Envío a ${quote.customer.address}, ${quote.customer.locality}` : 'Retiro en planta'} · Fecha solicitada: ${quote.customer.requestedDate || 'A coordinar'}`,
    14,
    y
  );
  y += 6;

  // Draw vector profile preview for first line
  if (primaryLine) {
    const mat = tenant.materials.find((m) => m.id === primaryLine.spec.materialSkuId);
    const geo = solveProfileGeometry(primaryLine.spec, mat, tenant.calibrations);
    drawVectorCrossSection(pdf, geo, 14, y, 182, 56);
    y += 62;
  }

  // Lines summary table
  pdf.setFontSize(9);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Detalle de renglones congelados (unidades en mm / m²):', 14, y);
  y += 4;
  pdf.setFillColor(241, 245, 249);
  pdf.rect(14, y, 182, 6.5, 'F');
  pdf.setFontSize(7.5);
  pdf.text('Perfil / Material', 16, y + 4.3);
  pdf.text('W_flat', 82, y + 4.3);
  pdf.text('Largo × Q', 102, y + 4.3);
  pdf.text('Área fact.', 128, y + 4.3);
  pdf.text('Cortes/Plieg.', 149, y + 4.3);
  pdf.text(`Total (${quote.currency})`, 175, y + 4.3);
  y += 8.5;

  for (const line of quote.lines) {
    pdf.setTextColor(15, 23, 42);
    pdf.text(`${line.profileName} · ${line.materialName} (Cara ${line.spec.visibleFace})`, 16, y);
    pdf.text(`${fmtUy(line.flatWidthMm, 2)}`, 82, y);
    pdf.text(`${line.spec.lengthMm}×${line.spec.quantity}`, 102, y);
    pdf.text(`${fmtUy(line.pricing.billableAreaM2, 3)} m²`, 128, y);
    pdf.text(`${line.pricing.billedCuts}c / ${line.pricing.billedBends}p`, 149, y);
    pdf.text(`${fmtUy(line.pricing.totalAmount, 2)}`, 175, y);
    y += 5.5;
  }

  y += 4;
  pdf.setDrawColor(203, 213, 225);
  pdf.line(14, y, 196, y);
  y += 6;

  pdf.setFontSize(9);
  pdf.setTextColor(15, 23, 42);
  pdf.text(
    `Política de área facturable: ${quote.billingAreaPolicy === 'gross_panel' ? 'Área bruta de panel consumido' : 'Área neta desarrollada'} · Tipo de precio: ${quote.isFirmPrice ? 'FIRME' : 'ESTIMADO (requiere revisión)'}`,
    14,
    y
  );
  y += 6;
  pdf.setFontSize(12);
  pdf.text(`TOTAL PRESUPUESTO: ${fmtUy(quote.totals.totalAmount, 2)} ${quote.currency}`, 14, y);

  // Never print internal costs to external client PDFs!
  if (activeRole === 'tenant_admin' || activeRole === 'sales') {
    const internalCost = quote.lines.reduce((s, l) => s + l.pricing.internalEstimatedCost, 0);
    y += 6;
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`[Uso interno ${activeRole}] Costo industrial estimado de referencia: ${fmtUy(internalCost, 2)} ${quote.currency}`, 14, y);
  }

  y += 10;
  pdf.setFontSize(7.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    'Condiciones: La aceptación aprueba esta revisión exacta y su hash geométrico. Cualquier cambio de cota requiere nueva revisión.',
    14,
    y
  );
  pdf.text(
    'Nota técnica: La fabricación solo inicia tras Liberación Técnica humana en planta. No constituye programa CNC.',
    14,
    y + 4
  );

  pdf.save(`${quote.quoteNumber}_R${quote.revision}.pdf`);
}

export async function generateCutOrderPdf(tenant: TenantConfig, order: SalesOrder): Promise<void> {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const line = order.lines[0];
  await addHeaderAndQr(
    pdf,
    tenant,
    'ORDEN DE CORTE — GUILLOTINA',
    `OC-${order.orderNumber}`,
    order.revision,
    order.canonicalHash,
    order.technicalRelease ? order.status : 'NO LIBERADA',
    order.superseded
  );

  let y = order.superseded ? 50 : 42;
  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(9);
  pdf.text(`Pedido: ${order.orderNumber} · Proyecto: ${order.projectName}`, 14, y);
  pdf.text(`Lote asignado: ${order.cutOp?.assignedLotCode || 'PENDIENTE'}`, 132, y);
  y += 5;
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    `Liberación Técnica: ${order.technicalRelease ? `APROBADA por ${order.technicalRelease.approvedByEmail} (${order.technicalRelease.guillotineName})` : 'PENDIENTE — PROHIBIDO CORTAR'}`,
    14,
    y
  );
  y += 6;

  if (line) {
    pdf.setTextColor(15, 23, 42);
    pdf.setFontSize(8.5);
    pdf.text(
      `Material: ${line.materialName} · Cara vista: ${line.spec.visibleFace} · Blank: ${fmtUy(line.flatWidthMm, 3)} mm × ${line.spec.lengthMm} mm × ${line.spec.quantity} uds`,
      14,
      y
    );
    y += 5;
    pdf.text(
      `Plan FFD: ${line.cutPlan.panelCount} paneles de ${line.cutPlan.coilWidthMm} mm · ${line.cutPlan.stripsPerPanel} tiras/panel · Largo bobina: ${line.cutPlan.totalCoilLengthMm} mm · Cortes long.: ${line.cutPlan.physicalLongitudinalCuts} · Transv.: ${line.cutPlan.physicalTransverseCuts}`,
      14,
      y
    );
    y += 7;

    // Draw coil strip diagram vectorially
    const diagX = 14;
    const diagW = 182;
    const diagH = 38;
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(148, 163, 184);
    pdf.rect(diagX, y, diagW, diagH, 'FD');

    const panel = line.cutPlan.panels[0];
    if (panel) {
      for (const strip of panel.strips) {
        const sx = diagX + (strip.xStartMm / panel.coilWidthMm) * diagW;
        const sw = (strip.widthMm / panel.coilWidthMm) * diagW;
        pdf.setFillColor(219, 234, 254);
        pdf.setDrawColor(29, 78, 216);
        pdf.rect(sx, y + 3, sw, diagH - 6, 'FD');
        pdf.setFontSize(6.5);
        pdf.setTextColor(30, 58, 138);
        pdf.text(`T${strip.stripIndex}`, sx + 1.5, y + 18);
        pdf.text(`${fmtUy(strip.widthMm, 1)}`, sx + 1.5, y + 23);
      }
      if (panel.remnantWidthMm > 1) {
        const rx = diagX + ((panel.coilWidthMm - panel.remnantWidthMm) / panel.coilWidthMm) * diagW;
        const rw = (panel.remnantWidthMm / panel.coilWidthMm) * diagW;
        pdf.setFillColor(254, 243, 199);
        pdf.setDrawColor(180, 83, 9);
        pdf.rect(rx, y + 3, rw, diagH - 6, 'FD');
        pdf.setFontSize(6.5);
        pdf.setTextColor(146, 64, 14);
        pdf.text(`Retazo ${fmtUy(panel.remnantWidthMm, 1)}`, rx + 1, y + 20);
      }
    }
    y += diagH + 8;
  }

  // Floor execution checklist box
  pdf.setFontSize(8.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Registro de Ejecución en Planta (Guillotina):', 14, y);
  y += 5;
  pdf.setDrawColor(203, 213, 225);
  pdf.rect(14, y, 182, 42);
  pdf.setFontSize(8);
  pdf.text(`Lote real consumido: _______________________    Largo real consumido (mm): ${order.cutOp?.actualLengthConsumedMm || '__________'}`, 18, y + 8);
  pdf.text(`Cortes longitudinales reales: ${order.cutOp?.actualLongitudinalCuts || '_____'}    Cortes transversales: ${order.cutOp?.actualTransverseCuts || '_____'}`, 18, y + 16);
  pdf.text(`Cantidad conforme: ${order.cutOp?.conformingQty || '_____'}    Rechazadas: ${order.cutOp?.rejectedQty || '_____'}    Ubicación retazo: ${order.cutOp?.remnantLocation || '______________'}`, 18, y + 24);
  pdf.text(`Operario: ${order.cutOp?.operatorEmail || '_______________________'}    Firma y hora: _______________________`, 18, y + 34);

  pdf.save(`OC_${order.orderNumber}_R${order.revision}.pdf`);
}

export async function generateBendOrderPdf(tenant: TenantConfig, order: SalesOrder): Promise<void> {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const line = order.lines[0];
  await addHeaderAndQr(
    pdf,
    tenant,
    'ORDEN DE PLEGADO — PLEGADORA',
    `OP-${order.orderNumber}`,
    order.revision,
    order.canonicalHash,
    order.technicalRelease ? order.status : 'NO LIBERADA',
    order.superseded
  );

  let y = order.superseded ? 50 : 42;
  pdf.setFontSize(9);
  pdf.setTextColor(15, 23, 42);
  pdf.text(`Pedido: ${order.orderNumber} · Ref. Corte: OC-${order.orderNumber} · Proyecto: ${order.projectName}`, 14, y);
  y += 5;
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    `Máquina/Utillaje aprobados: ${order.technicalRelease ? `${order.technicalRelease.pressBrakeName} · ${order.technicalRelease.toolName}` : 'PENDIENTE LIBERACIÓN TÉCNICA'}`,
    14,
    y
  );
  y += 6;

  if (line) {
    const mat = tenant.materials.find((m) => m.id === line.spec.materialSkuId);
    const geo = solveProfileGeometry(line.spec, mat, tenant.calibrations);
    drawVectorCrossSection(pdf, geo, 14, y, 182, 62);
    y += 68;

    pdf.setFontSize(8.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(
      `Sección (${line.spec.measurementMode}) · Espesor: ${line.spec.thicknessMm} mm · Cara vista: ${line.spec.visibleFace} · Largo: ${line.spec.lengthMm} mm · Cantidad: ${line.spec.quantity} uds`,
      14,
      y
    );
    y += 5;
    pdf.text(
      `Desarrollo W_flat: ${fmtUy(geo.flatWidthMm, 3)} mm · Factor K usado: ${geo.kFactorUsed.toFixed(2)} (${geo.kFactorSource === 'calibrated' ? 'calibrado' : 'provisional DEMO'})`,
      14,
      y
    );
    y += 7;

    // Separate table for Technician-Approved Bend Sequence (NOT geometric bend IDs)
    pdf.setFontSize(9);
    pdf.text('Secuencia de Plegado Aprobada por Oficina Técnica (separada de IDs geométricos B1..Bn):', 14, y);
    y += 4;
    pdf.setFillColor(241, 245, 249);
    pdf.rect(14, y, 182, 6, 'F');
    pdf.setFontSize(7.5);
    pdf.text('Paso', 16, y + 4.2);
    pdf.text('ID Geom.', 34, y + 4.2);
    pdf.text('Orientación / Cara', 62, y + 4.2);
    pdf.text('Utillaje / Instructivo Técnico', 112, y + 4.2);
    y += 8;

    const seq = order.technicalRelease?.bendSequence || [];
    if (seq.length === 0) {
      pdf.setTextColor(185, 28, 28);
      pdf.text('Sin secuencia técnica aprobada. No ejecutar hasta liberación.', 16, y);
      y += 6;
    } else {
      pdf.setTextColor(15, 23, 42);
      for (const step of seq) {
        pdf.text(`#${step.step}`, 16, y);
        pdf.text(step.bendId, 34, y);
        pdf.text(step.orientation, 62, y);
        pdf.text(step.toolNote, 112, y);
        y += 5;
      }
    }
  }

  y += 6;
  pdf.setDrawColor(203, 213, 225);
  pdf.rect(14, y, 182, 34);
  pdf.setFontSize(8);
  pdf.setTextColor(15, 23, 42);
  pdf.text(`Control Primera Pieza: ${order.bendOp?.firstPieceVerified ? 'APROBADA' : '[  ] Pendiente'}    Ángulo medido: ${order.bendOp?.measuredAngleDeg ?? '_____'}°`, 18, y + 9);
  pdf.text(`Conformes: ${order.bendOp?.conformingQty || '_____'}    Retrabajo: ${order.bendOp?.reworkQty || '_____'}    Rechazo: ${order.bendOp?.rejectedQty || '_____'}`, 18, y + 18);
  pdf.text(`Operario Plegado: ${order.bendOp?.operatorEmail || '_______________________'}    Firma: _______________________`, 18, y + 27);

  pdf.save(`OP_${order.orderNumber}_R${order.revision}.pdf`);
}

export async function generateQualityDeliveryPdf(tenant: TenantConfig, order: SalesOrder): Promise<void> {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  await addHeaderAndQr(
    pdf,
    tenant,
    'CONTROL DE CALIDAD Y REMITO DE ENTREGA',
    `REM-${order.orderNumber}`,
    order.revision,
    order.canonicalHash,
    order.status,
    order.superseded
  );

  let y = order.superseded ? 50 : 42;
  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(9);
  pdf.text(`Pedido: ${order.orderNumber} · Proyecto: ${order.projectName}`, 14, y);
  y += 5;
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`Cliente: ${order.customer.name} (${order.customer.company || 'Particular'}) · Tel: ${order.customer.phone}`, 14, y);
  y += 4.5;
  pdf.text(
    `Destino: ${order.customer.deliveryMode === 'envio' ? `${order.customer.address}, ${order.customer.locality}` : 'Retiro en planta'}`,
    14,
    y
  );
  y += 8;

  const totalOrdered = order.lines.reduce((s, l) => s + l.spec.quantity, 0);
  const delivered = (order.deliveries || []).reduce((s, d) => s + d.qtyDelivered, 0);
  const qa = order.qaRecord;

  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(9);
  pdf.text('Resumen de Inspección de Calidad:', 14, y);
  y += 5;
  pdf.setFontSize(8);
  pdf.text(
    `Estado QA: ${qa?.status || 'PENDING'} · Inspeccionadas: ${qa?.inspectedQty ?? 0} · Aprobadas: ${qa?.approvedQty ?? 0} · Rechazadas: ${qa?.rejectedQty ?? 0}`,
    14,
    y
  );
  y += 5;
  pdf.text(
    `Checks: Color/Cara ${qa?.colorFaceVerified ? 'OK' : 'Pend.'} · Largo ${qa?.lengthVerified ? 'OK' : 'Pend.'} · Tolerancias ${qa?.toleranceVerified ? 'OK' : 'Pend.'} · Inspector: ${qa?.inspectorEmail || 'Pendiente'}`,
    14,
    y
  );
  y += 8;

  pdf.setFontSize(9);
  pdf.text(`Conciliación de Entregas (Pedido: ${totalOrdered} uds · Entregadas: ${delivered} uds · Pendientes: ${Math.max(0, totalOrdered - delivered)} uds):`, 14, y);
  y += 6;

  pdf.setFontSize(8);
  for (const d of order.deliveries || []) {
    pdf.text(
      `• ${d.dispatchedAtIso.slice(0, 16).replace('T', ' ')} | +${d.qtyDelivered} uds | Recibe: ${d.receiverName} | ${d.deliveryMode} | ${d.notes || 'Sin obs.'}`,
      16,
      y
    );
    y += 5;
  }

  y += 14;
  pdf.line(14, y, 90, y);
  pdf.line(115, y, 196, y);
  pdf.text('Firma Despacho / Calidad', 14, y + 5);
  pdf.text('Firma y Aclaración Conformidad Cliente', 115, y + 5);

  pdf.save(`REM_${order.orderNumber}_R${order.revision}.pdf`);
}
