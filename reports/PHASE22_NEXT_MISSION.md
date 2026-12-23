# Phase 2.2 — Next mission

1. Instrument native prompt tokenization, prefill, first-token timing and cancellation at safe lifecycle boundaries on an authorized nonproduction service; investigate why long prompts remain in pre-first-token work beyond 120 seconds. Do not weaken CUDA lifecycle protections or simply extend timeouts.
2. Benchmark shorter evidence representations and model compliance using an isolated native instance or an explicitly authorized idle service. Confirm cancellation and subsequent successful inference. Preserve traceable full evidence and prevent unverified claims.
3. Obtain an authorized business database connection and owner-approved source/accounting definitions; verify tenant isolation, currency and completeness before production usage.
4. Re-run the opt-in synthetic PostgreSQL → S → real native → validated durable record → cross-tenant test. Then separately run the production business acceptance after authorization.
5. Expand evidence-linked reasoning with tested factual validation, confidence and quantified impact only where supported; complete dashboard evidence references, outstanding decisions and real browser acceptance. Obtain independent security review. Keep human approval disabled until Entra provisioning and review are complete.
