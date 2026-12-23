-- Apply once as the migration owner, in a transaction. Never run the app as owner.
BEGIN;
CREATE SCHEMA wise;
CREATE TABLE wise.schema_migrations(version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE wise.companies (
  id uuid PRIMARY KEY, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE wise.users (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES wise.companies(id), email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(company_id,id), UNIQUE(company_id,email)
);
CREATE TABLE wise.company_memberships (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES wise.companies(id), user_id uuid NOT NULL,
  role text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(company_id,user_id) REFERENCES wise.users(company_id,id), UNIQUE(company_id,user_id)
);
CREATE TABLE wise.financial_transactions (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES wise.companies(id), occurred_on date NOT NULL,
  kind text NOT NULL CHECK(kind IN ('revenue','cost')), amount numeric NOT NULL CHECK(amount >= 0 AND amount < 1000000000000000000 AND amount = trunc(amount,2)),
  currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'), source_ref text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(company_id,id)
);
CREATE TABLE wise.customers (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES wise.companies(id), name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(company_id,id)
);
CREATE TABLE wise.products (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES wise.companies(id), name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(company_id,id)
);
CREATE TABLE wise.sales_orders (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES wise.companies(id), customer_id uuid NOT NULL,
  ordered_at timestamptz NOT NULL, amount numeric NOT NULL CHECK(amount >= 0 AND amount < 1000000000000000000 AND amount = trunc(amount,2)), currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(company_id,customer_id) REFERENCES wise.customers(company_id,id), UNIQUE(company_id,id)
);
CREATE TABLE wise.inventory_movements (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES wise.companies(id), product_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL, quantity numeric(20,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(company_id,product_id) REFERENCES wise.products(company_id,id), UNIQUE(company_id,id)
);
CREATE TABLE wise.decision_records (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES wise.companies(id), payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(company_id,id)
);
CREATE TABLE wise.audit_logs (
  id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES wise.companies(id), action text NOT NULL, metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(company_id,id)
);
CREATE INDEX financial_transactions_tenant_period ON wise.financial_transactions(company_id,occurred_on,currency);
CREATE INDEX sales_orders_tenant_customer ON wise.sales_orders(company_id,customer_id);
CREATE INDEX inventory_movements_tenant_product ON wise.inventory_movements(company_id,product_id);
CREATE INDEX decision_records_tenant_created ON wise.decision_records(company_id,created_at);
CREATE INDEX audit_logs_tenant_created ON wise.audit_logs(company_id,created_at);
ALTER TABLE wise.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE wise.companies FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON wise.companies USING (id = NULLIF(current_setting('wise.tenant_id',true),'')::uuid) WITH CHECK (id = NULLIF(current_setting('wise.tenant_id',true),'')::uuid);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['users','company_memberships','financial_transactions','customers','sales_orders','products','inventory_movements','decision_records','audit_logs'] LOOP
    EXECUTE format('ALTER TABLE wise.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE wise.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON wise.%I USING (company_id = NULLIF(current_setting(''wise.tenant_id'',true),'''')::uuid) WITH CHECK (company_id = NULLIF(current_setting(''wise.tenant_id'',true),'''')::uuid)',t);
  END LOOP;
END $$;
REVOKE ALL ON SCHEMA wise FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA wise FROM PUBLIC;
INSERT INTO wise.schema_migrations(version) VALUES(1);
COMMIT;
