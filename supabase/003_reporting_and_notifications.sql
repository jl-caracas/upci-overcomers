-- UPCI Overcomers CHMS / V4 / migration 003
-- Financial views never count unverified or reversed giving.
BEGIN;

CREATE OR REPLACE VIEW app_private.v_verified_contributions
WITH (security_invoker = true) AS
 SELECT c.* FROM public.contributions c
 WHERE c.status='verified' AND NOT EXISTS(
   SELECT 1 FROM public.contribution_reversals r WHERE r.contribution_id=c.id
 );

CREATE OR REPLACE VIEW app_private.v_verified_allocations
WITH (security_invoker = true) AS
 SELECT a.id AS allocation_id,a.contribution_id,a.type_id,a.pledge_period_id,a.event_fee_obligation_id,
        a.amount_cents,c.member_id,c.given_on,c.method,c.recorded_by
 FROM public.contribution_allocations a
 JOIN app_private.v_verified_contributions c ON c.id=a.contribution_id;

CREATE OR REPLACE VIEW app_private.v_pledge_period_balances
WITH (security_invoker = true) AS
 SELECT pp.id AS period_id,pp.pledge_id,p.member_id,p.title,p.kind,p.frequency,
        pp.due_month,pp.expected_cents,
        coalesce(sum(a.amount_cents),0)::bigint AS paid_cents,
        greatest(pp.expected_cents-coalesce(sum(a.amount_cents),0),0)::bigint AS remaining_cents,
        greatest(coalesce(sum(a.amount_cents),0)-pp.expected_cents,0)::bigint AS excess_cents,
        CASE WHEN coalesce(sum(a.amount_cents),0)=0 THEN 'unpaid'
             WHEN coalesce(sum(a.amount_cents),0)<pp.expected_cents THEN 'partial'
             ELSE 'paid' END AS payment_status
 FROM public.pledge_periods pp
 JOIN public.pledges p ON p.id=pp.pledge_id
 LEFT JOIN app_private.v_verified_allocations a ON a.pledge_period_id=pp.id
 GROUP BY pp.id,pp.pledge_id,p.member_id,p.title,p.kind,p.frequency,pp.due_month,pp.expected_cents;

CREATE OR REPLACE VIEW app_private.v_event_fee_balances
WITH (security_invoker = true) AS
 SELECT o.id AS obligation_id,o.fee_id,o.member_id,f.title,o.expected_cents,
        coalesce(sum(a.amount_cents),0)::bigint AS paid_cents,
        greatest(o.expected_cents-coalesce(sum(a.amount_cents),0),0)::bigint AS remaining_cents,
        CASE WHEN coalesce(sum(a.amount_cents),0)=0 THEN 'unpaid'
             WHEN coalesce(sum(a.amount_cents),0)<o.expected_cents THEN 'partial'
             ELSE 'paid' END AS payment_status
 FROM public.event_fee_obligations o JOIN public.event_fees f ON f.id=o.fee_id
 LEFT JOIN app_private.v_verified_allocations a ON a.event_fee_obligation_id=o.id
 GROUP BY o.id,o.fee_id,o.member_id,f.title,o.expected_cents;

CREATE OR REPLACE VIEW app_private.v_monthly_finance_categories
WITH (security_invoker = true) AS
 SELECT date_trunc('month',a.given_on::timestamp)::date AS given_month,
        t.code,t.name,t.classification,
        sum(a.amount_cents)::bigint AS total_cents,count(*)::bigint AS allocation_count
 FROM app_private.v_verified_allocations a JOIN public.contribution_types t ON t.id=a.type_id
 GROUP BY date_trunc('month',a.given_on::timestamp)::date,t.code,t.name,t.classification;

-- Birthday display deliberately never includes birth year; service layer controls audience.
CREATE OR REPLACE VIEW app_private.v_birthday_directory
WITH (security_invoker = true) AS
 SELECT m.id AS member_id,m.first_name,m.last_name,m.photo_path,
        extract(month FROM m.birth_date)::int AS birth_month,
        extract(day FROM m.birth_date)::int AS birth_day
 FROM public.members m WHERE m.birth_date IS NOT NULL AND m.status='active';

CREATE OR REPLACE VIEW app_private.v_calendar_items
WITH (security_invoker = true) AS
 SELECT e.id,'event'::text AS item_type,e.title,e.starts_at,e.ends_at
 FROM public.events e
 UNION ALL
 SELECT a.id,'announcement'::text,a.title,a.event_date::timestamptz,
        NULL::timestamptz FROM public.announcements a
 WHERE a.status='published' AND a.event_date IS NOT NULL
 UNION ALL
 SELECT r.id,'reservation'::text,r.title,r.starts_at,r.ends_at
 FROM public.reservations r WHERE r.status='approved';

