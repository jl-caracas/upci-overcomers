BEGIN;

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS source_key text;
CREATE UNIQUE INDEX IF NOT EXISTS notifications_account_source_ix
 ON public.notifications(account_id, source_key) WHERE source_key IS NOT NULL;

CREATE OR REPLACE VIEW app_private.v_notification_recipients
WITH (security_invoker = true) AS
 SELECT a.id AS account_id, a.member_id,
        bool_or(p.permission_code = 'member.directory') AS can_read_directory,
        bool_or(p.permission_code = 'pledge.read_self') AS can_read_pledges
 FROM public.member_accounts a
 JOIN public.members m ON m.id = a.member_id AND m.status = 'active'
 JOIN public.account_role_assignments r ON r.account_id = a.id AND r.ended_at IS NULL
 JOIN public.role_permissions p ON p.role_code = r.role_code
 WHERE a.account_status = 'active'
   AND p.permission_code IN ('member.directory', 'pledge.read_self', 'notifications.read_self')
 GROUP BY a.id, a.member_id
 HAVING bool_or(p.permission_code = 'notifications.read_self');

REVOKE ALL ON app_private.v_notification_recipients FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_private.v_notification_recipients TO service_role;

CREATE OR REPLACE FUNCTION app_private.notify_published_announcement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NEW.status <> 'published' THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' AND OLD.status = 'published' THEN RETURN NEW; END IF;

 INSERT INTO public.notifications(account_id, title, message, section, source_key)
 SELECT r.account_id, 'New announcement: ' || NEW.title,
        CASE WHEN NEW.event_date IS NOT NULL
             THEN 'Event date: ' || to_char(NEW.event_date, 'FMMonth FMDD, YYYY') || '. '
             ELSE '' END || NEW.content,
        'announcements', 'announcement:' || NEW.id
 FROM app_private.v_notification_recipients r
 WHERE r.can_read_directory
 ON CONFLICT (account_id, source_key) WHERE source_key IS NOT NULL DO NOTHING;
 RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.notify_published_announcement() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS notify_published_announcement ON public.announcements;
CREATE TRIGGER notify_published_announcement AFTER INSERT OR UPDATE OF status ON public.announcements
 FOR EACH ROW EXECUTE FUNCTION app_private.notify_published_announcement();

CREATE OR REPLACE FUNCTION public.chms_queue_daily_notifications(
 p_today date DEFAULT (now() AT TIME ZONE 'Asia/Manila')::date
) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
 month_start date := date_trunc('month', p_today::timestamp)::date;
 month_end date := (month_start + interval '1 month')::date - 1;
 pledge_sunday date := month_end - extract(dow FROM month_end)::int;
 birthday_names text;
BEGIN
 SELECT string_agg(b.first_name || ' ' || b.last_name, ', ' ORDER BY b.last_name, b.first_name, b.member_id)
 INTO birthday_names
 FROM app_private.v_birthday_directory b
 WHERE b.birth_month = extract(month FROM p_today) AND b.birth_day = extract(day FROM p_today);

 IF birthday_names IS NOT NULL THEN
   INSERT INTO public.notifications(account_id, title, message, section, source_key)
   SELECT r.account_id, 'Church birthdays today',
          'Join us in wishing a happy birthday to ' || birthday_names || '!',
          'calendar', 'birthdays:' || p_today
   FROM app_private.v_notification_recipients r
   WHERE r.can_read_directory
   ON CONFLICT (account_id, source_key) WHERE source_key IS NOT NULL DO NOTHING;
 END IF;

 -- Friday is the usual reminder day. Saturday and Sunday cover a missed Friday run.
 IF p_today BETWEEN pledge_sunday - 2 AND pledge_sunday THEN
   INSERT INTO public.notifications(account_id, title, message, section, kind, source_key)
   SELECT r.account_id,
          CASE WHEN p_today = pledge_sunday THEN 'Pledge Sunday is today' ELSE 'Pledge Sunday is coming up' END,
          'Your monthly pledge is due on Sunday, ' || to_char(pledge_sunday, 'FMMonth FMDD, YYYY') ||
          '. If you pay via GCash, please send your GCash receipt through the member portal under Giving.',
          'giving', 'action', 'monthly-pledge:' || month_start
   FROM app_private.v_notification_recipients r
   WHERE r.can_read_pledges AND EXISTS (
     SELECT 1 FROM app_private.v_pledge_period_balances b
     JOIN public.pledges p ON p.id = b.pledge_id AND p.active
     WHERE b.member_id = r.member_id AND b.due_month = month_start
       AND b.frequency = 'monthly' AND b.remaining_cents > 0
   )
   ON CONFLICT (account_id, source_key) WHERE source_key IS NOT NULL DO NOTHING;
 END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.chms_queue_daily_notifications(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chms_queue_daily_notifications(date) TO service_role;

CREATE OR REPLACE FUNCTION public.chms_claim_notification_pushes()
RETURNS TABLE(id uuid, title text, message text, devices jsonb)
LANGUAGE sql SET search_path = '' AS $$
 WITH available AS (
   SELECT n.id
   FROM public.notifications n
   JOIN app_private.v_notification_recipients r ON r.account_id = n.account_id
   WHERE n.read_at IS NULL AND n.web_push_claimed_at IS NULL
     AND n.created_at >= now() - interval '6 hours'
     AND EXISTS (
       SELECT 1 FROM public.web_push_devices d
       WHERE d.account_id = n.account_id AND d.subscribed_at <= n.created_at
     )
   ORDER BY n.created_at, n.id LIMIT 100 FOR UPDATE OF n SKIP LOCKED
 ), claimed AS (
   UPDATE public.notifications n SET web_push_claimed_at = now()
   FROM available a WHERE n.id = a.id
   RETURNING n.id, n.title, n.message, n.account_id, n.created_at
 )
 SELECT c.id, c.title, c.message,
        jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth))
 FROM claimed c JOIN public.web_push_devices d
   ON d.account_id = c.account_id AND d.subscribed_at <= c.created_at
 GROUP BY c.id, c.title, c.message, c.created_at
 ORDER BY c.created_at, c.id;
$$;

REVOKE ALL ON FUNCTION public.chms_claim_notification_pushes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chms_claim_notification_pushes() TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
