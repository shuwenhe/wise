# Phase 1.2 remaining work

1. Configure the selected external identity provider: obtain the issuer URL, audience/client ID, and whether identity is verified by WISE or an existing trusted gateway. Implement verified human attribution and explicitly authorized approval/rejection events; test issuer, audience, expiry, role, tenant binding and audit history. Until then approval/rejection remains disabled.
2. Add decision listing/pagination and a documented retention and backup policy. Validate records against real model output without upgrading unverified caller-supplied metrics into facts.
3. Verify WISE HTTP client-disconnect cancellation propagation and complete GPU release using a separately controlled test service or a scheduled service window. Current direct gateway cancellation and stable resident allocation do not prove those behaviors.
4. Review group access to `/etc/neurx/neurx.env`, perform an independent security review, and rerun the complete regression and acceptance suite. Do not mark Phase 1.2 complete until the remaining requirements are satisfied.
