import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { solveProfileGeometry } from '../domain/geometry';
import { buildDemoTenantA, buildDemoTenantB, PROFILE_TEMPLATES } from '../domain/templates';
import type {
  AuditEventRecord,
  BendOperationData,
  CutOperationData,
  DeliveryRecord,
  OrderStatus,
  ProfileSpec,
  QualityRecordData,
  QuoteRecord,
  RoleType,
  SalesOrder,
  StockLot,
  StockMovement,
  TechnicalReleaseData,
  TenantConfig,
} from '../domain/types';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface SavedProfileDoc {
  id: string;
  tenantId: string;
  ownerUid: string;
  name: string;
  templateId?: string;
  status: 'DRAFT' | 'NEEDS_INPUT' | 'READY_FOR_QUOTE' | 'FROZEN';
  revision: number;
  canonicalHash: string;
  spec: ProfileSpec;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfileDoc {
  uid: string;
  email: string;
  displayName: string;
  activeTenantId?: string;
  demoSeeded?: boolean;
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${rand}`;
}

function uidPrefix(uid: string): string {
  return uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toLowerCase() || 'usr';
}

export async function ensureUserProfile(user: User): Promise<UserProfileDoc> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfileDoc;
    }
    const payload = {
      uid: user.uid,
      email: user.email || 'usuario@demo.local',
      displayName: user.displayName || user.email?.split('@')[0] || 'Usuario',
      demoSeeded: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return {
      uid: user.uid,
      email: payload.email,
      displayName: payload.displayName,
      demoSeeded: false,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listUserTenants(user: User): Promise<TenantConfig[]> {
  const path = 'tenants';
  try {
    const q = query(
      collection(db, 'tenants'),
      where('ownerUid', '==', user.uid),
      limit(10)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TenantConfig);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Seeds two isolated DEMO metalurgicas (Tenant A: Metalurgica Norte, Tenant B: Aceros del Sur)
 * strictly on explicit user action (never automatically on mount).
 */
export async function seedDemoTenantsForUser(user: User): Promise<TenantConfig[]> {
  const suffix = uidPrefix(user.uid);
  const idA = `t-norte-${suffix}`;
  const idB = `t-sur-${suffix}`;

  const demoA = buildDemoTenantA(idA, user.uid);
  const demoB = buildDemoTenantB(idB, user.uid);

  // Batch 1: Create both Tenants + Owner tenant_admin Memberships atomically
  try {
    const batch1 = writeBatch(db);
    for (const item of [demoA, demoB]) {
      const tRef = doc(db, 'tenants', item.tenant.id);
      batch1.set(tRef, {
        ...item.tenant,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const mRef = doc(db, 'tenants', item.tenant.id, 'members', user.uid);
      batch1.set(mRef, {
        uid: user.uid,
        email: user.email || 'admin@demo.local',
        displayName: user.displayName || 'Admin DEMO',
        role: 'tenant_admin' as RoleType,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch1.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `tenants/${idA}`);
  }

  // Batch 2: Seed finite stock lots + 1 golden reference profile + initial audit event per tenant
  try {
    const batch2 = writeBatch(db);
    const uTpl = PROFILE_TEMPLATES[0];

    for (const item of [demoA, demoB]) {
      for (const lot of item.lots) {
        const lRef = doc(db, 'tenants', item.tenant.id, 'stockLots', lot.id);
        batch2.set(lRef, {
          ...lot,
          updatedAt: serverTimestamp(),
        });
      }

      const geo = solveProfileGeometry(
        uTpl.spec,
        item.tenant.materials[0],
        item.tenant.calibrations
      );
      const profId = `prof-fixture-u`;
      batch2.set(doc(db, 'tenants', item.tenant.id, 'profiles', profId), {
        id: profId,
        tenantId: item.tenant.id,
        ownerUid: user.uid,
        name: uTpl.name,
        templateId: uTpl.id,
        status: 'READY_FOR_QUOTE',
        revision: 1,
        canonicalHash: geo.canonicalHash,
        spec: uTpl.spec,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const auditId = makeId('aud');
      batch2.set(doc(db, 'tenants', item.tenant.id, 'auditEvents', auditId), {
        id: auditId,
        tenantId: item.tenant.id,
        actorUid: user.uid,
        actorEmail: user.email || 'admin@demo.local',
        actorRole: 'tenant_admin',
        action: 'TENANT_DEMO_SEEDED',
        entityType: 'tenant',
        entityId: item.tenant.id,
        revision: 1,
        summary: `Inicialización de entorno DEMO (${item.tenant.name}) con ${item.lots.length} lotes de stock.`,
        createdAt: serverTimestamp(),
      });
    }

    batch2.update(doc(db, 'users', user.uid), {
      activeTenantId: idA,
      demoSeeded: true,
      updatedAt: serverTimestamp(),
    });

    await batch2.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tenants/${idA}/stockLots`);
  }

  return [demoA.tenant, demoB.tenant];
}

