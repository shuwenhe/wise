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
for i in $(seq 1 60); do if docker exec "$container_id" pg_isready -q -U postgres; then ready=true; break; fi; sleep 1; done
[[ "$ready" == true ]] || { echo 'PostgreSQL failed to start' >&2; exit 1; }
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/migrations/001_initial.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres >/dev/null <<'SQL'
CREATE ROLE wise_worker LOGIN PASSWORD 'ephemeral-test-only' NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA wise TO wise_worker;
GRANT SELECT ON wise.financial_transactions TO wise_worker;
GRANT INSERT ON wise.audit_logs TO wise_worker;
INSERT INTO wise.companies(id,name) VALUES('00000000-0000-0000-0000-000000000001','test');
INSERT INTO wise.financial_transactions(id,company_id,occurred_on,kind,amount,currency) VALUES
('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','2026-12-01','revenue',150000.00,'CNY'),
('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','2026-12-02','cost',90000.00,'CNY');
SQL
port=$(docker port "$container_id" 5432/tcp | sed -n 's/.*://p' | head -1)
export WISE_DATABASE_URL="postgresql://wise_worker:ephemeral-test-only@127.0.0.1:$port/postgres"
node "$root/tests/db/worker.test.js"
