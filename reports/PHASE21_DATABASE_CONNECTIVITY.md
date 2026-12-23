# Phase 2.1 — Database connectivity

**BLOCKED — actual business database.** `/etc/wise/wise.env` contains NeurX configuration keys but no `WISE_DATABASE_URL`. `wise-server.service` was inactive during inspection. No authorized deployed business database connection or deployed schema was established, and no business records were inspected. The checked-in migrations are not proof of a deployed schema.

**PASS — disposable database.** `make verify` provisions isolated PostgreSQL containers, applies migrations and a least-privilege role, and exercises the tenant-bound worker. These fixtures are synthetic.

To connect an authorized environment, configure `WISE_DATABASE_URL` securely outside the repository, `WISE_TENANT_ID`, `WISE_CURRENCY`, `WISE_AUTH_MODE=api_key`, and a private `WISE_API_KEYS_FILE`; apply reviewed migrations and `database/roles/wise_app.sql` using an authorized deployment procedure. The worker rejects superuser, BYPASSRLS, ownership and privileged-role membership. Validate the actual deployed catalog, source ownership, accounting policies, completeness and role grants read-only before use. Do not expose connection secrets.
