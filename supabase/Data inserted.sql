-- UPCI Overcomers Church Management System V4 | Defense demo seed
-- 1. Open the SQL Editor in your fictional-data demo Supabase project.
-- 2. Run the full file after migrations 001–009 are installed.
-- 3. Save the six email/password pairs in the final result privately.
--    The passwords are generated only when accounts are first created.
--    On a rerun, a blank password means the original password is still in place.
--
-- Media Leader receives Member, Media Administrator, Membership Administrator, and Reservation Manager.
-- Finance Administrator receives Member + Finance Administrator.
-- The other accounts receive the base Member role and their named role.
-- Roles and permissions are assigned per account; the permission catalog stays intact.
-- GCash starts awaiting a receipt. Upload a fictional image in the Member portal
-- to demonstrate the change to Awaiting verification, then review it as Finance.

BEGIN;
SET LOCAL search_path = public, extensions, pg_temp;
SET LOCAL TIME ZONE 'Asia/Manila';

SELECT pg_advisory_xact_lock(hashtext('overcomers-v4-defense-seed'));

CREATE TEMP TABLE IF NOT EXISTS chms_demo_login_result (
  role_label text NOT NULL,
  email text NOT NULL,
  initial_password text,
  status text NOT NULL
);

CREATE OR REPLACE FUNCTION pg_temp.chms_demo_id(record_key text)
RETURNS uuid LANGUAGE sql IMMUTABLE STRICT
AS $$ SELECT md5('overcomers-v4-defense:' || record_key)::uuid $$;

DO $seed$
DECLARE
  demo record;
  demo_account_id uuid;
  person_id uuid;
  initial_password text;
  was_created boolean;
  admin_id CONSTANT uuid := pg_temp.chms_demo_id('account:super');
  finance_id CONSTANT uuid := pg_temp.chms_demo_id('account:finance');
  media_id CONSTANT uuid := pg_temp.chms_demo_id('account:media');
  member_id_demo CONSTANT uuid := pg_temp.chms_demo_id('member:member');
  leader_id CONSTANT uuid := pg_temp.chms_demo_id('member:leader');
  demo_today CONSTANT date := current_date;
  first_month CONSTANT date := date_trunc('month', current_date)::date;
  event_start CONSTANT timestamptz := (current_date + 14) + time '12:00';
