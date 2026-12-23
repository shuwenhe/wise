# Financial analytics acceptance

**PASS**: `make test-finance` and `make verify` completed using disposable PostgreSQL and synthetic fixtures. Revenue, cost, gross calculations, eight KPI entries, monthly comparisons, zero/negative baseline, missing data, currency mismatch, authenticated access and tenant isolation were exercised. Decimal tests include 500 positive and 500 signed differential cases in addition to 500 standalone subtraction cases in `make verify`.

Financial calculations run in S; PostgreSQL access is scoped to the configured tenant with RLS. KPI metadata identifies period, source tables, calculation timestamp and data quality. Gross KPIs mark missing cost-of-goods-sold classification; unsupported net profit, receivables and cash flow are reported unavailable rather than invented. Monthly comparisons use a consistent transaction snapshot.

**PENDING**: additional analytics requiring actual supported sources or accounting policies. **NOT RUN**: production-data validation. These tests do not establish financial-statement or regulatory correctness.

Final-completion mission regression: **PASS** under `make verify` with the decision-record migration also applied. The synthetic local finance sample recorded 10 requests (minimum 13.66 ms, median 16.36 ms, maximum 22.46 ms); this is not a production performance benchmark.
