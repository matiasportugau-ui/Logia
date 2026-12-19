import type {
  BendCalibration,
  CanonicalGeometryResult,
  GeometryIssue,
  MaterialSku,
  Point2D,
  ProfileSpec,
  ResolvedBend,
  ResolvedSegment,
} from './types';

export const GEOMETRY_ENGINE_VERSION = '1.0.0-canonical';
const EPS = 1e-6;

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Deterministic pure-JS FNV-1a 64-bit hex hash (identical across browser & Node). */
export function computeCanonicalHash(payload: unknown): string {
  const str = JSON.stringify(payload);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i & 0xff) << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `geo-${hex1}${hex2}`;
}

function segmentsIntersect(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): boolean {
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) &&
      ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) {
    return true;
  }
  return false;
}

export function resolveKFactor(
  spec: ProfileSpec,
  material: MaterialSku | undefined,
  calibrations: BendCalibration[]
): { kFactor: number; source: 'calibrated' | 'provisional_demo' } {
  if (typeof spec.kFactorOverride === 'number' && Number.isFinite(spec.kFactorOverride) && spec.kFactorOverride > 0 && spec.kFactorOverride < 1) {
    return { kFactor: spec.kFactorOverride, source: 'provisional_demo' };
  }
  if (material) {
    const match = calibrations.find(
      (c) =>
        c.approved &&
        c.materialFamily === material.family &&
        Math.abs(c.thicknessMm - spec.thicknessMm) <= 0.05
    );
    if (match) {
      return { kFactor: match.kFactor, source: 'calibrated' };
    }
  }
  // Explicit provisional DEMO K-factor (0.40) when no approved calibration table matches
  return { kFactor: 0.4, source: 'provisional_demo' };
}

/**
 * Pure deterministic sheet-metal cross-section & flat-pattern solver.
 *
 * Conventions:
 * - Section in XY plane (mm), extruded along +Z by lengthMm.
 * - Path traverses A -> B starting at (0, 0) with startHeadingDeg.
 * - Signed relative turn: + left (CCW), - right (CW). Interior angle = 180 - |turnDeg|.
 * - BA = |turnRad| * (Ri + K * t)
 * - OSSB = (Ri + t) * tan(|turnRad| / 2)
 * - BD = 2 * OSSB - BA
 * - W_flat = sum(straight tangent lengths) + sum(BA)
 */
