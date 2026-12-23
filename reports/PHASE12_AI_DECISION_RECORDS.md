# AI decision records

Overall **PENDING**: tenant-scoped creation and retrieval are implemented and tested; human approval/rejection requires the selected external identity provider, whose issuer, audience and trust boundary are not yet configured. Service API keys do not establish a verified human identity, so approval/rejection is disabled. This is not production acceptance.

## Implemented

- **PASS**: An authenticated analyst can call `POST /api/v1/neurx/analyze`; after successful inference, S dispatches a fixed database-worker operation and returns a decision ID. The server supplies the tenant and immutable service principal. It reauthorizes before persistence; a key revoked during inference cannot persist the result.
- **PASS**: `decisions.history` retrieves a decision and its creation events only in the configured tenant. Forged principal fields are rejected. Creation and reads generate database audit events with the service principal. Records and events are append-only for the runtime role; creation, event and audit insert share one transaction.
- **PASS**: Stored metadata includes tenant, service principal, request ID, question, model/backend, source references and metrics, AI analysis, empty recommendation/risk/assumption arrays, missing-information notices, pending human-approval state, database timestamps and event history. Caller-provided metrics and references are explicitly marked unverified; verified facts and deterministic-calculation lists are empty. AI text is labelled as AI analysis.
- **PASS**: Migration `database/migrations/003_decision_events.sql`, RLS, least-privilege grants, and destructive rollback procedure `database/rollback/003_decision_events.sql` were exercised only against disposable PostgreSQL. Rollback deletes event history and requires an authorized operator backup/maintenance procedure.
- **PASS**: `make verify` exercises the schema, role ownership rejection, worker creation/retrieval, tenant isolation, transaction rollback, HTTP integration, actor-forgery rejection and revocation during inference. The HTTP test uses a protocol stub for inference and does not establish real decision inference.

## Remaining

- **BLOCKED**: Human approval/rejection until the external provider's issuer, audience/client ID and trusted verification boundary are supplied and implemented. No current endpoint records an authenticated human action.
- **PENDING**: Independent security review, production operations and retention policy; retrieval is currently by decision ID, not a paginated decision list. Application log events are not a substitute for durable approval audit.
- **NOT RUN**: Real-model decision analysis persisted against a database; real mission-phrase inference is separately documented in `PHASE12_NATIVE_NEURX_INTEGRATION.md`.
