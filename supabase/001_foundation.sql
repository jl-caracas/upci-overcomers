-- UPCI Overcomers CHMS / V4 / migration 001
-- Run ONCE in a NEW or reviewed Supabase PostgreSQL project.
-- Does not remove or modify earlier prototype_* tables.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;

-- Identity: a person exists independently of whether they have a Supabase login.
CREATE TABLE public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_number text NOT NULL UNIQUE,
  first_name text NOT NULL CHECK (length(btrim(first_name))>0),
  middle_name text,
  last_name text NOT NULL CHECK (length(btrim(last_name))>0),
  birth_date date, contact text, email text, address text, baptism_date date,
  membership_type text NOT NULL DEFAULT 'regular_attendee' CHECK (membership_type IN ('in_covenant','regular_attendee')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','transferred','deceased')),
  photo_path text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(btrim(member_number))>0)
);
-- Shared household/contact emails are permitted; Supabase Auth controls LOGIN email uniqueness.
CREATE INDEX members_email_lookup_ix ON public.members(lower(btrim(email))) WHERE email IS NOT NULL AND btrim(email)<>'';

CREATE TABLE public.member_accounts (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL UNIQUE REFERENCES public.members(id) ON DELETE RESTRICT,
  account_status text NOT NULL DEFAULT 'active' CHECK(account_status IN ('active','suspended','disabled')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.member_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  membership_type text NOT NULL CHECK(membership_type IN ('in_covenant','regular_attendee')),
  status text NOT NULL CHECK(status IN ('active','inactive','transferred','deceased')),
  changed_by uuid REFERENCES public.member_accounts(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX member_status_history_member_ix ON public.member_status_history(member_id, changed_at DESC);

CREATE TABLE public.member_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  invited_by uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','revoked','expired')),
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  CHECK (expires_at>created_at),
  CHECK (status <> 'accepted' OR accepted_at IS NOT NULL)
);
CREATE UNIQUE INDEX member_invitations_one_pending_ix ON public.member_invitations(member_id) WHERE status='pending';

-- System authorization is separate from ministry / church positions.
CREATE TABLE public.system_roles (
 code text PRIMARY KEY, label text NOT NULL,
 is_administrative boolean NOT NULL DEFAULT false
);
CREATE TABLE public.permissions (
 code text PRIMARY KEY, description text NOT NULL
);
CREATE TABLE public.role_permissions (
 role_code text NOT NULL REFERENCES public.system_roles(code) ON DELETE CASCADE,
 permission_code text NOT NULL REFERENCES public.permissions(code) ON DELETE CASCADE,
 PRIMARY KEY(role_code,permission_code)
);
CREATE TABLE public.account_role_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 role_code text NOT NULL REFERENCES public.system_roles(code) ON DELETE RESTRICT,
 granted_by uuid REFERENCES public.member_accounts(id) ON DELETE SET NULL,
 granted_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
 ended_by uuid REFERENCES public.member_accounts(id) ON DELETE SET NULL,
 CHECK (ended_at IS NULL OR ended_at>granted_at)
);
CREATE UNIQUE INDEX account_role_one_active_ix ON public.account_role_assignments(account_id,role_code) WHERE ended_at IS NULL;
CREATE INDEX account_role_active_lookup_ix ON public.account_role_assignments(account_id) WHERE ended_at IS NULL;

CREATE TABLE public.role_delegations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), delegate_account_id uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 granted_by uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 granted_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz,
 revoked_at timestamptz, revoked_by uuid REFERENCES public.member_accounts(id) ON DELETE SET NULL,
 CHECK (expires_at IS NULL OR expires_at>granted_at), CHECK(revoked_at IS NULL OR revoked_at>=granted_at),
 CHECK (delegate_account_id <> granted_by)
);
CREATE TABLE public.role_delegation_scopes (
 delegation_id uuid NOT NULL REFERENCES public.role_delegations(id) ON DELETE CASCADE,
 allowed_role_code text NOT NULL REFERENCES public.system_roles(code) ON DELETE RESTRICT,
 PRIMARY KEY(delegation_id,allowed_role_code),
 CHECK (allowed_role_code<>'super_admin')
);

