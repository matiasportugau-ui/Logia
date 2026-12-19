export type MeasurementMode = 'tangent' | 'exterior' | 'interior';
export type VisibleFace = 'A' | 'B';
export type GrainDirection = 'lengthwise' | 'crosswise' | 'any';
export type CurrencyCode = 'UYU' | 'USD';
export type BillingAreaPolicy = 'net' | 'gross_panel' | 'net_with_waste';
export type PricingMode = 'selling' | 'cost_markup' | 'cost_margin';
export type FabricabilityStatus = 'PASS' | 'REVIEW' | 'BLOCK';

export type RoleType =
  | 'client'
  | 'sales'
  | 'technician'
  | 'planner'
  | 'cutter'
  | 'bender'
  | 'qa_dispatch'
  | 'tenant_admin';

export interface SegmentInput {
  id: string;
  lengthMm: number;
}

export interface BendInput {
  id: string;
  /** Signed relative turn in degrees: + left (CCW), - right (CW). Interior angle = 180 - |turnDeg|. */
  turnDeg: number;
  innerRadiusMm: number;
}

export interface ProfileSpec {
  schemaVersion: 1;
  unit: 'mm';
  startHeadingDeg: number;
  measurementMode: MeasurementMode;
  thicknessMm: number;
  segments: SegmentInput[];
  bends: BendInput[];
  lengthMm: number;
  quantity: number;
  materialSkuId: string;
  visibleFace: VisibleFace;
  grainDirection: GrainDirection;
  toleranceMm?: number;
  kFactorOverride?: number;
  /** Optional indices of locked vertices in 2D editor (0 = Punto A, 1..n = subsequent vertices) */
  lockedVertexIndices?: number[];
}

export interface Point2D {
  x: number;
  y: number;
}

export interface ResolvedSegment {
  id: string;
  inputLengthMm: number;
  tangentLengthMm: number;
  startPoint: Point2D;
  endPoint: Point2D;
  headingDeg: number;
}

export interface ResolvedBend {
  id: string;
  turnDeg: number;
  turnRad: number;
  interiorAngleDeg: number;
  innerRadiusMm: number;
  kFactor: number;
  bendAllowanceMm: number;
  ossbMm: number;
  bendDeductionMm: number;
  arcCenter: Point2D;
  arcStart: Point2D;
  arcEnd: Point2D;
  startAngleRad: number;
  endAngleRad: number;
  ccw: boolean;
  flatCenterMm: number;
  flatZoneStartMm: number;
  flatZoneEndMm: number;
}

export interface GeometryIssue {
  code: string;
  severity: 'ERROR' | 'WARNING';
  field?: string;
  message: string;
}

export interface CanonicalGeometryResult {
  valid: boolean;
  geometryVersion: string;
  canonicalHash: string;
  kFactorUsed: number;
  kFactorSource: 'calibrated' | 'provisional_demo';
  segments: ResolvedSegment[];
  bends: ResolvedBend[];
  /** Centerline polyline points in mm */
  centerline: Point2D[];
  /** Face A (+left offset) polyline in mm */
  faceA: Point2D[];
  /** Face B (-right offset) polyline in mm */
  faceB: Point2D[];
  /** Closed polygon outline (Face A forward + Face B reversed) for 2D fill & 3D extrusion */
  closedOutline: Point2D[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number; width: number; height: number };
  flatWidthMm: number;
  netAreaSingleM2: number;
  netAreaTotalM2: number;
  estimatedWeightKg: number | null;
  issues: GeometryIssue[];
}

export interface MaterialSku {
  id: string;
  code: string;
  name: string;
  family: 'galvanizado' | 'prepintado' | 'negro' | 'inoxidable' | 'aluminio';
  grade: string;
  thicknessMm: number;
  colorName: string;
  colorHex: string;
  faceBHex: string;
  densityKgM3: number;
  metalness: number;
  roughness: number;
  available: boolean;
  ratePerM2Override?: number;
}

export interface MachineConfig {
  id: string;
  name: string;
  type: 'guillotine' | 'press_brake';
  enabled: boolean;
  maxLengthMm: number;
  maxWidthMm?: number;
  minThicknessMm: number;
  maxThicknessMm: number;
  allowedFamilies: MaterialSku['family'][];
  minFlangeMm: number;
  maxBendsPerPiece?: number;
  hasCertifiedLoadTable: boolean;
  isDemoLimits: boolean;
}

export interface ToolConfig {
  id: string;
  name: string;
  machineId: string;
  vOpeningMm: number;
  punchRadiusMm: number;
  minAngleDeg: number;
  maxThicknessMm: number;
  minFlangeMm: number;
  approved: boolean;
}

export interface BendCalibration {
  id: string;
  materialFamily: MaterialSku['family'];
  thicknessMm: number;
  innerRadiusMm: number;
  kFactor: number;
  approved: boolean;
  source: string;
  version: number;
}

