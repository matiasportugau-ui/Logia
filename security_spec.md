# Security Specification — BMC Plegados Firestore Rules

## 1. Core Data Invariants
1. **Strict Tenant Isolation**: No user may read, list, create, update, or delete any document under `/tenants/{tenantId}/...` unless they have an active membership document at `/tenants/{tenantId}/members/{request.auth.uid}` (or are the verified platform admin).
2. **Verified Email Gate**: All authenticated writes require `request.auth.token.email_verified == true`.
3. **Immutable Audit & Stock Ledger**: Documents in `/tenants/{tenantId}/stockMovements` and `/tenants/{tenantId}/auditEvents` are strictly append-only (`allow update, delete: if false`).
4. **Immutable Frozen Quote Snapshots**: Once a quote reaches terminal state (`ACCEPTED`, `REJECTED`, `EXPIRED`, `SUPERSEDED`), non-admin updates are blocked; pricing snapshots and `ownerUid` are immutable.
5. **Production State Ordering**: Orders cannot jump directly from `PENDING_TECHNICAL` to `DELIVERED` without valid transitions and explicit `affectedKeys().hasOnly(...)` action gates.
6. **PII Isolation**: `/users/{userId}` is strictly owner-only (`request.auth.uid == userId`).
7. **ID Poisoning & Size Guard**: Every document ID path variable on single-doc operations matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string and list field has explicit upper size bounds.
8. **Server Timestamps**: `createdAt` on create and `updatedAt` on update MUST equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-Tenant Read**: Authenticated member of Tenant A attempts `get` on `/tenants/tenant-b/orders/ord-1`.
2. **Cross-Tenant List Scraping**: Authenticated user queries `/tenants/tenant-b/quotes` without membership.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create a profile or spoof admin email.
4. **Shadow Field Injection**: Member updates a quote adding ghost field `isApprovedBypass: true`.
5. **Owner Spoofing**: User creates a profile setting `ownerUid` to another user's UID.
6. **Self-Role Escalation**: Non-admin member updates `/tenants/{tenantId}/members/{uid}` to set `role: "tenant_admin"`.
7. **Immutable Ledger Tampering**: User attempts `update` or `delete` on `/tenants/{tenantId}/auditEvents/{eventId}`.
8. **Stock Ledger Tampering**: User attempts `delete` on `/tenants/{tenantId}/stockMovements/{movementId}`.
9. **Terminal Quote Mutation**: User attempts to edit `totals` on a quote with `status: "ACCEPTED"`.
10. **ID Poisoning**: Attacker writes document with 1500-character ID or invalid characters `../../other`.
11. **Value Poisoning**: User updates `status` with a boolean or 200KB string instead of allowed enum string.
12. **Client Timestamp Forgery**: User submits `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