export function solveProfileGeometry(
  spec: ProfileSpec,
  material?: MaterialSku,
  calibrations: BendCalibration[] = []
): CanonicalGeometryResult {
  const issues: GeometryIssue[] = [];

  if (!Number.isFinite(spec.thicknessMm) || spec.thicknessMm <= 0 || spec.thicknessMm > 20) {
    issues.push({
      code: 'GEO_INVALID_THICKNESS',
      severity: 'ERROR',
      field: 'thicknessMm',
      message: 'El espesor debe ser un número finito mayor a 0 y hasta 20 mm.',
    });
  }

  if (!Number.isFinite(spec.lengthMm) || spec.lengthMm <= 0 || spec.lengthMm > 25000) {
    issues.push({
      code: 'GEO_INVALID_LENGTH',
      severity: 'ERROR',
      field: 'lengthMm',
      message: 'El largo longitudinal debe ser positivo y finito (mm).',
    });
  }

  if (!Number.isInteger(spec.quantity) || spec.quantity <= 0 || spec.quantity > 100000) {
    issues.push({
      code: 'GEO_INVALID_QUANTITY',
      severity: 'ERROR',
      field: 'quantity',
      message: 'La cantidad debe ser un número entero positivo.',
    });
  }

  if (!Array.isArray(spec.segments) || spec.segments.length === 0 || spec.segments.length > 24) {
    issues.push({
      code: 'GEO_INVALID_SEGMENT_COUNT',
      severity: 'ERROR',
      field: 'segments',
      message: 'El perfil debe tener entre 1 y 24 tramos rectos.',
    });
  }

  if (!Array.isArray(spec.bends) || spec.bends.length !== Math.max(0, spec.segments.length - 1)) {
    issues.push({
      code: 'GEO_BEND_COUNT_MISMATCH',
      severity: 'ERROR',
      field: 'bends',
      message: 'La cantidad de pliegues debe ser exactamente n - 1 respecto a los tramos.',
    });
  }

  for (let i = 0; i < spec.segments.length; i++) {
    const s = spec.segments[i];
    if (!Number.isFinite(s.lengthMm) || s.lengthMm <= 0) {
      issues.push({
        code: 'GEO_NON_POSITIVE_SEGMENT',
        severity: 'ERROR',
        field: `segments[${i}].lengthMm`,
        message: `El tramo ${s.id} tiene una longitud inválida (${s.lengthMm} mm).`,
      });
    }
  }

  for (let i = 0; i < spec.bends.length; i++) {
    const b = spec.bends[i];
    if (!Number.isFinite(b.turnDeg) || Math.abs(b.turnDeg) < EPS) {
      issues.push({
        code: 'GEO_ZERO_TURN',
        severity: 'ERROR',
        field: `bends[${i}].turnDeg`,
        message: `El pliegue ${b.id} tiene giro nulo (0°). Fusione los tramos colineales o ingrese un ángulo válido.`,
      });
    } else if (Math.abs(b.turnDeg) >= 180 - EPS) {
      issues.push({
        code: 'GEO_HEM_NOT_SUPPORTED',
        severity: 'ERROR',
        field: `bends[${i}].turnDeg`,
        message: `El pliegue ${b.id} (${b.turnDeg}°) alcanza o supera 180°. Dobladillos/cierres requieren solicitud manual.`,
      });
    }
    if (!Number.isFinite(b.innerRadiusMm) || b.innerRadiusMm < 0) {
      issues.push({
        code: 'GEO_INVALID_RADIUS',
        severity: 'ERROR',
        field: `bends[${i}].innerRadiusMm`,
        message: `El radio interior del pliegue ${b.id} no puede ser negativo ni NaN.`,
      });
    }
  }

  const { kFactor, source: kFactorSource } = resolveKFactor(spec, material, calibrations);
  const t = spec.thicknessMm;

  // Compute straight tangent lengths from measurementMode
  const tangentLengths: number[] = [];
  const retreats: number[] = spec.bends.map((b) => {
    const absRad = degToRad(Math.abs(b.turnDeg));
    const halfTan = Math.tan(absRad / 2);
    if (spec.measurementMode === 'tangent') return 0;
    if (spec.measurementMode === 'exterior') {
      return (b.innerRadiusMm + t) * halfTan;
    }
    // interior virtual corner
    return b.innerRadiusMm * halfTan;
  });

  for (let i = 0; i < spec.segments.length; i++) {
    const rawLen = spec.segments[i].lengthMm;
    const prevRetreat = i > 0 ? retreats[i - 1] : 0;
    const nextRetreat = i < spec.bends.length ? retreats[i] : 0;
    const straight = rawLen - prevRetreat - nextRetreat;
    if (Number.isFinite(straight) && straight < -EPS) {
      issues.push({
        code: 'GEO_RADIUS_OVERLAP',
        severity: 'ERROR',
        field: `segments[${i}].lengthMm`,
        message: `El tramo ${spec.segments[i].id} (${rawLen} mm) no tiene espacio suficiente para los radios de pliegue adyacentes (sobrante ${straight.toFixed(2)} mm).`,
      });
    }
    tangentLengths.push(Math.max(0, Number.isFinite(straight) ? straight : 0));
  }

  const canonicalHash = computeCanonicalHash({
    v: GEOMETRY_ENGINE_VERSION,
    mode: spec.measurementMode,
    t: spec.thicknessMm,
    L: spec.lengthMm,
    Q: spec.quantity,
    face: spec.visibleFace,
    grain: spec.grainDirection,
    sku: spec.materialSkuId,
    k: kFactor,
    segments: spec.segments.map((s) => ({ id: s.id, l: s.lengthMm })),
    bends: spec.bends.map((b) => ({ id: b.id, a: b.turnDeg, r: b.innerRadiusMm })),
  });

  if (issues.some((x) => x.severity === 'ERROR')) {
    return {
      valid: false,
      geometryVersion: GEOMETRY_ENGINE_VERSION,
      canonicalHash,
      kFactorUsed: kFactor,
      kFactorSource,
      segments: [],
      bends: [],
      centerline: [],
      faceA: [],
      faceB: [],
      closedOutline: [],
      bounds: { minX: 0, maxX: 100, minY: 0, maxY: 100, width: 100, height: 100 },
      flatWidthMm: 0,
      netAreaSingleM2: 0,
      netAreaTotalM2: 0,
      estimatedWeightKg: null,
      issues,
    };
  }

  // Walk the centerline (mid-surface at Ri + t/2 for clean visual geometry) and offset Face A / Face B
  const resolvedSegments: ResolvedSegment[] = [];
  const resolvedBends: ResolvedBend[] = [];
  const centerline: Point2D[] = [];
  const faceA: Point2D[] = [];
  const faceB: Point2D[] = [];

  let cursorX = 0;
  let cursorY = 0;
  let headingRad = degToRad(spec.startHeadingDeg || 0);
  let flatCursorMm = 0;

  const pushPoint = (arr: Point2D[], pt: Point2D) => {
    const last = arr[arr.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 1e-4) {
      arr.push(pt);
    }
  };

  for (let i = 0; i < spec.segments.length; i++) {
    const segInput = spec.segments[i];
    const segLen = tangentLengths[i];
    const dirX = Math.cos(headingRad);
    const dirY = Math.sin(headingRad);
    // Left normal (+90 deg) = Face A side; Right normal (-90 deg) = Face B side
    const leftX = -dirY;
    const leftY = dirX;

    const startPt: Point2D = { x: cursorX, y: cursorY };
    const endPt: Point2D = { x: cursorX + dirX * segLen, y: cursorY + dirY * segLen };

    pushPoint(centerline, startPt);
    pushPoint(centerline, endPt);
    pushPoint(faceA, { x: startPt.x + leftX * (t / 2), y: startPt.y + leftY * (t / 2) });
    pushPoint(faceA, { x: endPt.x + leftX * (t / 2), y: endPt.y + leftY * (t / 2) });
    pushPoint(faceB, { x: startPt.x - leftX * (t / 2), y: startPt.y - leftY * (t / 2) });
    pushPoint(faceB, { x: endPt.x - leftX * (t / 2), y: endPt.y - leftY * (t / 2) });

    resolvedSegments.push({
      id: segInput.id,
      inputLengthMm: segInput.lengthMm,
      tangentLengthMm: segLen,
      startPoint: startPt,
      endPoint: endPt,
      headingDeg: (headingRad * 180) / Math.PI,
    });

    cursorX = endPt.x;
    cursorY = endPt.y;
    flatCursorMm += segLen;

    if (i < spec.bends.length) {
      const b = spec.bends[i];
      const turnRad = degToRad(b.turnDeg);
      const absTurnRad = Math.abs(turnRad);
      const sign = b.turnDeg >= 0 ? 1 : -1;
      const ri = b.innerRadiusMm;
      const rMid = ri + t / 2;

      const ba = absTurnRad * (ri + kFactor * t);
      const ossb = (ri + t) * Math.tan(absTurnRad / 2);
      const bd = 2 * ossb - ba;
      const interiorAngleDeg = 180 - Math.abs(b.turnDeg);

      // Center of bend arc sits perpendicular to heading by sign * rMid
      const normalX = sign > 0 ? leftX : -leftX;
      const normalY = sign > 0 ? leftY : -leftY;
      const centerX = cursorX + normalX * rMid;
      const centerY = cursorY + normalY * rMid;

      const startAngle = Math.atan2(cursorY - centerY, cursorX - centerX);
      const endAngle = startAngle + turnRad;

      const arcSteps = Math.max(6, Math.ceil(Math.abs(b.turnDeg) / 10));
      const rFaceA = sign > 0 ? ri : ri + t;
      const rFaceB = sign > 0 ? ri + t : ri;

      for (let step = 1; step <= arcSteps; step++) {
        const theta = startAngle + (turnRad * step) / arcSteps;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        pushPoint(centerline, { x: centerX + rMid * cosT, y: centerY + rMid * sinT });
        pushPoint(faceA, { x: centerX + rFaceA * cosT, y: centerY + rFaceA * sinT });
        pushPoint(faceB, { x: centerX + rFaceB * cosT, y: centerY + rFaceB * sinT });
      }

      const arcEnd: Point2D = {
        x: centerX + rMid * Math.cos(endAngle),
        y: centerY + rMid * Math.sin(endAngle),
      };

      const flatZoneStartMm = flatCursorMm;
      const flatCenterMm = flatCursorMm + ba / 2;
      const flatZoneEndMm = flatCursorMm + ba;

      resolvedBends.push({
        id: b.id,
        turnDeg: b.turnDeg,
        turnRad,
        interiorAngleDeg,
        innerRadiusMm: ri,
        kFactor,
        bendAllowanceMm: ba,
        ossbMm: ossb,
        bendDeductionMm: bd,
        arcCenter: { x: centerX, y: centerY },
        arcStart: { x: cursorX, y: cursorY },
        arcEnd,
        startAngleRad: startAngle,
        endAngleRad: endAngle,
        ccw: sign > 0,
        flatCenterMm,
        flatZoneStartMm,
        flatZoneEndMm,
      });

      cursorX = arcEnd.x;
      cursorY = arcEnd.y;
      headingRad += turnRad;
      flatCursorMm += ba;
    }
  }

  // Self-intersection check on non-adjacent straight segments
  for (let i = 0; i < resolvedSegments.length; i++) {
    for (let j = i + 2; j < resolvedSegments.length; j++) {
      if (
        segmentsIntersect(
          resolvedSegments[i].startPoint,
          resolvedSegments[i].endPoint,
          resolvedSegments[j].startPoint,
          resolvedSegments[j].endPoint
        )
      ) {
        issues.push({
          code: 'GEO_SELF_INTERSECTION',
          severity: 'ERROR',
          message: `Auto-intersección detectada entre los tramos ${resolvedSegments[i].id} y ${resolvedSegments[j].id}.`,
        });
      }
    }
  }

  const closedOutline: Point2D[] = [...faceA, ...[...faceB].reverse()];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of closedOutline) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 100;
    minY = 0;
    maxY = 100;
  }

  const flatWidthMm = flatCursorMm;
  const netAreaSingleM2 = (flatWidthMm * spec.lengthMm) / 1_000_000;
  const netAreaTotalM2 = (flatWidthMm * spec.lengthMm * spec.quantity) / 1_000_000;
  const estimatedWeightKg = material
    ? netAreaTotalM2 * (spec.thicknessMm / 1000) * material.densityKgM3
    : null;

  if (kFactorSource === 'provisional_demo') {
    issues.push({
      code: 'GEO_K_PROVISIONAL',
      severity: 'WARNING',
      message: `Factor K provisional DEMO (${kFactor.toFixed(2)}) aplicado. Calibración de planta pendiente.`,
    });
  }

  return {
    valid: !issues.some((i) => i.severity === 'ERROR'),
    geometryVersion: GEOMETRY_ENGINE_VERSION,
    canonicalHash,
    kFactorUsed: kFactor,
    kFactorSource,
    segments: resolvedSegments,
    bends: resolvedBends,
    centerline,
    faceA,
    faceB,
    closedOutline,
    bounds: {
      minX,
      maxX,
      minY,
      maxY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    },
    flatWidthMm,
    netAreaSingleM2,
    netAreaTotalM2,
    estimatedWeightKg,
    issues,
  };
}

