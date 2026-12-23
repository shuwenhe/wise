/**
 * NeurX backend factory.
 *
 * Selects the inference backend based on NEURX_BACKEND env var:
 *
 *   NEURX_BACKEND=native  (default) — native NeurX inference server (neurx_serve).
 *                                     Requires NEURX_API_KEY and NEURX_BASE_URL.
 *   NEURX_BACKEND=ollama            — Ollama development server (opt-in only).
 *                                     For comparison testing; never production.
 *
 * There is NO silent fallback. If the native backend is selected and
 * unavailable, requests fail with an error. WISE does not silently
 * switch to Ollama.
 */
'use strict';

const NATIVE = 'native';
const OLLAMA  = 'ollama';

const VALID_BACKENDS = new Set([NATIVE, OLLAMA]);

function selectedBackend() {
  const raw = (process.env.NEURX_BACKEND || NATIVE).trim().toLowerCase();
  if (!VALID_BACKENDS.has(raw)) {
    throw new Error(`NEURX_BACKEND must be "native" or "ollama", got: ${JSON.stringify(raw)}`);
  }
  return raw;
}

function getClient() {
  const backend = selectedBackend();
  if (backend === OLLAMA) {
    // Explicit opt-in to development backend.  Any caller is responsible for
    // clearly labelling results as "ollama-dev", not native NeurX inference.
    const {getClient: ollamaClient} = require('./ollama_client');
    return ollamaClient();
  }
  // Default: native NeurX — fail closed if not configured.
  const {getClient: nativeClient} = require('./native_client');
  return nativeClient();
}

function resetClient() {
  // Reset both; only one will be active at any time.
  try { require('./ollama_client').resetClient(); } catch {}
  try { require('./native_client').resetClient(); } catch {}
}

module.exports = {getClient, resetClient, selectedBackend};