-- These views are internal. Never expose app_private via PostgREST public schemas.
REVOKE ALL ON ALL TABLES IN SCHEMA app_private FROM PUBLIC,anon,authenticated;
GRANT SELECT ON app_private.v_verified_contributions,app_private.v_verified_allocations,
 app_private.v_pledge_period_balances,app_private.v_event_fee_balances,
 app_private.v_monthly_finance_categories,app_private.v_birthday_directory,app_private.v_calendar_items
 TO service_role;

-- GCash lifecycle notifications (an absent/nonactive giver account does not receive an in-app notification).
CREATE OR REPLACE FUNCTION app_private.notify_gcash_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE giver_account uuid;
BEGIN
 IF NEW.method<>'gcash' OR OLD.status=NEW.status THEN RETURN NEW; END IF;
 SELECT id INTO giver_account FROM public.member_accounts WHERE member_id=NEW.member_id AND account_status='active';
 IF NEW.status='pending_receipt' AND giver_account IS NOT NULL THEN
   INSERT INTO public.notifications(account_id,title,message,section,kind)
   VALUES(giver_account,'GCash receipt requested','Finance recorded your giving. Please upload your GCash receipt.','giving','action');
 ELSIF NEW.status='pending_verification' THEN
   INSERT INTO public.notifications(account_id,title,message,section,kind)
   SELECT a.id,'GCash receipt awaiting review','A member submitted a GCash receipt for manual verification.','finance','action'
   FROM public.member_accounts a JOIN public.members m ON m.id=a.member_id
   JOIN public.account_role_assignments r ON r.account_id=a.id
   WHERE a.account_status='active' AND m.status='active' AND r.role_code='finance_admin' AND r.ended_at IS NULL;
 ELSIF NEW.status='verified' AND giver_account IS NOT NULL THEN
   INSERT INTO public.notifications(account_id,title,message,section,kind)
   VALUES(giver_account,'Giving verified','Your GCash receipt has been manually verified by Finance.','giving','success');
 ELSIF NEW.status='rejected' AND giver_account IS NOT NULL THEN
   INSERT INTO public.notifications(account_id,title,message,section,kind)
   VALUES(giver_account,'GCash receipt needs attention','Finance rejected the receipt. Please review the reason and submit a new receipt.','giving','warning');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER contributions_notify AFTER UPDATE OF status ON public.contributions
 FOR EACH ROW EXECUTE FUNCTION app_private.notify_gcash_status();

-- Audited irreversible actions must be appended, not edited later.
CREATE OR REPLACE FUNCTION app_private.prevent_history_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 RAISE EXCEPTION 'Historical evidence cannot be modified or deleted; append a correction event' USING ERRCODE='23514';
END $$;
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON public.audit_logs
 FOR EACH ROW EXECUTE FUNCTION app_private.prevent_history_mutation();
CREATE TRIGGER member_status_history_append_only BEFORE UPDATE OR DELETE ON public.member_status_history
 FOR EACH ROW EXECUTE FUNCTION app_private.prevent_history_mutation();
CREATE TRIGGER contribution_review_history_append_only BEFORE UPDATE OR DELETE ON public.contribution_review_events
 FOR EACH ROW EXECUTE FUNCTION app_private.prevent_history_mutation();
CREATE TRIGGER contribution_receipts_append_only BEFORE UPDATE OR DELETE ON public.contribution_receipts
 FOR EACH ROW EXECUTE FUNCTION app_private.prevent_history_mutation();
CREATE TRIGGER contribution_reversals_append_only BEFORE UPDATE OR DELETE ON public.contribution_reversals
 FOR EACH ROW EXECUTE FUNCTION app_private.prevent_history_mutation();
CREATE TRIGGER security_recovery_events_append_only BEFORE UPDATE OR DELETE ON public.security_recovery_events
 FOR EACH ROW EXECUTE FUNCTION app_private.prevent_history_mutation();

-- No changing completed pledge periods/fee expectations after verified or unverified payments are allocated.
CREATE OR REPLACE FUNCTION app_private.freeze_used_target() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE targetid uuid;
BEGIN
 IF TG_TABLE_NAME='pledge_periods' THEN
   targetid:=OLD.id;
   IF EXISTS(SELECT 1 FROM public.contribution_allocations WHERE pledge_period_id=targetid) THEN
     RAISE EXCEPTION 'Cannot rewrite an installment already referenced by giving' USING ERRCODE='23514';
   END IF;
 ELSE
   targetid:=OLD.id;
   IF EXISTS(SELECT 1 FROM public.contribution_allocations WHERE event_fee_obligation_id=targetid) THEN
     RAISE EXCEPTION 'Cannot rewrite a fee obligation already referenced by giving' USING ERRCODE='23514';
   END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER freeze_pledge_period BEFORE UPDATE OR DELETE ON public.pledge_periods
 FOR EACH ROW EXECUTE FUNCTION app_private.freeze_used_target();
CREATE TRIGGER freeze_event_fee_obligation BEFORE UPDATE OR DELETE ON public.event_fee_obligations
 FOR EACH ROW EXECUTE FUNCTION app_private.freeze_used_target();

COMMIT;