-- PWA: server-side verifier and session unlock state; NOT a standalone PIN login.
CREATE TABLE public.member_pin_credentials (
 account_id uuid PRIMARY KEY REFERENCES public.member_accounts(id) ON DELETE CASCADE,
 pin_verifier text NOT NULL CHECK(length(pin_verifier)>=40),
 credential_version integer NOT NULL DEFAULT 1 CHECK(credential_version>0),
 failed_attempts integer NOT NULL DEFAULT 0 CHECK(failed_attempts>=0),
 locked_until timestamptz,
 changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.pin_unlock_sessions (
 account_id uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE CASCADE,
 auth_session_id uuid NOT NULL,
 unlocked_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 revoked_at timestamptz, credential_version integer NOT NULL CHECK(credential_version>0),
 PRIMARY KEY(account_id,auth_session_id),
 CHECK (expires_at>unlocked_at)
);
CREATE INDEX pin_unlock_expiry_ix ON public.pin_unlock_sessions(expires_at) WHERE revoked_at IS NULL;

-- Structural support for previously confirmed supervised TOTP recovery policy.
-- Workflow authorization/identity evidence checks MUST be implemented in trusted server code.
CREATE TABLE public.recovery_verifier_designations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), verifier_account_id uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 granted_by uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 granted_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 revoked_by uuid REFERENCES public.member_accounts(id) ON DELETE SET NULL,
 CHECK(verifier_account_id<>granted_by), CHECK(revoked_at IS NULL OR revoked_at>=granted_at)
);
CREATE UNIQUE INDEX recovery_verifier_one_active_ix ON public.recovery_verifier_designations(verifier_account_id) WHERE revoked_at IS NULL;
CREATE TABLE public.security_recovery_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), target_account_id uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 recovery_type text NOT NULL DEFAULT 'lost_totp' CHECK(recovery_type IN ('lost_totp','account_access')),
 reason text NOT NULL CHECK(length(btrim(reason))>0),
 status text NOT NULL DEFAULT 'pending_verification' CHECK(status IN ('pending_verification','pending_approval','approved','reset_in_progress','awaiting_enrollment','completed','rejected','cancelled','requires_reconciliation')),
 verification_method text CHECK(verification_method IN ('in_person','live_video')),
 verified_by uuid REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 verified_at timestamptz,
 verification_notes text,
 approved_by uuid REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 approved_at timestamptz,
 completed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((verified_at IS NULL) = (verified_by IS NULL)),
 CHECK ((approved_at IS NULL) = (approved_by IS NULL)),
 CHECK (status NOT IN ('pending_approval','approved','reset_in_progress','awaiting_enrollment','completed') OR verified_at IS NOT NULL),
 CHECK (status NOT IN ('approved','reset_in_progress','awaiting_enrollment','completed') OR approved_at IS NOT NULL),
 CHECK (status <> 'completed' OR completed_at IS NOT NULL)
);
CREATE UNIQUE INDEX security_recovery_one_open_totp_ix ON public.security_recovery_cases(target_account_id,recovery_type)
 WHERE status IN ('pending_verification','pending_approval','approved','reset_in_progress','awaiting_enrollment','requires_reconciliation');
CREATE TABLE public.security_recovery_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES public.security_recovery_cases(id) ON DELETE RESTRICT,
 actor_account_id uuid REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 action text NOT NULL CHECK(length(btrim(action))>0),
 result text NOT NULL CHECK(length(btrim(result))>0),
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);

