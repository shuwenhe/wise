# Phase 2.1 — Financial regression

**PASS (synthetic, disposable PostgreSQL):** `make verify` passed after the changes. The comparison regression covers revenue across months and year boundaries, multiple entries and reversal, missing previous period, zero and negative prior baselines, mismatched currency, and cross-tenant isolation in the wider suite. New cost-only fixtures cover two populated months, multiple entries including a reversal, cost changes and growth, and confirm absent revenue remains null. The S calculation now tracks revenue presence separately from total row count. Existing tests cover missing cost in one period.

**PENDING:** targeted coverage for an empty current period, all invalid month variants, distinct cost zero/negative baselines, and richer category-specific cross-tenant cases. A null is not evidence that no business activity occurred: completeness is unknown. Generic costs are not classified as COGS or operating expenses.

The first two full-suite attempts failed because disposable PostgreSQL's socket readiness probe could report ready before initialization completed. Tests now wait for the final TCP listener; the final `make verify` passed. A previous uncommitted `src/s/main.s` trailing blank line remains reported by `git diff --check` and was preserved.
