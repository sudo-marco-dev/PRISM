import React from "react";
import type { ReleaseDiagramKey } from "../data/releases";

export interface ReleaseFeatureDiagramProps {
  diagramKey: ReleaseDiagramKey;
  className?: string;
}

const C = {
  canvas: "#08090a",
  surface: "#101214",
  raised: "#171a1f",
  lime: "#d4ff3b",
  limeSoft: "#e2ff70",
  limeBg: "#141910",
  rose: "#fb7185",
  roseBg: "#22161a",
  blue: "#3b82f6",
  chroma: "#00b140",
  bone: "#f4f5f7",
  ink2: "#a0a6b2",
  ink3: "#8a92a2",
  grid: "#ffffff0d",
  border: "#252931",
} as const;

const MONO = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

const GRID_XS = [20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220] as const;
const GRID_YS = [20, 40, 60, 80, 100] as const;

const BlueprintGrid: React.FC = () => (
  <g>
    <rect x={0} y={0} width={240} height={120} fill={C.canvas} />
    {GRID_XS.map((x) => (
      <line key={`vx-${x}`} x1={x} y1={0} x2={x} y2={120} stroke={C.grid} strokeWidth={1} />
    ))}
    {GRID_YS.map((y) => (
      <line key={`hy-${y}`} x1={0} y1={y} x2={240} y2={y} stroke={C.grid} strokeWidth={1} />
    ))}
    {/* Subtle outer blueprint registration corners */}
    <path d="M 6 12 L 6 6 L 12 6" fill="none" stroke={C.ink3} strokeOpacity={0.32} strokeWidth={1} />
    <path d="M 228 6 L 234 6 L 234 12" fill="none" stroke={C.ink3} strokeOpacity={0.32} strokeWidth={1} />
    <path d="M 6 108 L 6 114 L 12 114" fill="none" stroke={C.ink3} strokeOpacity={0.32} strokeWidth={1} />
    <path d="M 228 114 L 234 114 L 234 108" fill="none" stroke={C.ink3} strokeOpacity={0.32} strokeWidth={1} />
  </g>
);

