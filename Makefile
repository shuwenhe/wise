S_COMPILER ?= /app/shuwen/s/bin/s
.PHONY: build test clean
build:
	mkdir -p build
	$(S_COMPILER) build src/s/main.s -o build/wise-server
test: build
	node tests/runtime.test.js
	node tests/http.test.js
	node tests/timeout.test.js
clean:
	rm -f build/wise-server
