-- Apply after the four installed CHMS V4 migrations.
-- These invoker functions are callable only by the server's service_role.
BEGIN;

CREATE OR REPLACE FUNCTION public.chms_record_giving(
  p_id uuid, p_actor uuid, p_member uuid, p_method text, p_date date,
  p_reference text, p_lines jsonb
) RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  total bigint;
  selected_id uuid;
BEGIN
  IF NOT app_private.account_has_role(p_actor, 'finance_admin')
    OR p_method NOT IN ('cash', 'gcash') THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Expected 1 to 20 allocations' USING ERRCODE = '22023';
  END IF;
  SELECT sum(amount_cents) INTO total
  FROM jsonb_to_recordset(p_lines) AS x(amount_cents bigint);
  IF p_member IS NULL AND EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_lines) AS x(type_id uuid)
    LEFT JOIN public.contribution_types t ON t.id = x.type_id
    WHERE t.code IS DISTINCT FROM 'offering'
  ) THEN
    RAISE EXCEPTION 'Anonymous giving must be an offering' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.contributions(id, member_id, recorded_by, method, amount_cents, given_on, reference)
  VALUES (p_id, p_member, p_actor, p_method, total, p_date, p_reference)
  ON CONFLICT (id) DO NOTHING RETURNING id INTO selected_id;
  IF selected_id IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.contributions c
      WHERE c.id = p_id AND c.recorded_by = p_actor AND c.status <> 'draft'
        AND c.member_id IS NOT DISTINCT FROM p_member AND c.method = p_method
        AND c.given_on = p_date AND c.reference IS NOT DISTINCT FROM p_reference
        AND c.amount_cents = total
    ) AND (
      SELECT jsonb_agg(to_jsonb(a) ORDER BY to_jsonb(a))
      FROM (SELECT type_id, amount_cents, pledge_period_id, event_fee_obligation_id
            FROM public.contribution_allocations WHERE contribution_id = p_id) a
    ) = (
      SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x))
      FROM jsonb_to_recordset(p_lines) AS x(type_id uuid, amount_cents bigint, pledge_period_id uuid, event_fee_obligation_id uuid)
    ) THEN
      RETURN p_id;
    END IF;
    RAISE EXCEPTION 'Request ID is already in use' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.contribution_allocations(contribution_id, type_id, amount_cents, pledge_period_id, event_fee_obligation_id)
  SELECT p_id, x.type_id, x.amount_cents, x.pledge_period_id, x.event_fee_obligation_id
  FROM jsonb_to_recordset(p_lines) AS x(type_id uuid, amount_cents bigint, pledge_period_id uuid, event_fee_obligation_id uuid);
  UPDATE public.contributions SET
    status = CASE WHEN p_method = 'cash' THEN 'verified' ELSE 'pending_receipt' END,
    verified_by = CASE WHEN p_method = 'cash' THEN p_actor END,
    verified_at = CASE WHEN p_method = 'cash' THEN now() END
  WHERE id = p_id;
  RETURN p_id;
END $$;

CREATE OR REPLACE FUNCTION public.chms_attach_receipt(
  p_contribution uuid, p_account uuid, p_path text, p_content_type text
) RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  giving public.contributions%ROWTYPE;
  receipt uuid;
BEGIN
  SELECT * INTO giving FROM public.contributions WHERE id = p_contribution FOR UPDATE;
  IF NOT FOUND OR giving.method <> 'gcash' OR giving.status NOT IN ('pending_receipt', 'rejected') THEN
    RAISE EXCEPTION 'Giving is no longer awaiting a receipt' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.contribution_receipts(contribution_id, uploaded_by, storage_path, content_type)
  VALUES (p_contribution, p_account, p_path, p_content_type) RETURNING id INTO receipt;
  UPDATE public.contributions SET current_receipt_id = receipt, status = 'pending_verification',
    rejected_by = NULL, rejected_at = NULL, rejection_reason = NULL
  WHERE id = p_contribution;
  RETURN receipt;
END $$;

