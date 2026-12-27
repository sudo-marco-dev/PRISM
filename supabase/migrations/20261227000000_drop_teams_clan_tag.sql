-- Drop repetitive teams.clan_tag column and update dependent RPCs cleanly.
-- Idempotent and safe for transactional deployment.
-- Note: matches.team_tag (scrim/opponent match tagging) is intentionally untouched.

-- 1. Update public stats RPC to return team name & logoUrl without clanTag
CREATE OR REPLACE FUNCTION public.get_prism_public_stats()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'replaysImported', (
      SELECT count(*)::integer
      FROM public.matches
      WHERE is_flagged_effective = false
    ),
    'teamsCount', (
      SELECT count(*)::integer
      FROM public.teams
    ),
    'playersTracked', (
      SELECT count(DISTINCT player_uid)::integer
      FROM public.match_players
      WHERE is_bot = false
        AND player_uid IS NOT NULL
        AND length(trim(player_uid)) > 0
    ),
    'teams', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'name', t.name,
          'logoUrl', t.logo_url
        )
        ORDER BY lower(t.name) ASC, t.name ASC
      )
      FROM public.teams t
    ), '[]'::jsonb)
  );
$$;

REVOKE EXECUTE ON FUNCTION public.get_prism_public_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_prism_public_stats() TO service_role;

-- 2. Drop and recreate redeem_team_invite(text) without clan_tag in RETURNS TABLE
--    Preserves all SEC-17 / SEC-25 hardening (FOR UPDATE, masked invite code, grants).
DROP FUNCTION IF EXISTS public.redeem_team_invite(text);

CREATE FUNCTION public.redeem_team_invite(invite_code text)
 RETURNS TABLE(team_id uuid, slug text, name text, role text, already_member boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  uid uuid := (select auth.uid());
  inv public.team_invites%ROWTYPE;
  t public.teams%ROWTYPE;
  prof record;
  inserted_count integer := 0;
  masked_code text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT *
  INTO inv
  FROM public.team_invites ti
  WHERE upper(trim(ti.code)) = upper(trim(invite_code))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid invite code';
  END IF;
  IF inv.revoked THEN
    RAISE EXCEPTION 'Invite code has been revoked';
  END IF;
  IF inv.expires_at IS NOT NULL AND inv.expires_at <= now() THEN
    RAISE EXCEPTION 'Invite code has expired';
  END IF;

  SELECT * INTO t FROM public.teams WHERE public.teams.id = inv.team_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target team no longer exists';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.team_members tm
    WHERE tm.team_id = inv.team_id AND tm.user_id = uid
  ) THEN
    RETURN QUERY
      SELECT t.id, t.slug, t.name, tm.role, true
      FROM public.team_members tm
      WHERE tm.team_id = inv.team_id AND tm.user_id = uid;
    RETURN;
  END IF;

  IF inv.max_uses IS NOT NULL AND inv.uses_count >= inv.max_uses THEN
    RAISE EXCEPTION 'Invite code has reached maximum uses';
  END IF;

  INSERT INTO public.team_members (team_id, user_id, role)
  VALUES (inv.team_id, uid, inv.role)
  ON CONFLICT ON CONSTRAINT team_members_pkey DO NOTHING;

  GET DIAGNOSTICS inserted_count = ROW_COUNT;

  IF inserted_count > 0 THEN
    SELECT p.display_name, p.email INTO prof FROM public.profiles p WHERE p.id = uid;
    masked_code := '****-' || right(inv.code, 4);

    UPDATE public.team_invites
    SET uses_count = uses_count + 1
    WHERE public.team_invites.id = inv.id;

    UPDATE public.profiles
    SET default_team_id = COALESCE(default_team_id, inv.team_id)
    WHERE public.profiles.id = uid;

    INSERT INTO public.team_audit_logs (
      team_id, actor_user_id, actor_name, actor_email, actor_role,
      action, entity_type, entity_id, summary, metadata_json
    ) VALUES (
      inv.team_id,
      uid,
      COALESCE(NULLIF(trim(prof.display_name), ''), split_part(COALESCE(prof.email, 'player'), '@', 1)),
      prof.email,
      inv.role,
      'member.join',
      'member',
      uid::text,
      'Joined team using invite code ' || masked_code || ' as ' || inv.role,
      jsonb_build_object('invite_id', inv.id, 'invite_code_masked', masked_code, 'role', inv.role)
    );
  END IF;

  RETURN QUERY SELECT t.id, t.slug, t.name, inv.role, (inserted_count = 0);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.redeem_team_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_team_invite(text) TO authenticated, service_role;

-- 3. Drop teams.clan_tag column
ALTER TABLE public.teams
  DROP COLUMN IF EXISTS clan_tag;
