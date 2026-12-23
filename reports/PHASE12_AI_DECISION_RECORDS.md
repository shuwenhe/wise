# AI decision records

**PENDING / NOT IMPLEMENTED**: a durable, tenant-scoped, audited decision-record workflow. The existing migration creates an RLS-protected `wise.decision_records` JSONB table and audit table, but this alone does not provide record creation, history, source provenance, actor attribution, human approvals or transactional audit history.

The existing uncommitted `adapters/neurx/decisions_client.js` produces qualitative analysis using caller-supplied metrics. It is preserved but does not verify those metrics or persist a record. Its output must not be represented as verified financial facts or approved human decisions. The pre-existing HTTP route also requires security review before use.

Required next work: define and validate the record schema; capture authorized actor, tenant and request ID; distinguish verified facts, deterministic calculations, generated analysis and human actions; record model/backend identity and provenance; persist record and audit atomically; test RLS and authorization with disposable PostgreSQL.
