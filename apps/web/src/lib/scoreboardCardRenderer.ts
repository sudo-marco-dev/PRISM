import type { ResultsMatchPlayerRow, ResultsMatchScoreboard } from "./cloudApi";
import { inferOpponentFromMatch } from "./resultsSeriesGrouper";

export interface RenderScoreboardOptions {
  teamName?: string;
  opponentName?: string;
  mapIndex?: number;
  mapTotal?: number;
  logoImage?: HTMLImageElement | null;
}

export interface RenderScoreboardPngOptions {
  teamName?: string;
  opponentName?: string;
  mapIndex?: number;
  mapTotal?: number;
  teamLogoUrl?: string | null;
}

const CARD_WIDTH = 1200;
const CARD_HEIGHT = 675;
const MONTHS_UPPER = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

const SANS_FONT = "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const MONO_FONT = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Truncates text safely within `maxWidth` without splitting Unicode surrogate pairs.
 */
export function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  const clean = text.trim();
  if (!clean || maxWidth <= 0) return "";
  if (ctx.measureText(clean).width <= maxWidth) return clean;

  const ellipsis = "…";
  const ellipsisW = ctx.measureText(ellipsis).width;
  if (ellipsisW >= maxWidth) return ellipsis;

  const chars = Array.from(clean);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = chars.slice(0, mid).join("") + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? chars.slice(0, lo).join("") + ellipsis : ellipsis;
}