export async function loadTenantWorkspaceData(
  tenantId: string,
  includeStaffLogs = true
): Promise<{
  stockLots: StockLot[];
  profiles: SavedProfileDoc[];
  quotes: QuoteRecord[];
  orders: SalesOrder[];
  auditEvents: AuditEventRecord[];
  stockMovements: StockMovement[];
}> {
  const loadCol = async <T,>(colName: string, orderField?: string, max = 40): Promise<T[]> => {
    const path = `tenants/${tenantId}/${colName}`;
    try {
      const base = collection(db, 'tenants', tenantId, colName);
      const q = orderField
        ? query(base, where('tenantId', '==', tenantId), orderBy(orderField, 'desc'), limit(max))
        : query(base, where('tenantId', '==', tenantId), limit(max));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as T);
    } catch {
      // Fallback without orderBy if composite index isn't created yet
      try {
        const base = collection(db, 'tenants', tenantId, colName);
        const snap = await getDocs(query(base, where('tenantId', '==', tenantId), limit(max)));
        return snap.docs.map((d) => d.data() as T);
      } catch (innerErr) {
        handleFirestoreError(innerErr, OperationType.LIST, path);
      }
    }
  };

  const [stockLots, profiles, quotes, orders, auditEvents, stockMovements] = await Promise.all([
    loadCol<StockLot>('stockLots'),
    loadCol<SavedProfileDoc>('profiles'),
    loadCol<QuoteRecord>('quotes'),
    loadCol<SalesOrder>('orders'),
    includeStaffLogs ? loadCol<AuditEventRecord>('auditEvents', undefined, 50) : Promise.resolve([]),
    includeStaffLogs ? loadCol<StockMovement>('stockMovements', undefined, 50) : Promise.resolve([]),
  ]);

  return { stockLots, profiles, quotes, orders, auditEvents, stockMovements };
}

