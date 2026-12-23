# Phase 1.3 external identity implementation plan

**Goal:** Verify delegated Entra access tokens and bind verified people to existing WISE tenant identities before any human action is enabled.

**Architecture:** Keep service-key authentication unchanged. Implement an isolated Entra verifier using an established JWT library, pinned tenant-specific discovery and JWKS, exact issuer/audience, RS256, delegated scope and client allowlists, and a protected explicit (tenant, oid, subject) mapping. Configuration absence or any lookup failure fails closed. Human approval remains disabled until the real issuer/audience/mappings are configured, every required security test passes, and the transactional decision transition is implemented.

**Constraints:** Never infer identifiers from unverified tokens; never log credentials; preserve existing edits; no real cloud provisioning or deployment; isolate mock tokens from production evidence.

- [x] Discover local identity configuration without printing secrets.
- [x] Test malformed, wrong-claim, signature, tenant, identity, permission, rotation and failure cases with synthetic keys.
- [x] Implement bounded tenant-specific discovery and signature verification using a maintained library.
- [ ] Design and test atomic tenant-scoped decision transitions and append-only human audit before enabling any route.
- [ ] Run security and existing regression suites; write all requested status reports with explicit live-configuration blockers.
