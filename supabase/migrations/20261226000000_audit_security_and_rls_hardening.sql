-- PRISM Audit Security & RLS Hardening Migration
-- Idempotent, safe for transactional execution. Does not rewrite historical migrations.

-- 1. Storage XSS hardening: remove image/svg+xml from public map-assets bucket (SEC-13)
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
WHERE id = 'map-assets';

-- 2. global_map_names schema drift fix (SEC-07)
ALTER TABLE public.global_map_names
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

-- 3. Prevent self-spoofing profiles.codm_player_uid (and claiming another user's UID) (SEC-04)
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.is_platform_admin IS DISTINCT FROM OLD.is_platform_admin THEN
      RAISE EXCEPTION 'Cannot modify platform admin status';
    END IF;

    IF NEW.codm_player_uid IS DISTINCT FROM OLD.codm_player_uid THEN
      IF OLD.codm_player_uid IS NOT NULL AND NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'CODM Player UID is already linked; ask a Platform Admin to change it';
      END IF;
      IF NEW.codm_player_uid IS NOT NULL AND EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id <> NEW.id
          AND p.codm_player_uid = NEW.codm_player_uid
      ) THEN
        RAISE EXCEPTION 'This CODM Player UID is already linked to another account';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prevent_profile_privilege_escalation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_profile_privilege_escalation() TO service_role;

-- 4. Lock down profiles email visibility via column-safe helper RPC (SEC-04)
--    Note: Direct profiles.email REVOKE waits until TeamAdminPage.tsx moves off profiles!inner(email).
CREATE OR REPLACE FUNCTION public.get_team_member_directory(target_team_id uuid)
RETURNS TABLE(
  user_id uuid,
  role text,
  joined_at timestamptz,
  display_name text,
  avatar_url text,
  codm_player_uid text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT (public.is_platform_admin() OR public.is_team_member(target_team_id)) THEN
    RAISE EXCEPTION 'Forbidden: not a member of this team';
  END IF;
  RETURN QUERY
    SELECT
      tm.user_id,
      tm.role,
      tm.joined_at,
      COALESCE(NULLIF(trim(p.display_name), ''), split_part(COALESCE(p.email, 'member'), '@', 1)),
      p.avatar_url,
      p.codm_player_uid
    FROM public.team_members tm
    JOIN public.profiles p ON p.id = tm.user_id
    WHERE tm.team_id = target_team_id
    ORDER BY tm.joined_at ASC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_team_member_directory(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_team_member_directory(uuid) TO authenticated, service_role;

-- 5. Lock down platform_settings SELECT policy (SEC-05)
--    Blocks cross-tenant reads of perspective:<teamId>:<userId> and admin settings.
DROP POLICY IF EXISTS platform_settings_select ON public.platform_settings;
CREATE POLICY platform_settings_select ON public.platform_settings
  FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR key LIKE 'map_point_geometry:%'
    OR key LIKE ('perspective:%:' || (select auth.uid())::text)
  );

-- 6. Prevent coaches from creating/updating/deleting captain invites via PostgREST (SEC-10)
DROP POLICY IF EXISTS team_invites_insert_staff ON public.team_invites;
CREATE POLICY team_invites_insert_staff ON public.team_invites
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_platform_admin()
    OR (
      public.has_team_role(team_id, ARRAY['captain', 'coach'])
      AND (role <> 'captain' OR public.has_team_role(team_id, ARRAY['captain']))
    )
  );

DROP POLICY IF EXISTS team_invites_update_staff ON public.team_invites;
CREATE POLICY team_invites_update_staff ON public.team_invites
  FOR UPDATE TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      public.has_team_role(team_id, ARRAY['captain', 'coach'])
      AND (role <> 'captain' OR public.has_team_role(team_id, ARRAY['captain']))
    )
  )
  WITH CHECK (
    public.is_platform_admin()
    OR (
      public.has_team_role(team_id, ARRAY['captain', 'coach'])
      AND (role <> 'captain' OR public.has_team_role(team_id, ARRAY['captain']))
    )
  );

DROP POLICY IF EXISTS team_invites_delete_staff ON public.team_invites;
CREATE POLICY team_invites_delete_staff ON public.team_invites
  FOR DELETE TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      public.has_team_role(team_id, ARRAY['captain', 'coach'])
      AND (role <> 'captain' OR public.has_team_role(team_id, ARRAY['captain']))
    )
  );

