-- UPCI Overcomers CHMS / V4 / migration 002
-- Declarative and trigger-enforced invariants. This does not implement API permissions.
BEGIN;

CREATE OR REPLACE FUNCTION app_private.current_actor() RETURNS uuid
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(auth.uid(),nullif(current_setting('app.chms_actor_id',true),'')::uuid)
$$;
CREATE OR REPLACE FUNCTION app_private.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN NEW.updated_at:=now(); RETURN NEW; END $$;
CREATE TRIGGER members_touch BEFORE UPDATE ON public.members FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at();
CREATE TRIGGER accounts_touch BEFORE UPDATE ON public.member_accounts FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at();
CREATE TRIGGER contributions_touch BEFORE UPDATE ON public.contributions FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at();

CREATE OR REPLACE FUNCTION app_private.append_member_status_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   INSERT INTO public.member_status_history(member_id,membership_type,status,changed_by)
   VALUES(NEW.id,NEW.membership_type,NEW.status,app_private.current_actor());
 ELSIF NEW.status IS DISTINCT FROM OLD.status OR NEW.membership_type IS DISTINCT FROM OLD.membership_type THEN
   INSERT INTO public.member_status_history(member_id,membership_type,status,changed_by)
   VALUES(NEW.id,NEW.membership_type,NEW.status,app_private.current_actor());
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER members_status_history AFTER INSERT OR UPDATE OF status,membership_type ON public.members
 FOR EACH ROW EXECUTE FUNCTION app_private.append_member_status_history();