export function formatHillTime(seconds: number | null | undefined): string {
  const safe =
    typeof seconds === "number" && Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function normalizeModeKind(mode: string): "hardpoint" | "snd" | "control" | "other" {
  const m = mode.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (m === "hardpoint" || m === "hp") return "hardpoint";
  if (m === "snd" || m === "sd" || m === "searchanddestroy" || m === "searchdestroy") return "snd";
  if (m === "control" || m === "ctrl") return "control";
  return "other";
}

function formatModeDisplayName(mode: string): string {
  const kind = normalizeModeKind(mode);
  if (kind === "hardpoint") return "HARDPOINT";
  if (kind === "snd") return "SEARCH & DESTROY";
  if (kind === "control") return "CONTROL";
  return (mode.trim() || "CUSTOM").toUpperCase();
}

function getObjColumnHeader(mode: string): "TIME" | "FB" | "OBJ" {
  const kind = normalizeModeKind(mode);
  if (kind === "hardpoint") return "TIME";
  if (kind === "snd") return "FB";
  return "OBJ";
}

function formatObjCellValue(mode: string, player: ResultsMatchPlayerRow): string {
  const kind = normalizeModeKind(mode);
  if (kind === "hardpoint") {
    return formatHillTime(player.hillTimeSec ?? player.objectiveTicks);
  }
  if (kind === "snd") {
    return String(Math.max(0, Math.round(player.firstBloods ?? 0)));
  }
  return String(Math.max(0, Math.round(player.objectiveTicks ?? 0)));
}

function formatBannerTimestamp(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const month = MONTHS_UPPER[d.getMonth()];
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${month} ${day} · ${hh}:${mm}`;
}

function selectTeamPlayers(players: ResultsMatchPlayerRow[], team: 0 | 1): ResultsMatchPlayerRow[] {
  return players
    .filter((p) => !p.isSpectator && p.team === team)
    .sort((a, b) => {
      if (a.isBot !== b.isBot) return a.isBot ? 1 : -1;
      if (b.score !== a.score) return b.score - a.score;
      if (b.kills !== a.kills) return b.kills - a.kills;
      return a.deaths - b.deaths;
    })
    .slice(0, 5);
}

function getRatingColors(rating: number | null): {
  text: string;
  fill: string;
  stroke: string;
  label: string;
} {
  if (rating === null || !Number.isFinite(rating)) {
    return {
      text: "#64748b",
      fill: "rgba(255, 255, 255, 0.04)",
      stroke: "rgba(255, 255, 255, 0.08)",
      label: "—",
    };
  }
  const label = rating.toFixed(2);
  if (rating >= 1.15) {
    return {
      text: "#d4ff3b",
      fill: "rgba(212, 255, 59, 0.14)",
      stroke: "rgba(212, 255, 59, 0.45)",
      label,
    };
  }
  if (rating >= 0.9) {
    return {
      text: "#f4f5f7",
      fill: "rgba(244, 245, 247, 0.08)",
      stroke: "rgba(244, 245, 247, 0.22)",
      label,
    };
  }
  return {
    text: "#fb7185",
    fill: "rgba(251, 113, 133, 0.14)",
    stroke: "rgba(251, 113, 133, 0.45)",
    label,
  };
}

export function buildScoreboardFilename(match: ResultsMatchScoreboard): string {
  const oppTeam: 0 | 1 = match.focusTeam === 0 ? 1 : 0;
  const usScore = Math.max(0, Math.round(match.finalScore[match.focusTeam] ?? 0));
  const oppScore = Math.max(0, Math.round(match.finalScore[oppTeam] ?? 0));
  const mapSlug =
    match.mapName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "map";
  const modeSlug =
    match.mode
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "match";
  return `prism_${mapSlug}_${modeSlug}_${usScore}-${oppScore}.png`;
}

function drawTeamPanel(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    w: number;
    teamLabel: string;
    teamScore: number;
    isUs: boolean;
    mode: string;
    players: ResultsMatchPlayerRow[];
  },
): void {
  const { x, y, w, teamLabel, teamScore, isUs, mode, players } = opts;
  const headerH = 36;
  const colBarH = 28;
  const rowH = 82;
  const totalH = headerH + colBarH + rowH * 5; // 474px -> y: 120..594

  const headerFill = isUs ? "#172c4d" : "#471923";
  const accentColor = isUs ? "#3b82f6" : "#ef4444";
  const scoreAccent = isUs ? "#93c5fd" : "#fda4af";
  const subBarFill = isUs ? "#0e1522" : "#1c1015";
  const mvpRowTint = isUs ? "rgba(59, 130, 246, 0.09)" : "rgba(239, 68, 68, 0.09)";

  // Clip panel with crisp corners
  ctx.save();
  drawRoundedRect(ctx, x, y, w, totalH, 8);
  ctx.fillStyle = "#101214";
  ctx.fill();
  ctx.clip();

  // Top CODM-familiar team header bar
  ctx.fillStyle = headerFill;
  ctx.fillRect(x, y, w, headerH);
  ctx.fillStyle = accentColor;
  ctx.fillRect(x, y, w, 2);

  // Side tag indicator dot + team name
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(x + 18, y + headerH / 2 + 1, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `800 15px ${SANS_FONT}`;
  ctx.fillStyle = "#f4f5f7";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const safeTeamLabel = truncateText(ctx, teamLabel.toUpperCase(), w - 120);
  ctx.fillText(safeTeamLabel, x + 30, y + 24);

  // Team score pill on right of team bar
  ctx.font = `800 16px ${MONO_FONT}`;
  ctx.fillStyle = scoreAccent;
  ctx.textAlign = "right";
  ctx.fillText(String(teamScore), x + w - 16, y + 24);

  // Column header strip
  const colY = y + headerH;
  ctx.fillStyle = subBarFill;
  ctx.fillRect(x, colY, w, colBarH);

  // Bottom border under column strip
  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  ctx.fillRect(x, colY + colBarH - 1, w, 1);

  const objHeader = getObjColumnHeader(mode);
  ctx.font = `700 11px ${MONO_FONT}`;
  ctx.fillStyle = "#8a92a2";
  ctx.textAlign = "center";
  ctx.fillText("#", x + 24, colY + 18);
  ctx.textAlign = "left";
  ctx.fillText("PLAYER", x + 48, colY + 18);
  ctx.textAlign = "right";
  ctx.fillText("SCORE", x + 312, colY + 18);
  ctx.fillText("K/D/A", x + 408, colY + 18);
  ctx.fillText(objHeader, x + 480, colY + 18);
  ctx.textAlign = "center";
  ctx.fillText("RTG", x + 519, colY + 18);

  // 5 Player Rows
  const rowsStartY = colY + colBarH;
  for (let i = 0; i < 5; i++) {
    const rowY = rowsStartY + i * rowH;
    const player = players[i] ?? null;

    // Alternating Obsidian zebra base
    ctx.fillStyle = i % 2 === 0 ? "#101214" : "#14171c";
    ctx.fillRect(x, rowY, w, rowH);

    // Subtle tinted row highlight + gold accent edge for Rank #1
    if (i === 0 && player) {
      ctx.fillStyle = mvpRowTint;
      ctx.fillRect(x, rowY, w, rowH);
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(x, rowY + 8, 3, rowH - 16);
    }

    // Hairline row divider
    if (i < 4) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
      ctx.fillRect(x, rowY + rowH - 1, w, 1);
    }

    // Rank Badge (#1 gold, #2..#5 neutral)
    const badgeX = x + 11;
    const badgeY = rowY + 28;
    const badgeSize = 26;
    drawRoundedRect(ctx, badgeX, badgeY, badgeSize, badgeSize, 6);
    if (i === 0 && player) {
      ctx.fillStyle = "rgba(245, 158, 11, 0.20)";
      ctx.fill();
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.fillStyle = "#fbbf24";
    } else {
      ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#8a92a2";
    }
    ctx.font = `800 13px ${MONO_FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(String(i + 1), badgeX + badgeSize / 2, badgeY + 18);

    if (!player) {
      ctx.font = `600 13px ${MONO_FONT}`;
      ctx.fillStyle = "#4b5563";
      ctx.textAlign = "left";
      ctx.fillText("—", x + 48, rowY + 46);
      continue;
    }

    // Player IGN + MVP badge for #1
    ctx.font = `700 16px ${SANS_FONT}`;
    ctx.textAlign = "left";
    const maxIgnW = i === 0 ? 142 : 194;
    const displayIgn = truncateText(ctx, player.ign || "Player", maxIgnW);
    ctx.fillStyle = i === 0 ? "#ffffff" : "#f4f5f7";
    ctx.fillText(displayIgn, x + 48, rowY + 38);

    if (i === 0) {
      const ignW = ctx.measureText(displayIgn).width;
      const mvpX = x + 48 + Math.min(ignW, maxIgnW) + 8;
      const mvpY = rowY + 23;
      const mvpW = 36;
      const mvpH = 18;
      drawRoundedRect(ctx, mvpX, mvpY, mvpW, mvpH, 4);
      ctx.fillStyle = "rgba(245, 158, 11, 0.20)";
      ctx.fill();
      ctx.strokeStyle = "rgba(251, 191, 36, 0.70)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.font = `800 10px ${MONO_FONT}`;
      ctx.fillStyle = "#fbbf24";
      ctx.textAlign = "center";
      ctx.fillText("MVP", mvpX + mvpW / 2, mvpY + 13);
    }

    // Secondary tactical micro-line below IGN (K/D · DMG)
    const kdVal = player.deaths > 0 ? player.kills / player.deaths : player.kills;
    const dmgRounded = Math.max(0, Math.round(player.damage));
    const subMeta = `${kdVal.toFixed(2)} KD · ${dmgRounded.toLocaleString("en-US")} DMG`;
    ctx.font = `600 11px ${MONO_FONT}`;
    ctx.fillStyle = "#7a8291";
    ctx.textAlign = "left";
    ctx.fillText(truncateText(ctx, subMeta, 194), x + 48, rowY + 59);

    // SCORE (right-aligned)
    ctx.font = `700 15px ${MONO_FONT}`;
    ctx.fillStyle = "#f4f5f7";
    ctx.textAlign = "right";
    ctx.fillText(String(Math.round(player.score)), x + 312, rowY + 46);

    // K/D/A (right-aligned)
    ctx.font = `700 14px ${MONO_FONT}`;
    ctx.fillStyle = "#d4d8e1";
    ctx.fillText(`${player.kills}/${player.deaths}/${player.assists}`, x + 408, rowY + 46);

    // TIME / FB / OBJ (right-aligned)
    ctx.font = `700 14px ${MONO_FONT}`;
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(formatObjCellValue(mode, player), x + 480, rowY + 46);

    // RTG pill
    const rtgStyle = getRatingColors(player.matchRating);
    const pillW = 54;
    const pillH = 28;
    const pillX = x + 492;
    const pillY = rowY + 27;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 6);
    ctx.fillStyle = rtgStyle.fill;
    ctx.fill();
    ctx.strokeStyle = rtgStyle.stroke;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.font = `800 13px ${MONO_FONT}`;
    ctx.fillStyle = rtgStyle.text;
    ctx.textAlign = "center";
    ctx.fillText(rtgStyle.label, pillX + pillW / 2, pillY + 19);
  }

  ctx.restore();

  // Crisp outer panel border
  drawRoundedRect(ctx, x, y, w, totalH, 8);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawTotalsStrip(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    isUs: boolean;
    players: ResultsMatchPlayerRow[];
  },
): void {
  const { x, y, w, h, isUs, players } = opts;

  let totalKills = 0;
  let totalDeaths = 0;
  let totalDamage = 0;
  let ratingSum = 0;
  let ratingCount = 0;

  for (const p of players) {
    totalKills += p.kills;
    totalDeaths += p.deaths;
    totalDamage += p.damage;
    if (p.matchRating !== null && Number.isFinite(p.matchRating)) {
      ratingSum += p.matchRating;
      ratingCount += 1;
    }
  }

  const teamKd = totalDeaths > 0 ? (totalKills / totalDeaths).toFixed(2) : totalKills.toFixed(2);
  const avgRtg = ratingCount > 0 ? ratingSum / ratingCount : null;
  const avgRtgStyle = getRatingColors(avgRtg);

  drawRoundedRect(ctx, x, y, w, h, 8);
  ctx.fillStyle = "#101214";
  ctx.fill();
  ctx.strokeStyle = isUs ? "rgba(59, 130, 246, 0.25)" : "rgba(239, 68, 68, 0.25)";
  ctx.lineWidth = 1;
  ctx.stroke();

  const stats: Array<{ label: string; value: string; color: string }> = [
    { label: "TOTAL KILLS", value: String(totalKills), color: "#f4f5f7" },
    { label: "TEAM K/D", value: teamKd, color: isUs ? "#93c5fd" : "#fda4af" },
    {
      label: "TOTAL DMG",
      value: Math.max(0, Math.round(totalDamage)).toLocaleString("en-US"),
      color: "#f4f5f7",
    },
    { label: "AVG RTG", value: avgRtgStyle.label, color: avgRtgStyle.text },
  ];

  const cellW = w / stats.length;
  stats.forEach((stat, idx) => {
    const cx = x + idx * cellW;
    if (idx > 0) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
      ctx.fillRect(cx, y + 10, 1, h - 20);
    }

    ctx.textAlign = "center";
    ctx.font = `700 10px ${MONO_FONT}`;
    ctx.fillStyle = "#7a8291";
    ctx.fillText(stat.label, cx + cellW / 2, y + 18);

    ctx.font = `800 16px ${MONO_FONT}`;
    ctx.fillStyle = stat.color;
    ctx.fillText(stat.value, cx + cellW / 2, y + 38);
  });
}

