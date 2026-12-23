/**
 * Native NeurX inference client.
 *
 * Connects to the native NeurX inference server (neurx_serve) via its
 * OpenAI-compatible HTTP API. This is the production inference backend for WISE.
 *
 * Required environment:
 *   NEURX_BASE_URL   – URL of the running neurx_serve instance
 *   NEURX_API_KEY    – Bearer token (must match what neurx_serve was started with)
 *   NEURX_MODEL      – Served model name (must match --served-model-name on startup)
 *
 * Native NeurX API surface supported:
 *   GET  /health                           – liveness
 *   GET  /ready                            – readiness (after model loads)
 *   GET  /v1/models                        – model list
 *   GET  /metrics                          – Prometheus-style metrics
 *   POST /v1/chat/completions              – inference (stream=false and SSE)
 *   POST /v1/requests/{id}/cancel          – explicit cancellation
 */
'use strict';
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');

/** Backend identity included in every inference response. */
const BACKEND_TYPE = 'native-neurx';

function maskKey(key) {
  if (!key) return '(none)';
  if (key.length <= 8) return '[REDACTED]';
  return key.slice(0, 4) + '…[REDACTED]';
}

function audit(event) {
  try {
    if (process.stderr.destroyed || process.stderr.writableLength >= 65536) return;
    process.stderr.write(JSON.stringify({...event, time: new Date().toISOString()}) + '\n');
  } catch { /* non-fatal */ }
}

class NativeNeurXClient {
  constructor() {
    const baseUrl = process.env.NEURX_BASE_URL;
    if (!baseUrl) throw new Error('NEURX_BASE_URL is not configured; native NeurX backend unavailable');

    let url;
    try { url = new URL(baseUrl); } catch { throw new Error('NEURX_BASE_URL is not a valid URL'); }

    if (url.protocol === 'https:') {
      this._agent = https;
    } else if (url.protocol === 'http:') {
      this._agent = http;
    } else {
      throw new Error('NEURX_BASE_URL must use http or https');
    }

    this._hostname = url.hostname;
    this._port = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
    this._basePath = url.pathname.replace(/\/+$/, '');
    this.isHttps = url.protocol === 'https:';

    // API key is required for native NeurX — fail closed if absent.
    const apiKey = process.env.NEURX_API_KEY;
    if (!apiKey) throw new Error('NEURX_API_KEY is required for native NeurX inference');
    Object.defineProperty(this, '_apiKey', {value: apiKey, enumerable: false});

    this.defaultModel = process.env.NEURX_MODEL || '';
  }

  _headers(bodyLength = null) {
    const h = {'Authorization': `Bearer ${this._apiKey}`};
    if (bodyLength !== null) {
      h['Content-Type'] = 'application/json';
      h['Content-Length'] = bodyLength;
    }
    return h;
  }

