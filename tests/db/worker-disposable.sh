#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
container_id=''
cleanup(){ if [[ -n "$container_id" ]]; then docker rm -f "$container_id" >/dev/null 2>&1 || true; fi; }
trap cleanup EXIT
image=${WISE_POSTGRES_TEST_IMAGE:-postgres@sha256:8c56a5f8982cf54400049fdfa1887ac6c3894f9a3c2e1c96646a69a7b9751084}
export POSTGRES_PASSWORD="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
container_id=$(docker run --rm -d -p 127.0.0.1::5432 -e POSTGRES_PASSWORD "$image")
ready=false
for i in $(seq 1 60); do if docker exec "$container_id" pg_isready -q -h 127.0.0.1 -U postgres; then ready=true; break; fi; sleep 1; done
[[ "$ready" == true ]] || { echo 'PostgreSQL failed to start' >&2; exit 1; }
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/migrations/001_initial.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/migrations/002_financial_adjustments.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/migrations/003_decision_events.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/migrations/004_human_reviews.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/roles/wise_app.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres >/dev/null <<'SQL'
CREATE ROLE wise_worker LOGIN PASSWORD 'ephemeral-test-only' NOSUPERUSER NOBYPASSRLS;
GRANT wise_app TO wise_worker;
INSERT INTO wise.companies(id,name) VALUES('00000000-0000-0000-0000-000000000001','test'),('00000000-0000-0000-0000-000000000002','other');
INSERT INTO wise.financial_transactions(id,company_id,occurred_on,kind,amount,currency) VALUES
('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','2026-12-01','revenue',150000.00,'CNY'),
('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','2026-12-02','cost',90000.00,'CNY'),
('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','2026-11-01','revenue',100.00,'CNY'),
('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','2026-11-02','revenue',-10.00,'CNY'),
('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000002','2026-12-03','revenue',999999.00,'CNY'),
('10000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001','2025-12-31','revenue',200.00,'CNY'),
('10000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001','2026-01-01','revenue',0.00,'CNY'),
('10000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000001','2025-11-01','revenue',-1.00,'CNY'),
('10000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000001','2026-09-01','revenue',1.00,'EUR');
INSERT INTO wise.financial_transactions(id,company_id,occurred_on,kind,amount,currency) VALUES
('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','2026-08-01','cost',50.00,'CNY'),
('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','2026-08-02','cost',-10.00,'CNY'),
('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','2026-07-01','cost',20.00,'CNY');
INSERT INTO wise.financial_transactions(id,company_id,occurred_on,kind,amount,currency) SELECT gen_random_uuid(),'00000000-0000-0000-0000-000000000001','2027-01-01','revenue',1,'CNY' FROM generate_series(1,501);
INSERT INTO wise.financial_transactions(id,company_id,occurred_on,kind,amount,currency) SELECT gen_random_uuid(),'00000000-0000-0000-0000-000000000001','2027-02-01','revenue',1,'CNY' FROM generate_series(1,500);
SET ROLE wise_worker;
DO $$ BEGIN IF (SELECT count(*) FROM wise.financial_transactions) <> 0 THEN RAISE EXCEPTION 'missing tenant leaked data'; END IF; END $$;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000001',true);
DO $$ BEGIN IF (SELECT count(*) FROM wise.financial_transactions) <> 1012 THEN RAISE EXCEPTION 'role tenant isolation failed'; END IF; BEGIN UPDATE wise.financial_transactions SET amount=0; RAISE EXCEPTION 'role update allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
ROLLBACK;
RESET ROLE;
SQL
port=$(docker port "$container_id" 5432/tcp | sed -n 's/.*://p' | head -1)
export WISE_DATABASE_URL="postgresql://wise_worker:ephemeral-test-only@127.0.0.1:$port/postgres"
export WISE_TEST_SUPERUSER_URL="postgresql://postgres:$POSTGRES_PASSWORD@127.0.0.1:$port/postgres"
node "$root/tests/db/worker-security.test.js"
node "$root/tests/db/worker.test.js"
node "$root/tests/db/decision-worker.test.js"
node "$root/tests/db/human-review-race.test.js"
node "$root/tests/db/decision-http.test.js"
if [[ "${WISE_PHASE22_REAL_NATIVE:-0}" == 1 ]]; then node "$root/tests/db/phase22-real-native.test.js"; fi
node "$root/tests/db/transaction-timeout.test.js"
node "$root/tests/db/finance-http.test.js"
node "$root/tests/db/analytics.test.js"
node "$root/tests/db/auth-finance.test.js"
node "$root/tests/db/performance.test.js"
node "$root/tests/db/nonexistent-tenant.test.js"
node "$root/tests/db/http-timeout.test.js"
count=$(docker exec "$container_id" psql -X -U postgres -d postgres -Atc "SELECT count(*) FROM wise.audit_logs WHERE company_id = '00000000-0000-0000-0000-000000000001' AND action = 'finance.gross_profit'")
[[ "$count" -ge 3 ]] || { echo "missing tenant audit records" >&2; exit 1; }
decision_reads=$(docker exec "$container_id" psql -X -U postgres -d postgres -Atc "SELECT count(*) FROM wise.audit_logs WHERE action = 'decision.read' AND metadata->>'principal_id' = 'analyst-service'")
[[ "$decision_reads" -ge 2 ]] || { echo 'missing decision read audit records' >&2; exit 1; }
echo "tenant audit persistence: PASS"
