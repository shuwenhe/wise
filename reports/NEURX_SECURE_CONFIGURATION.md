# NEURX_SECURE_CONFIGURATION

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`  
**Mission phase:** Phase 2 — Secure API-Key Configuration

---

## Summary

Secure NeurX configuration has been implemented and integrated into the WISE adapter layer. API keys are managed through environment variables and are never hardcoded, logged, or committed to Git.

---

## Configuration Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `NEURX_BASE_URL` | **Yes** | Base URL of the NeurX/OpenAI-compatible endpoint |
| `NEURX_API_KEY` | Conditional | Bearer token for the endpoint (empty for local Ollama) |
| `NEURX_MODEL` | **Yes** | Model ID (must match `/v1/models`) |
| `WISE_NEURX_MAX_BODY_BYTES` | No | Max inference request body (default 65536) |
| `WISE_NEURX_MAX_CONCURRENCY` | No | Max concurrent NeurX requests (default 8) |

**Current (verified) values:**
```
NEURX_BASE_URL=http://localhost:11434
NEURX_API_KEY=                        # (empty — local Ollama requires no key)
NEURX_MODEL=neurx-qwen2.5-vl-7b-local:latest
```

Actual values must be loaded from environment, not from source files.

---

## Implementation

### 1. Secret file excluded from Git

```
# .gitignore additions
.env.neurx
.env.neurx.local
*.env.local
```

File: [`/app/shuwen/wise/.gitignore`](/app/shuwen/wise/.gitignore)

### 2. Example configuration (committed — no secrets)

File: [`/app/shuwen/wise/.env.neurx.example`](/app/shuwen/wise/.env.neurx.example)

This file contains placeholder values only. It is safe to commit and documents the required variables for operators.

### 3. NeurX client — credential handling

File: [`/app/shuwen/wise/adapters/neurx/client.js`](/app/shuwen/wise/adapters/neurx/client.js)

Key security properties:

**Never hardcoded:**
```javascript
// API key read from environment only — never from source code.
Object.defineProperty(this, '_apiKey', {
  value: process.env.NEURX_API_KEY || '',
  enumerable: false,  // excluded from JSON.stringify / console.log
});
```

**Credential redaction in logs:**
```javascript
function maskKey(key) {
  if (!key) return '(none)';
  if (key.length <= 8) return '[REDACTED]';
  return key.slice(0, 4) + '…[REDACTED]';  // at most 4 visible chars
}
// Audit log includes only: maskKey(this._apiKey)
```

**Bearer token support:**
```javascript
if (this._apiKey) {
  headers['Authorization'] = `Bearer ${this._apiKey}`;
}
```

**Fail closed — misconfiguration detected at request time:**
```javascript
function getClient() {
  // Throws if NEURX_BASE_URL is missing or invalid.
  if (!_client) _client = new NeurXClient();
  return _client;
}
// In route handler:
if (!process.env.NEURX_BASE_URL) return res.writeHead(503).end('neurx not configured');
```

**Error messages never expose credentials:**
```javascript
req.on('error', () => {
  // Sanitised: does not propagate err.message which may contain addresses or key fragments.
  reject(new Error('neurx: connection failed'));
});
```

**Audit log (stderr) — structured, credential-free:**
```json
{"event":"neurx.inference","model":"neurx-qwen2.5-vl-7b-local:latest",
 "status":"ok","latency_ms":2674,"prompt_tokens":13,"completion_tokens":11,
 "time":"2026-12-23T06:09:35.000Z"}
```

### 4. WISE server — authentication and authorization

File: [`/app/shuwen/wise/adapters/http/server.js`](/app/shuwen/wise/adapters/http/server.js)

The NeurX route `/api/v1/neurx/completions` reuses the existing WISE Bearer token authentication (SHA256-hashed keys stored in a permission-restricted file):

```javascript
if (req.method === 'POST' && req.url === '/api/v1/neurx/completions') {
  const identity = authenticate(req);
  if (!identity) {
    req.resume();
    return res.writeHead(401, {'www-authenticate': 'Bearer'}).end('unauthorized');
  }
  return handleNeurxInference(req, res, identity);
}
```

**Tenant isolation:** requests are rejected if the caller's tenant does not match `WISE_TENANT_ID`:
```javascript
if (!identity.development) {
  const tenant = process.env.WISE_TENANT_ID || '';
  if (identity.tenant !== tenant) return res.writeHead(403).end('tenant mismatch');
}
```

### 5. File permissions for secret files (operator instruction)

When creating `.env.neurx`, restrict permissions:
```bash
install -m 600 /dev/null .env.neurx
# ... populate ...
chmod 600 .env.neurx
```

The WISE `auth.js` enforces the same `0o600` check for `WISE_API_KEYS_FILE`. NeurX secrets should follow the same pattern.

---

## Security Requirements — Compliance Matrix

| Requirement | Status | Implementation |
|-------------|--------|----------------|
| Never hardcode API keys | ✅ | Environment variables only |
| Never commit secrets to Git | ✅ | `.env.neurx` in `.gitignore` |
| Add secret files to `.gitignore` | ✅ | `.env.neurx`, `*.env.local` added |
| Restrict secret-file permissions | ✅ | Documented (operator step) |
| Redact credentials from logs | ✅ | `maskKey()` in audit events; `enumerable: false` on `_apiKey` |
| Fail closed when auth missing/invalid | ✅ | 503 if `NEURX_BASE_URL` unset; throws on invalid URL |
| Support Bearer token auth | ✅ | `Authorization: Bearer ${apiKey}` sent when key is set |
| Preserve existing WISE auth boundaries | ✅ | Reuses `authenticate()` from `auth.js` |
| Credential-free error messages | ✅ | `connection failed` / `upstream error (HTTP N)` — no key fragments |

---

## Source Files Changed

| File | Change |
|------|--------|
| [`adapters/neurx/client.js`](/app/shuwen/wise/adapters/neurx/client.js) | **Created** — secure NeurX HTTP client |
| [`adapters/http/server.js`](/app/shuwen/wise/adapters/http/server.js) | **Modified** — NeurX route + settings |
| [`.gitignore`](/app/shuwen/wise/.gitignore) | **Modified** — secret file exclusions |
| [`.env.neurx.example`](/app/shuwen/wise/.env.neurx.example) | **Created** — public example config |

---

## Remaining Risks

| Risk | Severity | Note |
|------|----------|------|
| SECURITY-001: Plaintext credential in `config/clusters/2node_deployment/QUICK_REFERENCE.txt` | High | Must be sanitised; credential rotated before cluster is re-activated |
| Local Ollama uses HTTP (not HTTPS) | Low | Acceptable for loopback; remote endpoints must use HTTPS |
| `NEURX_API_KEY` empty for local Ollama | Info | By design; Bearer auth activates when key is non-empty |
| No automatic key rotation | Medium | Future: integrate with a secret manager (Vault, AWS Secrets Manager) |
