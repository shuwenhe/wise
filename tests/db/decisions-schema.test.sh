#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
container_id=''
cleanup(){ if [[ -n "$container_id" ]]; then docker rm -f "$container_id" >/dev/null 2>&1 || true; fi; }
trap cleanup EXIT
image=${WISE_POSTGRES_TEST_IMAGE:-postgres@sha256:8c56a5f8982cf54400049fdfa1887ac6c3894f9a3c2e1c96646a69a7b9751084}
container_id=$(docker run --rm -d --network none -e POSTGRES_HOST_AUTH_METHOD=trust "$image")
ready=false
for i in $(seq 1 60); do if docker exec "$container_id" pg_isready -q -h 127.0.0.1 -U postgres; then ready=true; break; fi; sleep 1; done
[[ "$ready" == true ]]
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/migrations/001_initial.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/migrations/003_decision_events.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/migrations/004_human_reviews.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/roles/wise_app.sql" >/dev/null
docker exec "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -c 'CREATE ROLE wise_worker NOLOGIN; GRANT wise_app TO wise_worker' >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/tests/db/decisions-schema.sql"
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/rollback/004_human_reviews.sql" >/dev/null
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres < "$root/database/rollback/003_decision_events.sql" >/dev/null