function renderDiagramContent(diagramKey: ReleaseDiagramKey): React.ReactNode {
  switch (diagramKey) {
    case "results_webhook": {
      const cards = [
        { x: 16, y: 16, score: "250-188", win: true },
        { x: 76, y: 16, score: "6-3", win: true },
        { x: 16, y: 64, score: "3-2", win: true },
        { x: 76, y: 64, score: "212-250", win: false },
      ];
      return (
        <g>
          {/* 2x2 CODM-style blue/red scoreboard PNG cards */}
          {cards.map((card, i) => (
            <g key={i} transform={`translate(${card.x}, ${card.y})`}>
              <rect
                x={0}
                y={0}
                width={54}
                height={40}
                rx={3}
                fill={C.surface}
                stroke={card.win ? C.lime : C.border}
                strokeOpacity={card.win ? 0.55 : 0.9}
                strokeWidth={1}
              />
              {/* Blue friendly team block */}
              <rect x={3} y={4} width={48} height={14} rx={1.5} fill={C.blue} fillOpacity={0.18} />
              <rect x={3} y={4} width={2.5} height={14} rx={1} fill={C.blue} />
              <line x1={9} y1={8.5} x2={34} y2={8.5} stroke={C.bone} strokeOpacity={0.75} strokeWidth={1.5} />
              <line x1={9} y1={13.5} x2={26} y2={13.5} stroke={C.ink2} strokeOpacity={0.65} strokeWidth={1.2} />
              {/* Red opponent team block */}
              <rect x={3} y={21} width={48} height={14} rx={1.5} fill={C.rose} fillOpacity={0.16} />
              <rect x={3} y={21} width={2.5} height={14} rx={1} fill={C.rose} />
              <line x1={9} y1={25.5} x2={31} y2={25.5} stroke={C.bone} strokeOpacity={0.55} strokeWidth={1.5} />
              <line x1={9} y1={30.5} x2={22} y2={30.5} stroke={C.ink3} strokeOpacity={0.55} strokeWidth={1.2} />
              <text
                x={49}
                y={13}
                textAnchor="end"
                fill={card.win ? C.lime : C.rose}
                fontSize={5.5}
                fontFamily={MONO}
                fontWeight={700}
              >
                {card.win ? "W" : "L"}
              </text>
            </g>
          ))}

          {/* Webhook transmission arrow */}
          <line x1={135} y1={60} x2={161} y2={60} stroke={C.lime} strokeWidth={1.75} strokeDasharray="3 2.5" />
          <polygon points="160,55.5 168,60 160,64.5" fill={C.lime} />
          <circle cx={142} cy={60} r={2} fill={C.limeSoft} />

          {/* Discord Scrim Results channel receiver */}
          <rect x={172} y={20} width={54} height={80} rx={4} fill={C.raised} stroke={C.border} strokeWidth={1} />
          <rect x={172} y={20} width={3} height={80} rx={1.5} fill={C.lime} />
          <text x={180} y={32} fill={C.lime} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            #SCRIMS
          </text>
          <rect x={180} y={38} width={38} height={5} rx={1} fill={C.bone} fillOpacity={0.85} />
          <rect x={180} y={46} width={28} height={3.5} rx={1} fill={C.ink3} fillOpacity={0.7} />
          {/* Embedded 2x2 gallery preview */}
          <rect x={180} y={55} width={18} height={12} rx={1.5} fill={C.surface} stroke={C.blue} strokeOpacity={0.7} strokeWidth={0.8} />
          <rect x={200} y={55} width={18} height={12} rx={1.5} fill={C.surface} stroke={C.blue} strokeOpacity={0.7} strokeWidth={0.8} />
          <rect x={180} y={69} width={18} height={12} rx={1.5} fill={C.surface} stroke={C.rose} strokeOpacity={0.7} strokeWidth={0.8} />
          <rect x={200} y={69} width={18} height={12} rx={1.5} fill={C.surface} stroke={C.lime} strokeOpacity={0.7} strokeWidth={0.8} />
          <text x={180} y={93} fill={C.ink2} fontSize={5.5} fontFamily={MONO}>
            3-1 · PNG
          </text>
        </g>
      );
    }

    case "strat_ghost": {
      return (
        <g>
          {/* Minimal tactical map geometry */}
          <rect x={18} y={14} width={204} height={92} rx={4} fill={C.surface} stroke={C.border} strokeWidth={1} />
          <rect x={34} y={28} width={44} height={24} fill={C.raised} stroke={C.border} strokeWidth={1} />
          <rect x={108} y={58} width={52} height={30} fill={C.raised} stroke={C.border} strokeWidth={1} />
          <rect x={168} y={22} width={38} height={28} fill={C.limeBg} stroke={C.lime} strokeOpacity={0.45} strokeDasharray="2 2" strokeWidth={1} />

          {/* Planned Ghost Path (dashed) */}
          <path
            d="M 38 92 C 58 76, 86 68, 102 44 C 118 24, 152 34, 184 36"
            fill="none"
            stroke={C.ink2}
            strokeWidth={1.75}
            strokeDasharray="5 4"
          />
          {/* Keyframe diamonds on ghost path */}
          <polygon points="38,88 42,92 38,96 34,92" fill={C.canvas} stroke={C.ink2} strokeWidth={1.2} />
          <polygon points="102,40 106,44 102,48 98,44" fill={C.canvas} stroke={C.ink2} strokeWidth={1.2} />
          <polygon points="184,32 188,36 184,40 180,36" fill={C.canvas} stroke={C.ink2} strokeWidth={1.2} />

          {/* Actual Execution Path (solid Acid Lime) */}
          <path
            d="M 38 92 C 62 84, 84 52, 114 48 C 140 44, 156 50, 181 39"
            fill="none"
            stroke={C.lime}
            strokeWidth={2.2}
          />
          <polygon points="178,35 186,37 180,43" fill={C.lime} />
          <circle cx={38} cy={92} r={3.5} fill={C.lime} />

          {/* Deviation delta callout */}
          <line x1={114} y1={48} x2={102} y2={44} stroke={C.rose} strokeWidth={1.2} strokeDasharray="2 1.5" />
          <circle cx={114} cy={48} r={2.5} fill={C.rose} />

          {/* Legend pills */}
          <line x1={26} y1={21} x2={40} y2={21} stroke={C.ink2} strokeWidth={1.4} strokeDasharray="3 2" />
          <text x={44} y={23} fill={C.ink2} fontSize={6} fontFamily={MONO}>
            PLAN
          </text>
          <line x1={72} y1={21} x2={86} y2={21} stroke={C.lime} strokeWidth={1.8} />
          <text x={90} y={23} fill={C.lime} fontSize={6} fontFamily={MONO}>
            LIVE
          </text>
        </g>
      );
    }

    case "spawn_lab": {
      const players = [
        { x: 52, y: 34 },
        { x: 64, y: 78 },
        { x: 96, y: 52 },
        { x: 118, y: 76 },
        { x: 134, y: 38 },
      ];
      return (
        <g>
          {/* Central Hardpoint Hill Box */}
          <rect
            x={88}
            y={42}
            width={44}
            height={36}
            rx={2}
            fill={C.limeBg}
            stroke={C.lime}
            strokeWidth={1.5}
          />
          <text x={110} y={63} textAnchor="middle" fill={C.lime} fontSize={8} fontFamily={MONO} fontWeight={700}>
            P2
          </text>

          {/* Back-spawn flip warning zone */}
          <rect
            x={168}
            y={18}
            width={54}
            height={84}
            rx={3}
            fill={C.roseBg}
            stroke={C.rose}
            strokeWidth={1.2}
            strokeDasharray="4 3"
          />
          <line x1={174} y1={34} x2={216} y2={34} stroke={C.rose} strokeOpacity={0.25} strokeWidth={1} />
          <line x1={174} y1={48} x2={216} y2={48} stroke={C.rose} strokeOpacity={0.25} strokeWidth={1} />
          <line x1={174} y1={62} x2={216} y2={62} stroke={C.rose} strokeOpacity={0.25} strokeWidth={1} />
          <text x={195} y={84} textAnchor="middle" fill={C.rose} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            FLIP RISK
          </text>
          <text x={195} y={94} textAnchor="middle" fill={C.rose} fontSize={6} fontFamily={MONO}>
            78%
          </text>

          {/* Safe anchor zone on left */}
          <rect
            x={18}
            y={20}
            width={48}
            height={80}
            rx={3}
            fill={C.surface}
            stroke={C.border}
            strokeWidth={1}
          />
          <text x={42} y={94} textAnchor="middle" fill={C.ink2} fontSize={5.5} fontFamily={MONO}>
            ANCHOR
          </text>

          {/* 5 player anchor vectors */}
          {players.map((p, idx) => (
            <g key={idx}>
              <line
                x1={p.x}
                y1={p.y}
                x2={idx < 2 ? 42 : 110}
                y2={idx < 2 ? 58 : 60}
                stroke={C.lime}
                strokeOpacity={0.4}
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <circle cx={p.x} cy={p.y} r={4.5} fill={C.canvas} stroke={C.lime} strokeWidth={1.6} />
              <circle cx={p.x} cy={p.y} r={1.6} fill={C.lime} />
            </g>
          ))}
        </g>
      );
    }

    case "scout_card": {
      return (
        <g>
          {/* 16:9 Broadcast Card Frame */}
          <rect x={24} y={14} width={164} height={92} rx={4} fill={C.surface} stroke={C.border} strokeWidth={1.2} />
          {/* Top accent bar */}
          <rect x={24} y={14} width={164} height={3} rx={1} fill={C.lime} />

          {/* Left telemetry column */}
          <text x={34} y={31} fill={C.bone} fontSize={7.5} fontFamily={MONO} fontWeight={700}>
            SCOUT CARD
          </text>
          <text x={34} y={40} fill={C.lime} fontSize={6} fontFamily={MONO}>
            16:9 · 1.48 K/D
          </text>
          <rect x={34} y={49} width={50} height={5} rx={1} fill={C.raised} />
          <rect x={34} y={49} width={39} height={5} rx={1} fill={C.lime} />
          <rect x={34} y={59} width={50} height={5} rx={1} fill={C.raised} />
          <rect x={34} y={59} width={31} height={5} rx={1} fill={C.limeSoft} />
          <rect x={34} y={69} width={50} height={5} rx={1} fill={C.raised} />
          <rect x={34} y={69} width={22} height={5} rx={1} fill={C.rose} />
          <rect x={34} y={84} width={44} height={13} rx={2} fill={C.raised} stroke={C.border} strokeWidth={1} />
          <text x={56} y={92.5} textAnchor="middle" fill={C.ink2} fontSize={5.5} fontFamily={MONO}>
            PNG EXPORT
          </text>

          {/* Right heatmap density panel */}
          <rect x={96} y={24} width={82} height={74} rx={2} fill={C.canvas} stroke={C.border} strokeWidth={1} />
          {/* Concentric radial heatmap zones */}
          <circle cx={124} cy={52} r={18} fill={C.lime} fillOpacity={0.12} />
          <circle cx={124} cy={52} r={11} fill={C.lime} fillOpacity={0.22} />
          <circle cx={124} cy={52} r={5} fill={C.lime} fillOpacity={0.6} />

          <circle cx={154} cy={72} r={14} fill={C.rose} fillOpacity={0.14} />
          <circle cx={154} cy={72} r={8} fill={C.rose} fillOpacity={0.26} />
          <circle cx={154} cy={72} r={3.5} fill={C.rose} fillOpacity={0.75} />

          <circle cx={152} cy={42} r={8} fill={C.limeSoft} fillOpacity={0.2} />
          <circle cx={152} cy={42} r={3} fill={C.limeSoft} />

          {/* Secondary 4:5 Player Flex Card peeking on right */}
          <rect x={196} y={24} width={28} height={72} rx={3} fill={C.raised} stroke={C.lime} strokeOpacity={0.45} strokeWidth={1} />
          <text x={210} y={36} textAnchor="middle" fill={C.lime} fontSize={5.5} fontFamily={MONO}>
            4:5
          </text>
          <circle cx={210} cy={56} r={7} fill={C.lime} fillOpacity={0.2} stroke={C.lime} strokeWidth={1} />
          <line x1={202} y1={72} x2={218} y2={72} stroke={C.bone} strokeOpacity={0.6} strokeWidth={1.5} />
          <line x1={204} y1={78} x2={216} y2={78} stroke={C.ink3} strokeWidth={1.2} />
        </g>
      );
    }

    case "ask_prism": {
      return (
        <g>
          {/* Left Copilot terminal panel */}
          <rect x={16} y={16} width={116} height={88} rx={4} fill={C.surface} stroke={C.border} strokeWidth={1} />
          <rect x={16} y={16} width={116} height={16} rx={4} fill={C.raised} />
          <circle cx={25} cy={24} r={2.2} fill={C.lime} />
          <text x={32} y={26.5} fill={C.bone} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            ASK PRISM
          </text>

          {/* Prompt line */}
          <text x={24} y={46} fill={C.lime} fontSize={7.5} fontFamily={MONO} fontWeight={700}>
            &gt;
          </text>
          <rect x={33} y={40} width={58} height={5} rx={1} fill={C.bone} fillOpacity={0.8} />
          <rect x={95} y={39} width={4} height={7} fill={C.lime} />

          {/* Grounded answer lines */}
          <rect x={24} y={54} width={96} height={4} rx={1} fill={C.ink2} fillOpacity={0.45} />
          <rect x={24} y={62} width={78} height={4} rx={1} fill={C.ink2} fillOpacity={0.35} />

          {/* Voice note waveform bar */}
          <rect x={24} y={76} width={98} height={20} rx={3} fill={C.canvas} stroke={C.border} strokeWidth={1} />
          <circle cx={34} cy={86} r={4} fill={C.limeBg} stroke={C.lime} strokeWidth={1} />
          <circle cx={34} cy={86} r={1.5} fill={C.lime} />
          {[5, 10, 7, 13, 8, 12, 6, 11, 5, 8, 4].map((h, i) => (
            <rect
              key={i}
              x={46 + i * 6.5}
              y={86 - h / 2}
              width={2.5}
              height={h}
              rx={1}
              fill={i % 3 === 0 ? C.lime : C.ink3}
            />
          ))}

          {/* Right grounded .bin telemetry bars */}
          <rect x={144} y={16} width={80} height={88} rx={4} fill={C.surface} stroke={C.border} strokeWidth={1} />
          <text x={152} y={29} fill={C.ink2} fontSize={6} fontFamily={MONO}>
            .BIN GROUNDED
          </text>
          {[
            { y: 38, w: 58, fill: C.lime, label: "92" },
            { y: 54, w: 44, fill: C.limeSoft, label: "71" },
            { y: 70, w: 34, fill: C.ink2, label: "54" },
            { y: 86, w: 24, fill: C.rose, label: "38" },
          ].map((bar, i) => (
            <g key={i}>
              <rect x={152} y={bar.y} width={64} height={7} rx={1.5} fill={C.raised} />
              <rect x={152} y={bar.y} width={bar.w} height={7} rx={1.5} fill={bar.fill} />
            </g>
          ))}
        </g>
      );
    }

    case "duel_rewind": {
      return (
        <g>
          {/* Twin converging sightline cones */}
          <polygon points="48,74 134,54 134,70" fill={C.lime} fillOpacity={0.14} />
          <polygon points="196,42 136,52 136,68" fill={C.rose} fillOpacity={0.14} />

          {/* Sightlines */}
          <line x1={48} y1={74} x2={132} y2={60} stroke={C.lime} strokeWidth={1.6} />
          <line x1={196} y1={42} x2={140} y2={58} stroke={C.rose} strokeWidth={1.6} strokeDasharray="3 2" />

          {/* Attacker & Defender dots */}
          <circle cx={48} cy={74} r={6} fill={C.canvas} stroke={C.lime} strokeWidth={2} />
          <circle cx={48} cy={74} r={2.2} fill={C.lime} />
          <circle cx={196} cy={42} r={6} fill={C.canvas} stroke={C.rose} strokeWidth={2} />
          <circle cx={196} cy={42} r={2.2} fill={C.rose} />

          {/* Center Death X marker */}
          <circle cx={136} cy={59} r={13} fill={C.roseBg} stroke={C.rose} strokeOpacity={0.55} strokeWidth={1} />
          <line x1={130} y1={53} x2={142} y2={65} stroke={C.rose} strokeWidth={2.4} strokeLinecap="round" />
          <line x1={142} y1={53} x2={130} y2={65} stroke={C.rose} strokeWidth={2.4} strokeLinecap="round" />

          {/* 3-second rewind loop arc */}
          <path
            d="M 156 80 A 30 30 0 1 1 114 38"
            fill="none"
            stroke={C.lime}
            strokeWidth={1.6}
            strokeDasharray="4 3"
          />
          <polygon points="111,34 119,36 113,43" fill={C.lime} />

          {/* Forensics readout chips */}
          <rect x={18} y={16} width={60} height={18} rx={3} fill={C.surface} stroke={C.border} strokeWidth={1} />
          <text x={24} y={27.5} fill={C.lime} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            LOOP -3.0s
          </text>
          <rect x={162} y={88} width={60} height={16} rx={3} fill={C.surface} stroke={C.border} strokeWidth={1} />
          <rect x={168} y={94} width={34} height={4} rx={1} fill={C.rose} />
          <text x={206} y={98} fill={C.bone} fontSize={5.5} fontFamily={MONO}>
            HP
          </text>
        </g>
      );
    }

    case "caster_radar": {
      return (
        <g>
          {/* Chroma Green OBS Corner Matte Brackets */}
          <path d="M 16 32 L 16 14 L 34 14" fill="none" stroke={C.chroma} strokeWidth={2.5} />
          <path d="M 206 14 L 224 14 L 224 32" fill="none" stroke={C.chroma} strokeWidth={2.5} />
          <path d="M 16 88 L 16 106 L 34 106" fill="none" stroke={C.chroma} strokeWidth={2.5} />
          <path d="M 206 106 L 224 106 L 224 88" fill="none" stroke={C.chroma} strokeWidth={2.5} />

          {/* Broadcast Radar Viewport */}
          <rect x={24} y={20} width={192} height={80} rx={3} fill={C.surface} stroke={C.border} strokeWidth={1} />

          {/* Clean top OBS HUD bar */}
          <rect x={24} y={20} width={192} height={16} rx={3} fill={C.raised} />
          <circle cx={34} cy={28} r={2.8} fill={C.chroma} />
          <text x={41} y={30.5} fill={C.bone} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            OBS CASTER
          </text>
          <text x={208} y={30.5} textAnchor="end" fill={C.chroma} fontSize={6} fontFamily={MONO}>
            ?caster=1
          </text>

          {/* Tactical map lines */}
          <rect x={78} y={48} width={84} height={38} fill="none" stroke={C.border} strokeWidth={1} />
          <line x1={120} y1={38} x2={120} y2={96} stroke={C.grid} strokeWidth={1} />

          {/* 5 Acid Lime vs 5 Rose radar markers */}
          {[
            [52, 54],
            [68, 72],
            [92, 62],
            [86, 82],
            [108, 52],
          ].map(([cx, cy], i) => (
            <circle key={`us-${i}`} cx={cx} cy={cy} r={3.2} fill={C.lime} />
          ))}
          {[
            [144, 54],
            [156, 74],
            [174, 58],
            [184, 78],
            [134, 78],
          ].map(([cx, cy], i) => (
            <circle key={`opp-${i}`} cx={cx} cy={cy} r={3.2} fill={C.rose} />
          ))}
        </g>
      );
    }

    case "ult_tempo": {
      return (
        <g>
          {/* Chart frame & axes */}
          <line x1={22} y1={96} x2={222} y2={96} stroke={C.border} strokeWidth={1.2} />
          <line x1={22} y1={20} x2={22} y2={96} stroke={C.border} strokeWidth={1.2} />
          {/* 100% ready threshold */}
          <line x1={22} y1={32} x2={222} y2={32} stroke={C.lime} strokeOpacity={0.35} strokeDasharray="3 3" strokeWidth={1} />
          <text x={26} y={28} fill={C.lime} fontSize={5.5} fontFamily={MONO}>
            100% READY
          </text>

          {/* Teammate secondary charge curve */}
          <polyline
            points="22,96 58,96 58,82 98,82 98,64 136,64 136,44 166,44 166,32 184,32 184,96"
            fill="none"
            stroke={C.ink2}
            strokeOpacity={0.5}
            strokeWidth={1.4}
          />

          {/* Primary stepped Acid Lime charge curve */}
          <polyline
            points="22,96 44,96 44,78 72,78 72,58 104,58 104,32 132,32 132,96 168,96 168,74 204,74 204,50"
            fill="none"
            stroke={C.lime}
            strokeWidth={2}
          />

          {/* Pop marker vertical beam + diamond */}
          <line x1={132} y1={20} x2={132} y2={96} stroke={C.lime} strokeWidth={1.2} strokeDasharray="2 2" />
          <polygon points="132,26 137,32 132,38 127,32" fill={C.lime} />
          <rect x={138} y={20} width={28} height={12} rx={2} fill={C.limeBg} stroke={C.lime} strokeWidth={0.9} />
          <text x={152} y={28} textAnchor="middle" fill={C.lime} fontSize={6} fontFamily={MONO} fontWeight={700}>
            POP
          </text>

          {/* Shutdown rose marker */}
          <circle cx={184} cy={32} r={3.5} fill={C.rose} />
          <text x={191} y={34} fill={C.rose} fontSize={5.5} fontFamily={MONO}>
            SHUTDOWN
          </text>
        </g>
      );
    }

    case "veto_draft": {
      const rows = [
        { y: 18, type: "BAN", map: "RAID", pct: 34, pick: false },
        { y: 41, type: "PICK", map: "STANDOFF", pct: 78, pick: true },
        { y: 64, type: "BAN", map: "SUMMIT", pct: 41, pick: false },
        { y: 87, type: "PICK", map: "SLUMS", pct: 72, pick: true },
      ];
      return (
        <g>
          {rows.map((r, i) => (
            <g key={i} transform={`translate(20, ${r.y})`}>
              <rect
                x={0}
                y={0}
                width={200}
                height={18}
                rx={3}
                fill={C.surface}
                stroke={r.pick ? C.lime : C.border}
                strokeOpacity={r.pick ? 0.55 : 0.9}
                strokeWidth={1}
              />
              {/* Status icon */}
              {r.pick ? (
                <path
                  d="M 8 9.5 L 11 12.5 L 16 6.5"
                  fill="none"
                  stroke={C.lime}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : (
                <g stroke={C.rose} strokeWidth={1.8} strokeLinecap="round">
                  <line x1={9} y1={6} x2={15} y2={12} />
                  <line x1={15} y1={6} x2={9} y2={12} />
                </g>
              )}
              <text
                x={24}
                y={11.5}
                fill={r.pick ? C.lime : C.rose}
                fontSize={6.2}
                fontFamily={MONO}
                fontWeight={700}
              >
                {r.type}
              </text>
              <text x={54} y={11.5} fill={C.bone} fontSize={6.5} fontFamily={MONO}>
                {r.map}
              </text>
              {/* Scrim win-rate mini bar */}
              <rect x={126} y={6.5} width={44} height={5} rx={1} fill={C.raised} />
              <rect
                x={126}
                y={6.5}
                width={(44 * r.pct) / 100}
                height={5}
                rx={1}
                fill={r.pick ? C.lime : C.rose}
              />
              <text x={193} y={11.5} textAnchor="end" fill={C.ink2} fontSize={6} fontFamily={MONO}>
                {r.pct}%
              </text>
            </g>
          ))}
        </g>
      );
    }

    case "duo_synergy": {
      return (
        <g>
          {/* Crossfire sightline triangles */}
          <line x1={52} y1={88} x2={148} y2={42} stroke={C.lime} strokeWidth={1.8} />
          <line x1={174} y1={94} x2={148} y2={42} stroke={C.limeSoft} strokeWidth={1.8} />
          {/* Duo spacing link */}
          <line x1={52} y1={88} x2={174} y2={94} stroke={C.ink3} strokeWidth={1.2} strokeDasharray="3 3" />

          {/* 90-degree pinch arc at enemy target */}
          <path
            d="M 124 53 A 26 26 0 0 0 160 65"
            fill={C.lime}
            fillOpacity={0.14}
            stroke={C.lime}
            strokeWidth={1.6}
          />
          <text x={135} y={77} textAnchor="middle" fill={C.lime} fontSize={7.5} fontFamily={MONO} fontWeight={700}>
            90°
          </text>

          {/* Enemy target marker */}
          <circle cx={148} cy={42} r={11} fill={C.roseBg} stroke={C.rose} strokeOpacity={0.5} strokeWidth={1} />
          <circle cx={148} cy={42} r={4.2} fill={C.rose} />

          {/* Two friendly duo nodes */}
          <circle cx={52} cy={88} r={6.5} fill={C.canvas} stroke={C.lime} strokeWidth={2} />
          <text x={52} y={90.5} textAnchor="middle" fill={C.lime} fontSize={6} fontFamily={MONO} fontWeight={700}>
            A
          </text>
          <circle cx={174} cy={94} r={6.5} fill={C.canvas} stroke={C.limeSoft} strokeWidth={2} />
          <text x={174} y={96.5} textAnchor="middle" fill={C.limeSoft} fontSize={6} fontFamily={MONO} fontWeight={700}>
            B
          </text>

          {/* Synergy readout badge */}
          <rect x={18} y={16} width={78} height={24} rx={3} fill={C.surface} stroke={C.border} strokeWidth={1} />
          <text x={25} y={26.5} fill={C.lime} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            PINCH DUO
          </text>
          <text x={25} y={35} fill={C.ink2} fontSize={5.5} fontFamily={MONO}>
            50°–140° OPTIMAL
          </text>
        </g>
      );
    }

    case "elevation_25d": {
      return (
        <g>
          {/* 1F Isometric lower layer */}
          <polygon
            points="120,62 204,84 120,106 36,84"
            fill={C.surface}
            stroke={C.ink3}
            strokeOpacity={0.7}
            strokeWidth={1.2}
          />
          <text x={44} y={97} fill={C.ink2} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            1F
          </text>

          {/* 2F Isometric upper layer */}
          <polygon
            points="120,18 204,40 120,62 36,40"
            fill={C.raised}
            fillOpacity={0.92}
            stroke={C.lime}
            strokeWidth={1.5}
          />
          <text x={44} y={29} fill={C.lime} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            2F
          </text>

          {/* Vertical height-delta connector */}
          <line x1={126} y1={40} x2={126} y2={84} stroke={C.lime} strokeWidth={1.5} strokeDasharray="3 2.5" />
          <circle cx={126} cy={40} r={4} fill={C.lime} />
          <circle cx={126} cy={84} r={4} fill={C.rose} />

          {/* Delta Z badge */}
          <rect x={136} y={54} width={44} height={15} rx={2} fill={C.canvas} stroke={C.lime} strokeWidth={1} />
          <text x={158} y={64} textAnchor="middle" fill={C.lime} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            ΔZ +4.2m
          </text>
        </g>
      );
    }

    case "multi_pov": {
      return (
        <g>
          {/* Full-vision merged central ring */}
          <circle cx={120} cy={60} r={34} fill={C.limeBg} stroke={C.lime} strokeWidth={1.5} />
          <circle cx={120} cy={60} r={20} fill="none" stroke={C.lime} strokeOpacity={0.35} strokeDasharray="3 2" strokeWidth={1} />

          {/* 3 converging POV cones */}
          <polygon points="34,26 116,42 94,76" fill={C.lime} fillOpacity={0.14} stroke={C.lime} strokeOpacity={0.45} strokeWidth={1} />
          <polygon points="34,94 94,46 116,80" fill={C.limeSoft} fillOpacity={0.12} stroke={C.limeSoft} strokeOpacity={0.45} strokeWidth={1} />
          <polygon points="206,60 128,36 128,84" fill={C.lime} fillOpacity={0.14} stroke={C.lime} strokeOpacity={0.45} strokeWidth={1} />

          {/* 3 POV source nodes */}
          <circle cx={34} cy={26} r={4.5} fill={C.canvas} stroke={C.lime} strokeWidth={1.6} />
          <text x={20} y={20} fill={C.ink2} fontSize={5.5} fontFamily={MONO}>
            POV 1
          </text>
          <circle cx={34} cy={94} r={4.5} fill={C.canvas} stroke={C.limeSoft} strokeWidth={1.6} />
          <text x={20} y={108} fill={C.ink2} fontSize={5.5} fontFamily={MONO}>
            POV 2
          </text>
          <circle cx={206} cy={60} r={4.5} fill={C.canvas} stroke={C.lime} strokeWidth={1.6} />
          <text x={196} y={48} fill={C.ink2} fontSize={5.5} fontFamily={MONO}>
            POV 3
          </text>

          {/* Deduplicated enemy dots revealed in center */}
          <circle cx={112} cy={53} r={2.8} fill={C.rose} />
          <circle cx={129} cy={64} r={2.8} fill={C.rose} />
          <circle cx={120} cy={72} r={2.8} fill={C.rose} />

          <rect x={95} y={12} width={50} height={13} rx={2} fill={C.surface} stroke={C.lime} strokeWidth={1} />
          <text x={120} y={21} textAnchor="middle" fill={C.lime} fontSize={6} fontFamily={MONO} fontWeight={700}>
            3-POV MERGE
          </text>
        </g>
      );
    }

    case "film_room": {
      return (
        <g>
          {/* Main shared canvas */}
          <rect x={18} y={14} width={204} height={68} rx={4} fill={C.surface} stroke={C.border} strokeWidth={1} />

          {/* Laser ping concentric rings */}
          <circle cx={114} cy={48} r={22} fill="none" stroke={C.lime} strokeOpacity={0.25} strokeWidth={1} />
          <circle cx={114} cy={48} r={13} fill={C.lime} fillOpacity={0.12} stroke={C.lime} strokeOpacity={0.65} strokeWidth={1.2} />
          <circle cx={114} cy={48} r={3.5} fill={C.lime} />
          {/* Host pointer arrow */}
          <polygon points="118,52 128,56 123,59 121,65" fill={C.bone} />

          {/* Connected roster viewer chips */}
          <g transform="translate(166, 22)">
            <rect x={0} y={0} width={48} height={14} rx={2} fill={C.raised} stroke={C.lime} strokeOpacity={0.5} strokeWidth={0.9} />
            <circle cx={7} cy={7} r={2.2} fill={C.lime} />
            <text x={13} y={9.5} fill={C.bone} fontSize={5.5} fontFamily={MONO}>
              LIVE · 6
            </text>
          </g>

          {/* Synced playback bar */}
          <rect x={18} y={90} width={204} height={16} rx={3} fill={C.raised} stroke={C.border} strokeWidth={1} />
          <polygon points="28,94 28,102 35,98" fill={C.lime} />
          <line x1={44} y1={98} x2={182} y2={98} stroke={C.border} strokeWidth={2.5} strokeLinecap="round" />
          <line x1={44} y1={98} x2={126} y2={98} stroke={C.lime} strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={126} cy={98} r={4} fill={C.lime} />
          <text x={212} y={100.5} textAnchor="end" fill={C.lime} fontSize={5.8} fontFamily={MONO} fontWeight={700}>
            SYNC
          </text>
        </g>
      );
    }

    case "clip_export": {
      return (
        <g>
          {/* Full map dimmed frame */}
          <rect x={18} y={14} width={204} height={92} rx={4} fill={C.surface} stroke={C.border} strokeWidth={1} />
          {/* Player motion trail */}
          <path
            d="M 46 80 Q 86 68, 122 54 T 174 42"
            fill="none"
            stroke={C.lime}
            strokeOpacity={0.45}
            strokeWidth={1.6}
            strokeDasharray="3 3"
          />

          {/* Auto-framed tracking camera crop window */}
          <rect x={80} y={26} width={88} height={56} rx={2} fill={C.canvas} fillOpacity={0.75} stroke={C.border} strokeWidth={1} />
          {/* Viewfinder corner L-brackets */}
          <path d="M 80 38 L 80 26 L 92 26" fill="none" stroke={C.lime} strokeWidth={2} />
          <path d="M 156 26 L 168 26 L 168 38" fill="none" stroke={C.lime} strokeWidth={2} />
          <path d="M 80 70 L 80 82 L 92 82" fill="none" stroke={C.lime} strokeWidth={2} />
          <path d="M 156 82 L 168 82 L 168 70" fill="none" stroke={C.lime} strokeWidth={2} />

          {/* Locked-on player target */}
          <circle cx={124} cy={54} r={11} fill="none" stroke={C.lime} strokeOpacity={0.4} strokeWidth={1} />
          <line x1={124} y1={40} x2={124} y2={46} stroke={C.lime} strokeWidth={1.2} />
          <line x1={124} y1={62} x2={124} y2={68} stroke={C.lime} strokeWidth={1.2} />
          <line x1={110} y1={54} x2={116} y2={54} stroke={C.lime} strokeWidth={1.2} />
          <line x1={132} y1={54} x2={138} y2={54} stroke={C.lime} strokeWidth={1.2} />
          <circle cx={124} cy={54} r={3.5} fill={C.lime} />

          {/* REC / MP4 chip */}
          <circle cx={90} cy={35} r={2.2} fill={C.rose} />
          <text x={96} y={37.5} fill={C.bone} fontSize={5.8} fontFamily={MONO} fontWeight={700}>
            LOCK · MP4
          </text>
          <text x={124} y={96} textAnchor="middle" fill={C.ink2} fontSize={5.8} fontFamily={MONO}>
            PLAYER FOCUS CROP
          </text>
        </g>
      );
    }

    case "highlights": {
      const spikes = [
        8, 12, 6, 14, 34, 10, 9, 16, 11, 44, 18, 10, 7, 15, 38, 14, 9, 12, 8,
      ];
      const stars = [
        { x: 64, y: 42, label: "3K" },
        { x: 114, y: 30, label: "CLUTCH" },
        { x: 164, y: 38, label: "BREAK" },
      ];
      return (
        <g>
          {/* Scrubber baseline */}
          <line x1={20} y1={94} x2={220} y2={94} stroke={C.border} strokeWidth={1.5} />

          {/* Telemetry intensity spikes */}
          {spikes.map((h, i) => {
            const x = 24 + i * 10;
            const isPeak = h >= 30;
            return (
              <rect
                key={i}
                x={x}
                y={94 - h}
                width={5}
                height={h}
                rx={1}
                fill={isPeak ? (i === 9 ? C.lime : C.limeSoft) : C.raised}
                stroke={isPeak ? C.lime : C.border}
                strokeWidth={0.7}
              />
            );
          })}

          {/* 4-point geometric star turning-point markers */}
          {stars.map((s, idx) => (
            <g key={idx} transform={`translate(${s.x}, ${s.y})`}>
              <path
                d="M 0 -7 L 2 -2 L 7 0 L 2 2 L 0 7 L -2 2 L -7 0 L -2 -2 Z"
                fill={idx === 1 ? C.lime : C.bone}
              />
              <text
                x={0}
                y={-11}
                textAnchor="middle"
                fill={idx === 1 ? C.lime : C.ink2}
                fontSize={5.8}
                fontFamily={MONO}
                fontWeight={700}
              >
                {s.label}
              </text>
            </g>
          ))}
        </g>
      );
    }

    case "discord_ops": {
      return (
        <g>
          {/* Discord coaching debrief embed card */}
          <rect x={28} y={14} width={152} height={92} rx={4} fill={C.surface} stroke={C.border} strokeWidth={1} />
          <rect x={28} y={14} width={4} height={92} rx={2} fill={C.lime} />

          {/* Header */}
          <text x={40} y={28} fill={C.lime} fontSize={6.5} fontFamily={MONO} fontWeight={700}>
            PRISM DEBRIEF
          </text>
          <rect x={40} y={34} width={92} height={5} rx={1} fill={C.bone} fillOpacity={0.85} />

          {/* 3 inline KPI embed fields */}
          {[
            { x: 40, label: "WIN", val: "4-1", accent: C.lime },
            { x: 84, label: "TRD", val: "68%", accent: C.limeSoft },
            { x: 128, label: "BRK", val: "+14", accent: C.bone },
          ].map((k, i) => (
            <g key={i} transform={`translate(${k.x}, 45)`}>
              <rect x={0} y={0} width={38} height={22} rx={2} fill={C.raised} />
              <text x={5} y={9} fill={C.ink3} fontSize={5} fontFamily={MONO}>
                {k.label}
              </text>
              <text x={5} y={18} fill={k.accent} fontSize={7} fontFamily={MONO} fontWeight={700}>
                {k.val}
              </text>
            </g>
          ))}

          {/* Actionable coaching bullet lines */}
          <circle cx={43} cy={78} r={1.8} fill={C.lime} />
          <rect x={49} y={76} width={116} height={3.5} rx={1} fill={C.ink2} fillOpacity={0.6} />
          <circle cx={43} cy={88} r={1.8} fill={C.rose} />
          <rect x={49} y={86} width={94} height={3.5} rx={1} fill={C.ink2} fillOpacity={0.45} />

          {/* Persistent state badge on right */}
          <rect x={188} y={36} width={36} height={48} rx={3} fill={C.raised} stroke={C.border} strokeWidth={1} />
          <polygon points="201,49 201,59 210,54" fill={C.lime} />
          <text x={206} y={73} textAnchor="middle" fill={C.ink2} fontSize={5.5} fontFamily={MONO}>
            SAVED
          </text>
        </g>
      );
    }

    case "map_polish": {
      return (
        <g>
          {/* Outer calibration ruler ticks */}
          {[48, 72, 96, 120, 144, 168, 192].map((x) => (
            <line key={`tx-${x}`} x1={x} y1={12} x2={x} y2={17} stroke={C.ink3} strokeWidth={1} />
          ))}
          {[28, 44, 60, 76, 92].map((y) => (
            <line key={`ty-${y}`} x1={26} y1={y} x2={31} y2={y} stroke={C.ink3} strokeWidth={1} />
          ))}

          {/* Calibrated map frame */}
          <rect x={36} y={22} width={168} height={76} rx={3} fill={C.surface} stroke={C.border} strokeWidth={1} />

          {/* Calibration corner locks */}
          <path d="M 42 32 L 42 26 L 48 26" fill="none" stroke={C.lime} strokeWidth={1.6} />
          <path d="M 192 26 L 198 26 L 198 32" fill="none" stroke={C.lime} strokeWidth={1.6} />
          <path d="M 42 88 L 42 94 L 48 94" fill="none" stroke={C.lime} strokeWidth={1.6} />
          <path d="M 192 94 L 198 94 L 198 88" fill="none" stroke={C.lime} strokeWidth={1.6} />

          {/* Precision center crosshair reticle */}
          <line x1={36} y1={60} x2={204} y2={60} stroke={C.lime} strokeOpacity={0.28} strokeWidth={1} />
          <line x1={120} y1={22} x2={120} y2={98} stroke={C.lime} strokeOpacity={0.28} strokeWidth={1} />
          <circle cx={120} cy={60} r={18} fill="none" stroke={C.lime} strokeWidth={1.4} />
          <circle cx={120} cy={60} r={6} fill={C.limeBg} stroke={C.lime} strokeWidth={1.2} />
          <circle cx={120} cy={60} r={1.8} fill={C.lime} />

          {/* Readout */}
          <text x={120} y={110} textAnchor="middle" fill={C.ink2} fontSize={6} fontFamily={MONO}>
            13 MAPS · CALIBRATED
          </text>
        </g>
      );
    }

    default: {
      const _exhaustive: never = diagramKey;
      return _exhaustive;
    }
  }
}

export const ReleaseFeatureDiagram: React.FC<ReleaseFeatureDiagramProps> = ({
  diagramKey,
  className,
}) => {
  return (
    <svg
      viewBox="0 0 240 120"
      aria-hidden="true"
      role="presentation"
      className={className ? `block w-full h-auto ${className}` : "block w-full h-auto"}
    >
      <BlueprintGrid />
      {renderDiagramContent(diagramKey)}
    </svg>
  );
};
