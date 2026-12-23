# Phase 1.3.1 Entra readiness plan

**Goal:** Prepare strict Entra configuration and active human mappings while keeping review routes and database privileges disabled.

**Architecture:** A separate strict parser validates tenant-specific issuer, API client/audience, proposed scope, JWKS and trusted internal tenant/mapping policy. The isolated JOSE verifier requires an administrator-active approver mapping and a trusted active-account callback on every verification; future live integration must revalidate the authoritative account and permission in the review transaction. Public review routes only return disabled responses and never call the verifier or database. Existing S, finance and service-authentication behavior remains intact.

- [x] Add failing tests for inconsistent issuer/audience/client/scope/JWKS configuration, absent setup and attempted enablement.
- [x] Implement a frozen fail-closed readiness configuration parser and run the tests.
- [x] Add failing synthetic tests for inactive/revoked mappings, role changes, disabled internal accounts and unavailable account-status checks; implement fail-closed verification.
- [x] Add explicit disabled review endpoints and tests proving they cannot invoke human actions; retain the review table's no-grant policy.
- [x] Run the full regression and disposable PostgreSQL security tests; document provisioning requirements and remaining security gates.
