# Phase 1.3 identity discovery

**BLOCKED — real Entra configuration is not verified.** The repository contains no configured Entra issuer, API application ID, client allowlist, OIDC verifier, trusted identity gateway, or external-subject mapping preceding this phase. The WISE systemd unit references `/etc/wise/wise.env`; inspection of identity-related variable names found none, and its observed main PID was 0. Azure CLI and its usual profile file were absent. These observations do not prove that an Entra tenant or app registration does not exist elsewhere.

**PENDING:** Obtain the actual Entra tenant GUID, WISE API application client ID/audience, authorized client application IDs, required delegated approval scope, and an administrator-verified mapping of `(issuer tenant, Entra oid, Entra subject)` to the internal WISE user and tenant. Obtain the identity owner's policy for approval permissions and mapping revocation. No secrets are needed in the report.

**NOT RUN:** Live tenant-specific OIDC metadata retrieval and comparison against the actual registration; live access-token verification. Consequently, an actual issuer, audience and JWKS endpoint cannot be reported as verified. The *template only* is `https://login.microsoftonline.com/<TENANT_ID>/v2.0`, discovery is `<issuer>/.well-known/openid-configuration`, and the expected tenant-specific JWKS path is `https://login.microsoftonline.com/<TENANT_ID>/discovery/v2.0/keys`. Do not substitute a real-looking invented ID.

The existing WISE database has tenant-scoped `wise.users` and memberships, but no verified Entra mapping or verified human session. Service API-key principals remain service identities. No cloud resources were created.

Reference: [Microsoft Entra claim validation](https://learn.microsoft.com/en-us/entra/identity-platform/claims-validation) and [access-token validation and signing keys](https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens).
