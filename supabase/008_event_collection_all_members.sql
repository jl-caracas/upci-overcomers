BEGIN;

CREATE OR REPLACE FUNCTION public.chms_create_event_fee_for_all_members(p_title text, p_amount bigint)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE fee uuid;
BEGIN
  INSERT INTO public.event_fees(title, amount_cents)
  VALUES (p_title, p_amount) RETURNING id INTO fee;

  INSERT INTO public.event_fee_obligations(fee_id, member_id, expected_cents)
  SELECT fee, m.id, p_amount FROM public.members m WHERE m.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'There are no active members to add.' USING ERRCODE = '22023';
  END IF;

  RETURN fee;
END $$;

REVOKE ALL ON FUNCTION public.chms_create_event_fee_for_all_members(text,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chms_create_event_fee_for_all_members(text,bigint) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
