# Phase 1.3.1 — Administrator onboarding

No registration, consent or deployment has been performed. An authorized Entra administrator should first determine whether the following already exist; creating or changing cloud resources requires the organization's own authorization process. Do not send passwords, client secrets, private keys or bearer tokens in chat or reports.

1. **Directory / tenant ID:** provide the Entra tenant GUID and independently verify the tenant-specific issuer `https://login.microsoftonline.com/<TENANT_ID>/v2.0` and its discovery metadata.
2. **WISE API application:** provide its Application (client) ID, token version and expected audience. The staged parser expects the v2 audience to equal this ID.
3. **Frontend application(s):** provide each authorized frontend Application (client) ID for an explicit allowlist.
4. **API Application ID URI:** verify the actual registered URI. The current staged parser supports exactly `api://<WISE_API_CLIENT_ID>`; a different real URI requires a reviewed code/configuration change rather than substitution.
5. **Delegated permission:** verify or provision the proposed `Decisions.Approve` permission, with full requested scope `api://<WISE_API_CLIENT_ID>/Decisions.Approve`. It is a proposal, not a verified existing permission.
6. **Consent:** confirm the required administrator consent and the authorized frontend's delegated API permission.
7. **Approvers:** identify the administrator-approved approver group or equivalent authorization source, and how membership/role changes and revocations become effective. A token scope or service API key alone is not proof of an authorized human approver.
8. **WISE user mapping:** through an approved protected provisioning process, map each Entra tenant ID, immutable object ID and subject to one existing WISE user, active state and approval role. No automatic user provisioning is implemented.
9. **WISE tenant mapping:** independently verify each WISE tenant ID and ensure its users and approvers are bound only to that tenant. Identify the trusted authoritative source for current WISE account status and roles.

The mapping file format currently expected by the isolated verifier is `{ "users": [ { "issuer_tenant_id": "<TENANT_ID>", "oid": "<OBJECT_ID>", "subject": "<SUBJECT>", "wise_tenant_id": "<WISE_TENANT_ID>", "user_id": "<WISE_USER_ID>", "active": true, "approval_role": "approver", "permissions": ["decision.approve"] } ] }`. Placeholders are illustrative and not valid provisioned identities. A real file must be regular, process-owned, mode 0600 or stricter, and managed through an approved restricted channel. The application still needs an authoritative account lookup and transactional checks; this file alone does not enable approval.

Keep `HUMAN_APPROVAL_ENABLED=false` and `HUMAN_REJECTION_ENABLED=false`. Currently the code does not implement an enablement switch: both prepared routes remain disabled even if those environment variables are set to true. Before any future enablement, require verified configuration and consent, live token verification, account/tenant/role revalidation inside the atomic review transaction, tenant isolation and concurrent review tests, append-only audit checks, and independent security review. The staged review table must remain inaccessible to the runtime role.

Microsoft's [web API registration and delegated-scope guide](https://learn.microsoft.com/en-us/azure/active-directory/develop/quickstart-configure-app-expose-web-apis) describes the provider-side registration; follow the organization's actual tenant policies.