-- Organization, historical memberships, church positions.
CREATE TABLE public.families (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE CHECK(length(btrim(name))>0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.family_members (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), family_id uuid NOT NULL REFERENCES public.families(id) ON DELETE RESTRICT,
 member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
 family_role text, start_at timestamptz NOT NULL DEFAULT now(), end_at timestamptz,
 CHECK(end_at IS NULL OR end_at>start_at)
);
ALTER TABLE public.family_members ADD CONSTRAINT family_no_overlapping_memberships
 EXCLUDE USING gist (member_id WITH =, tstzrange(start_at,coalesce(end_at,'infinity'::timestamptz),'[)') WITH &&);
CREATE INDEX family_members_group_ix ON public.family_members(family_id) WHERE end_at IS NULL;

CREATE TABLE public.departments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE CHECK(length(btrim(name))>0), active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.department_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
 member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
 role text NOT NULL DEFAULT 'member' CHECK(role IN ('leader','assistant_leader','member')),
 start_at timestamptz NOT NULL DEFAULT now(), end_at timestamptz,
 CHECK(end_at IS NULL OR end_at>start_at)
);
ALTER TABLE public.department_memberships ADD CONSTRAINT department_one_per_member_at_time
 EXCLUDE USING gist (member_id WITH =, tstzrange(start_at,coalesce(end_at,'infinity'::timestamptz),'[)') WITH &&);
ALTER TABLE public.department_memberships ADD CONSTRAINT department_one_leader_at_time
 EXCLUDE USING gist (department_id WITH =, tstzrange(start_at,coalesce(end_at,'infinity'::timestamptz),'[)') WITH &&) WHERE(role='leader');
CREATE INDEX department_memberships_department_ix ON public.department_memberships(department_id) WHERE end_at IS NULL;

CREATE TABLE public.ministries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE CHECK(length(btrim(name))>0), active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.ministry_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ministry_id uuid NOT NULL REFERENCES public.ministries(id) ON DELETE RESTRICT,
 member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
 role text NOT NULL DEFAULT 'member' CHECK(role IN ('leader','assistant_leader','member')),
 start_at timestamptz NOT NULL DEFAULT now(), end_at timestamptz,
 CHECK(end_at IS NULL OR end_at>start_at)
);
ALTER TABLE public.ministry_memberships ADD CONSTRAINT ministry_no_duplicate_member_period
 EXCLUDE USING gist (ministry_id WITH =,member_id WITH =,tstzrange(start_at,coalesce(end_at,'infinity'::timestamptz),'[)') WITH &&);
ALTER TABLE public.ministry_memberships ADD CONSTRAINT ministry_one_leader_at_time
 EXCLUDE USING gist (ministry_id WITH =,tstzrange(start_at,coalesce(end_at,'infinity'::timestamptz),'[)') WITH &&) WHERE(role='leader');
CREATE INDEX ministry_memberships_member_ix ON public.ministry_memberships(member_id) WHERE end_at IS NULL;

CREATE TABLE public.church_positions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE);
CREATE TABLE public.member_positions (
 member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
 position_id uuid NOT NULL REFERENCES public.church_positions(id) ON DELETE RESTRICT,
 PRIMARY KEY(member_id,position_id)
);
CREATE TABLE public.prayer_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
 weekday smallint NOT NULL CHECK(weekday BETWEEN 0 AND 5), -- 0=Monday ... 5=Saturday
 start_at timestamptz NOT NULL DEFAULT now(), end_at timestamptz,
 CHECK(end_at IS NULL OR end_at>start_at)
);
ALTER TABLE public.prayer_assignments ADD CONSTRAINT prayer_one_day_per_member_at_time
 EXCLUDE USING gist (member_id WITH =,tstzrange(start_at,coalesce(end_at,'infinity'::timestamptz),'[)') WITH &&);

