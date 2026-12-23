# Phase 2 — Business data audit

Status: **PARTIAL / BLOCKED**. The checked-in PostgreSQL migrations and application role were inspected. The local WISE service configuration contains no database connection; therefore the live PostgreSQL schema, data availability, freshness and classifications have not been verified. No customer data was inspected or invented. Migrations are evidence of intended schema, not evidence of deployed schema or business facts.

| Subject | Source in migrations | Assessment |
| --- | --- | --- |
| Revenue | `wise.financial_transactions`, `kind = revenue` | Labelled amounts by date and currency; recognition policy and completeness unknown. |
| Costs | Same table, `kind = cost` | Generic label only; cannot identify cost of goods sold or operating expenses. |
| Gross margin and operating expenses | No account classification | BLOCKED until chart of accounts and accounting policies identify COGS and operating expenses. |
| Cash flow | No cash movements or payment status | BLOCKED. Transactions cannot be assumed to be cash receipts or payments. |
| Receivables and payables aging | No open invoice, due date, balance or settlement schema | BLOCKED. |
| Sales | `wise.sales_orders` | Orders have amounts, customers, dates and currency; fulfillment, recognition and payment cannot be inferred. |
| Customers | `wise.customers` | Record creation exists; it does not by itself establish customer acquisition or active customer growth. |
| Products | `wise.products` | Product identities and names; no product sales attribution established here. |
| Operational metrics | `wise.inventory_movements` | Movements and quantities exist, but units and business interpretation require confirmation. |
| Budget | No budget source in migrations | BLOCKED. |
| Decisions | `wise.decision_records`, `wise.decision_events`, `wise.audit_logs` | Tenant-scoped storage and audit structures exist; prior AI input is explicitly unverified. |

References: `database/migrations/001_initial.sql` through `004_human_reviews.sql`, `database/roles/wise_app.sql`, `src/s/business/kpi.s`, `src/s/business/compare.s`. The application role has restricted access; availability must be checked using an authorized read-only live catalog inspection before onboarding a business.