  _request(method, path, body, timeoutMs, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
      const bodyBuf = body != null ? Buffer.from(JSON.stringify(body), 'utf8') : null;
      const headers = {...this._headers(bodyBuf ? bodyBuf.length : null), ...extraHeaders};

      const req = this._agent.request({
        hostname: this._hostname,
        port: this._port,
        path: `${this._basePath}${path}`,
        method,
        headers,
        timeout: timeoutMs,
      }, (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode === 401 || res.statusCode === 403) {
            return reject(new Error(`neurx: upstream authentication rejected (${res.statusCode})`));
          }
          if (res.statusCode === 503) {
            let detail = 'model not ready';
            try { detail = JSON.parse(Buffer.concat(chunks)).error?.message || detail; } catch {}
            return reject(new Error(`neurx: ${detail}`));
          }
          if (res.statusCode !== 200 && res.statusCode !== 202) {
            let msg = `neurx: upstream error (HTTP ${res.statusCode})`;
            try {
              const parsed = JSON.parse(Buffer.concat(chunks));
              if (parsed.error?.message) msg = `neurx: ${parsed.error.message}`;
            } catch {}
            return reject(new Error(msg));
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            reject(new Error('neurx: upstream returned invalid JSON'));
          }
        });
        res.on('error', () => reject(new Error('neurx: upstream connection error')));
      });

      req.on('timeout', () => { req.destroy(); reject(new Error('neurx: request timed out')); });
      req.on('error', () => reject(new Error('neurx: connection failed')));

      if (bodyBuf) req.write(bodyBuf);
      req.end();
    });
  }

  /** GET /health — liveness probe. Returns raw response body. */
  async health(timeoutMs = 5000) {
    return this._request('GET', '/health', null, timeoutMs);
  }

  /** GET /ready — readiness probe (true only after model finishes loading). */
  async ready(timeoutMs = 5000) {
    return this._request('GET', '/ready', null, timeoutMs);
  }

  /** GET /v1/models — model list. */
  async models(timeoutMs = 10000) {
    return this._request('GET', '/v1/models', null, timeoutMs);
  }

  /** GET /metrics — Prometheus-style metrics text. */
  async metrics(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const req = this._agent.request({
        hostname: this._hostname,
        port: this._port,
        path: `${this._basePath}/metrics`,
        method: 'GET',
        headers: {'Authorization': `Bearer ${this._apiKey}`},
        timeout: timeoutMs,
      }, (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode !== 200) return reject(new Error(`neurx: metrics status ${res.statusCode}`));
          resolve(Buffer.concat(chunks).toString('utf8'));
        });
        res.on('error', () => reject(new Error('neurx: metrics connection error')));
      });
      req.on('timeout', () => { req.destroy(); reject(new Error('neurx: metrics timeout')); });
      req.on('error', () => reject(new Error('neurx: metrics connection failed')));
      req.end();
    });
  }

  /**
   * POST /v1/requests/{id}/cancel — request cancellation.
   * Returns true if accepted, false if not found.
   */
  async cancel(requestId, timeoutMs = 5000) {
    try {
      await this._request('POST', `/v1/requests/${requestId}/cancel`, null, timeoutMs);
      return true;
    } catch (err) {
      if (err.message.includes('HTTP 404') || err.message.includes('not found')) return false;
      throw err;
    }
  }

  /**
   * POST /v1/chat/completions — inference.
   *
   * Native NeurX constraints (from openai_gateway.cpp):
   *   - temperature: only 0 is supported
   *   - top_p: only 1.0 is supported
   *   - max_tokens: 1..256 (default 32)
   *   - model must match the served model name
   *   - request context limit: 2048 tokens
   */
  async chatCompletion(messages, options = {}) {
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new Error('messages must be a non-empty array');
    }
    for (const m of messages) {
      if (!['system', 'user', 'assistant'].includes(m.role)) {
        throw new Error(`invalid message role: ${m.role}`);
      }
      if (typeof m.content !== 'string') throw new Error('message content must be a string');
    }

    const model = options.model || this.defaultModel;
    if (!model) throw new Error('model must be specified via options.model or NEURX_MODEL env var');

    const timeoutMs = options.timeout_ms || 120000;
    // Mint a request ID for end-to-end traceability.
    const requestId = options.request_id || `wise-${crypto.randomBytes(8).toString('hex')}`;

    const payload = {
      model,
      messages,
      temperature: 0,  // native NeurX only supports greedy (temperature=0)
      max_tokens: options.max_tokens || 64,
      stream: false,
    };

    const extraHeaders = {'X-NeurX-Request-ID': requestId};
    const start = Date.now();
    let result;
    try {
      result = await this._request('POST', '/v1/chat/completions', payload, timeoutMs, extraHeaders);
    } catch (err) {
      audit({
        event: 'neurx.inference',
        backend: BACKEND_TYPE,
        model,
        request_id: requestId,
        status: 'error',
        latency_ms: Date.now() - start,
        error: err.message,
        key_prefix: maskKey(this._apiKey),
      });
      throw err;
    }

    const latencyMs = Date.now() - start;
    audit({
      event: 'neurx.inference',
      backend: BACKEND_TYPE,
      model,
      request_id: requestId,
      status: 'ok',
      latency_ms: latencyMs,
      prompt_tokens: result.usage?.prompt_tokens,
      completion_tokens: result.usage?.completion_tokens,
    });

    // Stamp backend identity so callers can distinguish native from Ollama.
    result._neurx_backend_type = BACKEND_TYPE;
    result._neurx_request_id = requestId;
    result._neurx_latency_ms = latencyMs;
    return result;
  }
}

let _client = null;

function getClient() {
  if (!_client) _client = new NativeNeurXClient();
  return _client;
}

function resetClient() { _client = null; }

module.exports = {getClient, resetClient, maskKey, BACKEND_TYPE};
