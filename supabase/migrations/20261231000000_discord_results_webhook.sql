-- Automated Scrim Results Discord Webhook (dedicated second slot alongside Debrief)
-- + server-side posted-results deduplication log (service_role only).

alter table public.team_integrations
  add column if not exists discord_results_webhook_url text,
  add column if not exists discord_results_auto_post boolean not null default false,
  add column if not exists discord_results_template text,
  add column if not exists discord_results_default_tier text;

alter table public.team_integrations
  drop constraint if exists team_integrations_discord_results_webhook_url_check;

alter table public.team_integrations
  add constraint team_integrations_discord_results_webhook_url_check check (
    discord_results_webhook_url is null
    or discord_results_webhook_url ~ '^https://(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)/api(/v[0-9]+)?/webhooks/[0-9]{15,24}/[A-Za-z0-9_-]{30,128}(\?thread_id=[0-9]{15,24})?$'
  );

create table if not exists public.discord_results_posts (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  series_fingerprint text not null,
  match_ids uuid[] not null,
  opponent text,
  tier text,
  format_label text,
  series_result text,
  match_count integer not null default 0,
  posted_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz not null default now()
);

create index if not exists idx_discord_results_posts_team_posted
  on public.discord_results_posts (team_id, posted_at desc);

alter table public.discord_results_posts enable row level security;

-- Deliberately grant NO client policies; all reads/writes go through verified
-- captain/coach/admin backend endpoints using service_role.
revoke all on table public.discord_results_posts from anon, authenticated;
grant all on table public.discord_results_posts to service_role;
