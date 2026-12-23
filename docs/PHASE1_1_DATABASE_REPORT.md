# WISE Phase 1.1 — PostgreSQL integration status

**Overall: INCOMPLETE.** This report is separate from `PHASE1_1_REPORT.md` to preserve the existing Phase 1.0.1 report and uncommitted user work. Do not deploy this partial foundation as a database-backed service.

## Audit

WISE started at `0c8ea91` with existing uncommitted Phase 1.0.1 changes; those were preserved. S compiler is `/app/shuwen/s/bin/s`, version `dev-e99f7a37c`, source revision `e99f7a37cff5f3ce528a087a730c1fbe4998aa29`; its repository was clean and has not been modified. Native S strings support the intrinsic operations used by the existing runtime. Documented external-call tests are scoped to C integers; opaque pointer ownership, typed pointers, 64-bit C return boundaries and general C struct layout/alignment are not established. S's PostgreSQL module contains protocol codecs, but explicitly does not provide transport or authentication. Errors/ownership at the proposed foreign boundary have therefore not been accepted. Direct S-to-libpq FFI was not used.

Host has `libpq.so.5`, but no `pg_config`, `psql`, PostgreSQL server binaries or libpq development headers on PATH. Tests used official PostgreSQL 16.16 in an isolated Docker container with `--network none`, local `docker exec`, no published port, and an automatically removed fresh data directory. The image is pinned by digest in `tests/db/disposable.sh`; it never accepts an existing database URL.

## Outcomes and acceptance

| Requirement | Status | Evidence and limits |
|---|---|---|
| Schema and migration version table | PASS for fresh database | 10 requested entity tables, `schema_migrations`, tenant foreign keys, indexes, timestamps; `make test-db` |
| Database RLS cross-tenant SELECT/INSERT/UPDATE/DELETE and connection reuse | PASS at SQL-policy layer | Restricted NOLOGIN/NOBYPASSRLS test role, transaction-local tenant context, absent context, commit/rollback and tenant switch; composite FK cross-tenant rejection |
| WISE connects to PostgreSQL and releases resources | BLOCKED | No PostgreSQL worker or S database access module has been implemented or tested |
| S executes parameterized queries and prepared statements | BLOCKED | SQL prepared statement was tested via psql only, not via S or an adapter |
| Transactions and failure handling through WISE | BLOCKED | Database-side rollback of two writes verified; WISE connection lifecycle and failed-transaction handling not implemented |
| Exact monetary precision | PARTIAL | DB rejects fractional cents rather than silently rounding and preserves a large decimal; standalone S subtraction passes 500 exact-reference cases. End-to-end aggregation is not implemented |
| Authenticated tenant isolation | BLOCKED | User selected trusted single-tenant service identity; server-side binding and authorization are not implemented. A mutable PostgreSQL tenant setting is not an identity |
| Gross-profit workflow, provenance, date filter | BLOCKED | S standalone subtraction is not connected to PostgreSQL, HTTP, or transaction rows; no totals or provenance |
| Existing Phase 1.0/1.0.1 regressions | PASS | `make test` exit 0, including 10/50/100 client and recovery tests |
| End-to-end reproducibility | BLOCKED | No end-to-end implementation exists. `make test-db` reproducibly exercises the isolated partial components |
| Connection/query/transaction latency and resource measurements | BLOCKED | No WISE PostgreSQL connection implementation to measure |
| Invalid credentials, database restart, timeouts, NULL/type iteration | BLOCKED | Not tested through WISE; disposable database uses network-disabled trust authentication for local test only |

The SQL role used in tests is deliberately restricted and is not an application role. RLS settings alone do not authenticate a user; any arbitrary-SQL caller able to set the tenant variable can impersonate a tenant. The migration grants no public privileges. Application roles, identity binding, worker isolation and secret handling must be designed and tested before enabling database endpoints.

## Verification

`make test-db` compiled the independent S decimal proof, passed its fixed and 500 differential tests, created a fresh container and passed SQL isolation, prepared-value, no-rounding, rollback and cross-tenant foreign-key checks. Raw output: [test-db.log](phase1_1_postgres/test-db.log). `make test` passed the pre-existing suite. Binary SHA-256: `build/wise-server` `a95ad631d175d8046819974f71ca883d5c92ce62ca7b8c01ad55184a2f272731`; `build/finance-decimal` `456c01abd2abed6200cb332e319ab7ff981938cb87303b24ca697e3a1e3da09f`.

New scope: `database/migrations/001_initial.sql`, `src/s/business/finance_decimal.s`, `tests/db/`, `docs/DATABASE_ARCHITECTURE.md`, `docs/DATABASE_API.md`, this report and test evidence; the `test-db` target was appended to the pre-existing modified Makefile. `git status --short` includes these and earlier user changes; no commits or resets were made.
