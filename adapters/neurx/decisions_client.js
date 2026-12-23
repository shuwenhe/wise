/**
 * WISE Enterprise Decision Intelligence — NeurX inference adapter for business analysis.
 *
 * Financial figures come verbatim from the caller; NeurX provides qualitative analysis only.
 * All AI-generated output is explicitly labelled and accompanied by a disclaimer.
 */
'use strict';
const {getClient} = require('./backend');

const MAX_TOKENS = 32;

function sanitize(v) {
  if (typeof v !== 'string') return String(v ?? '');
  return v.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 150);
}

/** Build a compact prompt; total tokens ≤ ~40 to keep TTFT manageable. */
function buildPrompt(params) {
  const type = sanitize(params.analysis_type || 'risk');
  const question = sanitize(params.question || 'Identify the top risk in one sentence.');
  const metricParts = [];
  if (params.metrics && typeof params.metrics === 'object') {
    for (const [k, v] of Object.entries(params.metrics)) {
      if (metricParts.length >= 3) break;
      metricParts.push(`${sanitize(k)}=${sanitize(String(v))}`);
    }
  }
  const metricsStr = metricParts.join(', ');
  const userContent = metricsStr
    ? `Business ${type}. Metrics: ${metricsStr}. ${question} Start: "AI Analysis: ".`
    : `Business ${type}. ${question} Start: "AI Analysis: ".`;
  return {messages: [{role: 'user', content: userContent}]};
}

async function analyze(params, requestId) {
  const {messages} = buildPrompt(params);
  const client = getClient();
  const result = await client.chatCompletion(messages, {
    max_tokens: MAX_TOKENS,
    timeout_ms: 300000,
    request_id: requestId,
  });
  const content = result.choices?.[0]?.message?.content || '';
  return {
    analysis_type: params.analysis_type || 'general',
    period: params.period || null,
    currency: params.currency || 'CNY',
    source_metrics: params.metrics || null,       // verbatim caller data, not AI-generated
    ai_analysis: content.startsWith('AI Analysis:') ? content : `AI Analysis: ${content}`,
    ai_model: result.model,
    ai_backend: result._neurx_backend_type || 'unknown',
    request_id: requestId,
    prompt_tokens: result.usage?.prompt_tokens,
    completion_tokens: result.usage?.completion_tokens,
    disclaimer: 'AI analysis only. All financial figures must be independently verified. Not investment advice.',
  };
}

module.exports = {analyze};
