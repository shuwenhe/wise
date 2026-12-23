# Credential rotation stress

**PASS**: `node tests/auth-rotation-stress.test.js` exits 0. It starts two isolated WISE HTTP adapters, each with one serialized S-worker fixture and a distinct configured tenant. The test injects a clock, uses worker and authorization-event barriers, and submits requests simultaneously; no fixed sleep is used to synchronize rotation or queue execution. The worker logs actual execution, and recovery barriers verify that neither rejected nor client-canceled queued work reached the backend. It performs repeated atomic credential-file replacements, revocation and expiry before releasing the held workers. Each adapter has its own queue and worker; this is not simultaneous execution inside one S process.

| Measure | Result |
| --- | ---: |
| Queued requests submitted | 1,000 |
| Queued requests executed after the pre-dispatch credential change | 0 |
| Queued requests rejected (HTTP 401) | 900 |
| Client cancellations | 100 |
| Authorization violations | 0 |
| Tenant-isolation violations | 0 |
| Unexpected failures | 0 |
| Recovery requests succeeding with current keys | 2 |
| Requests already executing before rotation, allowed to complete | 2 |

Two additional cross-tenant requests before rotation and two after rotation were rejected with 403. The authorization linearization point is the current credential-file snapshot immediately before backend dispatch; rotation after that point is not retroactive. The test covers two tenants, two queues, repeated rotation, revocation, expiry, cancellation and recovery in one controlled schedule; it does not prove all possible interleavings or characterize sustained production load.
