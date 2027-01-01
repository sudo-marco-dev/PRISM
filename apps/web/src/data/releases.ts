export type ReleaseCategory = "replay" | "analytics" | "strategy" | "fixes";

export type ReleaseStatsSubTab =
  | "overview"
  | "synergy"
  | "heatmaps"
  | "profile"
  | "utility"
  | "spawns"
  | "scouting"
  | "veto";

export type ReleaseActionTarget =
  | { view: "replay"; replayTabMode?: "replay" | "analysis" }
  | { view: "stats"; statsTab?: ReleaseStatsSubTab; spawnView?: "clusters" | "lab" }
  | { view: "playbook" | "debrief" | "library" | "team" };

export type ReleaseDiagramKey =
  | "results_webhook"
  | "strat_ghost"
  | "spawn_lab"
  | "scout_card"
  | "ask_prism"
  | "duel_rewind"
  | "caster_radar"
  | "ult_tempo"
  | "veto_draft"
  | "duo_synergy"
  | "elevation_25d"
  | "multi_pov"
  | "film_room"
  | "clip_export"
  | "highlights"
  | "discord_ops"
  | "map_polish";

export interface ReleaseFeatureItem {
  id: string;
  title: string;
  summary: string;
  category: ReleaseCategory;
  whereToFind: string;
  diagramKey: ReleaseDiagramKey;
  badge?: "NEW" | "UPGRADED" | "BROADCAST";
  ctaLabel: string;
  target: ReleaseActionTarget;
  spotlight?: boolean;
}

export interface PrismRelease {
  id: string;
  version: string;
  dateLabel: string;
  codename: string;
  headline: string;
  summary: string;
  isMajor: boolean;
  features: ReleaseFeatureItem[];
}

export const RELEASE_CATEGORY_META: Array<{ id: "all" | ReleaseCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "replay", label: "2D Replay" },
  { id: "analytics", label: "Analytics" },
  { id: "strategy", label: "Strategy" },
  { id: "fixes", label: "Fixes" },
];

export const SEEN_RELEASE_STORAGE_KEY = "prism:updates:seen-release-id";

