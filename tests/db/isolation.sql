\set ON_ERROR_STOP on
CREATE ROLE wise_test_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA wise TO wise_test_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON wise.companies,wise.users,wise.company_memberships,wise.financial_transactions,wise.customers,wise.products,wise.sales_orders,wise.inventory_movements,wise.decision_records,wise.audit_logs TO wise_test_app;
INSERT INTO wise.companies(id,name) VALUES ('00000000-0000-0000-0000-000000000001','one'),('00000000-0000-0000-0000-000000000002','two');
INSERT INTO wise.financial_transactions(id,company_id,occurred_on,kind,amount,currency) VALUES ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','2026-12-01','revenue',150000.00,'CNY'),('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','2026-12-01','cost',90000.00,'CNY');
SET ROLE wise_test_app;
DO $$ BEGIN IF (SELECT count(*) FROM wise.financial_transactions) <> 0 THEN RAISE EXCEPTION 'missing context leaked rows'; END IF; END $$;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000001',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM wise.financial_transactions) <> 1 THEN RAISE EXCEPTION 'select isolation failed'; END IF;
 UPDATE wise.financial_transactions SET amount=0 WHERE company_id='00000000-0000-0000-0000-000000000002'; IF FOUND THEN RAISE EXCEPTION 'cross-tenant update'; END IF;
 DELETE FROM wise.financial_transactions WHERE company_id='00000000-0000-0000-0000-000000000002'; IF FOUND THEN RAISE EXCEPTION 'cross-tenant delete'; END IF;
 BEGIN INSERT INTO wise.financial_transactions(id,company_id,occurred_on,kind,amount,currency) VALUES ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','2026-12-01','cost',1,'CNY'); RAISE EXCEPTION 'cross-tenant insert'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;
DO $$ BEGIN IF (SELECT count(*) FROM wise.financial_transactions) <> 0 THEN RAISE EXCEPTION 'tenant leaked after commit'; END IF; END $$;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000002',true);
DO $$ BEGIN IF (SELECT count(*) FROM wise.financial_transactions) <> 1 THEN RAISE EXCEPTION 'reused connection wrong tenant'; END IF; END $$;
ROLLBACK;
RESET ROLE;
SELECT 'tenant RLS isolation PASS' AS result;
-- Prepared text values remain data; exact numeric is never cast to floating point.
SET ROLE wise_test_app;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000001',true);
PREPARE safe_insert(uuid,uuid,text) AS INSERT INTO wise.customers(id,company_id,name) VALUES($1,$2,$3);
EXECUTE safe_insert('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','x''); DELETE FROM wise.customers; --');
DO $$ BEGIN IF (SELECT count(*) FROM wise.customers) <> 1 THEN RAISE EXCEPTION 'prepared value altered query'; END IF; END $$;
DO $$ BEGIN
 BEGIN INSERT INTO wise.financial_transactions(id,company_id,occurred_on,kind,amount,currency) VALUES ('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001','2026-12-02','cost',1.001,'CNY'); RAISE EXCEPTION 'fractional cents were accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
INSERT INTO wise.financial_transactions(id,company_id,occurred_on,kind,amount,currency) VALUES ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','2026-12-02','cost',999999999999999999.99,'CNY');
DO $$ BEGIN IF (SELECT amount::text FROM wise.financial_transactions WHERE id='10000000-0000-0000-0000-000000000004') <> '999999999999999999.99' THEN RAISE EXCEPTION 'numeric precision lost'; END IF; END $$;
ROLLBACK;
BEGIN;
SELECT set_config('wise.tenant_id','00000000-0000-0000-0000-000000000001',true);
DO $$ BEGIN IF EXISTS (SELECT FROM wise.customers WHERE id='20000000-0000-0000-0000-000000000001') OR EXISTS (SELECT FROM wise.financial_transactions WHERE id='10000000-0000-0000-0000-000000000004') THEN RAISE EXCEPTION 'rollback failed'; END IF; END $$;
COMMIT;
RESET ROLE;
SELECT 'prepared parameters numeric precision and rollback PASS' AS result;
-- Composite foreign keys prevent cross-tenant links even if a privileged writer constructs them.
INSERT INTO wise.customers(id,company_id,name) VALUES ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','other tenant');
DO $$ BEGIN
 BEGIN INSERT INTO wise.sales_orders(id,company_id,customer_id,ordered_at,amount,currency) VALUES ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',now(),10,'CNY'); RAISE EXCEPTION 'cross-tenant foreign key accepted'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
SELECT 'cross-tenant foreign key PASS' AS result;