CREATE OR REPLACE FUNCTION app_private.account_has_role(p_account uuid,p_role text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT EXISTS (
 SELECT 1 FROM public.member_accounts a
 JOIN public.members m ON m.id=a.member_id
 JOIN public.account_role_assignments r ON r.account_id=a.id
 WHERE a.id=p_account AND a.account_status='active' AND m.status='active'
 AND r.role_code=p_role AND r.ended_at IS NULL
 )
$$;

-- Protect the last eligible Super Admin across role removal, account disable and membership deactivation.
-- A fixed advisory lock serializes affected transactions; final count is deferred to commit.
CREATE OR REPLACE FUNCTION app_private.lock_super_admin_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE touched boolean:=false;
BEGIN
 IF TG_TABLE_NAME='account_role_assignments' THEN
   touched := OLD.role_code='super_admin' AND OLD.ended_at IS NULL;
 ELSIF TG_TABLE_NAME='member_accounts' THEN
   touched := OLD.account_status='active' AND EXISTS(SELECT 1 FROM public.account_role_assignments r WHERE r.account_id=OLD.id AND r.role_code='super_admin' AND r.ended_at IS NULL);
 ELSIF TG_TABLE_NAME='members' THEN
   touched := OLD.status='active' AND EXISTS(SELECT 1 FROM public.member_accounts a JOIN public.account_role_assignments r ON r.account_id=a.id WHERE a.member_id=OLD.id AND r.role_code='super_admin' AND r.ended_at IS NULL);
 END IF;
 IF touched THEN PERFORM pg_advisory_xact_lock(879414002); END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION app_private.ensure_last_super_admin() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE former_account uuid; previously_eligible boolean:=false;
BEGIN
 IF TG_TABLE_NAME='account_role_assignments' THEN
   former_account:=OLD.account_id;
   previously_eligible:=OLD.role_code='super_admin' AND OLD.ended_at IS NULL;
 ELSIF TG_TABLE_NAME='member_accounts' THEN
   former_account:=OLD.id;
   previously_eligible:=OLD.account_status='active' AND EXISTS(
      SELECT 1 FROM public.account_role_assignments r JOIN public.members m ON m.id=OLD.member_id
      WHERE r.account_id=OLD.id AND r.role_code='super_admin' AND r.ended_at IS NULL AND m.status='active');
 ELSIF TG_TABLE_NAME='members' THEN
   previously_eligible:=OLD.status='active' AND EXISTS(
      SELECT 1 FROM public.member_accounts a JOIN public.account_role_assignments r ON r.account_id=a.id
      WHERE a.member_id=OLD.id AND a.account_status='active' AND r.role_code='super_admin' AND r.ended_at IS NULL);
   SELECT a.id INTO former_account FROM public.member_accounts a WHERE a.member_id=OLD.id;
 END IF;
 IF previously_eligible AND former_account IS NOT NULL
    AND NOT app_private.account_has_role(former_account,'super_admin')
    AND NOT EXISTS(SELECT 1 FROM public.member_accounts a JOIN public.members m ON m.id=a.member_id
                   JOIN public.account_role_assignments r ON r.account_id=a.id
                   WHERE a.account_status='active' AND m.status='active' AND r.role_code='super_admin' AND r.ended_at IS NULL) THEN
   RAISE EXCEPTION 'Cannot remove the last eligible Super Administrator (SEC-009)' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
-- Preserve assignment history: close an assignment; never rewrite its original identity.
CREATE OR REPLACE FUNCTION app_private.freeze_role_assignment_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF (NEW.account_id,NEW.role_code,NEW.granted_by,NEW.granted_at)
    IS DISTINCT FROM (OLD.account_id,OLD.role_code,OLD.granted_by,OLD.granted_at) THEN
   RAISE EXCEPTION 'Role assignment identity is immutable; close and create a new grant' USING ERRCODE='23514';
 END IF;
 IF OLD.ended_at IS NOT NULL AND NEW.ended_at IS DISTINCT FROM OLD.ended_at THEN
   RAISE EXCEPTION 'Closed role assignment cannot be reopened' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER role_assignment_identity BEFORE UPDATE ON public.account_role_assignments
 FOR EACH ROW EXECUTE FUNCTION app_private.freeze_role_assignment_identity();
CREATE TRIGGER role_last_super_lock BEFORE UPDATE OR DELETE ON public.account_role_assignments
 FOR EACH ROW EXECUTE FUNCTION app_private.lock_super_admin_change();
CREATE TRIGGER account_last_super_lock BEFORE UPDATE ON public.member_accounts
 FOR EACH ROW EXECUTE FUNCTION app_private.lock_super_admin_change();
CREATE TRIGGER member_last_super_lock BEFORE UPDATE ON public.members
 FOR EACH ROW EXECUTE FUNCTION app_private.lock_super_admin_change();
CREATE CONSTRAINT TRIGGER role_last_super_check AFTER UPDATE OR DELETE ON public.account_role_assignments
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.ensure_last_super_admin();
CREATE CONSTRAINT TRIGGER account_last_super_check AFTER UPDATE ON public.member_accounts
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.ensure_last_super_admin();
CREATE CONSTRAINT TRIGGER member_last_super_check AFTER UPDATE ON public.members
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.ensure_last_super_admin();

-- Pledge schedule: one-time commitments have only one period; each period belongs in pledged range.
CREATE OR REPLACE FUNCTION app_private.validate_pledge() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE c text; type_active boolean;
BEGIN
 SELECT classification,active INTO c,type_active FROM public.contribution_types WHERE id=NEW.type_id;
 IF TG_OP='INSERT' AND type_active IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'Cannot create pledge with an inactive category' USING ERRCODE='23514';
 END IF;
 IF c IS DISTINCT FROM 'pledge' THEN RAISE EXCEPTION 'Pledge type must have classification pledge' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
   IF EXISTS(SELECT 1 FROM public.pledge_periods WHERE pledge_id=OLD.id)
    AND (NEW.member_id,NEW.type_id,NEW.kind,NEW.frequency,NEW.start_month,NEW.end_month)
        IS DISTINCT FROM (OLD.member_id,OLD.type_id,OLD.kind,OLD.frequency,OLD.start_month,OLD.end_month) THEN
      RAISE EXCEPTION 'Pledge identity and schedule cannot be rewritten after installments exist' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pledges_validate BEFORE INSERT OR UPDATE ON public.pledges
 FOR EACH ROW EXECUTE FUNCTION app_private.validate_pledge();
CREATE OR REPLACE FUNCTION app_private.validate_pledge_period() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE p public.pledges%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.pledge_id::text,0));
 SELECT * INTO p FROM public.pledges WHERE id=NEW.pledge_id FOR SHARE;
 IF p.id IS NULL THEN RAISE EXCEPTION 'Pledge not found' USING ERRCODE='23503'; END IF;
 IF NEW.due_month < p.start_month OR (p.end_month IS NOT NULL AND NEW.due_month>p.end_month) THEN
   RAISE EXCEPTION 'Pledge installment month outside commitment range' USING ERRCODE='23514';
 END IF;
 IF p.frequency='one_time' AND EXISTS(
   SELECT 1 FROM public.pledge_periods x WHERE x.pledge_id=NEW.pledge_id AND x.id<>NEW.id
 ) THEN RAISE EXCEPTION 'One-time pledge can contain only one installment' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
   IF NEW.pledge_id<>OLD.pledge_id THEN
     RAISE EXCEPTION 'Cannot move installment between pledges' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pledge_period_validate BEFORE INSERT OR UPDATE ON public.pledge_periods
 FOR EACH ROW EXECUTE FUNCTION app_private.validate_pledge_period();

