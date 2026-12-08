# Feodalebi Security Specification (Phase 0 — Payload-First TDD)

## Data Invariants
1. **Default Deny**: All unspecified paths are denied by default.
2. **Admin-Only World Map & Config**: Only verified admin (`gabashidze99@gmail.com` with `email_verified == true`) may create, update, or delete `/worldMaps/{mapId}`, `/worldMaps/{mapId}/elements/{elementId}`, or `/gameConfig/{configId}`.
3. **Owner-Only Profiles**: `/users/{userId}` contains no email/PII and is strictly readable and writable only by `request.auth.uid == userId` with verified email.
4. **Master Gate Integrity**: Creating `/worldMaps/{mapId}/elements/{elementId}` requires the parent `/worldMaps/{mapId}` document to exist.
5. **Temporal & Field Integrity**: `createdAt` is strictly `request.time` on create and immutable on update; `updatedAt` is strictly `request.time` on create and update; shadow/ghost fields are rejected via `hasAll` + `hasOnly` and `affectedKeys().hasOnly(...)`.

## Dirty Dozen Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read of worldMaps/main**: `{ auth: null, op: "get", path: "/worldMaps/main" }`
2. **Non-admin player writing permanent map element**: `{ auth: { uid: "p1", email: "other@example.com", email_verified: true }, op: "create", path: "/worldMaps/main/elements/el_1" }`
3. **Unverified email admin spoofing**: `{ auth: { uid: "spoof", email: "gabashidze99@gmail.com", email_verified: false }, op: "update", path: "/gameConfig/live" }`
4. **Non-admin player modifying gameConfig/live**: `{ auth: { uid: "p1", email: "other@example.com", email_verified: true }, op: "update", path: "/gameConfig/live" }`
5. **Shadow field injection on user profile**: `{ auth: { uid: "p1", email_verified: true }, op: "create", path: "/users/p1", data: { uid: "p1", displayName: "A", houseColor: "#9E2A2B", isAdmin: true } }`
6. **Cross-user profile read (PII/isolation check)**: `{ auth: { uid: "p1", email_verified: true }, op: "get", path: "/users/p2" }`
7. **Identity spoofing on profile create**: `{ auth: { uid: "p1", email_verified: true }, op: "create", path: "/users/p1", data: { uid: "p2", displayName: "Spoof", houseColor: "#9E2A2B" } }`
8. **Orphaned element without parent worldMap**: `{ auth: admin, op: "create", path: "/worldMaps/nonexistent/elements/el_1" }`
9. **ID poisoning with invalid chars/length**: `{ auth: admin, op: "create", path: "/worldMaps/main/elements/bad$id!!.." }`
10. **Client-forged createdAt timestamp**: `{ auth: admin, op: "create", path: "/worldMaps/main", data: { createdAt: "2020-01-01T00:00:00Z" } }`
11. **Mutating immutable createdAt on update**: `{ auth: admin, op: "update", path: "/worldMaps/main/elements/el_1", data: { createdAt: "new_time" } }`
12. **Value poisoning on element coordinates (string instead of number)**: `{ auth: admin, op: "update", path: "/worldMaps/main/elements/el_1", data: { gridX: "9999999" } }`
