S_COMPILER ?= /app/shuwen/s/bin/s
.PHONY: build test clean
build:
	mkdir -p build/wise-src
	cat src/s/main.s src/s/business/decimal_ops.s src/s/business/kpi.s src/s/business/compare.s src/s/db/runtime.s src/s/db/decisions.s > build/wise-src/main.s
	$(S_COMPILER) build build/wise-src/main.s -o build/wise-server
test: build http-deps
	WISE_AUTH_MODE=development node tests/runtime.test.js
	WISE_AUTH_MODE=development node tests/parser.test.js
	WISE_AUTH_MODE=development node tests/http.test.js
	WISE_AUTH_MODE=development node tests/timeout.test.js
	WISE_AUTH_MODE=development node tests/queue.test.js
	WISE_AUTH_MODE=development node tests/concurrency.test.js
	WISE_AUTH_MODE=development node tests/recovery.test.js
	node tests/auth.test.js
	node tests/human-config.test.js
	node tests/human-auth.test.mjs
	node tests/human-approval-disabled.test.js
	node tests/auth-queue.test.js
	node tests/auth-rotation-stress.test.js
	node tests/neurx/auth-lifecycle.test.js
	node tests/neurx/concurrency-limit.test.js
	node tests/evidence-pipeline.test.js
	node tests/dashboard.test.js
clean:
	rm -f build/wise-server

.PHONY: fuzz stability
fuzz: build
	node scripts/fuzz-parser.js
stability: build
	node scripts/stability.js

.PHONY: test-db
# Docker test creates and deletes its own network-disabled container; never targets an existing database.
test-db:
	mkdir -p build
	$(S_COMPILER) build src/s/business/finance_decimal.s -o build/finance-decimal
	node tests/db/finance_decimal.test.js
	./tests/db/disposable.sh
	./tests/db/decisions-schema.test.sh

.PHONY: http-deps postgres-deps test-finance verify
http-deps:
	npm ci --prefix adapters/http --no-audit --no-fund
postgres-deps:
	npm ci --prefix adapters/postgres --no-audit --no-fund

test-finance: build postgres-deps
	mkdir -p build/decimal-src
	cat tests/db/decimal_harness.s src/s/business/decimal_ops.s > build/decimal-src/main.s
	$(S_COMPILER) build build/decimal-src/main.s -o build/decimal-test
	node tests/db/decimal_ops.test.js
	node tests/db/identity.test.js
	node tests/db/correlation.test.js
	WISE_AUTH_MODE=development ./tests/db/worker-disposable.sh

verify: test test-db test-finance
