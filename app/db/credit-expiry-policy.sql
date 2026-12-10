-- Additive review-only migration after recovered baseline / historical 002-012.
-- Never rewrite recorded expiry, grant, payment or redemption rows.
-- Legacy routines lack canonical workforce/session/clinical/settlement evidence.
-- Disable both pending reviewed replacement, rather than expand redemption authority.
-- Apply only in disposable candidate. Rollback by rolling back the transaction;
-- after commit restore prior definitions only for isolated review, never activate them.
CREATE OR REPLACE FUNCTION orange_app.redeem_credit(p_grant_id uuid,p_member_id uuid,p_quantity integer,p_staff_subject text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,orange_app AS $review$
BEGIN
 RAISE EXCEPTION 'Legacy redemption disabled pending approved clinical and membership workflow' USING ERRCODE='42501';
END;
$review$;
CREATE OR REPLACE FUNCTION orange_app.redeem_credit_v2(p_grant_id uuid,p_member_id uuid,p_quantity integer,p_staff_subject text,p_idempotency_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,orange_app AS $review$
BEGIN
 RAISE EXCEPTION 'Legacy redemption disabled pending approved clinical and membership workflow' USING ERRCODE='42501';
END;
$review$;
REVOKE ALL ON FUNCTION orange_app.redeem_credit(uuid,uuid,integer,text),orange_app.redeem_credit_v2(uuid,uuid,integer,text,text) FROM PUBLIC;
DO $review$ DECLARE r text; BEGIN
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION orange_app.redeem_credit(uuid,uuid,integer,text),orange_app.redeem_credit_v2(uuid,uuid,integer,text,text) FROM %I',r);
 END LOOP;
END;
$review$;
