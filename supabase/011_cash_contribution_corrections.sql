BEGIN;

ALTER TABLE public.contribution_reversals
  ADD COLUMN replacement_id uuid UNIQUE REFERENCES public.contributions(id) ON DELETE RESTRICT;

CREATE FUNCTION public.chms_correct_cash_giving(
  p_id uuid, p_actor uuid, p_original uuid, p_member uuid, p_date date,
  p_reference text, p_lines jsonb, p_reason text
) RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  original public.contributions%ROWTYPE;
  reversal public.contribution_reversals%ROWTYPE;
  replacement uuid;
BEGIN
  IF NOT app_private.account_has_role(p_actor, 'finance_admin') THEN
    RAISE EXCEPTION 'Finance access required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO original FROM public.contributions WHERE id = p_original FOR NO KEY UPDATE;
  IF NOT FOUND OR original.status <> 'verified' OR original.method <> 'cash' THEN
    RAISE EXCEPTION 'Only verified cash giving may be corrected' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO reversal FROM public.contribution_reversals WHERE contribution_id = p_original;
  IF FOUND THEN
    IF reversal.id = p_id AND reversal.reversed_by = p_actor
      AND reversal.reason = p_reason AND reversal.replacement_id IS NOT NULL THEN
      RETURN public.chms_record_giving(reversal.replacement_id, p_actor, p_member, 'cash', p_date, p_reference, p_lines);
    END IF;
    RAISE EXCEPTION 'This contribution already has a reversal' USING ERRCODE = '23505';
  END IF;

  replacement := public.chms_record_giving(gen_random_uuid(), p_actor, p_member, 'cash', p_date, p_reference, p_lines);
  INSERT INTO public.contribution_reversals(id, contribution_id, reversed_by, reason, replacement_id)
  VALUES (p_id, p_original, p_actor, p_reason, replacement);
  RETURN replacement;
END $$;

REVOKE ALL ON FUNCTION public.chms_correct_cash_giving(uuid,uuid,uuid,uuid,date,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chms_correct_cash_giving(uuid,uuid,uuid,uuid,date,text,jsonb,text) TO service_role;

COMMIT;
