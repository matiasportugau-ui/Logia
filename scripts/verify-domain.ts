import assert from 'node:assert/strict';
import {
  solveProfileGeometry,
  mirrorProfileSpec,
  invertProfileSpec,
} from '../src/domain/geometry.ts';
import { evaluateFabricability } from '../src/domain/fabrication.ts';
import { computeCutPlan, calculateProfilePrice } from '../src/domain/nestingAndPricing.ts';
import {
  PROFILE_TEMPLATES,
  buildDemoTenantA,
  buildDemoTenantB,
} from '../src/domain/templates.ts';
import type { ProfileSpec } from '../src/domain/types.ts';

function assertClose(actual: number, expected: number, tol: number, label: string) {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual} (diff=${diff})`
  );
}

console.log('--- BMC Plegados: Golden Domain Invariants Verification ---');

const { tenant: tenantA } = buildDemoTenantA('t-verify-a', 'uid-verify');
const { tenant: tenantB } = buildDemoTenantB('t-verify-b', 'uid-verify');
const galv100 = tenantA.materials.find((m) => m.id === 'sku-galv-100')!;

// 1. Golden U-profile tangent fixture (AC02 / AC03)
// segments 50/100/50, turns +90/+90, t=1, Ri=1, K=0.40, L=2000, Q=10
const uSpec: ProfileSpec = PROFILE_TEMPLATES.find((t) => t.id === 'tpl-u-channel')!.spec;
const uGeo = solveProfileGeometry(uSpec, galv100, tenantA.calibrations);
assert.equal(uGeo.valid, true, 'U-profile should be valid');
assert.equal(uGeo.bends.length, 2);
assertClose(uGeo.bends[0].bendAllowanceMm, 2.1991148575, 1e-6, 'U-profile BA[0]');
assertClose(uGeo.bends[1].bendAllowanceMm, 2.1991148575, 1e-6, 'U-profile BA[1]');
assertClose(uGeo.flatWidthMm, 204.398229715, 1e-6, 'U-profile W_flat');
assertClose(uGeo.netAreaTotalM2, 4.0879645943, 1e-7, 'U-profile A_net (L=2000, Q=10)');
console.log('[PASS] AC02/03 U-profile tangent W_flat=204.398230 mm, A_net=4.087965 m²');

// 2. Golden L-profile exterior fixture (AC02)
// exterior 50/100, +90, t=1, Ri=1, K=0.40 -> OSSB=2, BD=1.8008851425, W_flat=148.1991148575
const lSpec: ProfileSpec = {
  ...PROFILE_TEMPLATES.find((t) => t.id === 'tpl-l-angle')!.spec,
  lengthMm: 2000,
  quantity: 1,
};
const lGeo = solveProfileGeometry(lSpec, galv100, tenantA.calibrations);
assert.equal(lGeo.valid, true, 'L-profile should be valid');
assertClose(lGeo.bends[0].ossbMm, 2.0, 1e-6, 'L-profile OSSB');
assertClose(lGeo.bends[0].bendDeductionMm, 1.8008851425, 1e-6, 'L-profile BD');
assertClose(lGeo.flatWidthMm, 148.1991148575, 1e-6, 'L-profile W_flat exterior');
console.log('[PASS] AC02 L-profile exterior OSSB=2.0, BD=1.800885, W_flat=148.199115 mm');

// 3. Signed turn -45° -> interior 135°, mirror & invert invariance (AC02)
const babetaSpec = PROFILE_TEMPLATES.find((t) => t.id === 'tpl-babeta-vierteaguas')!.spec;
const babetaMat = tenantA.materials.find((m) => m.id === babetaSpec.materialSkuId)!;
const babetaGeo = solveProfileGeometry(babetaSpec, babetaMat, tenantA.calibrations);
assert.equal(babetaGeo.valid, true, 'Babeta should be valid');
assertClose(babetaGeo.bends[2].turnDeg, -45, 1e-6, 'Babeta turnDeg=-45');
assertClose(babetaGeo.bends[2].interiorAngleDeg, 135, 1e-6, 'Babeta interiorAngle=135');

const mirroredGeo = solveProfileGeometry(
  mirrorProfileSpec(babetaSpec),
  babetaMat,
  tenantA.calibrations
);
assertClose(mirroredGeo.flatWidthMm, babetaGeo.flatWidthMm, 1e-6, 'Mirror preserves W_flat');
assertClose(mirroredGeo.netAreaTotalM2, babetaGeo.netAreaTotalM2, 1e-7, 'Mirror preserves A_net');

const invertedGeo = solveProfileGeometry(
  invertProfileSpec(babetaSpec),
  babetaMat,
  tenantA.calibrations
);
assertClose(invertedGeo.flatWidthMm, babetaGeo.flatWidthMm, 1e-6, 'Invert preserves W_flat');
assertClose(invertedGeo.netAreaTotalM2, babetaGeo.netAreaTotalM2, 1e-7, 'Invert preserves A_net');
console.log('[PASS] AC02 Signed -45° -> 135° interior, mirror & invert invariance');

// 4. Invalid geometries blocked (AC04)
const invalidCases: Array<{ name: string; spec: ProfileSpec }> = [
  {
    name: 'negative segment',
    spec: { ...uSpec, segments: [{ id: 's1', lengthMm: -10 }, { id: 's2', lengthMm: 50 }, { id: 's3', lengthMm: 50 }] },
  },
  {
    name: 'NaN length',
    spec: { ...uSpec, lengthMm: Number.NaN },
  },
  {
    name: '180° hem turn',
    spec: { ...lSpec, bends: [{ id: 'b1', turnDeg: 180, innerRadiusMm: 1 }] },
  },
  {
    name: '0° collinear turn',
    spec: { ...lSpec, bends: [{ id: 'b1', turnDeg: 0, innerRadiusMm: 1 }] },
  },
  {
    name: 'overlapping radius retreat',
    spec: {
      ...uSpec,
      measurementMode: 'exterior',
      segments: [{ id: 's1', lengthMm: 50 }, { id: 's2', lengthMm: 2 }, { id: 's3', lengthMm: 50 }],
      bends: [{ id: 'b1', turnDeg: 90, innerRadiusMm: 5 }, { id: 'b2', turnDeg: 90, innerRadiusMm: 5 }],
    },
  },
  {
    name: 'self-intersection',
    spec: {
      ...uSpec,
      segments: [
        { id: 's1', lengthMm: 100 },
        { id: 's2', lengthMm: 40 },
        { id: 's3', lengthMm: 60 },
        { id: 's4', lengthMm: 80 },
      ],
      bends: [
        { id: 'b1', turnDeg: 90, innerRadiusMm: 1 },
        { id: 'b2', turnDeg: 90, innerRadiusMm: 1 },
        { id: 'b3', turnDeg: 90, innerRadiusMm: 1 },
      ],
    },
  },
];

for (const tc of invalidCases) {
  const g = solveProfileGeometry(tc.spec, galv100, tenantA.calibrations);
  assert.equal(g.valid, false, `Invalid case "${tc.name}" must be valid=false`);
  const f = evaluateFabricability(tc.spec, g, tenantA, galv100);
  assert.equal(f.status, 'BLOCK', `Invalid case "${tc.name}" must yield BLOCK`);
  const cp = computeCutPlan(tc.name, tc.spec, g, tenantA.nestingPolicy);
  const pr = calculateProfilePrice(tc.spec, g, cp, f, tenantA.tariff, galv100);
  assert.equal(pr.isFirmPrice, false, `Invalid case "${tc.name}" must not be firm price`);
}
console.log('[PASS] AC04 All 6 invalid geometry edge cases strictly BLOCKed');

// 5. Machine length screening 2440 PASS vs 2441 BLOCK on Tenant A, REVIEW on Tenant B (AC05/AC10)
const spec2440: ProfileSpec = { ...uSpec, lengthMm: 2440 };
const geo2440 = solveProfileGeometry(spec2440, galv100, tenantA.calibrations);
const fab2440A = evaluateFabricability(spec2440, geo2440, tenantA, galv100);
assert.equal(fab2440A.status, 'PASS', '2440 mm on Tenant A should PASS screening');
assert.equal(fab2440A.requiresTechnicalRelease, true, 'Technical release is mandatory');

const spec2441: ProfileSpec = { ...uSpec, lengthMm: 2441 };
const geo2441 = solveProfileGeometry(spec2441, galv100, tenantA.calibrations);
const fab2441A = evaluateFabricability(spec2441, geo2441, tenantA, galv100);
assert.equal(fab2441A.status, 'BLOCK', '2441 mm on Tenant A (max 2440) must BLOCK');
assert.ok(
  fab2441A.issues.some((i) => i.code === 'FAB_LENGTH_EXCEEDS_PRESS_BRAKE'),
  'Must cite FAB_LENGTH_EXCEEDS_PRESS_BRAKE'
);

const galv100B = tenantB.materials.find((m) => m.id === 'sku-galv-100')!;
const fab2441B = evaluateFabricability(spec2441, geo2441, tenantB, galv100B);
assert.equal(
  fab2441B.status,
  'REVIEW',
  '2441 mm on Tenant B (3000 mm press brake, unverified load table) should be REVIEW, not BLOCK or PASS'
);
assert.ok(
  fab2441B.issues.some((i) => i.code === 'FAB_LOAD_TABLE_UNVERIFIED'),
  'Tenant B must flag FAB_LOAD_TABLE_UNVERIFIED'
);
console.log('[PASS] AC05/10 2440 mm PASS (Tenant A), 2441 mm BLOCK (Tenant A) vs REVIEW (Tenant B)');

// 6. 1D FFD Nesting golden fixture (AC06)
// W_flat=204.398229715, coil=1220, margins=0, gap=0, L=2000, Q=10
const uCutPlan = computeCutPlan('Canal U', uSpec, uGeo, tenantA.nestingPolicy);
assert.equal(uCutPlan.valid, true);
assert.equal(uCutPlan.stripsPerPanel, 5, 'Should fit 5 strips per 1220 mm panel');
assert.equal(uCutPlan.panelCount, 2, 'Q=10 should take 2 panels');
assertClose(uCutPlan.grossAreaM2, 4.88, 1e-6, 'Gross area = 4.88 m²');
assertClose(uCutPlan.geometricRemnantAreaM2, 0.7920354057, 1e-6, 'Remnant area = 0.7920354 m²');
assert.equal(uCutPlan.physicalLongitudinalCuts, 10, '10 physical longitudinal cuts');
assert.equal(uCutPlan.billedLongitudinalCuts, 10, '10 billed longitudinal cuts');
console.log('[PASS] AC06 FFD Nesting: 2 panels × 5 strips, gross=4.88 m², remnant=0.792035 m², 10 cuts');

// 7. Pricing golden fixtures: Net vs Gross (AC07)
const fabU = evaluateFabricability(uSpec, uGeo, tenantA, galv100);
const priceNet = calculateProfilePrice(uSpec, uGeo, uCutPlan, fabU, tenantA.tariff, galv100);
assertClose(priceNet.totalAmount, 7705.56, 1e-6, 'Net Area price must equal 7705.56 UYU');
assert.equal(priceNet.isFirmPrice, true, 'PASS + stock ok => Firm DEMO price');

const grossTariff = { ...tenantA.tariff, billingAreaPolicy: 'gross_panel' as const };
const priceGross = calculateProfilePrice(uSpec, uGeo, uCutPlan, fabU, grossTariff, galv100);
assertClose(priceGross.totalAmount, 8656.0, 1e-6, 'Gross Area price must equal 8656.00 UYU');
console.log('[PASS] AC07 Pricing: Net = 7705.56 UYU, Gross = 8656.00 UYU');

console.log('--- ALL GOLDEN DOMAIN INVARIANTS PASSED ---');
