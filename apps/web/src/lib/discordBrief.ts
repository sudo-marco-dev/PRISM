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
