-- Apply as migration owner after 001. Runtime roles must never own these tables.
BEGIN;
CREATE TABLE wise.decision_events (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES wise.companies(id),
  decision_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('created')),
  principal_id text NOT NULL CHECK (length(principal_id) BETWEEN 1 AND 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (company_id,decision_id) REFERENCES wise.decision_records(company_id,id)
);
CREATE INDEX decision_events_tenant_decision ON wise.decision_events(company_id,decision_id,created_at,id);
ALTER TABLE wise.decision_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE wise.decision_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON wise.decision_events
 USING (company_id = NULLIF(current_setting('wise.tenant_id',true),'')::uuid)
 WITH CHECK (company_id = NULLIF(current_setting('wise.tenant_id',true),'')::uuid);
REVOKE ALL ON wise.decision_events FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='wise_app') THEN
  GRANT SELECT,INSERT ON wise.decision_records,wise.decision_events TO wise_app;
 END IF;
END $$;
INSERT INTO wise.schema_migrations(version) VALUES(3);
COMMIT;