CREATE OR REPLACE FUNCTION public.chms_create_pledge(
  p_actor uuid, p_member uuid, p_type uuid, p_title text, p_kind text,
  p_frequency text, p_from date, p_through date, p_expected bigint
) RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE new_pledge uuid;
BEGIN
  IF NOT app_private.account_has_role(p_actor, 'finance_admin') THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = '42501';
  END IF;
  IF p_through < p_from OR p_through >= p_from + interval '60 months'
    OR (p_frequency = 'one_time' AND p_through <> p_from) THEN
    RAISE EXCEPTION 'Invalid pledge schedule' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.pledges (member_id, type_id, title, kind, frequency, start_month, end_month)
  VALUES (p_member, p_type, p_title, p_kind, p_frequency, p_from, p_through) RETURNING id INTO new_pledge;
  INSERT INTO public.pledge_periods(pledge_id, due_month, expected_cents)
  SELECT new_pledge, month::date, p_expected FROM generate_series(p_from::timestamp, p_through::timestamp, interval '1 month') AS month;
  RETURN new_pledge;
END $$;

CREATE OR REPLACE FUNCTION public.chms_create_event_fee(p_title text, p_amount bigint, p_members uuid[], p_event uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE fee uuid;
BEGIN
  IF coalesce(cardinality(p_members),0) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Select event participants' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.event_fees(title, amount_cents, event_id) VALUES (p_title, p_amount, p_event) RETURNING id INTO fee;
  INSERT INTO public.event_fee_obligations(fee_id, member_id, expected_cents)
  SELECT DISTINCT fee, member, p_amount FROM unnest(p_members) AS member;
  RETURN fee;
END $$;

CREATE OR REPLACE FUNCTION public.chms_balances(p_member uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT jsonb_build_object(
  'pledges', (SELECT coalesce(jsonb_agg(p ORDER BY due_month DESC), '[]'::jsonb)
    FROM app_private.v_pledge_period_balances p WHERE p.member_id = p_member),
  'fees', (SELECT coalesce(jsonb_agg(f ORDER BY title), '[]'::jsonb)
    FROM app_private.v_event_fee_balances f WHERE f.member_id = p_member)
 );
$$;

CREATE OR REPLACE FUNCTION public.chms_report(p_from date, p_before date)
RETURNS TABLE(given_month date, name text, total_cents bigint)
LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT r.given_month,r.name,r.total_cents FROM app_private.v_monthly_finance_categories r
 WHERE r.given_month >= p_from AND r.given_month < p_before ORDER BY r.given_month DESC, r.name;
$$;

CREATE OR REPLACE FUNCTION public.chms_birthdays(p_month integer)
RETURNS TABLE(first_name text,last_name text,birth_month integer,birth_day integer)
LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT b.first_name,b.last_name,b.birth_month,b.birth_day
 FROM app_private.v_birthday_directory b WHERE b.birth_month = p_month ORDER BY b.birth_day,b.last_name;
$$;

CREATE OR REPLACE FUNCTION public.chms_save_member(p_id uuid, p_actor uuid, p_fields jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE incoming public.members := jsonb_populate_record(NULL::public.members, p_fields);
  saved_id uuid;
BEGIN
  PERFORM set_config('app.chms_actor_id', p_actor::text, true);
  IF p_id IS NULL THEN
    INSERT INTO public.members(member_number, first_name, last_name, birth_date, email, contact, membership_type, status)
    VALUES (incoming.member_number,incoming.first_name,incoming.last_name,incoming.birth_date,
      incoming.email,incoming.contact,incoming.membership_type,incoming.status) RETURNING id INTO saved_id;
  ELSE
    UPDATE public.members SET member_number = incoming.member_number, first_name = incoming.first_name,
      last_name = incoming.last_name, birth_date = incoming.birth_date, email = incoming.email,
      contact = incoming.contact, membership_type = incoming.membership_type, status = incoming.status
    WHERE id = p_id RETURNING id INTO saved_id;
    IF saved_id IS NULL THEN RAISE EXCEPTION 'Member not found' USING ERRCODE = '22023'; END IF;
  END IF;
  RETURN saved_id;
END $$;

CREATE OR REPLACE FUNCTION public.chms_assign_group(
  p_kind text, p_member uuid, p_group uuid, p_role text, p_weekday integer
) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE moment timestamptz;
BEGIN
  PERFORM 1 FROM public.members WHERE id = p_member FOR UPDATE;
  moment := clock_timestamp();
  CASE p_kind
    WHEN 'family' THEN
      UPDATE public.family_members SET end_at = moment WHERE member_id = p_member AND end_at IS NULL AND start_at < moment;
      INSERT INTO public.family_members(member_id,family_id,start_at) VALUES(p_member,p_group,moment);
    WHEN 'department' THEN
      UPDATE public.department_memberships SET end_at = moment WHERE member_id = p_member AND end_at IS NULL AND start_at < moment;
      INSERT INTO public.department_memberships(member_id,department_id,role,start_at) VALUES(p_member,p_group,p_role,moment);
    WHEN 'ministry' THEN
      UPDATE public.ministry_memberships SET end_at = moment WHERE member_id = p_member AND ministry_id = p_group AND end_at IS NULL AND start_at < moment;
      INSERT INTO public.ministry_memberships(member_id,ministry_id,role,start_at) VALUES(p_member,p_group,p_role,moment);
    WHEN 'prayer' THEN
      UPDATE public.prayer_assignments SET end_at = moment WHERE member_id = p_member AND end_at IS NULL AND start_at < moment;
      INSERT INTO public.prayer_assignments(member_id,weekday,start_at) VALUES(p_member,p_weekday,moment);
    ELSE RAISE EXCEPTION 'Unknown assignment type' USING ERRCODE = '22023';
  END CASE;
END $$;

CREATE OR REPLACE FUNCTION public.chms_change_role(p_actor uuid, p_account uuid, p_role text, p_grant boolean)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE changed_id uuid;
BEGIN
  IF NOT app_private.account_has_role(p_actor, 'super_admin') OR p_role = 'super_admin' THEN
    RAISE EXCEPTION 'This role change is restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.member_accounts WHERE id = p_account FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found' USING ERRCODE = '22023'; END IF;
  IF p_grant THEN
    INSERT INTO public.account_role_assignments(account_id, role_code, granted_by)
    VALUES(p_account, p_role, p_actor)
    ON CONFLICT (account_id, role_code) WHERE ended_at IS NULL DO NOTHING RETURNING id INTO changed_id;
  ELSE
    UPDATE public.account_role_assignments SET ended_at = clock_timestamp(), ended_by = p_actor
    WHERE account_id = p_account AND role_code = p_role AND ended_at IS NULL RETURNING id INTO changed_id;
  END IF;
  IF changed_id IS NOT NULL THEN
    INSERT INTO public.audit_logs(actor_account_id, action, entity, entity_id, details)
    VALUES (p_actor, CASE WHEN p_grant THEN 'role.grant' ELSE 'role.revoke' END, 'account_role_assignments',
      changed_id::text, jsonb_build_object('account_id',p_account,'role',p_role));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.chms_link_account(p_actor uuid, p_member uuid, p_account uuid)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT (app_private.account_has_role(p_actor, 'membership_admin')
    OR app_private.account_has_role(p_actor, 'super_admin')) THEN
    RAISE EXCEPTION 'Account linking is restricted' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.member_accounts(id, member_id) VALUES(p_account, p_member);
  INSERT INTO public.account_role_assignments(account_id, role_code, granted_by)
    VALUES(p_account, 'member', p_actor);
  INSERT INTO public.audit_logs(actor_account_id, action, entity, entity_id)
    VALUES(p_actor, 'account.link', 'member_accounts', p_account::text);
END $$;

REVOKE ALL ON FUNCTION
 public.chms_record_giving(uuid,uuid,uuid,text,date,text,jsonb),
 public.chms_attach_receipt(uuid,uuid,text,text),
 public.chms_create_pledge(uuid,uuid,uuid,text,text,text,date,date,bigint),
 public.chms_create_event_fee(text,bigint,uuid[],uuid),
 public.chms_balances(uuid), public.chms_report(date,date), public.chms_birthdays(integer),
 public.chms_save_member(uuid,uuid,jsonb), public.chms_assign_group(text,uuid,uuid,text,integer),
 public.chms_change_role(uuid,uuid,text,boolean), public.chms_link_account(uuid,uuid,uuid)
 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
 public.chms_record_giving(uuid,uuid,uuid,text,date,text,jsonb),
 public.chms_attach_receipt(uuid,uuid,text,text),
 public.chms_create_pledge(uuid,uuid,uuid,text,text,text,date,date,bigint),
 public.chms_create_event_fee(text,bigint,uuid[],uuid),
 public.chms_balances(uuid), public.chms_report(date,date), public.chms_birthdays(integer),
 public.chms_save_member(uuid,uuid,jsonb), public.chms_assign_group(text,uuid,uuid,text,integer),
 public.chms_change_role(uuid,uuid,text,boolean), public.chms_link_account(uuid,uuid,uuid)
 TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
