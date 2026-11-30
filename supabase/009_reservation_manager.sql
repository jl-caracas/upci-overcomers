BEGIN;

INSERT INTO public.system_roles(code, label, is_administrative)
VALUES ('reservation_manager', 'Reservation Manager', true)
ON CONFLICT (code) DO NOTHING;

DELETE FROM public.role_permissions
WHERE permission_code = 'reservation.approve'
  AND role_code NOT IN ('reservation_manager', 'super_admin');

INSERT INTO public.role_permissions(role_code, permission_code)
VALUES ('reservation_manager', 'reservation.approve'), ('super_admin', 'reservation.approve')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION app_private.is_reservation_approver(p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT EXISTS (
   SELECT 1 FROM public.member_accounts a
   JOIN public.members m ON m.id = a.member_id
   JOIN public.account_role_assignments r ON r.account_id = a.id
   WHERE a.id = p_actor AND a.account_status = 'active' AND m.status = 'active'
     AND r.role_code IN ('reservation_manager', 'super_admin')
     AND r.granted_at <= now() AND r.ended_at IS NULL
 );
$$;

CREATE OR REPLACE FUNCTION app_private.validate_reservation_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF TG_OP = 'INSERT' AND NOT EXISTS (
   SELECT 1 FROM public.members m WHERE m.id = NEW.requester_member_id AND m.status = 'active'
 ) THEN
   RAISE EXCEPTION 'Only active members may create new building requests' USING ERRCODE = '42501';
 END IF;
 IF TG_OP = 'UPDATE' AND OLD.status IN ('approved', 'rejected', 'cancelled')
    AND NEW.status <> OLD.status THEN
   RAISE EXCEPTION 'Finalized reservation cannot be re-decided; create new request' USING ERRCODE = '23514';
 END IF;
 IF NEW.status IN ('approved', 'rejected')
    AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.decided_by IS DISTINCT FROM OLD.decided_by)
    AND NOT app_private.is_reservation_approver(NEW.decided_by) THEN
   RAISE EXCEPTION 'Only an active Reservation Manager or Super Administrator may decide building reservations' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END $$;

COMMIT;
