BEGIN;

-- Content edits preserve the original review, even after that reviewer changes roles.
CREATE OR REPLACE FUNCTION app_private.validate_announcement_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF TG_OP = 'INSERT' AND NOT EXISTS (
   SELECT 1 FROM public.members m WHERE m.id = NEW.submitted_by_member_id AND m.status = 'active'
 ) THEN
   RAISE EXCEPTION 'Only active members may submit announcements' USING ERRCODE = '42501';
 END IF;
 IF NEW.status IN ('published', 'rejected')
    AND (TG_OP = 'INSERT' OR (NEW.status, NEW.decided_by, NEW.published_at)
      IS DISTINCT FROM (OLD.status, OLD.decided_by, OLD.published_at))
    AND NOT app_private.account_has_role(NEW.decided_by, 'media_admin') THEN
   RAISE EXCEPTION 'Only active Media Administrators may review announcements' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;

COMMIT;
