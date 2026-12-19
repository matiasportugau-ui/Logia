import type {
  CanonicalGeometryResult,
  FabricabilityIssue,
  FabricabilityResult,
  FabricabilityStatus,
  MachineRouteCandidate,
  MaterialSku,
  ProfileSpec,
  TenantConfig,
} from './types';

export const FABRICATION_RULE_VERSION = '1.0.0-screening';

function worstStatus(statuses: FabricabilityStatus[]): FabricabilityStatus {
  if (statuses.includes('BLOCK')) return 'BLOCK';
  if (statuses.includes('REVIEW')) return 'REVIEW';
  return 'PASS';
}

/**
 * Evaluates all enabled guillotine + press-brake + tooling routes for the active tenant.
 *
 * Non-negotiable invariants:
 * - Hard blocks (invalid geometry, length > all machines, incompatible thickness/material) NEVER auto-override.
 * - Missing load table, unapproved tooling, or provisional K-factor => REVIEW (never implicit PASS).
 * - Even PASS is only screening; requiresTechnicalRelease is always true in MVP.
 * - Never auto-splits pieces when length exceeds maxLengthMm.
 */
export function evaluateFabricability(
  spec: ProfileSpec,
  geo: CanonicalGeometryResult,
  tenant: TenantConfig,
  material?: MaterialSku
): FabricabilityResult {
  const globalIssues: FabricabilityIssue[] = [];

  if (!geo.valid) {
    globalIssues.push({
      code: 'FAB_INVALID_GEOMETRY',
      path: 'geometry',
      severity: 'BLOCK',
      explanation: 'La geometría contiene errores críticos que impiden evaluar fabricación.',
      requiredAction: 'Corregí las cotas, radios o ángulos inválidos antes de cotizar.',
      ruleVersion: FABRICATION_RULE_VERSION,
    });
    return {
      status: 'BLOCK',
      requiresTechnicalRelease: true,
      selectedRoute: null,
      candidates: [],
      issues: globalIssues,
      ruleVersion: FABRICATION_RULE_VERSION,
    };
  }

  if (!material || !material.available) {
    globalIssues.push({
      code: 'FAB_MATERIAL_UNAVAILABLE',
      path: 'materialSkuId',
      severity: 'BLOCK',
      explanation: 'El material seleccionado no existe o está deshabilitado en esta planta.',
      requiredAction: 'Seleccioná un SKU de chapa disponible para este taller.',
      ruleVersion: FABRICATION_RULE_VERSION,
    });
    return {
      status: 'BLOCK',
      requiresTechnicalRelease: true,
      selectedRoute: null,
      candidates: [],
      issues: globalIssues,
      ruleVersion: FABRICATION_RULE_VERSION,
    };
  }

  const guillotines = tenant.machines.filter((m) => m.type === 'guillotine' && m.enabled);
  const brakes = tenant.machines.filter((m) => m.type === 'press_brake' && m.enabled);

  if (guillotines.length === 0 || brakes.length === 0) {
    globalIssues.push({
      code: 'FAB_NO_ACTIVE_MACHINES',
      path: 'machines',
      severity: 'BLOCK',
      explanation: 'La planta no tiene guillotina y plegadora habilitadas para evaluar rutas.',
      requiredAction: 'Configurá y habilitá maquinaria en Configuración de Planta.',
      ruleVersion: FABRICATION_RULE_VERSION,
    });
    return {
      status: 'BLOCK',
      requiresTechnicalRelease: true,
      selectedRoute: null,
      candidates: [],
      issues: globalIssues,
      ruleVersion: FABRICATION_RULE_VERSION,
    };
  }

  const usableCoilWidth =
    tenant.nestingPolicy.coilNominalWidthMm -
    tenant.nestingPolicy.marginLeftMm -
    tenant.nestingPolicy.marginRightMm;

  const candidates: MachineRouteCandidate[] = [];

  for (const g of guillotines) {
    for (const pb of brakes) {
      const routeIssues: FabricabilityIssue[] = [];

      // 1. Blank width vs coil usable width
      if (geo.flatWidthMm > usableCoilWidth) {
        routeIssues.push({
          code: 'FAB_BLANK_EXCEEDS_COIL_WIDTH',
          path: 'flatWidthMm',
          severity: 'BLOCK',
          explanation: `El desarrollo plano (${geo.flatWidthMm.toFixed(2)} mm) excede el ancho útil de bobina (${usableCoilWidth.toFixed(0)} mm).`,
          requiredAction: 'Reducí dimensiones de sección o configurá una bobina/chapa más ancha.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      // 2. Longitudinal cut length (Guillotine)
      if (spec.lengthMm > g.maxLengthMm) {
        routeIssues.push({
          code: 'FAB_LENGTH_EXCEEDS_GUILLOTINE',
          path: 'lengthMm',
          severity: 'BLOCK',
          explanation: `El largo (${spec.lengthMm} mm) supera el largo útil de corte de ${g.name} (${g.maxLengthMm} mm).`,
          requiredAction: 'Seleccioná otra ruta de mayor capacidad o solicitá piezas empalmadas en revisión manual.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      // 3. Longitudinal bend length (Press Brake) — strictly separated from coil width!
      if (spec.bends.length > 0 && spec.lengthMm > pb.maxLengthMm) {
        routeIssues.push({
          code: 'FAB_LENGTH_EXCEEDS_PRESS_BRAKE',
          path: 'lengthMm',
          severity: 'BLOCK',
          explanation: `El largo (${spec.lengthMm} mm) supera el largo útil de plegado de ${pb.name} (${pb.maxLengthMm} mm). No se divide automáticamente.`,
          requiredAction: 'Evaluá otra plegadora habilitada, reducí el largo o cargá solicitud de tramos empalmados.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      // 4. Material & Thickness capacity
      if (
        !g.allowedFamilies.includes(material.family) ||
        spec.thicknessMm < g.minThicknessMm ||
        spec.thicknessMm > g.maxThicknessMm
      ) {
        routeIssues.push({
          code: 'FAB_GUILLOTINE_MATERIAL_LIMIT',
          path: 'thicknessMm',
          severity: 'BLOCK',
          explanation: `${g.name} no admite ${material.family} de ${spec.thicknessMm} mm (rango ${g.minThicknessMm}–${g.maxThicknessMm} mm).`,
          requiredAction: 'Cambiá el espesor/material o asigná otra guillotina.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      if (
        spec.bends.length > 0 &&
        (!pb.allowedFamilies.includes(material.family) ||
          spec.thicknessMm < pb.minThicknessMm ||
          spec.thicknessMm > pb.maxThicknessMm)
      ) {
        routeIssues.push({
          code: 'FAB_BRAKE_MATERIAL_LIMIT',
          path: 'thicknessMm',
          severity: 'BLOCK',
          explanation: `${pb.name} no admite ${material.family} de ${spec.thicknessMm} mm (rango ${pb.minThicknessMm}–${pb.maxThicknessMm} mm).`,
          requiredAction: 'Cambiá el espesor/material o asigná otra plegadora.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      // 5. Compatible tooling lookup
      const matchingTools = tenant.tools.filter(
        (tool) =>
          tool.machineId === pb.id &&
          spec.thicknessMm <= tool.maxThicknessMm
      );
      const selectedTool = matchingTools.find((t) => t.approved) ?? matchingTools[0] ?? null;

      if (spec.bends.length > 0 && !selectedTool) {
        routeIssues.push({
          code: 'FAB_TOOLING_MISSING',
          path: 'tools',
          severity: 'REVIEW',
          explanation: `No hay matriz/punzón registrado en ${pb.name} para espesor ${spec.thicknessMm} mm.`,
          requiredAction: 'Requiere revisión técnica y asignación de utillaje.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      } else if (selectedTool && !selectedTool.approved) {
        routeIssues.push({
          code: 'FAB_TOOLING_UNAPPROVED',
          path: 'tools',
          severity: 'REVIEW',
          explanation: `El utillaje ${selectedTool.name} aún no está homologado por oficina técnica.`,
          requiredAction: 'Validar tabla de herramienta antes de liberar producción.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      // 6. Minimum flange check
      const minRequiredFlange = Math.max(pb.minFlangeMm, selectedTool?.minFlangeMm ?? 0);
      const minSegmentLen = Math.min(...geo.segments.map((s) => s.inputLengthMm));
      if (spec.bends.length > 0 && minSegmentLen < minRequiredFlange) {
        routeIssues.push({
          code: 'FAB_MIN_FLANGE_VIOLATION',
          path: 'segments',
          severity: 'REVIEW',
          explanation: `Existe un ala de ${minSegmentLen.toFixed(1)} mm inferior al mínimo de referencia (${minRequiredFlange} mm en ${pb.name}).`,
          requiredAction: 'Aumentá el ala o derivá a revisión técnica para matriz de menor abertura V.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      // 7. Acute bend angle check against tool
      if (selectedTool) {
        const minInterior = Math.min(...geo.bends.map((b) => b.interiorAngleDeg), 180);
        if (minInterior < selectedTool.minAngleDeg) {
          routeIssues.push({
            code: 'FAB_ACUTE_ANGLE_TOOL_LIMIT',
            path: 'bends',
            severity: 'REVIEW',
            explanation: `Ángulo interior de ${minInterior.toFixed(1)}° menor al mínimo de ${selectedTool.name} (${selectedTool.minAngleDeg}°).`,
            requiredAction: 'Verificar interferencia de punzón cuello de cisne en oficina técnica.',
            ruleVersion: FABRICATION_RULE_VERSION,
          });
        }
      }

      // 8. Missing certified load tables or provisional DEMO limits / K-factor => REVIEW
      if (!pb.hasCertifiedLoadTable || !g.hasCertifiedLoadTable) {
        routeIssues.push({
          code: 'FAB_LOAD_TABLE_UNVERIFIED',
          path: 'machines',
          severity: 'REVIEW',
          explanation: `Falta tabla certificada de capacidad de carga del fabricante para ${pb.name} / ${g.name}.`,
          requiredAction: 'Cargar tabla homologada en Configuración o aprobar manualmente en Liberación Técnica.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      if (geo.kFactorSource === 'provisional_demo') {
        routeIssues.push({
          code: 'FAB_PROVISIONAL_CALIBRATION',
          path: 'calibrations',
          severity: 'REVIEW',
          explanation: `Se utiliza factor K provisional DEMO (${geo.kFactorUsed.toFixed(2)}) sin tabla de probetas firmada.`,
          requiredAction: 'Confirmar desarrollo con probeta de taller durante la Liberación Técnica.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      if (material.family === 'prepintado') {
        routeIssues.push({
          code: 'FAB_PREPAINTED_SURFACE_CARE',
          path: 'visibleFace',
          severity: 'REVIEW',
          explanation: `Chapa prepintada con cara vista ${spec.visibleFace}: verificar film protector y matriz anti-marca.`,
          requiredAction: 'Confirmar protección de matriz en hoja de plegado.',
          ruleVersion: FABRICATION_RULE_VERSION,
        });
      }

      const routeStatus: FabricabilityStatus =
        routeIssues.length === 0 ? 'PASS' : worstStatus(routeIssues.map((i) => i.severity));

      candidates.push({
        guillotineId: g.id,
        guillotineName: g.name,
        pressBrakeId: pb.id,
        pressBrakeName: pb.name,
        toolId: selectedTool?.id ?? null,
        toolName: selectedTool?.name ?? 'Sin utillaje asignado',
        status: routeStatus,
        issues: routeIssues,
      });
    }
  }

  // Pick best candidate: PASS > REVIEW > BLOCK
  const rank = (s: FabricabilityStatus) => (s === 'PASS' ? 0 : s === 'REVIEW' ? 1 : 2);
  candidates.sort((a, b) => rank(a.status) - rank(b.status));
  const best = candidates[0] ?? null;

  return {
    status: best ? best.status : 'BLOCK',
    requiresTechnicalRelease: true,
    selectedRoute: best,
    candidates,
    issues: best ? best.issues : globalIssues,
    ruleVersion: FABRICATION_RULE_VERSION,
  };
}
