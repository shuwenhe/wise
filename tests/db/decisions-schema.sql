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
-- Phase 1.3 remains disabled for the application role: the disposable test grants
-- access only to an isolated role to exercise table integrity and RLS.
DO $$ DECLARE p text; BEGIN
 FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
  IF has_table_privilege('wise_worker','wise.decision_human_reviews',p) THEN RAISE EXCEPTION 'runtime review privilege enabled: %', p; END IF;
 END LOOP;
END $$;
CREATE ROLE wise_review_test NOLOGIN;
GRANT wise_app TO wise_review_test;
GRANT SELECT,INSERT ON wise.decision_human_reviews TO wise_review_test;
INSERT INTO wise.users(id,company_id,email) VALUES ('44444444-4444-4444-4444-444444444444','00000000-0000-0000-0000-000000000001','test@example.invalid');
SET ROLE wise_review_test;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000001',true);
INSERT INTO wise.decision_human_reviews(id,company_id,decision_id,human_user_id,external_issuer,external_subject,action,request_id)
VALUES ('55555555-5555-5555-5555-555555555555','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','44444444-4444-4444-4444-444444444444','https://login.microsoftonline.com/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/v2.0','subject-1','approved','review-1');
DO $$ BEGIN
 BEGIN INSERT INTO wise.decision_human_reviews(id,company_id,decision_id,human_user_id,external_issuer,external_subject,action,reason,request_id)
 VALUES ('66666666-6666-6666-6666-666666666666','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','44444444-4444-4444-4444-444444444444','https://login.microsoftonline.com/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/v2.0','subject-1','rejected','reason','review-2'); RAISE EXCEPTION 'conflicting terminal review accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN UPDATE wise.decision_human_reviews SET action='rejected'; RAISE EXCEPTION 'review update permitted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000002',true);
DO $$ BEGIN IF (SELECT count(*) FROM wise.decision_human_reviews)<>0 THEN RAISE EXCEPTION 'cross-tenant review leaked'; END IF; END $$;
ROLLBACK;
RESET ROLE;
DO $$ BEGIN IF (SELECT count(*) FROM wise.audit_logs WHERE action='decision.human.approved' AND metadata->>'request_id'='review-1')<>1 THEN RAISE EXCEPTION 'missing human audit'; END IF; END $$;
SELECT 'staged human-review RLS, uniqueness and atomic audit: PASS' AS result;
-- A rejection needs a reason, and rolling back a review must roll back its audit.
INSERT INTO wise.decision_records(id,company_id,payload) VALUES ('77777777-7777-7777-7777-777777777777','00000000-0000-0000-0000-000000000001','{"analysis":"unchanged AI"}');
SET ROLE wise_review_test;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000001',true);
DO $$ BEGIN
 BEGIN INSERT INTO wise.decision_human_reviews(id,company_id,decision_id,human_user_id,external_issuer,external_subject,action,reason,request_id)
 VALUES ('88888888-8888-8888-8888-888888888888','00000000-0000-0000-0000-000000000001','77777777-7777-7777-7777-777777777777','44444444-4444-4444-4444-444444444444','https://login.microsoftonline.com/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/v2.0','subject-1','rejected',' ','bad-reason'); RAISE EXCEPTION 'blank rejection reason accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
INSERT INTO wise.decision_human_reviews(id,company_id,decision_id,human_user_id,external_issuer,external_subject,action,reason,request_id)
 VALUES ('99999999-9999-9999-9999-999999999999','00000000-0000-0000-0000-000000000001','77777777-7777-7777-7777-777777777777','44444444-4444-4444-4444-444444444444','https://login.microsoftonline.com/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/v2.0','subject-1','rejected','reason','rollback-review');
ROLLBACK;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM wise.decision_human_reviews WHERE request_id='rollback-review') OR EXISTS(SELECT FROM wise.audit_logs WHERE metadata->>'request_id'='rollback-review') THEN RAISE EXCEPTION 'review or audit survived rollback'; END IF;
 IF (SELECT payload->>'analysis' FROM wise.decision_records WHERE id='77777777-7777-7777-7777-777777777777') <> 'unchanged AI' THEN RAISE EXCEPTION 'original AI analysis altered'; END IF;
END $$;
SELECT 'rejection reason and transactional audit rollback: PASS' AS result;
