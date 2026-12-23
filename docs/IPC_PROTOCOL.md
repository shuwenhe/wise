# WISE Phase 1.0 IPC

The native process reads UTF-8 newline-delimited JSON from stdin and writes one JSON line to stdout for each complete input line. Maximum input is 8,192 bytes excluding the newline; the rest of an oversized line is discarded and receives `request_too_large`. An unterminated nonempty final line receives `unterminated_request`. Empty input at EOF exits cleanly. Diagnostics must not use stdout.

A request is a JSON object with one string `id`, one string `method`, and one object `params`; duplicate protocol fields are rejected. The only method is `health.check`. Example:

```json
{"id":"req-001","method":"health.check","params":{}}
```

Successful responses retain the JSON string ID and include `status`, `service`, `runtime`, `build_version`, and a process-specific random `process_instance_id`. Invalid input produces `{"id":null,"ok":false,"error":"invalid_request"}` when an ID cannot safely be recovered. Unknown methods return `method_not_found` and retain the ID. Nesting is limited to 32 levels. Literal protocol field names and method names are required; escaped spellings are not normalized. JSON strings and input must be valid UTF-8. This is a small proof-of-concept protocol, not a general JSON-RPC implementation.
