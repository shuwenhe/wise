\set ON_ERROR_STOP on
INSERT INTO wise.companies(id,name) VALUES ('00000000-0000-0000-0000-000000000001','one'),('00000000-0000-0000-0000-000000000002','two');
SET ROLE wise_worker;
DO $$ BEGIN IF (SELECT count(*) FROM wise.decision_events) <> 0 THEN RAISE EXCEPTION 'missing context leaked events'; END IF; END $$;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000001',true);
INSERT INTO wise.decision_records(id,company_id,payload) VALUES ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-000000000001','{"question":"test"}');
INSERT INTO wise.decision_events(id,company_id,decision_id,event_type,principal_id) VALUES ('22222222-2222-2222-2222-222222222222','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','created','principal');
DO $$ BEGIN
 IF (SELECT count(*) FROM wise.decision_events) <> 1 THEN RAISE EXCEPTION 'event missing'; END IF;
 BEGIN UPDATE wise.decision_records SET payload='{}'; RAISE EXCEPTION 'record update permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM wise.decision_events; RAISE EXCEPTION 'event deletion permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO wise.decision_events(id,company_id,decision_id,event_type,principal_id) VALUES ('33333333-3333-3333-3333-333333333333','00000000-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','created','principal'); RAISE EXCEPTION 'cross-tenant event permitted'; EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN NULL; END;
END $$;
COMMIT;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000002',true);
DO $$ BEGIN IF (SELECT count(*) FROM wise.decision_records)<>0 OR (SELECT count(*) FROM wise.decision_events)<>0 THEN RAISE EXCEPTION 'tenant isolation failed'; END IF; END $$;
ROLLBACK;
RESET ROLE;
SELECT 'decision event RLS and append-only permissions: PASS' AS result;
