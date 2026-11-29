BEGIN;

-- The portal passes the signed-in member ID for personal giving and NULL
-- for church-wide reporting after checking Finance report access.
CREATE OR REPLACE FUNCTION public.chms_giving_analytics(p_member uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(daily) ORDER BY daily.given_on), '[]'::jsonb)
 FROM (
   SELECT a.given_on,
     sum(a.amount_cents)::bigint AS total_cents,
     coalesce(sum(a.amount_cents) FILTER (WHERE t.code='tithes'),0)::bigint AS tithes,
     coalesce(sum(a.amount_cents) FILTER (WHERE t.code='offering'),0)::bigint AS offering,
     coalesce(sum(a.amount_cents) FILTER (WHERE p.kind='regular'),0)::bigint AS pledge,
     coalesce(sum(a.amount_cents) FILTER (WHERE p.kind='special'),0)::bigint AS special_pledge
   FROM app_private.v_verified_allocations a
   JOIN public.contribution_types t ON t.id=a.type_id
   LEFT JOIN public.pledge_periods pp ON pp.id=a.pledge_period_id
   LEFT JOIN public.pledges p ON p.id=pp.pledge_id
   WHERE (p_member IS NULL OR a.member_id=p_member)
     AND a.given_on <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date
   GROUP BY a.given_on
 ) daily;
$$;

REVOKE ALL ON FUNCTION public.chms_giving_analytics(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chms_giving_analytics(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