CREATE OR REPLACE FUNCTION app_private.prevent_used_type_reclassification() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NEW.classification IS DISTINCT FROM OLD.classification AND (
   EXISTS(SELECT 1 FROM public.contribution_allocations a WHERE a.type_id=OLD.id)
   OR EXISTS(SELECT 1 FROM public.pledges p WHERE p.type_id=OLD.id)
 ) THEN RAISE EXCEPTION 'Cannot reclassify a used contribution type' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER contribution_type_stable BEFORE UPDATE ON public.contribution_types
 FOR EACH ROW EXECUTE FUNCTION app_private.prevent_used_type_reclassification();

-- Member ownership and accounting classification validated on EACH allocation.
CREATE OR REPLACE FUNCTION app_private.validate_allocation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE parent_member uuid; parent_status text; category text; category_active boolean; pledge_member uuid; pledge_type uuid; fee_member uuid;
BEGIN
 SELECT member_id,status INTO parent_member,parent_status FROM public.contributions WHERE id=NEW.contribution_id FOR UPDATE;
 SELECT classification,active INTO category,category_active FROM public.contribution_types WHERE id=NEW.type_id;
 IF TG_OP='INSERT' AND category_active IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'Cannot allocate giving to an inactive category' USING ERRCODE='23514';
 END IF;
 IF category='donation' THEN
   IF NEW.pledge_period_id IS NOT NULL OR NEW.event_fee_obligation_id IS NOT NULL THEN
     RAISE EXCEPTION 'Donation cannot target pledge or fee' USING ERRCODE='23514'; END IF;
 ELSIF category='pledge' THEN
   IF NEW.pledge_period_id IS NULL OR NEW.event_fee_obligation_id IS NOT NULL THEN
     RAISE EXCEPTION 'Pledge allocation must reference exactly one pledge period' USING ERRCODE='23514'; END IF;
   SELECT p.member_id,p.type_id INTO pledge_member,pledge_type
   FROM public.pledge_periods pp JOIN public.pledges p ON p.id=pp.pledge_id WHERE pp.id=NEW.pledge_period_id;
   IF parent_member IS NULL OR parent_member IS DISTINCT FROM pledge_member OR NEW.type_id<>pledge_type THEN
     RAISE EXCEPTION 'Pledge allocation owner or category mismatch' USING ERRCODE='23514'; END IF;
 ELSIF category='event_fee' THEN
   IF NEW.event_fee_obligation_id IS NULL OR NEW.pledge_period_id IS NOT NULL THEN
     RAISE EXCEPTION 'Event-fee allocation must reference a fee obligation' USING ERRCODE='23514'; END IF;
   SELECT member_id INTO fee_member FROM public.event_fee_obligations WHERE id=NEW.event_fee_obligation_id;
   IF parent_member IS NULL OR parent_member IS DISTINCT FROM fee_member THEN
     RAISE EXCEPTION 'Event fee obligation belongs to another member' USING ERRCODE='23514'; END IF;
 ELSE RAISE EXCEPTION 'Unknown or missing contribution classification' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' THEN
   IF NEW.contribution_id<>OLD.contribution_id THEN
     RAISE EXCEPTION 'Cannot move an allocation to a different contribution' USING ERRCODE='23514';
   END IF;
   IF parent_status='verified' THEN
     RAISE EXCEPTION 'Verified contribution allocations are immutable; use reversal and replacement' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER allocations_validate BEFORE INSERT OR UPDATE ON public.contribution_allocations
 FOR EACH ROW EXECUTE FUNCTION app_private.validate_allocation();