export async function saveProfileRecord(
  tenantId: string,
  user: User,
  payload: {
    id?: string;
    name: string;
    templateId?: string;
    spec: ProfileSpec;
    canonicalHash: string;
    expectedRevision?: number;
    status: SavedProfileDoc['status'];
  }
): Promise<SavedProfileDoc> {
  const id = payload.id || makeId('prof');
  const path = `tenants/${tenantId}/profiles/${id}`;
  const ref = doc(db, 'tenants', tenantId, 'profiles', id);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const existing = snap.data() as SavedProfileDoc;
        if (
          typeof payload.expectedRevision === 'number' &&
          existing.revision !== payload.expectedRevision
        ) {
          throw new Error(
            `CONFLICT_409: El perfil fue modificado en otra sesión (revisión actual R${existing.revision}, esperada R${payload.expectedRevision}).`
          );
        }
        const nextRev = existing.revision + 1;
        const updated = {
          id,
          tenantId,
          ownerUid: existing.ownerUid,
          name: payload.name.slice(0, 120),
          templateId: payload.templateId || existing.templateId || 'tpl-freehand',
          status: payload.status,
          revision: nextRev,
          canonicalHash: payload.canonicalHash,
          spec: payload.spec,
          createdAt: existing.createdAt,
          updatedAt: serverTimestamp(),
        };
        tx.update(ref, {
          name: updated.name,
          templateId: updated.templateId,
          status: updated.status,
          revision: updated.revision,
          canonicalHash: updated.canonicalHash,
          spec: updated.spec,
          updatedAt: serverTimestamp(),
        });
        return updated as SavedProfileDoc;
      } else {
        const created = {
          id,
          tenantId,
          ownerUid: user.uid,
          name: payload.name.slice(0, 120),
          templateId: payload.templateId || 'tpl-freehand',
          status: payload.status,
          revision: 1,
          canonicalHash: payload.canonicalHash,
          spec: payload.spec,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        tx.set(ref, created);
        return created as SavedProfileDoc;
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('CONFLICT_409')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createQuoteSnapshot(
  tenant: TenantConfig,
  user: User,
  actorRole: RoleType,
  quote: Omit<QuoteRecord, 'id' | 'tenantId' | 'ownerUid' | 'createdAt' | 'updatedAt'>
): Promise<QuoteRecord> {
  const id = makeId('qt');
  const path = `tenants/${tenant.id}/quotes/${id}`;
  try {
    const batch = writeBatch(db);
    const fullDoc: QuoteRecord = {
      ...quote,
      id,
      tenantId: tenant.id,
      ownerUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'tenants', tenant.id, 'quotes', id), fullDoc);

    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenant.id, 'auditEvents', audId), {
      id: audId,
      tenantId: tenant.id,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'QUOTE_CREATED',
      entityType: 'quote',
      entityId: id,
      revision: quote.revision,
      summary: `Cotización ${quote.quoteNumber} R${quote.revision} (${quote.status}) por ${quote.totals.totalAmount.toFixed(2)} ${quote.currency}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return fullDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function issueQuote(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  quoteId: string,
  markFirm: boolean
): Promise<void> {
  const path = `tenants/${tenantId}/quotes/${quoteId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId, 'quotes', quoteId), {
      status: 'ISSUED',
      isFirmPrice: markFirm,
      updatedAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
      id: audId,
      tenantId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'QUOTE_ISSUED',
      entityType: 'quote',
      entityId: quoteId,
      summary: `Cotización emitida al cliente (${markFirm ? 'precio firme' : 'precio estimado'}).`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Atomic idempotent quote acceptance:
 * - Verifies quote is ISSUED and not expired
 * - Prevents duplicate orders on repeated/concurrent acceptance
 * - Reserves required coil length on matching finite stock lot without going negative
 * - Creates SalesOrder in PENDING_TECHNICAL (or PENDING_STOCK if insufficient)
 * - Appends StockMovement + AuditEvent
 */
export async function acceptQuoteAtomically(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  quoteId: string,
  idempotencyKey: string,
  candidateLotId?: string
): Promise<{ order: SalesOrder; alreadyAccepted: boolean; stockReserved: boolean }> {
  const quotePath = `tenants/${tenantId}/quotes/${quoteId}`;
  const quoteRef = doc(db, 'tenants', tenantId, 'quotes', quoteId);

  try {
    return await runTransaction(db, async (tx) => {
      const qSnap = await tx.get(quoteRef);
      if (!qSnap.exists()) {
        throw new Error('Cotización no encontrada.');
      }
      const quote = qSnap.data() as QuoteRecord;

      // Idempotency check: if already accepted, return existing order without creating a duplicate!
      if (quote.status === 'ACCEPTED' && quote.acceptedOrderId) {
        const existingOrderSnap = await tx.get(
          doc(db, 'tenants', tenantId, 'orders', quote.acceptedOrderId)
        );
        if (existingOrderSnap.exists()) {
          return {
            order: existingOrderSnap.data() as SalesOrder,
            alreadyAccepted: true,
            stockReserved: true,
          };
        }
      }

      if (quote.status !== 'ISSUED') {
        throw new Error(
          `Solo se pueden aceptar cotizaciones en estado ISSUED (estado actual: ${quote.status}).`
        );
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      if (quote.validUntil && quote.validUntil < todayIso) {
        throw new Error('La cotización está vencida y requiere reemisión con tarifa vigente.');
      }

      const totalNeededMm = quote.lines.reduce(
        (acc, line) => acc + (line.cutPlan?.totalCoilLengthMm || 0),
        0
      );

      let stockReserved = false;
      let reservedLotCode = 'SIN-LOTE';
      let reservedLotIdToSave: string | undefined;

      if (candidateLotId && totalNeededMm > 0) {
        const lotRef = doc(db, 'tenants', tenantId, 'stockLots', candidateLotId);
        const lotSnap = await tx.get(lotRef);
        if (lotSnap.exists()) {
          const lot = lotSnap.data() as StockLot;
          if (lot.availableLengthMm >= totalNeededMm) {
            const nextAvail = lot.availableLengthMm - totalNeededMm;
            const nextRes = lot.reservedLengthMm + totalNeededMm;
            const nextStatus =
              nextAvail <= 0 ? 'DEPLETED' : nextAvail < 15000 ? 'LOW' : 'AVAILABLE';
            tx.update(lotRef, {
              availableLengthMm: nextAvail,
              reservedLengthMm: nextRes,
              status: nextStatus,
              updatedAt: serverTimestamp(),
            });
            stockReserved = true;
            reservedLotCode = lot.code;
            reservedLotIdToSave = lot.id;
          }
        }
      }

      const orderId = makeId('ord');
      const orderNumber = `P-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
      const primaryHash = quote.lines[0]?.canonicalHash || 'geo-multi';

      const newOrder: SalesOrder = {
        id: orderId,
        tenantId,
        orderNumber,
        quoteId: quote.id,
        quoteNumber: quote.quoteNumber,
        revision: quote.revision,
        canonicalHash: primaryHash,
        ownerUid: user.uid,
        projectName: quote.projectName,
        customer: quote.customer,
        status: stockReserved ? 'PENDING_TECHNICAL' : 'PENDING_STOCK',
        superseded: false,
        lines: quote.lines,
        ...(reservedLotIdToSave ? { reservedLotId: reservedLotIdToSave, reservedLengthMm: totalNeededMm } : {}),
        cutOp: {
          status: 'QUEUED',
          assignedLotCode: reservedLotCode,
          plannedLengthMm: totalNeededMm,
          actualLengthConsumedMm: 0,
          actualLongitudinalCuts: 0,
          actualTransverseCuts: 0,
          conformingQty: 0,
          rejectedQty: 0,
          remnantWidthMm: quote.lines[0]?.cutPlan?.panels[0]?.remnantWidthMm || 0,
          remnantLocation: '',
          operatorEmail: '',
          notes: '',
        },
        bendOp: {
          status: 'QUEUED',
          firstPieceVerified: false,
          measuredAngleDeg: null,
          conformingQty: 0,
          rejectedQty: 0,
          reworkQty: 0,
          operatorEmail: '',
          notes: '',
        },
        qaRecord: {
          status: 'PENDING',
          inspectedQty: 0,
          approvedQty: 0,
          rejectedQty: 0,
          colorFaceVerified: false,
          lengthVerified: false,
          toleranceVerified: false,
          disposition: '',
          inspectorEmail: '',
        },
        deliveries: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      tx.set(doc(db, 'tenants', tenantId, 'orders', orderId), newOrder);
      tx.update(quoteRef, {
        status: 'ACCEPTED',
        acceptedOrderId: orderId,
        idempotencyKey,
        updatedAt: serverTimestamp(),
      });

      if (stockReserved && reservedLotIdToSave) {
        const movId = makeId('mov');
        tx.set(doc(db, 'tenants', tenantId, 'stockMovements', movId), {
          id: movId,
          tenantId,
          lotId: reservedLotIdToSave,
          type: 'hold',
          deltaLengthMm: -totalNeededMm,
          orderId,
          actorUid: user.uid,
          reason: `Reserva transaccional por aceptación de ${quote.quoteNumber} → ${orderNumber}.`,
          createdAt: serverTimestamp(),
        });
      }

      const audId = makeId('aud');
      tx.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
        id: audId,
        tenantId,
        actorUid: user.uid,
        actorEmail: user.email || '',
        actorRole,
        action: 'QUOTE_ACCEPTED_ORDER_CREATED',
        entityType: 'order',
        entityId: orderId,
        revision: quote.revision,
        summary: `Aceptación idempotente de ${quote.quoteNumber}. Pedido ${orderNumber} creado (${stockReserved ? `stock reservado ${totalNeededMm} mm` : 'pendiente de stock'}).`,
        createdAt: serverTimestamp(),
      });

      return { order: newOrder, alreadyAccepted: false, stockReserved };
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Solo se pueden aceptar') || err.message.includes('vencida'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, quotePath);
  }
}

export async function releaseOrderTechnically(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  order: SalesOrder,
  release: TechnicalReleaseData
): Promise<void> {
  if (order.superseded) {
    throw new Error('No se puede liberar una orden marcada como obsoleta (SUPERSEDED).');
  }
  const path = `tenants/${tenantId}/orders/${order.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId, 'orders', order.id), {
      status: 'RELEASED' as OrderStatus,
      technicalRelease: release,
      updatedAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
      id: audId,
      tenantId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'TECHNICAL_RELEASE_APPROVED',
      entityType: 'order',
      entityId: order.id,
      revision: order.revision,
      summary: `Liberación técnica firmada para ${order.orderNumber} (${release.guillotineName} + ${release.pressBrakeName} / ${release.toolName}).`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function planOrderOperations(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  order: SalesOrder,
  assignedLotCode: string
): Promise<void> {
  if (!order.technicalRelease) {
    throw new Error('Bloqueado: no se puede planificar ni cortar sin liberación técnica vigente.');
  }
  const path = `tenants/${tenantId}/orders/${order.id}`;
  try {
    const batch = writeBatch(db);
    const nextCut: CutOperationData = {
      ...(order.cutOp || {
        plannedLengthMm: order.reservedLengthMm || 0,
        actualLengthConsumedMm: 0,
        actualLongitudinalCuts: 0,
        actualTransverseCuts: 0,
        conformingQty: 0,
        rejectedQty: 0,
        remnantWidthMm: 0,
        remnantLocation: '',
        operatorEmail: '',
        notes: '',
      }),
      status: 'READY',
      assignedLotCode,
    };
    const nextBend: BendOperationData = {
      ...(order.bendOp || {
        firstPieceVerified: false,
        measuredAngleDeg: null,
        conformingQty: 0,
        rejectedQty: 0,
        reworkQty: 0,
        operatorEmail: '',
        notes: '',
      }),
      status: 'QUEUED', // Bending stays QUEUED until cutting is DONE!
    };
    batch.update(doc(db, 'tenants', tenantId, 'orders', order.id), {
      status: 'PLANNED' as OrderStatus,
      cutOp: nextCut,
      bendOp: nextBend,
      updatedAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
      id: audId,
      tenantId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'ORDER_PLANNED',
      entityType: 'order',
      entityId: order.id,
      revision: order.revision,
      summary: `Pedido ${order.orderNumber} planificado en lote ${assignedLotCode}. Corte listo (READY).`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateCutExecution(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  order: SalesOrder,
  cutOp: CutOperationData
): Promise<void> {
  if (!order.technicalRelease || order.superseded) {
    throw new Error('Bloqueado: la orden requiere liberación técnica vigente y no puede estar obsoleta.');
  }
  const path = `tenants/${tenantId}/orders/${order.id}`;
  try {
    const batch = writeBatch(db);
    const nextBend: BendOperationData = {
      ...(order.bendOp || {
        firstPieceVerified: false,
        measuredAngleDeg: null,
        conformingQty: 0,
        rejectedQty: 0,
        reworkQty: 0,
        operatorEmail: '',
        notes: '',
      }),
      status: cutOp.status === 'DONE' ? 'READY' : 'QUEUED',
    };
    batch.update(doc(db, 'tenants', tenantId, 'orders', order.id), {
      status: 'IN_PRODUCTION' as OrderStatus,
      cutOp,
      bendOp: nextBend,
      updatedAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
      id: audId,
      tenantId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'CUT_OP_UPDATED',
      entityType: 'order',
      entityId: order.id,
      revision: order.revision,
      summary: `Corte ${order.orderNumber}: ${cutOp.status} · ${cutOp.conformingQty} conformes, ${cutOp.rejectedQty} rechazadas, consumo ${cutOp.actualLengthConsumedMm} mm.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateBendExecution(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  order: SalesOrder,
  bendOp: BendOperationData
): Promise<void> {
  if (!order.technicalRelease || order.superseded) {
    throw new Error('Bloqueado: orden sin liberación técnica vigente u obsoleta.');
  }
  if (order.cutOp?.status !== 'DONE') {
    throw new Error('Bloqueado: el plegado no puede ejecutarse hasta completar la operación de corte.');
  }
  const path = `tenants/${tenantId}/orders/${order.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId, 'orders', order.id), {
      status: 'IN_PRODUCTION' as OrderStatus,
      bendOp,
      updatedAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
      id: audId,
      tenantId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'BEND_OP_UPDATED',
      entityType: 'order',
      entityId: order.id,
      revision: order.revision,
      summary: `Plegado ${order.orderNumber}: ${bendOp.status} · ${bendOp.conformingQty} conformes, ${bendOp.reworkQty} retrabajo, primera pieza ${bendOp.firstPieceVerified ? 'OK' : 'pendiente'}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordQualityInspection(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  order: SalesOrder,
  qaRecord: QualityRecordData
): Promise<void> {
  const path = `tenants/${tenantId}/orders/${order.id}`;
  const totalOrdered = order.lines.reduce((s, l) => s + l.spec.quantity, 0);
  const nextStatus: OrderStatus =
    qaRecord.approvedQty >= totalOrdered
      ? 'READY'
      : qaRecord.approvedQty > 0
      ? 'PARTIAL_READY'
      : 'HOLD';

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId, 'orders', order.id), {
      status: nextStatus,
      qaRecord,
      updatedAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
      id: audId,
      tenantId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'QUALITY_CHECK_RECORDED',
      entityType: 'order',
      entityId: order.id,
      revision: order.revision,
      summary: `Calidad ${order.orderNumber}: ${qaRecord.approvedQty} aprobadas / ${qaRecord.rejectedQty} rechazadas (${qaRecord.status}).`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordOrderDelivery(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  order: SalesOrder,
  delivery: Omit<DeliveryRecord, 'id'>
): Promise<void> {
  const approvedQty = order.qaRecord?.approvedQty ?? 0;
  const alreadyDelivered = (order.deliveries || []).reduce((s, d) => s + d.qtyDelivered, 0);
  if (delivery.qtyDelivered <= 0 || alreadyDelivered + delivery.qtyDelivered > approvedQty) {
    throw new Error(
      `No se pueden entregar ${delivery.qtyDelivered} uds: aprobadas por calidad ${approvedQty}, ya entregadas ${alreadyDelivered} (no se entregan piezas rechazadas ni sin inspección).`
    );
  }

  const totalOrdered = order.lines.reduce((s, l) => s + l.spec.quantity, 0);
  const newDeliveredTotal = alreadyDelivered + delivery.qtyDelivered;
  const nextStatus: OrderStatus =
    newDeliveredTotal >= totalOrdered ? 'DELIVERED' : 'PARTIAL_DELIVERED';

  const nextDeliveries: DeliveryRecord[] = [
    ...(order.deliveries || []),
    { ...delivery, id: makeId('rem') },
  ];

  const path = `tenants/${tenantId}/orders/${order.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId, 'orders', order.id), {
      status: nextStatus,
      deliveries: nextDeliveries,
      updatedAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
      id: audId,
      tenantId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'DELIVERY_CONFIRMED',
      entityType: 'order',
      entityId: order.id,
      revision: order.revision,
      summary: `Entrega ${order.orderNumber}: +${delivery.qtyDelivered} uds (${newDeliveredTotal}/${totalOrdered}) recibidas por ${delivery.receiverName}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function supersedeOrder(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  order: SalesOrder
): Promise<void> {
  const path = `tenants/${tenantId}/orders/${order.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId, 'orders', order.id), {
      status: 'HOLD' as OrderStatus,
      superseded: true,
      updatedAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
      id: audId,
      tenantId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'ORDER_SUPERSEDED',
      entityType: 'order',
      entityId: order.id,
      revision: order.revision,
      summary: `Orden ${order.orderNumber} R${order.revision} marcada OBSOLETA (SUPERSEDED). Requiere nueva revisión y re-aprobación.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adjustStockLot(
  tenantId: string,
  user: User,
  actorRole: RoleType,
  lot: StockLot,
  deltaLengthMm: number,
  type: StockMovement['type'],
  reason: string
): Promise<void> {
  const nextAvail = Math.max(0, lot.availableLengthMm + deltaLengthMm);
  const nextStatus = nextAvail <= 0 ? 'DEPLETED' : nextAvail < 15000 ? 'LOW' : 'AVAILABLE';
  const path = `tenants/${tenantId}/stockLots/${lot.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId, 'stockLots', lot.id), {
      availableLengthMm: nextAvail,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    const movId = makeId('mov');
    batch.set(doc(db, 'tenants', tenantId, 'stockMovements', movId), {
      id: movId,
      tenantId,
      lotId: lot.id,
      type,
      deltaLengthMm,
      actorUid: user.uid,
      reason: reason.slice(0, 240),
      createdAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenantId, 'auditEvents', audId), {
      id: audId,
      tenantId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'STOCK_ADJUSTED',
      entityType: 'stockLot',
      entityId: lot.id,
      summary: `Lote ${lot.code}: ${type} (${deltaLengthMm >= 0 ? '+' : ''}${deltaLengthMm} mm) — ${reason}.`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function publishTenantConfig(
  tenant: TenantConfig,
  user: User,
  actorRole: RoleType
): Promise<TenantConfig> {
  const nextVersion = tenant.configVersion + 1;
  const path = `tenants/${tenant.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenant.id), {
      name: tenant.name,
      plantName: tenant.plantName,
      currency: tenant.currency,
      locale: tenant.locale,
      timezone: tenant.timezone,
      configVersion: nextVersion,
      machines: tenant.machines,
      tools: tenant.tools,
      materials: tenant.materials,
      calibrations: tenant.calibrations,
      tariff: { ...tenant.tariff, version: nextVersion },
      nestingPolicy: tenant.nestingPolicy,
      updatedAt: serverTimestamp(),
    });
    const audId = makeId('aud');
    batch.set(doc(db, 'tenants', tenant.id, 'auditEvents', audId), {
      id: audId,
      tenantId: tenant.id,
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole,
      action: 'TENANT_CONFIG_PUBLISHED',
      entityType: 'tenant',
      entityId: tenant.id,
      revision: nextVersion,
      summary: `Publicada configuración v${nextVersion} para ${tenant.name} (no altera cotizaciones ni órdenes congeladas).`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return { ...tenant, configVersion: nextVersion, tariff: { ...tenant.tariff, version: nextVersion } };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateActiveTenantPreference(userId: string, tenantId: string): Promise<void> {
  const path = `users/${userId}`;
  try {
    await updateDoc(doc(db, 'users', userId), {
      activeTenantId: tenantId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Live negative security test: attempts to read a document in an unrelated foreign tenant.
 * Returns { blocked: true } when Firestore rules enforce PERMISSION_DENIED as required.
 */
export async function verifyCrossTenantIsolationLive(): Promise<{
  blocked: boolean;
  message: string;
}> {
  try {
    await getDoc(doc(db, 'tenants', 't-externo-no-autorizado', 'orders', 'ord-secreto-001'));
    return {
      blocked: false,
      message: 'ALERTA: la lectura no fue bloqueada por las reglas.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      blocked: msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient'),
      message: `Aislamiento verificado por Firestore Rules: ${msg}`,
    };
  }
}
