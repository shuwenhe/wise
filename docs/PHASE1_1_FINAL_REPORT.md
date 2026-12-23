# WISE Phase 1.1.1 — database runtime and trusted tenant

The development-stage single-tenant HTTP → S → PostgreSQL worker → S finance path works in the recorded disposable-database tests. This is not a production-readiness or independent security certification. All listed acceptance criteria below pass for the explicitly tested scope; the S-side lifecycle/timeout requirement has the important supervision limitation described below.

## Implementation and trust boundary

The HTTP adapter starts one S process and one Node.js `pg` worker, connected by an inherited private duplex pipe. It strips database and other ambient credentials from the S process environment. S validates `WISE_TENANT_ID`, rejects unexpected finance request fields and client-supplied tenant selectors, validates the period, assigns worker request IDs, checks correlation and bounded responses, orchestrates BEGIN/tenant setting/query/audit/COMMIT or rollback, performs exact signed-decimal addition, subtraction and margin calculation, and constructs the response. The worker uses only fixed parameterized SQL, one connection and at most 500 rows; it performs no financial aggregation. This is IPC, not direct FFI.

`database/migrations/002_financial_adjustments.sql` permits signed adjustments while retaining an exact two-decimal constraint; `database/roles/wise_app.sql` defines the limited NOLOGIN role. The worker checks and refuses superusers, BYPASSRLS roles, privileged-role members and members of financial/audit table owners. PostgreSQL tenant context is transaction-local `wise.tenant_id`; audit rows record the tenant and reporting period. A configured, valid but nonexistent tenant fails when audit insertion is rejected and the transaction rolls back.

The configured service identity authorizes the tenant, not an individual HTTP user. The local HTTP listener has no user authentication: every caller with access can request the configured tenant's information. PostgreSQL custom settings alone do not authenticate tenants, and no arbitrary-SQL interface must be exposed. Protect the host, adapter environment, database credentials and listener; independent security review is required before deployment.

## Acceptance criteria

| Criterion | Status | Evidence and scope |
|---|---|---|
| S runtime communicates with PostgreSQL worker | PASS | Private inherited fd; real end-to-end test; mismatched worker ID fails closed |
| PostgreSQL queries execute | PASS | `tests/db/worker.test.js`, disposable PostgreSQL 16.16 |
| Parameterized SQL | PASS | Fixed `pg` named/parameterized query and audit; psql prepared-value test; injection-shaped period rejected |
| Transactions | PASS for tested paths | Real BEGIN/COMMIT/ROLLBACK, tenant reuse, query timeout and recovery, HTTP deadline rollback |
| Trusted tenant identity | PASS for configured single-tenant model | Missing/malformed/nonexistent tenant and client-selected tenant rejected; not per-user authentication |
| PostgreSQL RLS | PASS for tested paths | Cross-tenant SELECT/INSERT/UPDATE/DELETE, unset context, reuse and composite foreign keys; restricted application role checked |
| Monetary precision | PASS for supported bounds | PostgreSQL NUMERIC strings, fractional-cent rejection, 1,000 independent BigInt differential profit/margin cases plus boundaries |
| Gross profit calculated in S | PASS | S signed decimal operations and end-to-end response; zero revenue produces null margin |
| `finance.gross_profit` end-to-end | PASS | 150000.00 revenue, 90000.00 cost, 60000.00 profit, 40.00 margin; negative adjustment, empty period, other tenant isolation, audit and worker restart |
| Phase 1.0/1.0.1 regressions | PASS | `make verify` ran all existing runtime, parser, queue, timeout and 10/50/100-client tests |
| Reproducible complete suite | PASS in this environment | `make clean && make verify`, with S compiler, Node/npm, Docker and access to the pinned PostgreSQL image; raw [verification log](phase1_1_1/verify.log) |

The full S-side worker lifecycle and standalone timeout requirement is **PARTIAL**: S orchestrates transaction operations and detects IPC failure, but the Node HTTP adapter creates/restarts the worker pair and enforces the end-to-end deadline. S uses blocking pipe reads and cannot independently impose a wall-clock timeout when run without that supervisor. PostgreSQL statement and client query timeouts are configured by the worker; the lock/rollback and HTTP timeout tests passed. This should be addressed before treating an unsupervised S process as reliable.

## Limits and operational notes

- Finance params contain exactly one literal `period`; no client company ID or additional top-level finance fields are accepted. `WISE_CURRENCY` defaults to CNY and mixed/other currencies fail rather than being combined. Gross margin rounds half away from zero to two percentage decimal places.
- A reporting period with more than 500 rows is rejected; a test exercises 500 and 501. Decimal inputs support at most 18 integer and two fractional digits, with bounded totals. These are explicit proof-of-concept bounds.
- A successful response includes the source transaction IDs and count. Audit records include tenant ID via `company_id`, action and period. Repeated client requests are not deduplicated and may create additional audit records.
- The finance worker has one connection; there is no connection pool, high-availability policy, TLS configuration policy or database restart test. Timeout/restart tests cover worker termination and blocked transactions, not every network failure. No benchmark or indefinite soak test is claimed.
- `make verify` needs network access for `npm ci` and, if not already cached, the pinned container image. The schema test uses a network-disabled container; end-to-end tests use a fresh disposable container with an ephemeral loopback-only port and disposable credentials.

## Evidence and changes

`make clean && make verify` exited 0. Tests included 1,000 independent BigInt differential finance cases, prior 500-case standalone subtraction tests, RLS tests and actual PostgreSQL timeout/recovery. `npm audit --prefix adapters/postgres --omit=dev --audit-level=high` reported zero vulnerabilities at the time of checking. Native `build/wise-server` SHA-256: `576fe8eda22eed22d09a5bef8e00e8c1390b29f4945c8e41ff6ccaf311705399`.

The WISE repository started this turn at `0c8ea91` with existing uncommitted work. HEAD advanced externally during the work to `b14fb35` (through `c6c19b9`); no commits, resets or compiler-repository modifications were made by this task. The final status includes edits to the HTTP and PostgreSQL adapters, S main/database runtime, database API/architecture documents, finance tests and disposable test script, plus the new deadline/nonexistent-tenant tests and verification log. `git status --short` includes untracked files that `git diff --stat` omits. The S compiler repository remained clean at revision `e99f7a37cff5f3ce528a087a730c1fbe4998aa29`.