export interface NestingPolicy {
  coilNominalWidthMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  stripGapMm: number;
  endTrimMm: number;
  minRecoverableRemnantMm: number;
  cutCountMethod: 'strip_from_edge' | 'shared_interior';
  allowRotation: boolean;
}

export interface TariffConfig {
  version: number;
  currency: CurrencyCode;
  pricingMode: PricingMode;
  billingAreaPolicy: BillingAreaPolicy;
  wasteMultiplier: number;
  ratePerM2: number;
  ratePerCut: number;
  ratePerBend: number;
  setupFee: number;
  packagingFee: number;
  deliveryFee: number;
  taxRatePct: number;
  marginPct: number;
  discountPct: number;
  minOrderTotal: number;
  validityDays: number;
  autoFirmThresholdTotal: number;
  allowZeroRate: boolean;
}

export interface TenantConfig {
  id: string;
  slug: string;
  name: string;
  plantName: string;
  currency: CurrencyCode;
  locale: string;
  timezone: string;
  isDemo: boolean;
  configVersion: number;
  ownerUid: string;
  machines: MachineConfig[];
  tools: ToolConfig[];
  materials: MaterialSku[];
  calibrations: BendCalibration[];
  tariff: TariffConfig;
  nestingPolicy: NestingPolicy;
}

export interface FabricabilityIssue {
  code: string;
  path: string;
  severity: FabricabilityStatus;
  explanation: string;
  requiredAction: string;
  ruleVersion: string;
}

export interface MachineRouteCandidate {
  guillotineId: string;
  guillotineName: string;
  pressBrakeId: string;
  pressBrakeName: string;
  toolId: string | null;
  toolName: string;
  status: FabricabilityStatus;
  issues: FabricabilityIssue[];
}

export interface FabricabilityResult {
  status: FabricabilityStatus;
  requiresTechnicalRelease: true;
  selectedRoute: MachineRouteCandidate | null;
  candidates: MachineRouteCandidate[];
  issues: FabricabilityIssue[];
  ruleVersion: string;
}

export interface CutStripPlacement {
  stripIndex: number;
  lineIndex: number;
  profileName: string;
  xStartMm: number;
  widthMm: number;
  lengthMm: number;
}

export interface CutPanelPlan {
  panelIndex: number;
  panelLengthMm: number;
  coilWidthMm: number;
  usableWidthMm: number;
  strips: CutStripPlacement[];
  usedWidthMm: number;
  remnantWidthMm: number;
  remnantRecoverable: boolean;
  physicalLongitudinalCuts: number;
  physicalTransverseCuts: number;
}

export interface CutPlanResult {
  valid: boolean;
  error?: string;
  coilWidthMm: number;
  usableWidthMm: number;
  stripsPerPanel: number;
  panelCount: number;
  totalCoilLengthMm: number;
  grossAreaM2: number;
  netAreaM2: number;
  geometricRemnantAreaM2: number;
  recoverableRemnantAreaM2: number;
  scrapAreaM2: number;
  yieldPct: number;
  physicalLongitudinalCuts: number;
  billedLongitudinalCuts: number;
  physicalTransverseCuts: number;
  panels: CutPanelPlan[];
  heuristicNote: string;
}

export interface PricingBreakdown {
  currency: CurrencyCode;
  tariffVersion: number;
  pricingMode: PricingMode;
  billingAreaPolicy: BillingAreaPolicy;
  isFirmPrice: boolean;
  priceStatusReason: string;
  billableAreaM2: number;
  netAreaM2: number;
  grossAreaM2: number;
  ratePerM2: number;
  materialAmount: number;
  billedCuts: number;
  physicalCuts: number;
  ratePerCut: number;
  cutsAmount: number;
  billedBends: number;
  geometricBendsTotal: number;
  ratePerBend: number;
  bendsAmount: number;
  baseAmount: number;
  extrasAmount: number;
  discountAmount: number;
  marginAmount: number;
  subtotalExTax: number;
  taxAmount: number;
  totalAmount: number;
  internalEstimatedCost: number;
}

export interface StockLot {
  id: string;
  tenantId: string;
  code: string;
  skuId: string;
  lotType: 'coil' | 'sheet' | 'remnant';
  widthMm: number;
  initialLengthMm: number;
  availableLengthMm: number;
  reservedLengthMm: number;
  location: string;
  status: 'AVAILABLE' | 'LOW' | 'DEPLETED' | 'QUARANTINE';
  unitCostPerM2: number;
  updatedAt?: unknown;
}

export interface StockMovement {
  id: string;
  tenantId: string;
  lotId: string;
  type: 'receipt' | 'hold' | 'unhold' | 'issue' | 'scrap' | 'return' | 'adjustment';
  deltaLengthMm: number;
  orderId?: string;
  actorUid: string;
  reason: string;
  createdAt?: unknown;
}

export interface CustomerCheckoutInfo {
  name: string;
  company: string;
  email: string;
  phone: string;
  deliveryMode: 'retiro' | 'envio';
  address: string;
  locality: string;
  requestedDate: string;
  notes: string;
}