/**
 * Renders a 1200x675 PRISM Obsidian Zero CODM 5v5 Match Scoreboard Card onto a canvas.
 */
export function renderMatchScoreboardCanvas(
  canvas: HTMLCanvasElement,
  match: ResultsMatchScoreboard,
  opts?: RenderScoreboardOptions,
): void {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const usTeam: 0 | 1 = match.focusTeam;
  const oppTeam: 0 | 1 = usTeam === 0 ? 1 : 0;
  const usScore = match.finalScore[usTeam] ?? 0;
  const oppScore = match.finalScore[oppTeam] ?? 0;
  const verdict = usScore > oppScore ? "VICTORY" : usScore < oppScore ? "DEFEAT" : "DRAW";
  const verdictColor =
    verdict === "VICTORY" ? "#60a5fa" : verdict === "DEFEAT" ? "#fb7185" : "#a0a6b2";

  const teamName = opts?.teamName?.trim() || "US";
  const opponentName = opts?.opponentName?.trim() || inferOpponentFromMatch(match);

  const usPlayers = selectTeamPlayers(match.players, usTeam);
  const oppPlayers = selectTeamPlayers(match.players, oppTeam);

  // 1. Pure Obsidian Zero Background
  ctx.fillStyle = "#08090a";
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle dual atmospheric glows (Blue left / Red right)
  const leftGlow = ctx.createRadialGradient(180, 60, 10, 180, 60, 480);
  leftGlow.addColorStop(
    0,
    verdict === "DEFEAT" ? "rgba(251, 113, 133, 0.10)" : "rgba(59, 130, 246, 0.12)",
  );
  leftGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = leftGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const rightGlow = ctx.createRadialGradient(1020, 90, 10, 1020, 90, 420);
  rightGlow.addColorStop(0, "rgba(239, 68, 68, 0.08)");
  rightGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = rightGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // 2. Outer Obsidian Card Frame + PRISM Acid Lime Calibration Ticks
  const frameX = 12;
  const frameY = 12;
  const frameW = CARD_WIDTH - 24;
  const frameH = CARD_HEIGHT - 24;
  drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 12);
  ctx.fillStyle = "#0c0e11";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Signature Acid Lime corner ticks (.prism-ticks)
  const tickLen = 16;
  ctx.fillStyle = "#d4ff3b";
  // Top-left
  ctx.fillRect(frameX, frameY, tickLen, 2);
  ctx.fillRect(frameX, frameY, 2, tickLen);
  // Bottom-right
  ctx.fillRect(frameX + frameW - tickLen, frameY + frameH - 2, tickLen, 2);
  ctx.fillRect(frameX + frameW - 2, frameY + frameH - tickLen, 2, tickLen);
  // Subtle opposing hairline ticks
  ctx.fillStyle = "rgba(244, 245, 247, 0.25)";
  ctx.fillRect(frameX + frameW - tickLen, frameY, tickLen, 2);
  ctx.fillRect(frameX + frameW - 2, frameY, 2, tickLen);
  ctx.fillRect(frameX, frameY + frameH - 2, tickLen, 2);
  ctx.fillRect(frameX, frameY + frameH - tickLen, 2, tickLen);

  // 3. Top Banner (y: 12..108)
  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  ctx.fillRect(28, 108, CARD_WIDTH - 56, 1);

  // Left vertical verdict accent bar
  ctx.fillStyle = verdictColor;
  ctx.fillRect(28, 28, 4, 66);

  // Bold verdict text
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `900 32px ${SANS_FONT}`;
  ctx.fillStyle = verdictColor;
  ctx.fillText(verdict, 44, 60);
  const verdictW = ctx.measureText(verdict).width;

  // Oversized tabular scoreline (e.g. "250 : 201")
  const scoreX = 44 + verdictW + 22;
  ctx.font = `900 44px ${MONO_FONT}`;
  ctx.fillStyle = verdict === "VICTORY" ? "#60a5fa" : "#f4f5f7";
  const usScoreStr = String(usScore);
  ctx.fillText(usScoreStr, scoreX, 62);
  const usScoreW = ctx.measureText(usScoreStr).width;

  ctx.fillStyle = "#64748b";
  const sepStr = " : ";
  ctx.fillText(sepStr, scoreX + usScoreW, 60);
  const sepW = ctx.measureText(sepStr).width;

  ctx.fillStyle = "#fb7185";
  ctx.fillText(String(oppScore), scoreX + usScoreW + sepW, 62);

  // Sub-line: HARDPOINT · SUMMIT · DEC 10 · 22:43 + optional MAP 1 OF 5 pill
  const modeDisplay = formatModeDisplayName(match.mode);
  const mapDisplay = (match.mapName || "UNKNOWN MAP").trim().toUpperCase();
  const tsDisplay = formatBannerTimestamp(match.recordedAt);

  ctx.font = `700 13px ${MONO_FONT}`;
  ctx.fillStyle = "#d4d8e1";
  const modeMapText = `${modeDisplay} · ${mapDisplay}`;
  ctx.fillText(modeMapText, 44, 88);
  let cursorX = 44 + ctx.measureText(modeMapText).width;

  if (tsDisplay) {
    ctx.font = `600 13px ${MONO_FONT}`;
    ctx.fillStyle = "#8a92a2";
    const tsChunk = ` · ${tsDisplay}`;
    ctx.fillText(tsChunk, cursorX, 88);
    cursorX += ctx.measureText(tsChunk).width;
  }

  if (
    typeof opts?.mapIndex === "number" &&
    typeof opts?.mapTotal === "number" &&
    opts.mapIndex >= 1 &&
    opts.mapTotal >= 1
  ) {
    const mapPillText = `MAP ${opts.mapIndex} OF ${opts.mapTotal}`;
    ctx.font = `800 11px ${MONO_FONT}`;
    const pillTextW = ctx.measureText(mapPillText).width;
    const pillW = pillTextW + 18;
    const pillH = 22;
    const pillX = cursorX + 14;
    const pillY = 72;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 5);
    ctx.fillStyle = "rgba(212, 255, 59, 0.12)";
    ctx.fill();
    ctx.strokeStyle = "rgba(212, 255, 59, 0.40)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#d4ff3b";
    ctx.textAlign = "center";
    ctx.fillText(mapPillText, pillX + pillW / 2, pillY + 15);
  }

  // Right side of Top Banner: optional Team Logo + Team Name + PRISM // MATCH REPORT
  let rightTextAnchorX = CARD_WIDTH - 28;
  const logo = opts?.logoImage;
  if (logo && logo.complete && logo.naturalWidth > 0) {
    const logoSize = 48;
    const logoX = CARD_WIDTH - 28 - logoSize;
    const logoY = 34;
    ctx.save();
    drawRoundedRect(ctx, logoX, logoY, logoSize, logoSize, 8);
    ctx.fillStyle = "#101214";
    ctx.fill();
    ctx.clip();
    try {
      ctx.drawImage(logo, logoX, logoY, logoSize, logoSize);
    } catch {
      // Ignore tainted/unreadable logo errors gracefully
    }
    ctx.restore();
    drawRoundedRect(ctx, logoX, logoY, logoSize, logoSize, 8);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();
    rightTextAnchorX = logoX - 14;
  }

  ctx.textAlign = "right";
  ctx.font = `800 20px ${SANS_FONT}`;
  ctx.fillStyle = "#f4f5f7";
  ctx.fillText(truncateText(ctx, teamName, 360), rightTextAnchorX, 56);

  // Crisp mono stamp: PRISM // MATCH REPORT
  ctx.font = `700 12px ${MONO_FONT}`;
  const suffixStamp = " // MATCH REPORT";
  const suffixW = ctx.measureText(suffixStamp).width;
  ctx.fillStyle = "#8a92a2";
  ctx.fillText(suffixStamp, rightTextAnchorX, 80);
  ctx.fillStyle = "#d4ff3b";
  ctx.fillText("PRISM", rightTextAnchorX - suffixW, 80);

  // 4. Split 5v5 Scoreboard (y: 120..594)
  drawTeamPanel(ctx, {
    x: 28,
    y: 120,
    w: 560,
    teamLabel: teamName,
    teamScore: usScore,
    isUs: true,
    mode: match.mode,
    players: usPlayers,
  });

  // Subtle center vertical divider
  ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
  ctx.fillRect(600, 128, 1, 458);

  drawTeamPanel(ctx, {
    x: 612,
    y: 120,
    w: 560,
    teamLabel: opponentName,
    teamScore: oppScore,
    isUs: false,
    mode: match.mode,
    players: oppPlayers,
  });

  // 5. Bottom Totals Footer (y: 606..654)
  drawTotalsStrip(ctx, {
    x: 28,
    y: 606,
    w: 560,
    h: 48,
    isUs: true,
    players: usPlayers,
  });

  drawTotalsStrip(ctx, {
    x: 612,
    y: 606,
    w: 560,
    h: 48,
    isUs: false,
    players: oppPlayers,
  });
}

