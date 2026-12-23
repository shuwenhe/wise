/**
 * Ollama development backend — NOT native NeurX inference.
 *
 * This module wraps the Ollama OpenAI-compatible API for local development
 * and comparison testing ONLY. It must never be used as a production NeurX
 * backend or reported as native NeurX inference.
 *
 * To activate: NEURX_BACKEND=ollama
 */
'use strict';
const http = require('node:http');
const https = require('node:https');

/** Backend identity exposed in every response. */
const BACKEND_TYPE = 'ollama-dev';

// Mask a credential for safe log output — never expose more than 4 leading chars.
function maskKey(key) {
  if (!key) return '(none)';
  if (key.length <= 8) return '[REDACTED]';
  return key.slice(0, 4) + '…[REDACTED]';
}

function auditNeurx(event) {
  try {
    if (process.stderr.destroyed || process.stderr.writableLength >= 65536) return;
    process.stderr.write(JSON.stringify({...event, time: new Date().toISOString()}) + '\n');
  } catch { /* non-fatal */ }
}

// Validates and normalises the messages array.
function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) throw new Error('messages must be a non-empty array');
  for (const m of messages) {
    if (!m || typeof m !== 'object') throw new Error('each message must be an object');
    if (!['system', 'user', 'assistant'].includes(m.role)) throw new Error(`invalid message role: ${m.role}`);
    if (typeof m.content !== 'string') throw new Error('message content must be a string');
  }
}

class NeurXClient {
  constructor() {
    const baseUrl = process.env.NEURX_BASE_URL;
    if (!baseUrl) throw new Error('NEURX_BASE_URL is not configured; cannot initialise NeurX client');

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
    // API key: read from env, never store in object properties accessible via JSON.stringify.
    Object.defineProperty(this, '_apiKey', {value: process.env.NEURX_API_KEY || '', enumerable: false});
    this.defaultModel = process.env.NEURX_MODEL || '';
    this.isHttps = url.protocol === 'https:';
  }

  _buildHeaders(bodyLength) {
    const headers = {'Content-Type': 'application/json'};
    if (bodyLength !== null) headers['Content-Length'] = bodyLength;
    if (this._apiKey) headers['Authorization'] = `Bearer ${this._apiKey}`;
    return headers;
  }

  _request(method, path, body, timeoutMs) {
    return new Promise((resolve, reject) => {
      const bodyBuf = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
      const options = {
        hostname: this._hostname,
        port: this._port,
        path: `${this._basePath}${path}`,
        method,
        headers: this._buildHeaders(bodyBuf ? bodyBuf.length : null),
        timeout: timeoutMs,
      };

      const req = this._agent.request(options, (res) => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          if (res.statusCode === 401 || res.statusCode === 403) {
            // Never include any credential detail in the error message.
            return reject(new Error(`neurx: upstream authentication failed (${res.statusCode})`));
          }
          if (res.statusCode !== 200) {
            return reject(new Error(`neurx: upstream error (HTTP ${res.statusCode})`));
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
      req.on('error', (err) => {
        // Sanitise: do not propagate err.message which may contain addresses or key fragments.
        reject(new Error('neurx: connection failed'));
      });

      if (bodyBuf) req.write(bodyBuf);
      req.end();
    });
  }

  async models(timeoutMs = 10000) {
    return this._request('GET', '/v1/models', null, timeoutMs);
  }

  async chatCompletion(messages, options = {}) {
    validateMessages(messages);

    const model = options.model || this.defaultModel;
    if (!model) throw new Error('model must be specified via options.model or NEURX_MODEL env var');

    const timeoutMs = options.timeout_ms || 30000;

    const payload = {
      model,
      messages,
      temperature: typeof options.temperature === 'number' ? options.temperature : 0,
      stream: false,
    };
    if (options.max_tokens) payload.max_tokens = options.max_tokens;

    const start = Date.now();
    let result;
    try {
      result = await this._request('POST', '/v1/chat/completions', payload, timeoutMs);
    } catch (err) {
      auditNeurx({
        event: 'neurx.inference',
        model,
        status: 'error',
        latency_ms: Date.now() - start,
        error: err.message,
        // Key identity — masked — for diagnostics. Never the actual key.
        key_prefix: maskKey(this._apiKey),
      });
      throw err;
    }

    auditNeurx({
      event: 'neurx.inference',
      backend: BACKEND_TYPE,
      model,
      status: 'ok',
      latency_ms: Date.now() - start,
      prompt_tokens: result.usage?.prompt_tokens,
      completion_tokens: result.usage?.completion_tokens,
    });

    result._neurx_backend_type = BACKEND_TYPE;
    return result;
  }
}

// Singleton client — constructed lazily so misconfiguration is caught at request time.
let _client = null;

function getClient() {
  if (!_client) _client = new NeurXClient();
  return _client;
}

// Allow test resets.
function resetClient() { _client = null; }

module.exports = {getClient, resetClient, maskKey, BACKEND_TYPE};