BEGIN
  IF to_regclass('public.account_role_assignments') IS NULL
     OR to_regclass('public.event_fee_obligations') IS NULL
     OR (SELECT count(*) FROM public.system_roles
         WHERE code IN ('member', 'church_leader', 'membership_admin',
                        'finance_admin', 'media_admin', 'super_admin', 'reservation_manager')) <> 7
     OR (SELECT count(*) FROM public.contribution_types
         WHERE active AND code IN ('tithes', 'offering', 'pledge',
                                   'special_pledge', 'event_fee')) <> 5 THEN
    RAISE EXCEPTION 'Install the Overcomers V4 schema and active reference data through migration 009 before seeding.';
  END IF;

  FOR demo IN
    SELECT * FROM (VALUES
      ('super',      'Super Admin',       'super_admin',     'Mara',  'Villanueva'),
      ('finance',    'Finance Admin',     'finance_admin',   'Sam',   'Reyes'),
      ('media',      'Media Leader',      'media_admin',     'Jamie', 'Cruz'),
      ('membership', 'Membership Admin', 'membership_admin','Noel',  'David'),
      ('leader',     'Church Leader',     'church_leader',   'Eli',   'Garcia'),
      ('member',     'Member',            'member',          'Alex',  'Garcia')
    ) AS people(slug, label, role_code, first_name, last_name)
    CROSS JOIN LATERAL (
      SELECT 'demo.' || people.slug || '@overcomers.example' AS email
    ) AS login
  LOOP
    demo_account_id := pg_temp.chms_demo_id('account:' || demo.slug);
    person_id := pg_temp.chms_demo_id('member:' || demo.slug);
    initial_password := NULL;

    IF EXISTS (
      SELECT 1 FROM auth.users u
      WHERE (lower(u.email) = demo.email OR u.id = demo_account_id)
        AND (u.id, u.email, u.raw_app_meta_data ->> 'chms_demo_seed')
          IS DISTINCT FROM (demo_account_id, demo.email, 'v4-defense')
    ) THEN
      RAISE EXCEPTION 'Demo Auth account collision for %. No existing account was changed.', demo.email;
    END IF;

    was_created := NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = demo_account_id);
    IF was_created THEN
      initial_password := 'Demo!' || encode(gen_random_bytes(12), 'hex');
      INSERT INTO auth.users (
        id, instance_id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at, confirmation_token, recovery_token,
        email_change, email_change_token_new, email_change_token_current,
        phone_change, phone_change_token, reauthentication_token
      ) VALUES (
        demo_account_id, '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', demo.email,
        crypt(initial_password, gen_salt('bf', 10)),
        now(),
        '{"provider":"email","providers":["email"],"chms_demo_seed":"v4-defense"}',
        jsonb_build_object('full_name', demo.first_name || ' ' || demo.last_name),
        now(), now(), '', '', '', '', '', '', '', ''
      );

      INSERT INTO auth.identities (
        id, user_id, provider_id, provider, identity_data, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), demo_account_id, demo_account_id::text, 'email',
        jsonb_build_object('sub', demo_account_id::text, 'email', demo.email, 'email_verified', true),
        now(), now()
      );
    END IF;

    INSERT INTO public.members (
      id, member_number, first_name, last_name, birth_date, email, membership_type
    ) VALUES (
      person_id, 'DEMO-' || upper(demo.slug), demo.first_name, demo.last_name,
      (demo_today - CASE WHEN demo.slug IN ('member', 'leader')
        THEN interval '23 years' ELSE interval '32 years' END)::date,
      demo.email, 'in_covenant'
    ) ON CONFLICT (id) DO NOTHING;

    IF NOT EXISTS (
      SELECT 1 FROM public.members m WHERE m.id = person_id
        AND m.member_number = 'DEMO-' || upper(demo.slug)
        AND m.email = demo.email AND m.status = 'active'
    ) THEN
      RAISE EXCEPTION 'Expected active demo member for %. The seed did not alter the existing member.', demo.email;
    END IF;

    INSERT INTO public.member_accounts (id, member_id)
    VALUES (demo_account_id, person_id)
    ON CONFLICT (id) DO NOTHING;

    IF NOT EXISTS (
      SELECT 1 FROM public.member_accounts a
      WHERE a.id = demo_account_id AND a.member_id = person_id AND a.account_status = 'active'
    ) THEN
      RAISE EXCEPTION 'Expected active portal account linked to the demo member for %.', demo.email;
    END IF;

    INSERT INTO public.account_role_assignments (account_id, role_code)
    SELECT demo_account_id, wanted.role_code FROM (
      SELECT 'member' AS role_code
      UNION SELECT demo.role_code
      UNION SELECT 'membership_admin' WHERE demo.slug = 'media'
      UNION SELECT 'reservation_manager' WHERE demo.slug = 'media'
    ) AS wanted
    ON CONFLICT (account_id, role_code) WHERE ended_at IS NULL DO NOTHING;

    INSERT INTO pg_temp.chms_demo_login_result
    VALUES (demo.label, demo.email, initial_password,
            CASE WHEN was_created THEN 'Created' ELSE 'Existing password kept' END);
  END LOOP;

  INSERT INTO public.families (id, name) VALUES
    (pg_temp.chms_demo_id('family:garcia'), 'Garcia Family (Demo)')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.family_members (id, family_id, member_id, family_role) VALUES
    (pg_temp.chms_demo_id('family:garcia:lead'), pg_temp.chms_demo_id('family:garcia'), leader_id, 'Sibling'),
    (pg_temp.chms_demo_id('family:garcia:member'), pg_temp.chms_demo_id('family:garcia'), member_id_demo, 'Sibling')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.departments (id, name) VALUES
    (pg_temp.chms_demo_id('department:youth'), 'Youth Department (Demo)'),
    (pg_temp.chms_demo_id('department:media'), 'Media Department (Demo)')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.department_memberships (id, department_id, member_id, role) VALUES
    (pg_temp.chms_demo_id('department-member:leader'), pg_temp.chms_demo_id('department:youth'), leader_id, 'leader'),
    (pg_temp.chms_demo_id('department-member:member'), pg_temp.chms_demo_id('department:youth'), member_id_demo, 'member'),
    (pg_temp.chms_demo_id('department-member:media'), pg_temp.chms_demo_id('department:media'), pg_temp.chms_demo_id('member:media'), 'leader')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.ministries (id, name) VALUES
    (pg_temp.chms_demo_id('ministry:worship'), 'Worship Team (Demo)')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.ministry_memberships (id, ministry_id, member_id, role) VALUES
    (pg_temp.chms_demo_id('ministry-member:leader'), pg_temp.chms_demo_id('ministry:worship'), leader_id, 'leader'),
    (pg_temp.chms_demo_id('ministry-member:member'), pg_temp.chms_demo_id('ministry:worship'), member_id_demo, 'assistant_leader')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.member_positions (member_id, position_id)
  SELECT pg_temp.chms_demo_id('member:' || sample.slug), p.id
  FROM (VALUES ('super', 'Pastor'), ('finance', 'Finance Leader'),
              ('leader', 'Youth Leader'), ('member', 'Member')) AS sample(slug, name)
  JOIN public.church_positions p ON p.name = sample.name
  ON CONFLICT DO NOTHING;

  INSERT INTO public.prayer_assignments (id, member_id, weekday)
  SELECT pg_temp.chms_demo_id('prayer:' || sample.slug),
         pg_temp.chms_demo_id('member:' || sample.slug), sample.weekday
  FROM (VALUES ('member', 0), ('leader', 1), ('membership', 2),
               ('finance', 3), ('media', 4), ('super', 5)) AS sample(slug, weekday)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.events (id, title, description, starts_at, ends_at, created_by)
  VALUES (pg_temp.chms_demo_id('event:thanksgiving'), 'Thanksgiving Fellowship (Demo)',
          'Fictional fellowship activity with a sample food fee.',
          event_start, event_start + interval '3 hours', media_id)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.announcements
    (id, title, content, event_date, submitted_by_member_id, status, published_at, decided_by)
  VALUES
    (pg_temp.chms_demo_id('announcement:published'), 'Thanksgiving Fellowship (Demo)',
     'Join us for fellowship. Check My giving for your sample food fee.',
     demo_today + 14, leader_id, 'published', now(), media_id),
    (pg_temp.chms_demo_id('announcement:pending'), 'Youth Rehearsal Reminder (Demo)',
     'Please arrive 15 minutes before the rehearsal and bring your lyric sheets.',
     demo_today + 7, leader_id, 'pending', NULL, NULL)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.reservations
    (id, requester_member_id, department_id, title, purpose, starts_at, ends_at, status, decided_by, decided_at)
  VALUES
    (pg_temp.chms_demo_id('reservation:pending'), leader_id, pg_temp.chms_demo_id('department:youth'),
     'Youth Rehearsal (Demo)', 'Reserve the building for worship practice.',
     (demo_today + 7) + time '18:00', (demo_today + 7) + time '20:00',
     'pending', NULL, NULL),
    (pg_temp.chms_demo_id('reservation:approved'), leader_id, pg_temp.chms_demo_id('department:youth'),
     'Thanksgiving Setup (Demo)', 'Prepare the hall for fellowship.',
     event_start - interval '2 hours', event_start,
     'approved', media_id, now())
  ON CONFLICT DO NOTHING;

  INSERT INTO public.pledges
    (id, member_id, type_id, title, kind, frequency, start_month, end_month)
  SELECT pg_temp.chms_demo_id('pledge:' || sample.code), member_id_demo, t.id,
         sample.title, sample.kind, sample.frequency, first_month,
         CASE WHEN sample.frequency = 'one_time' THEN first_month END
  FROM (VALUES
    ('pledge', 'Building Fund Monthly Pledge (Demo)', 'regular', 'monthly'),
    ('special_pledge', 'Sound System Special Pledge (Demo)', 'special', 'one_time')
  ) AS sample(code, title, kind, frequency)
  JOIN public.contribution_types t ON t.code = sample.code
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.pledge_periods (id, pledge_id, due_month, expected_cents)
  SELECT pg_temp.chms_demo_id('period:' || sample.code), p.id, p.start_month, sample.amount
  FROM (VALUES ('pledge', 80000), ('special_pledge', 150000)) AS sample(code, amount)
  JOIN public.pledges p ON p.id = pg_temp.chms_demo_id('pledge:' || sample.code)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.event_fees (id, title, event_id, amount_cents)
  VALUES (pg_temp.chms_demo_id('fee:thanksgiving'), 'Thanksgiving Food Fee (Demo)',
          pg_temp.chms_demo_id('event:thanksgiving'), 20000)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.event_fee_obligations (id, fee_id, member_id, expected_cents)
  VALUES (pg_temp.chms_demo_id('obligation:thanksgiving'), pg_temp.chms_demo_id('fee:thanksgiving'),
          member_id_demo, 20000)
  ON CONFLICT (id) DO NOTHING;

  -- Build each contribution as a draft, then let workflow triggers finalize it.
  INSERT INTO public.contributions (id, member_id, recorded_by, method, amount_cents, given_on, reference)
  VALUES
    (pg_temp.chms_demo_id('giving:cash'), member_id_demo, finance_id, 'cash', 70000, demo_today, 'DEMO-CASH-001'),
    (pg_temp.chms_demo_id('giving:gcash'), member_id_demo, finance_id, 'gcash', 20000, demo_today, 'DEMO-GCASH-001')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.contribution_allocations
    (id, contribution_id, type_id, amount_cents, pledge_period_id, event_fee_obligation_id)
  SELECT pg_temp.chms_demo_id('allocation:' || sample.code), c.id, t.id, sample.amount,
         CASE WHEN sample.code = 'pledge' THEN pg_temp.chms_demo_id('period:pledge') END,
         CASE WHEN sample.code = 'event_fee' THEN pg_temp.chms_demo_id('obligation:thanksgiving') END
  FROM (VALUES
    ('cash', 'tithes', 30000), ('cash', 'offering', 10000),
    ('cash', 'pledge', 30000), ('gcash', 'event_fee', 20000)
  ) AS sample(giving_key, code, amount)
  JOIN public.contribution_types t ON t.code = sample.code
  JOIN public.contributions c ON c.id = pg_temp.chms_demo_id('giving:' || sample.giving_key)
  WHERE c.status = 'draft'
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.contributions SET status = 'verified', verified_by = finance_id, verified_at = now()
  WHERE id = pg_temp.chms_demo_id('giving:cash') AND status = 'draft';

  UPDATE public.contributions SET status = 'pending_receipt'
  WHERE id = pg_temp.chms_demo_id('giving:gcash') AND status = 'draft';

  INSERT INTO public.notifications (id, account_id, title, message, section, kind)
  VALUES (pg_temp.chms_demo_id('notification:welcome'), pg_temp.chms_demo_id('account:member'),
          'Welcome to the defense demo', 'See the calendar for Thanksgiving Fellowship.',
          'dashboard', 'info')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.site_content (key, value, updated_by)
  VALUES ('site_name', 'UPCI Overcomers Church', media_id)
  ON CONFLICT (key) DO NOTHING;

  INSERT INTO public.audit_logs (id, actor_account_id, action, entity, entity_id, details)
  VALUES (pg_temp.chms_demo_id('audit:seed'), NULL, 'demo_seed_loaded', 'member_accounts',
          admin_id::text, '{"source":"Overcomers V4 fictional defense seed"}')
  ON CONFLICT (id) DO NOTHING;
END
$seed$;

COMMIT;

-- Both returns the login list and clears the temporary plaintext values.
DELETE FROM pg_temp.chms_demo_login_result
RETURNING role_label AS demo_role, email, initial_password, status;