export interface QuoteLineSnapshot {
  lineId: string;
  profileName: string;
  templateId: string;
  revision: number;
  canonicalHash: string;
  spec: ProfileSpec;
  materialName: string;
  materialColorHex: string;
  flatWidthMm: number;
  netAreaTotalM2: number;
  fabricabilityStatus: FabricabilityStatus;
  cutPlan: CutPlanResult;
  pricing: PricingBreakdown;
}

export type QuoteStatus =
  | 'DRAFT'
  | 'REVIEW_REQUIRED'
  | 'ISSUED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'SUPERSEDED';

export interface QuoteRecord {
  id: string;
  tenantId: string;
  quoteNumber: string;
  revision: number;
  status: QuoteStatus;
  ownerUid: string;
  projectName: string;
  customer: CustomerCheckoutInfo;
  currency: CurrencyCode;
  billingAreaPolicy: BillingAreaPolicy;
  isFirmPrice: boolean;
  validUntil: string;
  lines: QuoteLineSnapshot[];
  totals: {
    netAreaM2: number;
    grossAreaM2: number;
    billedCuts: number;
    billedBends: number;
    subtotalExTax: number;
    taxAmount: number;
    totalAmount: number;
  };
  configVersion: number;
  idempotencyKey?: string;
  acceptedOrderId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type OrderStatus =
  | 'PENDING_STOCK'
  | 'PENDING_TECHNICAL'
  | 'RELEASED'
  | 'PLANNED'
  | 'IN_PRODUCTION'
  | 'PARTIAL_READY'
  | 'READY'
  | 'PARTIAL_DELIVERED'
  | 'DELIVERED'
  | 'HOLD'
  | 'CANCELLED';

export interface TechnicalReleaseData {
  approvedByUid: string;
  approvedByEmail: string;
  approvedAtIso: string;
  guillotineName: string;
  pressBrakeName: string;
  toolName: string;
  calibrationNote: string;
  bendSequence: {
    step: number;
    bendId: string;
    orientation: string;
    toolNote: string;
  }[];
  notes: string;
}

export interface CutOperationData {
  status: 'QUEUED' | 'READY' | 'IN_PROGRESS' | 'DONE' | 'BLOCKED';
  assignedLotCode: string;
  plannedLengthMm: number;
  actualLengthConsumedMm: number;
  actualLongitudinalCuts: number;
  actualTransverseCuts: number;
  conformingQty: number;
  rejectedQty: number;
  remnantWidthMm: number;
  remnantLocation: string;
  operatorEmail: string;
  notes: string;
  completedAtIso?: string;
}

export interface BendOperationData {
  status: 'QUEUED' | 'READY' | 'IN_PROGRESS' | 'DONE' | 'BLOCKED' | 'REWORK';
  firstPieceVerified: boolean;
  measuredAngleDeg: number | null;
  conformingQty: number;
  rejectedQty: number;
  reworkQty: number;
  operatorEmail: string;
  notes: string;
  completedAtIso?: string;
}

export interface QualityRecordData {
  status: 'PENDING' | 'APPROVED' | 'PARTIAL' | 'REJECTED';
  inspectedQty: number;
  approvedQty: number;
  rejectedQty: number;
  colorFaceVerified: boolean;
  lengthVerified: boolean;
  toleranceVerified: boolean;
  disposition: string;
  inspectorEmail: string;
  checkedAtIso?: string;
}

export interface DeliveryRecord {
  id: string;
  dispatchedAtIso: string;
  qtyDelivered: number;
  deliveryMode: 'retiro' | 'envio';
  receiverName: string;
  notes: string;
  status: 'DISPATCHED' | 'CONFIRMED';
}

export interface SalesOrder {
  id: string;
  tenantId: string;
  orderNumber: string;
  quoteId: string;
  quoteNumber: string;
  revision: number;
  canonicalHash: string;
  ownerUid: string;
  projectName: string;
  customer: CustomerCheckoutInfo;
  status: OrderStatus;
  superseded: boolean;
  lines: QuoteLineSnapshot[];
  reservedLotId?: string;
  reservedLengthMm?: number;
  technicalRelease?: TechnicalReleaseData;
  cutOp?: CutOperationData;
  bendOp?: BendOperationData;
  qaRecord?: QualityRecordData;
  deliveries?: DeliveryRecord[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditEventRecord {
  id: string;
  tenantId: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  revision?: number;
  summary: string;
  createdAt?: unknown;
}

export interface ExtractionFieldProposal {
  fieldPath: string;
  label: string;
  rawText: string;
  value: string | number | null;
  unit: string | null;
  confidence: number;
  status: 'PROPOSED' | 'CONFIRMED' | 'REJECTED' | 'UNKNOWN';
  needsConfirmation: boolean;
}

export interface ExtractionProposalResponse {
  provider: 'gemini' | 'manual_fallback';
  modelUsed?: string;
  summary: string;
  ambiguities: string[];
  proposedSpecPartial: Partial<ProfileSpec> & { profileName?: string };
  fields: ExtractionFieldProposal[];
}