-- Church events and event-based fees.
CREATE TABLE public.events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL CHECK(length(btrim(title))>0), description text,
 starts_at timestamptz NOT NULL, ends_at timestamptz,
 created_by uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(ends_at IS NULL OR ends_at>starts_at)
);
CREATE TABLE public.event_fees (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL CHECK(length(btrim(title))>0),
 event_id uuid REFERENCES public.events(id) ON DELETE RESTRICT,
 amount_cents bigint NOT NULL CHECK(amount_cents>0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.event_fee_obligations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), fee_id uuid NOT NULL REFERENCES public.event_fees(id) ON DELETE RESTRICT,
 member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
 expected_cents bigint NOT NULL CHECK(expected_cents>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(fee_id,member_id)
);

-- Giving and pledge business core: integer centavos, allocations, monthly installments.
CREATE TABLE public.contribution_types (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL UNIQUE,
 classification text NOT NULL CHECK(classification IN ('donation','pledge','event_fee')),
 active boolean NOT NULL DEFAULT true,
 CHECK(length(btrim(code))>0),CHECK(length(btrim(name))>0)
);
CREATE TABLE public.pledges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
 type_id uuid NOT NULL REFERENCES public.contribution_types(id) ON DELETE RESTRICT,
 title text NOT NULL CHECK(length(btrim(title))>0),
 kind text NOT NULL CHECK(kind IN ('regular','special')),
 frequency text NOT NULL CHECK(frequency IN ('monthly','one_time')),
 start_month date NOT NULL, end_month date,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(start_month=date_trunc('month',start_month::timestamp)::date),
 CHECK(end_month IS NULL OR end_month=date_trunc('month',end_month::timestamp)::date),
 CHECK(end_month IS NULL OR end_month>=start_month)
);
CREATE INDEX pledges_member_ix ON public.pledges(member_id);
CREATE TABLE public.pledge_periods (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pledge_id uuid NOT NULL REFERENCES public.pledges(id) ON DELETE RESTRICT,
 due_month date NOT NULL, expected_cents bigint NOT NULL CHECK(expected_cents>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(pledge_id,due_month),
 CHECK(due_month=date_trunc('month',due_month::timestamp)::date)
);
CREATE INDEX pledge_periods_pledge_ix ON public.pledge_periods(pledge_id,due_month);
CREATE TABLE public.contributions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid REFERENCES public.members(id) ON DELETE RESTRICT, -- NULL only for anonymous CASH donation
 recorded_by uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 method text NOT NULL CHECK(method IN ('cash','gcash')),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','verified','pending_receipt','pending_verification','rejected')),
 amount_cents bigint NOT NULL CHECK(amount_cents>0),
 given_on date NOT NULL DEFAULT CURRENT_DATE,
 reference text, current_receipt_id uuid,
 verified_by uuid REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 verified_at timestamptz, rejection_reason text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(method<>'gcash' OR member_id IS NOT NULL),
 CHECK((method='cash' AND status IN ('draft','verified') AND current_receipt_id IS NULL)
    OR (method='gcash' AND status IN ('draft','pending_receipt','pending_verification','verified','rejected'))),
 CHECK(status NOT IN ('pending_verification','rejected') OR current_receipt_id IS NOT NULL),
 CHECK(status <> 'verified' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL AND
          (method='cash' OR current_receipt_id IS NOT NULL))),
 CHECK((verified_by IS NULL AND verified_at IS NULL) OR (verified_by IS NOT NULL AND verified_at IS NOT NULL)),
 CHECK(status = 'verified' OR verified_by IS NULL),
 CHECK(status <> 'rejected' OR length(btrim(coalesce(rejection_reason,'')))>0)
);
CREATE INDEX contributions_member_status_ix ON public.contributions(member_id,status,given_on DESC);
CREATE INDEX contributions_finance_date_ix ON public.contributions(given_on DESC,status);
CREATE UNIQUE INDEX contributions_gcash_reference_unique_ix ON public.contributions(lower(btrim(reference)))
 WHERE method='gcash' AND reference IS NOT NULL AND btrim(reference)<>'';

CREATE TABLE public.contribution_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contribution_id uuid NOT NULL REFERENCES public.contributions(id) ON DELETE RESTRICT,
 uploaded_by uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 storage_path text NOT NULL UNIQUE CHECK(length(btrim(storage_path))>0),
 content_type text NOT NULL CHECK(content_type IN ('image/jpeg','image/png','image/webp')),
 uploaded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,contribution_id)
);
ALTER TABLE public.contributions ADD CONSTRAINT contribution_current_receipt_belongs_to_parent
 FOREIGN KEY(current_receipt_id,id) REFERENCES public.contribution_receipts(id,contribution_id)
 DEFERRABLE INITIALLY IMMEDIATE;