CREATE OR REPLACE FUNCTION app_private.prevent_finalized_allocation_edit() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE parent_status text;
BEGIN
 SELECT status INTO parent_status FROM public.contributions WHERE id=OLD.contribution_id FOR UPDATE;
 IF parent_status='verified' THEN
   RAISE EXCEPTION 'Verified giving allocation cannot be changed; use reversal' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER allocations_no_verified_delete BEFORE DELETE ON public.contribution_allocations
 FOR EACH ROW EXECUTE FUNCTION app_private.prevent_finalized_allocation_edit();

-- Allocation totals are checked AT COMMIT, not per row: multiple item rows may be inserted in one transaction.
CREATE OR REPLACE FUNCTION app_private.enforce_allocation_total() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE cid uuid; expected bigint; actual numeric; parent_status text;
BEGIN
 IF TG_TABLE_NAME='contributions' THEN
   cid:=NEW.id;
 ELSIF TG_OP='DELETE' THEN
   cid:=OLD.contribution_id;
 ELSE
   cid:=NEW.contribution_id;
 END IF;
 SELECT c.amount_cents,c.status INTO expected,parent_status FROM public.contributions c WHERE c.id=cid;
 IF NOT FOUND OR parent_status='draft' THEN RETURN NULL; END IF;
 SELECT coalesce(sum(a.amount_cents),0) INTO actual FROM public.contribution_allocations a WHERE a.contribution_id=cid;
 IF actual <> expected THEN
   RAISE EXCEPTION 'Allocation total % does not equal contribution total % (contribution %)',actual,expected,cid USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER contributions_allocation_total AFTER INSERT OR UPDATE ON public.contributions
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.enforce_allocation_total();
CREATE CONSTRAINT TRIGGER allocations_total_insert AFTER INSERT ON public.contribution_allocations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.enforce_allocation_total();
CREATE CONSTRAINT TRIGGER allocations_total_update AFTER UPDATE ON public.contribution_allocations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.enforce_allocation_total();
CREATE CONSTRAINT TRIGGER allocations_total_delete AFTER DELETE ON public.contribution_allocations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.enforce_allocation_total();

-- A rejected receipt must identify the Finance reviewer (separate from approved verification).
ALTER TABLE public.contributions
 ADD COLUMN rejected_by uuid REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 ADD COLUMN rejected_at timestamptz,
 ADD CONSTRAINT contribution_rejection_actor_required CHECK(status<>'rejected' OR (rejected_by IS NOT NULL AND rejected_at IS NOT NULL)),
 ADD CONSTRAINT contribution_rejection_fields_consistent CHECK((rejected_by IS NULL)=(rejected_at IS NULL)),
 ADD CONSTRAINT contribution_only_rejected_has_reviewer CHECK(status='rejected' OR rejected_by IS NULL);

