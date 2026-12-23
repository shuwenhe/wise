# Phase 1.3 audit integrity

**PASS — disposable database scope:** Migration 004 adds a separate RLS-protected `wise.decision_human_reviews` table with a single terminal review per tenant/decision, foreign keys to the tenant's decision and internal user, external issuer/subject, action, reason, request ID, human role, authorization result and timestamp. A security-invoker trigger writes the corresponding audit event in the same transaction. The tested disposable role has INSERT/SELECT only, not UPDATE/DELETE. Rejection without a nonblank reason fails; rollback removes both review and audit; original AI payload remains unchanged.

The table has no runtime-role grant, and no human actions are reachable through WISE. Test inserts use synthetic identities and an isolated test role, so they are not evidence of real human attribution. No existing AI recommendations or service-principal audit history are overwritten.

**PENDING:** Verified human identity and trusted role binding, read/history integration, independent verification of audit durability and retention, end-to-end atomic authorization/decision transitions, and operational review of migration/rollback. `database/rollback/004_human_reviews.sql` is destructive and must only be used with an authorized backup and maintenance procedure.
