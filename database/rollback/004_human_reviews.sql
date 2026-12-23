-- DESTRUCTIVE: removes human review history. Back up and obtain operator authorization first.
BEGIN;
DROP TABLE wise.decision_human_reviews;
DROP FUNCTION wise.audit_human_review();
DELETE FROM wise.schema_migrations WHERE version=4;
COMMIT;
