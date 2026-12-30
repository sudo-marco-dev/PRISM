-- Team Discord Webhook Integrations (stored in a dedicated private table so
-- team players cannot read raw webhook secrets via client-side PostgREST queries).
-- Only PRISM's server-side service-role routes (after checking captain/coach/admin role)
-- can read or write rows in public.team_integrations.

create table if not exists public.team_integrations (
  team_id uuid primary key references public.teams(id) on delete cascade,
  discord_webhook_url text,
  discord_auto_post_imports boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  constraint team_integrations_discord_webhook_url_check check (
    discord_webhook_url is null
    or discord_webhook_url ~ '^https://(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)/api(/v[0-9]+)?/webhooks/[0-9]{15,24}/[A-Za-z0-9_-]{30,128}(\?thread_id=[0-9]{15,24})?$'
  )
);

alter table public.team_integrations enable row level security;

-- Deliberately grant NO select/insert/update/delete policies to anon or authenticated.
-- All reads/writes go through verified backend endpoints using the service_role key,
-- which return only masked webhook previews to captains/coaches.
revoke all on table public.team_integrations from anon, authenticated;
grant all on table public.team_integrations to service_role;