function loadLogoImage(url: string): Promise<HTMLImageElement | null> {
  if (typeof Image === "undefined" || !url.trim()) {
    return Promise.resolve(null);
  }
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      resolve(result);
    };
    const timer = globalThis.setTimeout(() => finish(null), 3000);
    img.crossOrigin = "anonymous";
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function dataUrlToPngBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx !== -1 && typeof atob === "function") {
    try {
      const base64 = dataUrl.slice(commaIdx + 1);
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: "image/png" });
    } catch {
      // fall through
    }
  }
  return new Blob([], { type: "image/png" });
}

function canvasToPngBlob(canvas: HTMLCanvasElement, fallbackDataUrl: string): Promise<Blob> {
  if (typeof canvas.toBlob !== "function") {
    return Promise.resolve(dataUrlToPngBlob(fallbackDataUrl));
  }
  return new Promise<Blob>((resolve) => {
    let settled = false;
    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      if (timer !== null) globalThis.clearTimeout(timer);
      resolve(blob ?? dataUrlToPngBlob(fallbackDataUrl));
    };
    // In jsdom without node-canvas, toDataURL returns "" and toBlob silently never invokes its callback.
    const fallbackMs = fallbackDataUrl ? 5000 : 50;
    const timer = globalThis.setTimeout(() => finish(null), fallbackMs);
    try {
      canvas.toBlob((blob) => finish(blob), "image/png");
    } catch {
      finish(null);
    }
  });
}

/**
 * Renders a match scoreboard card offscreen and returns PNG Blob, dataUrl, and clean filename.
 */
export async function renderMatchScoreboardPng(
  match: ResultsMatchScoreboard,
  opts?: RenderScoreboardPngOptions,
): Promise<{ blob: Blob; dataUrl: string; filename: string }> {
  const logoImage = opts?.teamLogoUrl ? await loadLogoImage(opts.teamLogoUrl) : null;
  const canvas = document.createElement("canvas");
  renderMatchScoreboardCanvas(canvas, match, {
    teamName: opts?.teamName,
    opponentName: opts?.opponentName,
    mapIndex: opts?.mapIndex,
    mapTotal: opts?.mapTotal,
    logoImage,
  });

  let dataUrl = "";
  if (typeof canvas.toDataURL === "function") {
    try {
      dataUrl = canvas.toDataURL("image/png") || "";
    } catch {
      dataUrl = "";
    }
  }
  const blob = await canvasToPngBlob(canvas, dataUrl);
  const filename = buildScoreboardFilename(match);

  return { blob, dataUrl, filename };
}
