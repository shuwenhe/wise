-- DESTRUCTIVE: drops decision event history. Back up and obtain operator authorization first.
-- Run as migration owner only after dependent application code is stopped.
BEGIN;
DROP TABLE wise.decision_events;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='wise_app') THEN
  REVOKE SELECT,INSERT ON wise.decision_records FROM wise_app;
 END IF;
END $$;
DELETE FROM wise.schema_migrations WHERE version=3;
COMMIT;
