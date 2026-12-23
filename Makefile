S_COMPILER ?= /app/shuwen/s/bin/s
.PHONY: build test clean
build:
	mkdir -p build/wise-src
	cat src/s/main.s src/s/business/decimal_ops.s src/s/db/runtime.s > build/wise-src/main.s
	$(S_COMPILER) build build/wise-src/main.s -o build/wise-server
test: build
	node tests/runtime.test.js
	node tests/parser.test.js
	node tests/http.test.js
	node tests/timeout.test.js
	node tests/queue.test.js
	node tests/concurrency.test.js
	node tests/recovery.test.js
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

.PHONY: postgres-deps test-finance verify
postgres-deps:
	npm ci --prefix adapters/postgres --no-audit --no-fund

test-finance: build postgres-deps
	mkdir -p build/decimal-src
	cat tests/db/decimal_harness.s src/s/business/decimal_ops.s > build/decimal-src/main.s
	$(S_COMPILER) build build/decimal-src/main.s -o build/decimal-test
	node tests/db/decimal_ops.test.js
	node tests/db/identity.test.js
	node tests/db/correlation.test.js
	./tests/db/worker-disposable.sh

verify: test test-db test-finance
