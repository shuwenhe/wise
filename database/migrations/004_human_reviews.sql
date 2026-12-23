-- Staged integrity foundation only. No runtime role receives access to this table.
-- Human reviews remain disabled until verified identity and authorization are wired and tested.
BEGIN;
CREATE TABLE wise.decision_human_reviews (
 id uuid PRIMARY KEY,
 company_id uuid NOT NULL REFERENCES wise.companies(id),
 decision_id uuid NOT NULL,
 human_user_id uuid NOT NULL,
 external_issuer text NOT NULL CHECK (external_issuer ~ '^https://login[.]microsoftonline[.]com/[0-9a-f-]{36}/v2[.]0$'),
 external_subject text NOT NULL CHECK (length(external_subject) BETWEEN 1 AND 255),
 human_role text NOT NULL DEFAULT 'approver' CHECK (human_role='approver'),
 authorization_result text NOT NULL DEFAULT 'authorized' CHECK (authorization_result='authorized'),
 action text NOT NULL CHECK (action IN ('approved','rejected')),
 reason text CHECK (reason IS NULL OR length(reason)<=2000),
 request_id text NOT NULL CHECK (request_id ~ '^[A-Za-z0-9_.-]{1,64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (action <> 'rejected' OR (reason IS NOT NULL AND length(btrim(reason))>0)),
 FOREIGN KEY (company_id,decision_id) REFERENCES wise.decision_records(company_id,id),
 FOREIGN KEY (company_id,human_user_id) REFERENCES wise.users(company_id,id),
 UNIQUE(company_id,decision_id)
);
ALTER TABLE wise.decision_human_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE wise.decision_human_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON wise.decision_human_reviews
 USING (company_id=NULLIF(current_setting('wise.tenant_id',true),'')::uuid)
 WITH CHECK (company_id=NULLIF(current_setting('wise.tenant_id',true),'')::uuid);
REVOKE ALL ON wise.decision_human_reviews FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='wise_app') THEN
  REVOKE ALL ON wise.decision_human_reviews FROM wise_app;
 END IF;
END $$;
CREATE FUNCTION wise.audit_human_review() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
 INSERT INTO wise.audit_logs(id,company_id,action,metadata)
 VALUES(gen_random_uuid(),NEW.company_id,'decision.human.'||NEW.action,
  jsonb_build_object('decision_id',NEW.decision_id,'human_user_id',NEW.human_user_id,
   'external_issuer',NEW.external_issuer,'external_subject',NEW.external_subject,
   'human_role',NEW.human_role,'authorization_result',NEW.authorization_result,
   'request_id',NEW.request_id,'reason',NEW.reason,'review_id',NEW.id));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION wise.audit_human_review() FROM PUBLIC;
CREATE TRIGGER audit_human_review AFTER INSERT ON wise.decision_human_reviews
 FOR EACH ROW EXECUTE FUNCTION wise.audit_human_review();
INSERT INTO wise.schema_migrations(version) VALUES(4);
COMMIT;