-- Financial verification actor must be an active Finance Administrator.
CREATE OR REPLACE FUNCTION app_private.enforce_contribution_workflow() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NOT app_private.account_has_role(NEW.recorded_by,'finance_admin') THEN
     RAISE EXCEPTION 'Only an eligible Finance Administrator may record giving' USING ERRCODE='42501';
   END IF;
 END IF;
 IF NEW.status='verified' AND NOT app_private.account_has_role(NEW.verified_by,'finance_admin') THEN
   RAISE EXCEPTION 'Only an eligible Finance Administrator may verify giving' USING ERRCODE='42501';
 END IF;
 IF NEW.status='rejected' AND NOT app_private.account_has_role(NEW.rejected_by,'finance_admin') THEN
   RAISE EXCEPTION 'Only an eligible Finance Administrator may reject GCash evidence' USING ERRCODE='42501';
 END IF;
 IF NEW.status='pending_verification' AND NEW.rejection_reason IS NOT NULL THEN
   RAISE EXCEPTION 'Clear previous rejection reason before re-submission' USING ERRCODE='23514'; END IF;
 IF NEW.status IN ('draft','pending_receipt') AND NEW.current_receipt_id IS NOT NULL THEN
   RAISE EXCEPTION 'Receipt cannot be linked before submitted state' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
   IF OLD.status='verified' THEN
     RAISE EXCEPTION 'Verified giving is immutable; use a reversal' USING ERRCODE='23514';
   END IF;
   IF (NEW.member_id,NEW.recorded_by,NEW.method,NEW.amount_cents,NEW.given_on)
      IS DISTINCT FROM (OLD.member_id,OLD.recorded_by,OLD.method,OLD.amount_cents,OLD.given_on) THEN
     IF OLD.status<>'draft' OR EXISTS(SELECT 1 FROM public.contribution_allocations WHERE contribution_id=OLD.id) THEN
       RAISE EXCEPTION 'Change giving identity/amount before allocations and finalization' USING ERRCODE='23514';
     END IF;
   END IF;
   IF NEW.status<>OLD.status AND NOT (
      (OLD.status='draft' AND (NEW.status='pending_receipt' AND NEW.method='gcash' OR NEW.status='verified' AND NEW.method='cash'))
      OR (OLD.status='pending_receipt' AND NEW.status='pending_verification' AND NEW.current_receipt_id IS NOT NULL)
      OR (OLD.status='pending_verification' AND NEW.status IN ('verified','rejected'))
      OR (OLD.status='rejected' AND NEW.status='pending_verification' AND NEW.current_receipt_id IS DISTINCT FROM OLD.current_receipt_id)
   ) THEN RAISE EXCEPTION 'Invalid contribution status transition: % -> %',OLD.status,NEW.status USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER contributions_workflow BEFORE INSERT OR UPDATE ON public.contributions
 FOR EACH ROW EXECUTE FUNCTION app_private.enforce_contribution_workflow();
CREATE OR REPLACE FUNCTION app_private.log_contribution_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid;
BEGIN
 IF OLD.status IS DISTINCT FROM NEW.status THEN
   IF NEW.status='pending_verification' AND NEW.current_receipt_id IS NOT NULL THEN
     SELECT uploaded_by INTO actor FROM public.contribution_receipts WHERE id=NEW.current_receipt_id;
   END IF;
   actor:=coalesce(app_private.current_actor(),NEW.verified_by,NEW.rejected_by,actor,NEW.recorded_by);
   INSERT INTO public.contribution_review_events(contribution_id,actor_account_id,from_status,to_status,reason)
   VALUES(NEW.id,actor,OLD.status,NEW.status,NEW.rejection_reason);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER contribution_status_event AFTER UPDATE OF status ON public.contributions
 FOR EACH ROW EXECUTE FUNCTION app_private.log_contribution_transition();
CREATE OR REPLACE FUNCTION app_private.validate_receipt_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE m uuid; method text; current_state text;
BEGIN
 SELECT c.member_id,c.method,c.status INTO m,method,current_state FROM public.contributions c WHERE c.id=NEW.contribution_id;
 IF method<>'gcash' OR current_state NOT IN ('pending_receipt','rejected') THEN
   RAISE EXCEPTION 'Receipt upload allowed only on pending or rejected GCash giving' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.member_accounts a JOIN public.members x ON x.id=a.member_id WHERE a.id=NEW.uploaded_by AND a.member_id=m AND a.account_status='active' AND x.status='active') THEN
   RAISE EXCEPTION 'Only active contributor account may upload this GCash receipt' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER receipts_validate BEFORE INSERT ON public.contribution_receipts
 FOR EACH ROW EXECUTE FUNCTION app_private.validate_receipt_insert();
CREATE OR REPLACE FUNCTION app_private.validate_reversal() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE state text;
BEGIN
 SELECT status INTO state FROM public.contributions WHERE id=NEW.contribution_id;
 IF state<>'verified' THEN RAISE EXCEPTION 'Only verified giving may be reversed' USING ERRCODE='23514'; END IF;
 IF NOT app_private.account_has_role(NEW.reversed_by,'finance_admin') THEN
   RAISE EXCEPTION 'Only eligible Finance Administrator may reverse giving' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER reversal_validate BEFORE INSERT ON public.contribution_reversals
 FOR EACH ROW EXECUTE FUNCTION app_private.validate_reversal();

