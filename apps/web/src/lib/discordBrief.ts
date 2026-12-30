import type { DebriefSessionResponse, OverviewAnalyticsResponse } from "./api";
import { formatModeLabel } from "./telemetry";
import type { GameMode } from "@codm/replay-parser";

const DISCORD_MAX_LEN = 2000;

function escapeDiscordText(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/[\r\n]+/g, " ")
    // Neutralize @everyone, @here, user/role mentions (<@123>, <@&123>)
    .replace(/@/g, "@\u200b")
    .replace(/<([#@][!&]?\d+)>/g, "<\u200b$1>")
    // Escape Discord markdown control characters
    .replace(/([\\*_`~|>])/g, "\\$1")
    .trim();
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return digits === 0 ? String(Math.round(v)) : v.toFixed(digits);
}

function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${v.toFixed(digits)}%`;
}

function clampDiscordMessage(lines: string[], maxLen = DISCORD_MAX_LEN): string {
  const joined = lines.join("\n");
  if (joined.length <= maxLen) return joined;
  const suffix = "\n…(truncated for Discord 2,000-char limit)";
  const budget = Math.max(0, maxLen - suffix.length);
  const sliced = joined.slice(0, budget);
  const lastNl = sliced.lastIndexOf("\n");
  return (lastNl > budget * 0.6 ? sliced.slice(0, lastNl) : sliced) + suffix;
}

export function formatDebriefDiscordBrief(
  data: DebriefSessionResponse,
  opts?: { rosterName?: string | null; url?: string | null },
): string {
  const d = data.debrief;
  const s = data.session;
  const safeRoster = opts?.rosterName ? escapeDiscordText(opts.rosterName) : "";
  const header = s
    ? `**PRISM Debrief · ${escapeDiscordText(s.label)}**${safeRoster ? ` (${safeRoster})` : ""}`
    : "**PRISM Session Debrief**";
  const record = `Record: **${d.wins}W–${d.losses}L${d.draws > 0 ? `–${d.draws}D` : ""}** across ${d.mapsCount} map${d.mapsCount === 1 ? "" : "s"}`;
  const dmgStr =
    d.kpis.dmgPerMap !== null && Number.isFinite(d.kpis.dmgPerMap)
      ? ` · Dmg/map: **${Math.round(d.kpis.dmgPerMap)}**`
      : "";
  const tradedStr =
    d.kpis.deathsTradedPct !== null && Number.isFinite(d.kpis.deathsTradedPct)
      ? ` · Traded: **${d.kpis.deathsTradedPct.toFixed(1)}%**`
      : "";
  const kpis = `Rating: **${fmtNum(d.kpis.rating, 2)}** · K/D: **${fmtNum(d.kpis.kd, 2)}**${dmgStr}${tradedStr}`;

  const lines: string[] = [header, record, kpis];

  const topPlayers = [...(d.playerCards ?? [])]
    .sort((a, b) => (b.rating ?? -Infinity) - (a.rating ?? -Infinity))
    .slice(0, 5);
  if (topPlayers.length > 0) {
    lines.push("", "**Top performers**");
    for (const p of topPlayers) {
      const tradesStr =
        p.trades === null || p.trades === undefined || !Number.isFinite(p.trades) ? "—" : `${p.trades}T`;
      lines.push(
        `- ${escapeDiscordText(p.ign)}: **${fmtNum(p.rating, 2)}** RTG · ${p.kills}/${p.deaths} (${fmtNum(p.kd, 2)} K/D) · ${tradesStr}`,
      );
    }
  }

  const worked = (d.whatWorked ?? []).slice(0, 3);
  if (worked.length > 0) {
    lines.push("", "**What worked**");
    for (const w of worked) {
      lines.push(`- ${escapeDiscordText(w.title)}${w.metric ? ` (${escapeDiscordText(w.metric)})` : ""}`);
    }
  }

  const fixes = (d.focusNext ?? []).slice(0, 3);
  if (fixes.length > 0) {
    lines.push("", "**Priorities to fix**");
    for (const m of fixes) {
      lines.push(`- ${escapeDiscordText(m.title)}${m.metricText ? ` — ${escapeDiscordText(m.metricText)}` : ""}`);
    }
  }

  if (opts?.url && /^https?:\/\//i.test(opts.url)) {
    lines.push("", `View debrief: ${opts.url}`);
  }

  return clampDiscordMessage(lines);
}

export function formatOverviewDiscordBrief(
  overview: OverviewAnalyticsResponse,
  opts?: {
    filterLabel?: string;
    rosterOnly?: boolean;
    topPlayers?: OverviewAnalyticsResponse["players"];
    url?: string | null;
  },
): string {
  const scope = opts?.filterLabel ? ` · ${escapeDiscordText(opts.filterLabel)}` : "";
  const lines: string[] = [
    `**PRISM Team Stats${scope}**`,
    `Record: **${overview.wins}W–${overview.losses}L${overview.draws > 0 ? `–${overview.draws}D` : ""}** (**${fmtPct(overview.winRate, 1)} WR**) across ${overview.matchCount} maps`,
  ];

  if (overview.modeBreakdown.length > 0) {
    const modeParts = overview.modeBreakdown.map(
      (m) => `${formatModeLabel(m.mode as GameMode)} ${m.wins}/${m.matches} (${fmtPct(m.winRate, 1)})`,
    );
    lines.push(`Modes: ${modeParts.join(" · ")}`);
  }

  const source = [...(opts?.topPlayers ?? overview.players)]
    .sort((a, b) => (b.avgRating ?? -Infinity) - (a.avgRating ?? -Infinity))
    .slice(0, 5);
  if (source.length > 0) {
    lines.push("", opts?.rosterOnly ? "**Roster leaders**" : "**Top lobby performers**");
    for (const p of source) {
      lines.push(
        `- ${escapeDiscordText(p.ign)}: **${fmtNum(p.avgRating, 2)}** RTG · ${fmtNum(p.kd, 2)} K/D · ${fmtNum(p.adr, 0)} Dmg/idx · ${fmtPct(p.headshotPct, 1)} HS`,
      );
    }
  }

  if (opts?.url && /^https?:\/\//i.test(opts.url)) {
    lines.push("", `View stats: ${opts.url}`);
  }

  return clampDiscordMessage(lines);
}

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordEmbedPayload {
  title: string;
  description?: string;
  url?: string;
  color?: number;
  fields?: DiscordEmbedField[];
  footer?: string;
}

function clampFieldValue(raw: string, maxLen = 580): string {
  const s = raw.trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export function buildDebriefDiscordEmbed(
  data: DebriefSessionResponse,
  opts?: { rosterName?: string | null; url?: string | null },
): DiscordEmbedPayload {
  const d = data.debrief;
  const s = data.session;
  const safeRoster = opts?.rosterName ? escapeDiscordText(opts.rosterName) : "";
  const title = s
    ? `PRISM Debrief · ${escapeDiscordText(s.label)}${safeRoster ? ` (${safeRoster})` : ""}`
    : "PRISM Session Debrief";

  const record = `**${d.wins}W–${d.losses}L${d.draws > 0 ? `–${d.draws}D` : ""}** (${d.mapsCount} map${d.mapsCount === 1 ? "" : "s"})`;
  const dmgPart =
    d.kpis.dmgPerMap !== null && Number.isFinite(d.kpis.dmgPerMap)
      ? ` · Dmg/map **${Math.round(d.kpis.dmgPerMap)}**`
      : "";
  const tradedPart =
    d.kpis.deathsTradedPct !== null && Number.isFinite(d.kpis.deathsTradedPct)
      ? ` · Traded **${d.kpis.deathsTradedPct.toFixed(1)}%**`
      : "";

  const fields: DiscordEmbedField[] = [
    { name: "Series Record", value: record, inline: true },
    {
      name: "Team Rating / K/D",
      value: `**${fmtNum(d.kpis.rating, 2)}** RTG · **${fmtNum(d.kpis.kd, 2)}** K/D`,
      inline: true,
    },
  ];

  const topPlayers = [...(d.playerCards ?? [])]
    .sort((a, b) => (b.rating ?? -Infinity) - (a.rating ?? -Infinity))
    .slice(0, 5);
  if (topPlayers.length > 0) {
    fields.push({
      name: "Top Performers",
      value: clampFieldValue(
        topPlayers
          .map((p, i) => {
            const badge = i === 0 ? "MVP · " : "";
            const tradesStr =
              p.trades === null || p.trades === undefined || !Number.isFinite(p.trades) ? "—" : `${p.trades}T`;
            return `${badge}**${escapeDiscordText(p.ign)}** — ${fmtNum(p.rating, 2)} RTG · ${p.kills}/${p.deaths} (${fmtNum(p.kd, 2)}) · ${tradesStr}`;
          })
          .join("\n"),
      ),
      inline: false,
    });
  }

  const worked = (d.whatWorked ?? []).slice(0, 3);
  if (worked.length > 0) {
    fields.push({
      name: "What Worked",
      value: clampFieldValue(
        worked
          .map((w) => `• ${escapeDiscordText(w.title)}${w.metric ? ` (${escapeDiscordText(w.metric)})` : ""}`)
          .join("\n"),
      ),
      inline: false,
    });
  }

  const fixes = (d.focusNext ?? []).slice(0, 3);
  if (fixes.length > 0) {
    fields.push({
      name: "Top Coaching Fixes",
      value: clampFieldValue(
        fixes
          .map((m) => `• ${escapeDiscordText(m.title)}${m.metricText ? ` — ${escapeDiscordText(m.metricText)}` : ""}`)
          .join("\n"),
      ),
      inline: false,
    });
  }

  const color = d.wins > d.losses ? 0xd4ff3b : d.losses > d.wins ? 0xef4444 : 0xf59e0b;

  return {
    title: title.slice(0, 195),
    description: `Rating **${fmtNum(d.kpis.rating, 2)}** · K/D **${fmtNum(d.kpis.kd, 2)}**${dmgPart}${tradedPart}`,
    ...(opts?.url && /^https?:\/\//i.test(opts.url) ? { url: opts.url } : {}),
    color,
    fields,
    footer: "PRISM · CODM Scrim Debrief",
  };
}

export function buildOverviewDiscordEmbed(
  overview: OverviewAnalyticsResponse,
  opts?: {
    filterLabel?: string;
    rosterOnly?: boolean;
    topPlayers?: OverviewAnalyticsResponse["players"];
    url?: string | null;
  },
): DiscordEmbedPayload {
  const scope = opts?.filterLabel ? ` · ${escapeDiscordText(opts.filterLabel)}` : "";
  const fields: DiscordEmbedField[] = [
    {
      name: "Record",
      value: `**${overview.wins}W–${overview.losses}L${overview.draws > 0 ? `–${overview.draws}D` : ""}** (${fmtPct(overview.winRate, 1)} WR)`,
      inline: true,
    },
    {
      name: "Maps",
      value: String(overview.matchCount),
      inline: true,
    },
  ];

  if (overview.modeBreakdown.length > 0) {
    fields.push({
      name: "Mode Split",
      value: clampFieldValue(
        overview.modeBreakdown
          .map((m) => `**${formatModeLabel(m.mode as GameMode)}**: ${m.wins}/${m.matches} (${fmtPct(m.winRate, 1)})`)
          .join(" · "),
      ),
      inline: false,
    });
  }

  const source = [...(opts?.topPlayers ?? overview.players)]
    .sort((a, b) => (b.avgRating ?? -Infinity) - (a.avgRating ?? -Infinity))
    .slice(0, 5);
  if (source.length > 0) {
    fields.push({
      name: opts?.rosterOnly ? "Roster Leaders" : "Top Performers",
      value: clampFieldValue(
        source
          .map(
            (p) =>
              `**${escapeDiscordText(p.ign)}** — ${fmtNum(p.avgRating, 2)} RTG · ${fmtNum(p.kd, 2)} K/D · ${fmtPct(p.headshotPct, 1)} HS`,
          )
          .join("\n"),
      ),
      inline: false,
    });
  }

  return {
    title: `PRISM Team Stats${scope}`.slice(0, 195),
    ...(opts?.url && /^https?:\/\//i.test(opts.url) ? { url: opts.url } : {}),
    color: 0xd4ff3b,
    fields,
    footer: "PRISM · CODM Team Analytics",
  };
}

