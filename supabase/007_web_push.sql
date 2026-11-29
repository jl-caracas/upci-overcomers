BEGIN;

CREATE TABLE IF NOT EXISTS public.web_push_keys (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  public_key text NOT NULL,
  private_key text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.web_push_devices (
  endpoint text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES public.member_accounts(id) ON DELETE CASCADE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  subscribed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS web_push_devices_account_ix ON public.web_push_devices(account_id);

ALTER TABLE public.web_push_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_push_keys, public.web_push_devices FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.web_push_keys TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.web_push_devices TO service_role;

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS web_push_claimed_at timestamptz;
CREATE INDEX IF NOT EXISTS notifications_for_web_push_ix ON public.notifications(created_at)
 WHERE read_at IS NULL AND web_push_claimed_at IS NULL;

CREATE OR REPLACE FUNCTION public.chms_claim_web_push()
RETURNS TABLE(endpoint text, p256dh text, auth text)
LANGUAGE sql SET search_path = '' AS $$
 WITH available AS (
   SELECT n.id
   FROM public.notifications n
   JOIN public.member_accounts a ON a.id=n.account_id AND a.account_status='active'
   JOIN public.members m ON m.id=a.member_id AND m.status='active'
   WHERE n.read_at IS NULL AND n.web_push_claimed_at IS NULL
     AND n.created_at >= now() - interval '6 hours'
     AND EXISTS (
       SELECT 1 FROM public.web_push_devices d
       WHERE d.account_id=n.account_id AND d.subscribed_at<=n.created_at
     )
     AND EXISTS (
       SELECT 1 FROM public.account_role_assignments r
       JOIN public.role_permissions p ON p.role_code=r.role_code
       WHERE r.account_id=n.account_id AND r.ended_at IS NULL
         AND p.permission_code='notifications.read_self'
     )
   ORDER BY n.created_at LIMIT 100 FOR UPDATE OF n SKIP LOCKED
 ), claimed AS (
   UPDATE public.notifications n SET web_push_claimed_at=now()
   FROM available a WHERE n.id=a.id RETURNING n.account_id,n.created_at
 )
 SELECT DISTINCT d.endpoint,d.p256dh,d.auth
 FROM claimed c JOIN public.web_push_devices d
   ON d.account_id=c.account_id AND d.subscribed_at<=c.created_at;
$$;

REVOKE ALL ON FUNCTION public.chms_claim_web_push() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chms_claim_web_push() TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