/** Mirror profile across X-axis: flips signed turn angles, preserves flat width & area, and flips visible face A/B consistently. */
export function mirrorProfileSpec(spec: ProfileSpec): ProfileSpec {
  return {
    ...spec,
    bends: spec.bends.map((b) => ({
      ...b,
      turnDeg: -b.turnDeg,
    })),
    visibleFace: spec.visibleFace === 'A' ? 'B' : 'A',
  };
}

/** Invert traversal order B -> A while preserving the physical part. */
export function invertProfileSpec(spec: ProfileSpec): ProfileSpec {
  const vertexCount = spec.segments.length;
  const reversedSegments = [...spec.segments].reverse().map((s, idx) => ({
    ...s,
    id: `s${idx + 1}`,
  }));
  const reversedBends = [...spec.bends].reverse().map((b, idx) => ({
    ...b,
    id: `b${idx + 1}`,
    turnDeg: -b.turnDeg,
  }));
  const remappedLocks = spec.lockedVertexIndices
    ? spec.lockedVertexIndices
        .map((v) => vertexCount - v)
        .filter((v) => v >= 0 && v <= vertexCount)
    : undefined;
  return {
    ...spec,
    segments: reversedSegments,
    bends: reversedBends,
    visibleFace: spec.visibleFace === 'A' ? 'B' : 'A',
    ...(remappedLocks ? { lockedVertexIndices: remappedLocks } : {}),
  };
}
