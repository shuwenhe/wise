-- Run once as a PostgreSQL administrator after migrations. Provision credentials separately.
-- Grant this NOLOGIN role only to a dedicated unprivileged login; never grant ownership,
-- superuser, BYPASSRLS, or membership in privileged roles.
CREATE ROLE wise_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT USAGE ON SCHEMA wise TO wise_app;
GRANT SELECT ON wise.financial_transactions TO wise_app;
GRANT INSERT ON wise.audit_logs TO wise_app;
-- Decision records/events are append-only for the application role.
GRANT SELECT,INSERT ON wise.decision_records,wise.decision_events TO wise_app;