CREATE INDEX contribution_receipts_parent_ix ON public.contribution_receipts(contribution_id,uploaded_at DESC);

CREATE TABLE public.contribution_allocations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 contribution_id uuid NOT NULL REFERENCES public.contributions(id) ON DELETE RESTRICT,
 type_id uuid NOT NULL REFERENCES public.contribution_types(id) ON DELETE RESTRICT,
 amount_cents bigint NOT NULL CHECK(amount_cents>0),
 pledge_period_id uuid REFERENCES public.pledge_periods(id) ON DELETE RESTRICT,
 event_fee_obligation_id uuid REFERENCES public.event_fee_obligations(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (NOT (pledge_period_id IS NOT NULL AND event_fee_obligation_id IS NOT NULL))
);
CREATE INDEX contribution_allocations_parent_ix ON public.contribution_allocations(contribution_id);
CREATE INDEX contribution_allocations_pledge_ix ON public.contribution_allocations(pledge_period_id) WHERE pledge_period_id IS NOT NULL;
CREATE INDEX contribution_allocations_fee_ix ON public.contribution_allocations(event_fee_obligation_id) WHERE event_fee_obligation_id IS NOT NULL;

CREATE TABLE public.contribution_reversals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contribution_id uuid NOT NULL UNIQUE REFERENCES public.contributions(id) ON DELETE RESTRICT,
 reversed_by uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(length(btrim(reason))>=5),
 reversed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.contribution_review_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contribution_id uuid NOT NULL REFERENCES public.contributions(id) ON DELETE RESTRICT,
 actor_account_id uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 from_status text NOT NULL, to_status text NOT NULL,
 reason text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contribution_review_events_parent_ix ON public.contribution_review_events(contribution_id,created_at DESC);
CREATE TABLE public.envelope_scans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), uploaded_by uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 storage_path text NOT NULL UNIQUE, raw_text text,
 review_status text NOT NULL DEFAULT 'draft' CHECK(review_status IN ('draft','reviewed','discarded')),
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.reservations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requester_member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
 title text NOT NULL CHECK(length(btrim(title))>0), purpose text NOT NULL CHECK(length(btrim(purpose))>0),
 department_id uuid REFERENCES public.departments(id) ON DELETE RESTRICT,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled')),
 decided_by uuid REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 decided_at timestamptz, decision_note text,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(starts_at<ends_at),
 CHECK((decided_by IS NULL)=(decided_at IS NULL)),
 CHECK(status NOT IN ('approved','rejected') OR decided_by IS NOT NULL)
);
ALTER TABLE public.reservations ADD CONSTRAINT reservations_no_approved_overlaps
 EXCLUDE USING gist (tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status='approved');
CREATE INDEX reservations_requester_ix ON public.reservations(requester_member_id,starts_at DESC);

CREATE TABLE public.announcements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL CHECK(length(btrim(title))>0),
 content text NOT NULL CHECK(length(btrim(content))>0), event_date date,
 submitted_by_member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','published','rejected')),
 published_at timestamptz, decided_by uuid REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (status<>'published' OR (published_at IS NOT NULL AND decided_by IS NOT NULL))
);
CREATE TABLE public.notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE RESTRICT,
 title text NOT NULL, message text NOT NULL,
 section text NOT NULL DEFAULT 'dashboard', kind text NOT NULL DEFAULT 'info',
 read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_unread_ix ON public.notifications(account_id,created_at DESC) WHERE read_at IS NULL;
CREATE TABLE public.site_content (
 key text PRIMARY KEY, value text NOT NULL, updated_by uuid REFERENCES public.member_accounts(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_account_id uuid REFERENCES public.member_accounts(id) ON DELETE SET NULL,
 action text NOT NULL, entity text NOT NULL, entity_id text,
 details jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_actor_ix ON public.audit_logs(actor_account_id,created_at DESC);

COMMIT;
