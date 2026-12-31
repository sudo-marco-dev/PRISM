import type { MatchDebrief, MatchRatingAnalysis } from "@codm/analytics";
import { getTacticalMapById } from "@codm/maps";
import type { MatchReplayV1, TeamId } from "@codm/replay-parser";

export type ScoutCardKind = "match_16x9" | "player_4x5";

export interface ScoutCardRenderInput {
  kind: ScoutCardKind;
  replay: MatchReplayV1;
  focusTeam: TeamId;
  usTeamName: string;
  oppTeamName: string;
  playerId?: string;
  debrief?: MatchDebrief | null;
  rating?: MatchRatingAnalysis | null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function deriveArchetype(kills: number, deaths: number, objTicks: number, assists: number): string {
  const kd = deaths > 0 ? kills / deaths : kills;
  if (objTicks >= 25 && kd >= 1.0) return "OBJ SLAYER";
  if (objTicks >= 25) return "HILL ANCHOR";
  if (kills >= 22 && kd >= 1.3) return "ENTRY / AGGRESSOR";
  if (assists >= 8) return "SUPPORT / TRADE";
  if (kd >= 1.25) return "MAIN AR / SLAYER";
  return "FLEX TACTICIAN";
}

function drawHeatmapBackdrop(
  ctx: CanvasRenderingContext2D,
  replay: MatchReplayV1,
  box: { x: number; y: number; w: number; h: number },
  filterPlayerId?: string,
) {
  const b = replay.meta.bounds;
  const spanX = Math.max(10, b.maxX - b.minX);
  const spanZ = Math.max(10, b.maxZ - b.minZ);
  const pad = 28;
  const innerW = box.w - pad * 2;
  const innerH = box.h - pad * 2;

  ctx.save();
  drawRoundedRect(ctx, box.x, box.y, box.w, box.h, 12);
  ctx.fillStyle = "#101214";
  ctx.fill();
  ctx.strokeStyle = "rgba(244, 245, 247, 0.08)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.clip();

  // Subtle calibration grid inside map card
  ctx.strokeStyle = "rgba(244, 245, 247, 0.04)";
  ctx.lineWidth = 1;
  for (let gx = box.x; gx < box.x + box.w; gx += 40) {
    ctx.beginPath();
    ctx.moveTo(gx, box.y);
    ctx.lineTo(gx, box.y + box.h);
    ctx.stroke();
  }
  for (let gy = box.y; gy < box.y + box.h; gy += 40) {
    ctx.beginPath();
    ctx.moveTo(box.x, gy);
    ctx.lineTo(box.x + box.w, gy);
    ctx.stroke();
  }

  // Plot actual kill & death positions from .bin telemetry
  const kills = replay.events.filter((e) => e.type === "kill" && e.x !== undefined && e.z !== undefined);
  for (const k of kills) {
    const isActor = filterPlayerId ? k.actorId === filterPlayerId : true;
    const isVictim = filterPlayerId ? k.targetId === filterPlayerId : false;
    if (filterPlayerId && !isActor && !isVictim) continue;

    const nx = ((k.x! - b.minX) / spanX) * innerW + box.x + pad;
    const ny = ((k.z! - b.minZ) / spanZ) * innerH + box.y + pad;

    const col = isVictim
      ? "rgba(251, 113, 133, 0.65)"
      : "rgba(212, 255, 59, 0.62)";
    const grad = ctx.createRadialGradient(nx, ny, 1, nx, ny, isVictim ? 16 : 22);
    grad.addColorStop(0, col);
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(nx, ny, isVictim ? 16 : 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isVictim ? "#fb7185" : "#d4ff3b";
    ctx.beginPath();
    ctx.arc(nx, ny, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle corner label
  ctx.font = "700 13px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "#8a92a2";
  ctx.textAlign = "left";
  ctx.fillText(
    filterPlayerId ? "PLAYER KILL / DEATH HEATMAP" : "MATCH COMBAT HEATMAP",
    box.x + 18,
    box.y + 28,
  );
  ctx.restore();
}

/**
 * Renders a crisp Obsidian Zero PRISM Scout Card directly onto an HTMLCanvasElement.
 * Supports 1200x675 (16:9 Match Card) and 1080x1350 (4:5 Player Flex Card).
 */
export function renderScoutCardToCanvas(
  canvas: HTMLCanvasElement,
  input: ScoutCardRenderInput,
): void {
  const isPlayer = input.kind === "player_4x5";
  const W = isPlayer ? 1080 : 1200;
  const H = isPlayer ? 1350 : 675;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const { replay, focusTeam, usTeamName, oppTeamName } = input;
  const oppTeam: TeamId = focusTeam === 0 ? 1 : 0;
  const usScore = replay.meta.finalScore[focusTeam] ?? 0;
  const oppScore = replay.meta.finalScore[oppTeam] ?? 0;
  const won = usScore > oppScore;
  const mapName = getTacticalMapById(replay.meta.mapId)?.displayName ?? replay.meta.mapName;
  const modeUpper = replay.meta.mode.toUpperCase();

  // 1. Pure Obsidian Zero Background + Restrained Acid Lime Atmospheric Glow
  ctx.fillStyle = "#08090a";
  ctx.fillRect(0, 0, W, H);

  const glow1 = ctx.createRadialGradient(W * 0.14, H * 0.1, 20, W * 0.14, H * 0.1, W * 0.58);
  glow1.addColorStop(0, won ? "rgba(212, 255, 59, 0.11)" : "rgba(251, 113, 133, 0.09)");
  glow1.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, W, H);

  // Outer sleek border frame + signature PRISM corner crosshair ticks
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 14);
  ctx.strokeStyle = "rgba(244, 245, 247, 0.10)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#d4ff3b";
  ctx.fillRect(24, 24, 18, 2);
  ctx.fillRect(24, 24, 2, 18);
  ctx.fillStyle = "rgba(244, 245, 247, 0.25)";
  ctx.fillRect(W - 42, H - 26, 18, 2);
  ctx.fillRect(W - 26, H - 42, 2, 18);

  // Top Header Strip
  ctx.font = "800 22px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#d4ff3b";
  ctx.textAlign = "left";
  ctx.fillText("PRISM", 58, 76);

  ctx.font = "600 14px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "#8a92a2";
  ctx.fillText("PACKET REPLAY INTEL · SCRIM SCOUT CARD", 142, 75);

  const resBadgeText = won ? "VICTORY" : usScore === oppScore ? "DRAW" : "DEFEAT";
  const resBadgeCol = won ? "#d4ff3b" : usScore === oppScore ? "#fbbf24" : "#fb7185";
  ctx.font = "800 15px ui-monospace, SFMono-Regular, Menlo, monospace";
  const rbw = ctx.measureText(resBadgeText).width + 28;
  drawRoundedRect(ctx, W - 58 - rbw, 52, rbw, 34, 6);
  ctx.fillStyle = `${resBadgeCol}20`;
  ctx.fill();
  ctx.strokeStyle = `${resBadgeCol}80`;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = resBadgeCol;
  ctx.textAlign = "center";
  ctx.fillText(resBadgeText, W - 58 - rbw / 2, 74);

  const ratingById = new Map<string, number>();
  for (const r of input.rating?.players ?? []) ratingById.set(r.playerId, r.rating);

  const eventKills = new Map<string, number>();
  const eventDeaths = new Map<string, number>();
  const eventDamage = new Map<string, number>();
  for (const ev of replay.events) {
    if (ev.type === "kill") {
      if (ev.actorId) eventKills.set(ev.actorId, (eventKills.get(ev.actorId) ?? 0) + 1);
      if (ev.targetId) eventDeaths.set(ev.targetId, (eventDeaths.get(ev.targetId) ?? 0) + 1);
    } else if (ev.type === "damage" && ev.actorId && typeof ev.data?.damage === "number") {
      eventDamage.set(ev.actorId, (eventDamage.get(ev.actorId) ?? 0) + ev.data.damage);
    }
  }
  const getStats = (p: MatchReplayV1["players"][number]) => ({
    kills: Math.max(p.stats.kills, eventKills.get(p.id) ?? 0),
    deaths: Math.max(p.stats.deaths, eventDeaths.get(p.id) ?? 0),
    assists: p.stats.assists,
    damage: Math.max(p.stats.damage, eventDamage.get(p.id) ?? 0),
    objectiveTicks: p.stats.objectiveTicks,
  });

  const usPlayers = replay.players
    .filter((p) => !p.isSpectator && !p.isBot && p.team === focusTeam)
    .sort(
      (a, b) =>
        (ratingById.get(b.id) ?? 0) - (ratingById.get(a.id) ?? 0) ||
        getStats(b).kills - getStats(a).kills,
    );

  if (!isPlayer) {
    // ===== 16:9 MATCH CARD (1200 x 675) =====
    ctx.textAlign = "left";
    ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "#a0a6b2";
    ctx.fillText(`${mapName.toUpperCase()}  ·  ${modeUpper}`, 58, 134);

    // Big Scoreline
    ctx.font = "900 72px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#f4f5f7";
    ctx.fillText(`${usScore}`, 58, 224);
    const sUsW = ctx.measureText(`${usScore}`).width;
    ctx.fillStyle = "#525866";
    ctx.fillText(" – ", 58 + sUsW, 222);
    const dashW = ctx.measureText(" – ").width;
    ctx.fillStyle = "#fb7185";
    ctx.fillText(`${oppScore}`, 58 + sUsW + dashW, 224);

    ctx.font = "700 22px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#a0a6b2";
    ctx.fillText(`${usTeamName}  vs  ${oppTeamName}`, 58, 266);

    // Top 3 Players Box
    const top3 = usPlayers.slice(0, 3);
    ctx.font = "700 13px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "#8a92a2";
    ctx.fillText("TOP PERFORMERS", 58, 326);

    top3.forEach((p, idx) => {
      const st = getStats(p);
      const y = 342 + idx * 82;
      drawRoundedRect(ctx, 58, y, 540, 70, 8);
      ctx.fillStyle = idx === 0 ? "#171a1f" : "#101214";
      ctx.fill();
      ctx.strokeStyle = idx === 0 ? "rgba(212, 255, 59, 0.40)" : "rgba(244, 245, 247, 0.08)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (idx === 0) {
        ctx.fillStyle = "#d4ff3b";
        ctx.fillRect(58, y + 10, 3, 50);
      }

      ctx.font = "800 20px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = idx === 0 ? "#d4ff3b" : "#f4f5f7";
      ctx.textAlign = "left";
      ctx.fillText(idx === 0 ? `★ ${p.ign}` : p.ign, 78, y + 32);

      const kd = st.deaths > 0 ? (st.kills / st.deaths).toFixed(2) : `${st.kills}.00`;
      ctx.font = "600 14px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "#8a92a2";
      ctx.fillText(`${st.kills}K / ${st.deaths}D / ${st.assists}A  ·  ${kd} K/D`, 78, y + 54);

      const rt = ratingById.get(p.id);
      if (rt !== undefined) {
        ctx.textAlign = "right";
        ctx.font = "800 24px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.fillStyle = idx === 0 ? "#d4ff3b" : "#f4f5f7";
        ctx.fillText(rt.toFixed(2), 580, y + 42);
        ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.fillStyle = "#8a92a2";
        ctx.fillText("RATING", 580, y + 58);
      }
    });

    // Right side: Combat Heatmap Silhouette
    drawHeatmapBackdrop(ctx, replay, { x: 632, y: 120, w: 510, h: 468 });

    // Footer Note
    ctx.textAlign = "left";
    ctx.font = "600 13px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "#8a92a2";
    ctx.fillText(
      input.debrief?.nextSessionGoal
        ? `COACH FOCUS: ${input.debrief.nextSessionGoal.slice(0, 88)}`
        : "Generated locally by PRISM · Real .bin telemetry",
      58,
      622,
    );
  } else {
    // ===== 4:5 PLAYER FLEX CARD (1080 x 1350) =====
    const target =
      replay.players.find((p) => p.id === input.playerId) ?? usPlayers[0] ?? replay.players[0];
    if (!target) return;

    const tst = getStats(target);
    const kd = tst.deaths > 0 ? (tst.kills / tst.deaths).toFixed(2) : `${tst.kills}.00`;
    const rt = ratingById.get(target.id);
    const archetype = deriveArchetype(tst.kills, tst.deaths, tst.objectiveTicks, tst.assists);

    // Archetype Pill
    ctx.font = "700 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    const aw = ctx.measureText(archetype).width + 32;
    drawRoundedRect(ctx, 58, 120, aw, 36, 6);
    ctx.fillStyle = "rgba(212, 255, 59, 0.12)";
    ctx.fill();
    ctx.strokeStyle = "rgba(212, 255, 59, 0.40)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#e2ff70";
    ctx.textAlign = "center";
    ctx.fillText(archetype, 58 + aw / 2, 144);

    // Giant Player IGN
    ctx.textAlign = "left";
    ctx.font = "900 76px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#f4f5f7";
    ctx.fillText(target.ign.slice(0, 16), 58, 240);

    ctx.font = "700 22px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "#a0a6b2";
    ctx.fillText(
      `${usTeamName}  ·  ${mapName.toUpperCase()} ${modeUpper}  (${usScore}–${oppScore})`,
      58,
      286,
    );

    // 4-Stat Hero Grid
    const statCards: Array<[string, string, string]> = [
      ["RATING", rt !== undefined ? rt.toFixed(2) : "—", "#d4ff3b"],
      ["K / D / A", `${tst.kills}/${tst.deaths}/${tst.assists}`, "#f4f5f7"],
      ["K/D RATIO", kd, "#e2ff70"],
      ["DAMAGE", `${Math.round(tst.damage)}`, "#f4f5f7"],
    ];

    statCards.forEach(([label, val, col], idx) => {
      const colIdx = idx % 2;
      const rowIdx = Math.floor(idx / 2);
      const bx = 58 + colIdx * 490;
      const by = 336 + rowIdx * 150;
      drawRoundedRect(ctx, bx, by, 470, 130, 10);
      ctx.fillStyle = "#101214";
      ctx.fill();
      ctx.strokeStyle = "rgba(244, 245, 247, 0.08)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = "700 14px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "#8a92a2";
      ctx.textAlign = "left";
      ctx.fillText(label, bx + 26, by + 40);

      ctx.font = "900 50px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = col;
      ctx.fillText(val, bx + 26, by + 102);
    });

    // Player Combat Heatmap Showcase
    drawHeatmapBackdrop(ctx, replay, { x: 58, y: 660, w: 964, h: 560 }, target.id);

    // Footer Branding
    ctx.textAlign = "left";
    ctx.font = "700 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "#8a92a2";
    ctx.fillText("PRISM ESPORTS TELEMETRY · REAL .BIN PACKET DATA", 58, 1280);
  }
}
