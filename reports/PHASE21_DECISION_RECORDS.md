# Phase 2.1 — Decision records

**PASS (disposable):** the evidence endpoint persists its tenant ID, request ID, classified question, evidence and fingerprint, model/backend identity, restricted validated recommendations, validation status, missing information and pending human approval in the existing JSON decision record. The database supplies the decision ID and creation timestamp; the worker atomically writes the creation event and audit entry. Tests retrieve the record for the creating tenant and confirm another tenant sees null.

**PENDING:** production database verification, independent review of append-only grants and asynchronous authorization, richer structured risks/assumptions, and new-path cancellation/revocation race tests. The current restricted output uses empty risk and assumption arrays; it does not imply those items have been analyzed. Approval/rejection remain disabled.
