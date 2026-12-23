# Phase 2.2 Native Recovery Implementation Plan

**Goal:** Diagnose native inference and improve evidence-grounded decisions without claiming production acceptance without authorized business data.

**Architecture:** Preserve the full fingerprinted evidence and source identifiers in the decision record, while submitting a bounded compact view of the same S results to the native model. Validate model-selected qualitative statements using explicit evidence references; construct any quantitative facts directly from S output. Never infer accounting classification.

**Constraints:** Preserve uncommitted work, require native backend and tenant authorization, keep approvals disabled, do not modify the running production service or launch a competing model.

- [ ] Regression-test compact prompt values, boundedness, missing values and provenance.
- [ ] Regression-test evidence-linked hypothesis and risk categories and reject fabricated numbers, unavailable references and unknown fields.
- [ ] Implement the smallest compatible evidence and response changes, then run isolated verification.
- [ ] Attempt real native inference with a short bounded prompt only when idle; report engineering and production acceptance separately.
