# Phase 2 — Financial analytics

Status: **PARTIAL**. `analytics.compare_periods` now also returns labelled cost totals, cost change and percentage change calculated in S using decimal arithmetic. No cost records in a period produce `null`, not zero. Zero and negative baselines do not yield a percentage. Costs remain unclassified and cannot be presented as COGS or operating expenses. Source IDs, periods, currency and snapshot time come from the existing comparison response.

**PASS:** `make test-finance` and `make verify` against disposable PostgreSQL; the added regression checks a current cost of 90000.00 and a missing prior cost. The test fixtures are synthetic, not business data. Existing tests cover revenue comparisons, exact decimal arithmetic, tenant isolation and several baseline cases.

**NOT COMPLETE:** dedicated cost comparisons for both populated periods and boundary cases need more regression coverage; trend series and anomaly detection have not been implemented. Cash flow, receivables/payables aging, budget versus actual, operating expenses and classified gross margin require sources and accounting policy absent from the audited migrations. Existing legacy gross-profit endpoints must not be represented as classified gross profit without verifying COGS.