-- 7. Protect team_audit_logs.actor_email from non-admin direct PostgREST reads (SEC-17)
--    Fastify service_role endpoint still exposes actorEmail solely to Platform Admins.
REVOKE SELECT ON public.team_audit_logs FROM authenticated;
GRANT SELECT (
  id, team_id, actor_user_id, actor_name, actor_role,
  action, entity_type, entity_id, summary, metadata_json, created_at
) ON public.team_audit_logs TO authenticated;

-- 8. Composite tenant ownership enforcement triggers on matches, annotations & session_reviews (SEC-06)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_scrims_team_id_id'
      AND conrelid = 'public.scrims'::regclass
  ) THEN
    ALTER TABLE public.scrims ADD CONSTRAINT uq_scrims_team_id_id UNIQUE (team_id, id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_matches_team_id_id'
      AND conrelid = 'public.matches'::regclass
  ) THEN
    ALTER TABLE public.matches ADD CONSTRAINT uq_matches_team_id_id UNIQUE (team_id, id);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_scrim_tenant_match()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.scrim_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.scrims s
    WHERE s.id = NEW.scrim_id AND s.team_id = NEW.team_id
  ) THEN
    RAISE EXCEPTION 'scrim_id does not belong to team_id';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_match_tenant_match()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.match_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.matches m
    WHERE m.id = NEW.match_id AND m.team_id = NEW.team_id
  ) THEN
    RAISE EXCEPTION 'match_id does not belong to team_id';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_scrim_tenant_match() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_match_tenant_match() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_scrim_tenant_match() TO service_role;
GRANT EXECUTE ON FUNCTION public.enforce_match_tenant_match() TO service_role;

DROP TRIGGER IF EXISTS trg_matches_scrim_tenant ON public.matches;
CREATE TRIGGER trg_matches_scrim_tenant
  BEFORE INSERT OR UPDATE OF scrim_id, team_id ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.enforce_scrim_tenant_match();

DROP TRIGGER IF EXISTS trg_session_reviews_scrim_tenant ON public.session_reviews;
CREATE TRIGGER trg_session_reviews_scrim_tenant
  BEFORE INSERT OR UPDATE OF scrim_id, team_id ON public.session_reviews
  FOR EACH ROW EXECUTE FUNCTION public.enforce_scrim_tenant_match();

DROP TRIGGER IF EXISTS trg_annotations_match_tenant ON public.annotations;
CREATE TRIGGER trg_annotations_match_tenant
  BEFORE INSERT OR UPDATE OF match_id, team_id ON public.annotations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_match_tenant_match();

-- Tighter annotations_insert RLS policy verifying match_id belongs to team_id (SEC-06)
DROP POLICY IF EXISTS annotations_insert ON public.annotations;
CREATE POLICY annotations_insert ON public.annotations
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_team_member(team_id)
    AND EXISTS (
      SELECT 1 FROM public.matches m
      WHERE m.id = match_id AND m.team_id = team_id
    )
  );

-- 9. Prevent sole captain lockout via direct authenticated PostgREST mutations (SEC-19)
CREATE OR REPLACE FUNCTION public.prevent_last_captain_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND OLD.role = 'captain' THEN
    IF (TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND NEW.role <> 'captain')) THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.team_members tm
        WHERE tm.team_id = OLD.team_id
          AND tm.user_id <> OLD.user_id
          AND tm.role = 'captain'
      ) THEN
        RAISE EXCEPTION 'Cannot remove or demote the last captain of a team';
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.prevent_last_captain_removal() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_last_captain_removal() TO service_role;

DROP TRIGGER IF EXISTS trg_team_members_last_captain ON public.team_members;
CREATE TRIGGER trg_team_members_last_captain
  BEFORE DELETE OR UPDATE OF role ON public.team_members
  FOR EACH ROW EXECUTE FUNCTION public.prevent_last_captain_removal();

-- 10. Mask plaintext invite codes in audit logs inside redeem_team_invite & restore service_role grant (SEC-17, SEC-25)
CREATE OR REPLACE FUNCTION public.redeem_team_invite(invite_code text)
 RETURNS TABLE(team_id uuid, slug text, name text, clan_tag text, role text, already_member boolean)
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
      SELECT t.id, t.slug, t.name, t.clan_tag, tm.role, true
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

  RETURN QUERY SELECT t.id, t.slug, t.name, t.clan_tag, inv.role, (inserted_count = 0);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.redeem_team_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_team_invite(text) TO authenticated, service_role;
