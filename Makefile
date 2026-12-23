S_COMPILER ?= /app/shuwen/s/bin/s
.PHONY: build test clean
build:
	mkdir -p build
	$(S_COMPILER) build src/s/main.s -o build/wise-server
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