-- Reservation/media approval actor eligibility is checked at DB layer, not merely by UI.
CREATE OR REPLACE FUNCTION app_private.is_reservation_approver(p_actor uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT app_private.account_has_role(p_actor,'media_admin') OR EXISTS(
   SELECT 1 FROM public.member_accounts a JOIN public.members m ON m.id=a.member_id
   JOIN public.member_positions mp ON mp.member_id=m.id
   JOIN public.church_positions cp ON cp.id=mp.position_id
   WHERE a.id=p_actor AND a.account_status='active' AND m.status='active' AND lower(cp.name)='pastor'
 )
$$;
CREATE OR REPLACE FUNCTION app_private.validate_reservation_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NOT EXISTS(SELECT 1 FROM public.members m WHERE m.id=NEW.requester_member_id AND m.status='active') THEN
     RAISE EXCEPTION 'Only active members may create new building requests' USING ERRCODE='42501';
   END IF;
 END IF;
 IF NEW.status IN ('approved','rejected') AND NOT app_private.is_reservation_approver(NEW.decided_by) THEN
   RAISE EXCEPTION 'Only eligible Pastor/Media approver may decide building reservation' USING ERRCODE='42501';
 END IF;
 IF TG_OP='UPDATE' AND OLD.status IN ('approved','rejected','cancelled')
    AND NEW.status<>OLD.status THEN
   RAISE EXCEPTION 'Finalized reservation cannot be re-decided; create new request' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER reservations_decisions BEFORE INSERT OR UPDATE ON public.reservations
 FOR EACH ROW EXECUTE FUNCTION app_private.validate_reservation_decision();
CREATE OR REPLACE FUNCTION app_private.validate_announcement_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NOT EXISTS(SELECT 1 FROM public.members m WHERE m.id=NEW.submitted_by_member_id AND m.status='active') THEN
     RAISE EXCEPTION 'Only active members may submit announcements' USING ERRCODE='42501';
   END IF;
 END IF;
 IF NEW.status IN ('published','rejected') AND NOT app_private.account_has_role(NEW.decided_by,'media_admin') THEN
   RAISE EXCEPTION 'Only active Media Administrator may review announcements' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER announcements_decisions BEFORE INSERT OR UPDATE ON public.announcements
 FOR EACH ROW EXECUTE FUNCTION app_private.validate_announcement_decision();

-- Super Admin self-MFA recovery prohibition is structural (actor authority remains trusted-server checked).
ALTER TABLE public.security_recovery_cases
 ADD CONSTRAINT recovery_no_self_verification CHECK(verified_by IS NULL OR verified_by<>target_account_id),
 ADD CONSTRAINT recovery_no_self_approval CHECK(approved_by IS NULL OR approved_by<>target_account_id),
 ADD CONSTRAINT recovery_verification_before_approval CHECK(approved_at IS NULL OR (verified_at IS NOT NULL AND approved_at>=verified_at));

-- Everything sensitive is accessed through audited server endpoints, not client table queries.
-- Revoke ONLY project-owned CHMS tables: never change other applications' existing tables.
DO $$
DECLARE tabname text;
BEGIN
 FOR tabname IN SELECT unnest(ARRAY[
  'members','member_accounts','member_status_history','member_invitations',
  'system_roles','permissions','role_permissions','account_role_assignments','role_delegations','role_delegation_scopes',
  'member_pin_credentials','pin_unlock_sessions','recovery_verifier_designations','security_recovery_cases','security_recovery_events',
  'families','family_members','departments','department_memberships','ministries','ministry_memberships',
  'church_positions','member_positions','prayer_assignments','events','event_fees','event_fee_obligations',
  'contribution_types','pledges','pledge_periods','contributions','contribution_receipts','contribution_allocations',
  'contribution_reversals','contribution_review_events','envelope_scans','reservations','announcements','notifications','site_content','audit_logs'
 ]) LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tabname);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated, PUBLIC',tabname);
  EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role',tabname);
 END LOOP;
END $$;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA app_private TO service_role;
-- Do not expose app_private schema in the Supabase PostgREST exposed schemas list.
-- Trusted endpoint code needs to validate user session, PIN unlock, role, TOTP and ownership.

COMMIT;
