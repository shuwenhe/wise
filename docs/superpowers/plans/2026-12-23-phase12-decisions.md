# Phase 1.2 decision records implementation plan

**Goal:** Persist tenant-scoped AI decision records and auditable history without treating service credentials as proof of human identity.

**Architecture:** Preserve the S runtime as the business boundary and the existing private fixed-operation PostgreSQL worker. Add an append-only, RLS-protected event table and minimum database grants, validate and send decision operations via S, and attach immutable service principal context at the HTTP boundary. Human approval remains disabled until an external identity provider and verified human identity boundary are configured. No client-supplied identity or unverified metrics may be represented as verified.

**Tech stack:** S runtime, Node HTTP/DB transport, PostgreSQL, disposable database tests.

**Constraints:** Preserve all pre-existing changes; no production data or credential exposure; use atomic record/event/audit transactions; no unapproved commits; explicit distinction between supplied facts, deterministic calculations, AI output and human actions.

## Work

- [x] Test and add deterministic migration/rollback and tenant-scoped append-only record and history storage.
- [x] Test and add fixed DB worker operations, bounded validation, correlation and transactional audit.
- [x] Test and add S-native record create/retrieval dispatch with immutable authenticated principal context.
- [x] Integrate the existing AI analysis route with persistence; preserve user-supplied metrics as unverified, enforce fail-closed persistence and reauthorization.
- [ ] Implement verified external human identity and approval/rejection only when the issuer, audience and trust boundary are known; otherwise remain disabled.
- [x] Run disposable PostgreSQL, RLS, authorization, runtime and regression tests and report gaps.

**Review focus:** Tenant substitution, forged principal, revoked/expired key at dispatch, SQL injection or oversized input, duplicate IDs, transaction rollback, inaccessible records, forged human approval, unsupported provenance claims, error and secret redaction.
