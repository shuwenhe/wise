-- Signed amounts represent corrections to revenue or cost; exact cents remain mandatory.
BEGIN;
ALTER TABLE wise.financial_transactions DROP CONSTRAINT financial_transactions_amount_check;
ALTER TABLE wise.financial_transactions ADD CONSTRAINT financial_transactions_amount_check
 CHECK(amount > -1000000000000000000 AND amount < 1000000000000000000 AND amount = trunc(amount,2));
INSERT INTO wise.schema_migrations(version) VALUES (2);
COMMIT;