export const PRISM_RELEASES: PrismRelease[] = [
  {
    id: "v3.0",
    version: "v3.0",
    dateLabel: "Jan 2027",
    codename: "Tactical Intelligence & Broadcast Suite",
    headline: "Automated Scrim Results, Strat vs. Reality, Spawn Flip Lab & Broadcast Suite",
    summary:
      "Post HD 5v5 CODM-style scoreboard cards to Discord automatically, overlay animated playbook ghosts onto live 2D replays, test Hardpoint spawn flip risk interactively, and export broadcast-ready scout cards and OBS radar feeds.",
    isMajor: true,
    features: [
      {
        id: "results-webhook",
        title: "Automated Scrim Results Discord Webhook",
        summary:
          "Dedicated Scrim Results webhook slot (?thread_id= Forum ready), automatic same-night Opponent-Series splitting (311, 211, PlayAll), customizable org headers, and HD 1200×675 5v5 CODM-style Scoreboard PNG cards.",
        category: "strategy",
        whereToFind: "Team & Invites → Discord Webhooks → Scrim Results",
        diagramKey: "results_webhook",
        badge: "NEW",
        ctaLabel: "Configure Results Hook",
        target: { view: "team" },
        spotlight: true,
      },
      {
        id: "strat-vs-reality",
        title: "Strat vs. Reality",
        summary:
          "Animate timed keyframe strats on the Playbook whiteboard and overlay them as live ghost paths inside 2D Replay to compare plan vs. execution.",
        category: "strategy",
        whereToFind: "Playbook → Keyframe Animator & 2D Replay → Ghost Overlay",
        diagramKey: "strat_ghost",
        badge: "NEW",
        ctaLabel: "Open Playbook Animator",
        target: { view: "playbook" },
        spotlight: true,
      },
      {
        id: "spawn-flip-lab",
        title: "Hardpoint Spawn Anchor & Flip Lab",
        summary:
          "Interactive 5-player drag sandbox predicting live spawn flip risk and anchor coverage per hill.",
        category: "analytics",
        whereToFind: "Stats → Hardpoint Spawns → Flip Lab",
        diagramKey: "spawn_lab",
        badge: "NEW",
        ctaLabel: "Launch Spawn Flip Lab",
        target: { view: "stats", statsTab: "spawns", spawnView: "lab" },
        spotlight: true,
      },
      {
        id: "scout-cards",
        title: "PRISM Scout Cards Studio",
        summary:
          "Export broadcast-ready 16:9 Match Cards and 4:5 Player Flex Cards with real telemetry heatmaps as instant PNGs.",
        category: "replay",
        whereToFind: "2D Replay → Scout Card button",
        diagramKey: "scout_card",
        badge: "NEW",
        ctaLabel: "Open in 2D Replay",
        target: { view: "replay" },
        spotlight: true,
      },
      {
        id: "ask-prism-copilot",
        title: "Ask PRISM Copilot + Voice Notes",
        summary:
          "Zero-hallucination telemetry Q&A grounded in actual .bin match stats plus microphone dictation for coach VOD notes.",
        category: "analytics",
        whereToFind: "2D Replay → Ask PRISM & Notes tab",
        diagramKey: "ask_prism",
        badge: "NEW",
        ctaLabel: "Try in 2D Replay",
        target: { view: "replay" },
      },
      {
        id: "duel-rewind",
        title: "Interactive 1v1 Duel Rewind",
        summary:
          "Click any Death ✕ on the tactical map to inspect pre-aim, HP, stance, weapon forensics, and loop the 3-second gunfight window.",
        category: "replay",
        whereToFind: "2D Replay → Click any Death ✕",
        diagramKey: "duel_rewind",
        badge: "NEW",
        ctaLabel: "Inspect a Duel",
        target: { view: "replay" },
      },
      {
        id: "caster-radar",
        title: "OBS / Streamer Caster Radar",
        summary:
          "Full-bleed ?caster=1 broadcast radar with clean HUD and #00b140 Chroma Green matte mode for OBS Studio overlays.",
        category: "replay",
        whereToFind: "2D Replay → OBS Caster button",
        diagramKey: "caster_radar",
        badge: "BROADCAST",
        ctaLabel: "Preview in 2D Replay",
        target: { view: "replay" },
      },
    ],
  },
  {
    id: "v2.5",
    version: "v2.5",
    dateLabel: "Dec 2026",
    codename: "Competitive Analytics & Multi-POV Engine",
    headline: "Ult Tempo Economy, BO5 / BO7 Veto Strategist & Auto-Pairing Multi-POV",
    summary:
      "Track operator charge curves, run scrim-weighted map vetos, surface crossfire pinch duos, isolate multi-story 2.5D gunfights, and merge matching teammate .bin replays automatically.",
    isMajor: true,
    features: [
      {
        id: "ult-tempo",
        title: "Ult Tempo Economy Timeline",
        summary:
          "Track Operator skill charge curves, hold leaks, chained team pops, and shutdown timings across every round.",
        category: "analytics",
        whereToFind: "2D Replay → Match Analysis → Ult Tempo",
        diagramKey: "ult_tempo",
        ctaLabel: "View Ult Tempo",
        target: { view: "replay", replayTabMode: "analysis" },
      },
      {
        id: "veto-strategist",
        title: "BO5 / BO7 Pre-Match Veto Strategist",
        summary:
          "Simulate pick/ban drafts weighted by your scrim win rates and copy formatted Discord veto plans in 1 click.",
        category: "strategy",
        whereToFind: "Stats → Veto Strategist",
        diagramKey: "veto_draft",
        ctaLabel: "Open Veto Strategist",
        target: { view: "stats", statsTab: "veto" },
      },
      {
        id: "duo-synergy",
        title: "Crossfire Arcs & Duo Synergy Matrix",
        summary:
          "Spot 50°–140° pinch-angle trade duos and flag stacked-angle spacing leaks automatically.",
        category: "analytics",
        whereToFind: "Stats → Duo Synergy & 2D Replay → Crossfires",
        diagramKey: "duo_synergy",
        ctaLabel: "Open Duo Synergy",
        target: { view: "stats", statsTab: "synergy" },
      },
      {
        id: "elevation-25d",
        title: "2.5D Elevation & Floor Focus",
        summary:
          "Isolate All / 2F / 1F multi-story fights with vertical height-delta kill badges on layered maps.",
        category: "replay",
        whereToFind: "2D Replay → Layers → Floor Focus",
        diagramKey: "elevation_25d",
        ctaLabel: "Open 2D Replay",
        target: { view: "replay" },
      },
      {
        id: "multi-pov-merge",
        title: "Auto-Pairing Multi-POV Full-Vision Merge",
        summary:
          "Detects matching teammate .bin files and fuses multiple POVs into one unified full-vision match with zero double-counting.",
        category: "replay",
        whereToFind: "Matches → POV Merge banner",
        diagramKey: "multi_pov",
        badge: "UPGRADED",
        ctaLabel: "Open Matches",
        target: { view: "library" },
      },
    ],
  },
  {
    id: "v2.0",
    version: "v2.0",
    dateLabel: "Dec 2026",
    codename: "Coach Film Room, Clips & Discord Ops",
    headline: "Live Synced Coach Film Room, Auto-Framed Clips & Discord Debrief Ops",
    summary:
      "Review VODs live with synchronized timelines and laser pings, export player-focused video clips, jump straight to turning-point highlights, and post coaching debriefs to Discord without losing replay state.",
    isMajor: true,
    features: [
      {
        id: "coach-film-room",
        title: "Live Synced Coach Film Room",
        summary:
          "Share a live room link with synchronized playback, host laser pointer, and map pings for full-roster VOD reviews.",
        category: "strategy",
        whereToFind: "2D Replay → Film Room button",
        diagramKey: "film_room",
        ctaLabel: "Open 2D Replay",
        target: { view: "replay" },
      },
      {
        id: "clip-exporter",
        title: "Player & Team Focus Video Clip Exporter",
        summary:
          "Export crisp auto-framed WebM/MP4 tactical clips locked onto a single player or team with clean IGN scaling.",
        category: "replay",
        whereToFind: "2D Replay → Export Clip",
        diagramKey: "clip_export",
        badge: "UPGRADED",
        ctaLabel: "Open 2D Replay",
        target: { view: "replay" },
      },
      {
        id: "turning-points-reel",
        title: "Auto Turning-Points Highlight Reel",
        summary:
          "Instant playlist of clutches, multi-kills, and decisive hill breaks with one-click scrubber jumps.",
        category: "replay",
        whereToFind: "2D Replay → Highlights rail",
        diagramKey: "highlights",
        ctaLabel: "Open 2D Replay",
        target: { view: "replay" },
      },
      {
        id: "discord-debrief-ops",
        title: "1-Click Discord Debriefs & Persistent Replay State",
        summary:
          "Post coaching debrief embeds to Discord and switch tabs without losing your replay playback position or Alt-Tab auth session.",
        category: "strategy",
        whereToFind: "Debrief → Post to Discord",
        diagramKey: "discord_ops",
        ctaLabel: "Open Debrief",
        target: { view: "debrief" },
      },
    ],
  },
  {
    id: "v1.5",
    version: "v1.5",
    dateLabel: "Dec 2026",
    codename: "13-Map Calibration, Mobile Ergonomics & Obsidian Zero",
    headline: "13 Competitive Maps Re-Aligned & Obsidian Zero Mobile Unification",
    summary:
      "Audited world-to-pixel matrices, hills, and spawns across every competitive map alongside compact mobile scrim filters and a unified Obsidian Zero interface.",
    isMajor: false,
    features: [
      {
        id: "map-alignment-13",
        title: "13 Competitive Maps Re-Aligned",
        summary:
          "Fixed Crossroads Strike void clipping and audited hardpoint hills, spawns, and world-to-pixel matrices across all 13 competitive maps.",
        category: "fixes",
        whereToFind: "2D Replay → All Competitive Maps",
        diagramKey: "map_polish",
        ctaLabel: "Open Matches",
        target: { view: "library" },
      },
      {
        id: "mobile-scrims-ux",
        title: "Scrims-Only Compact Mobile Ergonomics & Obsidian Zero Unification",
        summary:
          "Streamlined mobile filter sheets, side-by-side KPI strips, zero horizontal overflow, and unified Obsidian Zero charcoal + Acid Lime design system across every page.",
        category: "fixes",
        whereToFind: "Matches, Stats & Debrief (Mobile + Desktop)",
        diagramKey: "map_polish",
        ctaLabel: "Open Stats",
        target: { view: "stats", statsTab: "overview" },
      },
    ],
  },
];

export const LATEST_RELEASE: PrismRelease = PRISM_RELEASES[0];

export function getLastSeenReleaseId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(SEEN_RELEASE_STORAGE_KEY);
    return stored && stored.trim().length > 0 ? stored : null;
  } catch {
    return null;
  }
}

export function markReleaseSeen(releaseId: string = LATEST_RELEASE.id): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEEN_RELEASE_STORAGE_KEY, releaseId);
  } catch {
    // Ignore storage errors in restricted/private browsing contexts
  }
}

export function hasUnseenUpdates(): boolean {
  return getLastSeenReleaseId() !== LATEST_RELEASE.id;
}

export function shouldAutoShowSpotlight(): boolean {
  return Boolean(LATEST_RELEASE.isMajor) && hasUnseenUpdates();
}
