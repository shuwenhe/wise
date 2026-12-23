# Database API

`POST /api/v1/rpc` supports the existing `health.check` and the development-stage `finance.gross_profit` method:

```json
{"id":"finance-001","method":"finance.gross_profit","params":{"period":"2026-12"}}
```

The only accepted finance parameter is a literal `period` string in `YYYY-MM` format; client `company_id` or any other parameter is rejected. Tenant identity comes from server-side `WISE_TENANT_ID`, a lowercase UUID; missing or malformed identity fails closed. `WISE_CURRENCY` is an uppercase three-letter currency, default `CNY`; a period containing any other currency fails rather than combining currencies. A database URL must be supplied to the adapter as `WISE_DATABASE_URL`. The endpoint operates as a trusted **single-tenant service**. In the default API-key mode, callers must authenticate using an authorized key bound to the configured tenant; the key principal is a service identity, not proof of an individual human. The listener remains loopback-only. Explicit development authentication is for isolated testing only.

The response includes exact two-decimal `revenue`, `cost`, `gross_profit`, `gross_margin`, `period`, `currency`, `tenant_verified`, `transaction_count`, and `source_transaction_ids`. Gross margin is `(revenue-cost)/revenue*100`, rounded to two decimal percentage places half away from zero. Gross margin is JSON `null` when revenue is zero. Amounts and margin are strings; no binary floating point is used by S. Signed revenue and cost adjustments are supported by migration 002. The worker returns at most 500 source rows; a larger period fails instead of returning an incomplete total. Decimal input has at most 18 integer digits and two fractional digits; totals are bounded to 24 cent digits, and overflow fails closed. Errors do not expose SQL or credentials.

The original `finance-decimal` standalone proof remains available. Its prior, narrower two-input behavior is independent of the runtime's newer financial engine.

## Decision analysis and history

With API-key authentication, the `analyst` role can submit `POST /api/v1/neurx/analyze` with `question`, optional `request_id`, `metrics`, and `source_data_references`. After successful inference WISE persists a decision and returns `result.decision_id`. `WISE_DATABASE_URL` and migration 003 are required. A model success without successful persistence is returned as an error, not as a durable decision.

Use `POST /api/v1/rpc` with `{"id":"read-1","method":"decisions.history","params":{"decision_id":"<uuid>"}}` to retrieve its record and creation history within the configured tenant. The server supplies the authenticated service principal; a client cannot supply `_wise_principal`. A missing or cross-tenant ID returns a null record. The original user-provided references and metrics are labelled unverified, verified-fact and deterministic-calculation lists are empty, and the AI output is not a human decision. Human approval and rejection are disabled until the selected external identity provider is configured and verified.
