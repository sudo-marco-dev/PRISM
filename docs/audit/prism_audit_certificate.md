# PRISM Full-App Audit Certificate & Critique Report

- **Certificate ID:** `PRISM-AUDIT-2026-12-26-DD3D6A6`
- **Baseline Commit:** `dd3d6a6c1748ba534bc3d4fcd184d80f1f2ea449` (`dd3d6a6`)
- **Generated At:** `2026-12-26T06:20:08Z`
- **Manifest SHA-256 (`audit_manifest.json`):** `c650a6e457b2c32b4c8164c7c4a3c37b493dfec3d334d0dec7a27e03ca1b181e`
- **Final Verdict:** **FAIL — Not Production-Ready (18 unique P0 blockers; 14/155 Vitest tests failing)**
- **Mean Persona Score:** **5.44 / 10**
- **Repository State:** Clean (`git status --short` empty, `0` repo edits, `0` hash mismatches)

## Executive Summary

A 10-agent read-only swarm audited the entire PRISM codebase (`dd3d6a6`), automated checks, live production deployment (`https://prism-codm.vercel.app`, PR #5 confirmed), and a local 4-viewport Playwright sweep (`390x844`, `844x390`, `768x1024`, `1440x900`).

PRISM has genuinely distinctive visual identity (`Obsidian Zero` + `Snell's Core`, mean Visual Taste **6.5/10**) and ambitious CODM-native telemetry depth (20Hz `.crep` decoding, Hardpoint rotation grids, fullscreen landscape broadcast HUD). However, it is **not production-ready** today: **18 unique P0 blockers**, **14/155 failing Vitest tests**, cross-tenant `service_role` upsert hijack, unauthenticated `CORS *` localhost file writes, Android `adb` shell injection, broken PDF dark-ink rendering, incompatible ADR math averaged across modes, silent 1,000-row PostgREST truncation, broken `/offline.html` service worker routing, and systemic sub-44x44px mobile touch targets drag mean Reliability/Security to **4.6/10** and Mobile/PWA to **4.8/10**.

## Certificate Attestation Table

| Attestation Metric | Result | Verification Source |
| --- | ---: | --- |
| Baseline commit HEAD | `dd3d6a6` | `git rev-parse HEAD` match |
| `audit_manifest.json` SHA-256 | `c650a6e457b2c32b...` | Saved in `SCRATCH/audit_manifest.sha256` (full hash above) |
| Repo cleanliness | `0` edits | `git status --short` empty; 154/154 SHA-256s verified |
| Baseline files audited | **154 / 154** | + 6 static PNG/prod entries audited |
| Interactive controls audited | **1,197 / 1,197** | 578 exact + 613 opening/nearby + 6 regex FPs |
| HTTP endpoints audited | **180 / 180** | 177 regex-extracted + 3 dynamic (`cloud-compat-analytics.ts:1309`) |
| Screenshots re-hashed | **67 / 67** | 12 curated JPEGs embedded in HTML certificate |
| Anti-skip spot-checks | **19 / 19 PASS** | `verifier-claims` (#32) |
| Gaps bounced & resolved | **46** | Across 7 workers; uncovered `SEC-27..SEC-29` |
| Raw / deduplicated findings | **252 / 236** | 10 cross-worker clusters (`18` unique P0) |
| Raw severities | `18 P0 · 97 P1 · 95 P2 · 42 P3` | All 252 preserved in manifest + HTML |
| Deduplicated severities | `18 P0 · 91 P1 · 87 P2 · 40 P3` | Zero P0s collapsed |

### Honest Status Breakdown

| Dimension | Total | `BUG_FOUND` | `VERIFIED_STATIC` | `VERIFIED_RUNTIME` | `VERIFIED_TEST` (excl.) | `BLOCKED_NO_CLOUD_CREDS` | `NON_CONTROL_REGEX_FP` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Files (baseline) | 154 | 107 | 46 | 1 | 0 | 0 | 0 |
| Controls (inventory) | 1197 | 752 | 431 | 0 | 0 | 8 | 6 |
| HTTP Routes (total) | 180 | 97 | 68 | 0 | 0 | 15 | 0 |
| Worker Entries (raw) | 1243 | 742 | 454 | 19 | 0 | 24 | 4 |

> Orthogonal Vitest file import coverage across the 154 baseline files: **33** imported by passing suites, **12** by failing suites, **2** by skipped suites, **107** untested. `VERIFIED_TEST` stays `0` as an exclusive primary tag so bugs or failing suites are never masked.

## Brutal Persona Scorecards

| Worker | Overall | 1st Imp. | Usability | Mobile/PWA | Visual | Copy | Rel./Sec | Features | Would Recommend? |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `auth-onboard` | **5.1** | 5.0 | 5.5 | 5.0 | 6.0 | 5.5 | 4.5 | 4.0 | No — fix auth wall |
| `captain-ops` | **5.4** | 6.5 | 5.0 | 4.2 | 6.8 | 5.6 | 4.3 | 5.5 | No — 3 P0 blockers |
| `replay-coach` | **5.4** | 6.8 | 4.8 | 4.2 | 7.0 | 4.8 | 4.4 | 6.6 | Conditional — after P0s |
| `stats-debrief` | **5.4** | 6.5 | 5.2 | 5.0 | 5.5 | 4.8 | 4.5 | 6.2 | No — broken math & PDF |
| `admin-studio` | **5.0** | 6.0 | 5.0 | 3.0 | 6.0 | 5.0 | 4.0 | 6.0 | No — unsafe localhost |
| `broadcast-ui` | **6.0** | 6.0 | 5.5 | 6.0 | 6.5 | 6.5 | 5.5 | 5.0 | Conditional — polish brand |
| `sec-api-tests` | **5.4** | 6.0 | 6.0 | 6.0 | 6.5 | 6.5 | 4.2 | 7.0 | No — 3 P0 vulns + red CI |
| `browser-qa` | **5.8** | 7.5 | 5.6 | 4.9 | 7.6 | 6.4 | 5.5 | 7.2 | Conditional — fix mobile |
| **Mean** | **5.44** | 6.29 | 5.33 | 4.79 | 6.49 | 5.64 | 4.61 | 5.94 | **Not yet** |

- **`auth-onboard` (New Player / Solo):** "Looks sharp enough to click, but slams a hard login wall with zero replay preview, swallows OAuth errors, and leaks applicant emails through the audit log oracle."
- **`captain-ops` (Team Captain / IGL):** "Triage and scrim grouping feel built by someone who runs scrims, yet I can lock out the last captain, cancel a fake upload, and tap 12px icons between maps."
- **`replay-coach` (Replay Coach / Analyst):** "20Hz decoding and fullscreen broadcast framing show real craft, but non-fatal export errors nuke the viewer, cloud never loads annotations, and landscape phone crushes the map to 130px."
- **`stats-debrief` (Stats & Debrief Coach):** "CODM-native depth beats generic stat sheets, yet Print/PDF renders invisible dark ink on dark cards, ADR averages incompatible units, and cloud truncates silently at 1,000 rows."
- **`admin-studio` (Platform Admin / Dev):** "Calibration proof tooling is ambitious, but the primary Save button is white-on-lime (1.16:1) and localhost runs CORS * with zero auth over repo writes and scripts."
- **`broadcast-ui` (Broadcast & Design System):** "Obsidian Zero and Snell's Core feel unmistakably original, but og-image.png and offline.html still ship the retired triangle, there is no React ErrorBoundary, and modals lack focus traps."
- **`sec-api-tests` (Security, RLS & Tests):** "The RLS foundation shows discipline, yet service_role upsert lets callers overwrite cross-tenant rows by body.id, adb exec-out injects shell paths, and 14/155 Vitest tests are red."
- **`browser-qa` (Mobile / PWA Runtime QA):** "Live prod PR #5 deployed cleanly with zero console errors, but /offline.html is unreachable, Point Studio clips the map off mobile, and stress scrim names burst card borders."

## Expected vs Got by Persona

### `auth-onboard`

| Expectation | Reality | Verdict |
| --- | --- | --- |
| See what PRISM actually looks like before handing over my email/Discord | Dark grid, reticle SVG, 3 counter boxes, scrolling team pill bar, and a login wall. Zero replay preview, zero screenshot, zero sample match. | FAIL |
| Solo CODM player can try a match or create a team workspace for my 5-stack | Hard dead-end on JoinTeamPage. Only Platform Admins can create teams. Clicking 'void' opens a personal portfolio homepage. | FAIL |
| Upload a 30–45 MB .bin replay after BinImportGuide says 'Max 50 MB per file' | Server Zod schema (cloud-replays.ts:31) and Supabase raw-uploads bucket reject anything over 25 MB (26,214,400 bytes). | FAIL |
| See custom uploaded team logos on the landing page marquee | SQL RPC returns logoUrl and TeamMarquee supports it, but public-stats.ts strips logoUrl out — every team shows a plain dot. | FAIL |
| Clear error message if submitting a team application fails or IGN is blank | errorMsg renders behind the modal backdrop (z-50). Submit button stops spinning and nothing appears to happen. | FAIL |
| Easy Android .bin extraction guide for a non-technical phone player | 10 real ZArchiver screenshots and honest iOS workaround are awesome, but Shizuku Wireless Debugging has zero link or guide, and 'on the left' is wrong on phones. | PARTIAL |
| Smooth one-handed mobile onboarding with 44px+ buttons and password reveal | Good 16px iOS zoom prevention and iOS OAuth warning, but nearly every control is 14–36px tall, zero password reveal toggle, and mobile puts sign-in below stats + marquee. | FAIL |
| If I'm rejected or apply to a team, my email stays private from captains/coaches | API masks applicantEmail at team-applications.ts:459, but audit-log rows store actor_email readable via team_audit_logs RLS + email ilike search oracle. | FAIL |

### `captain-ops`

| Expectation | Reality | Verdict |
| --- | --- | --- |
| Upload 10-15 scrim .bin files from phone between maps and hit Cancel if venue Wi-Fi stalls | PreImportTriageModal parses every full .bin file sequentially on the main thread (freezing/OOMing mobile browsers); hitting Cancel during cloud upload only hides the modal while uploads keep firing in the background. | FAIL |
| Tap a scrim or mode chip (S&D) to immediately filter matches, and quickly assign a match to tonight's scrim on mobile | Chips only dirty draftFilters until a separate 'Apply Filters' button is tapped, and mobile cards have zero inline scrim selector (requiring Edit modal -> select -> Save per match). | FAIL |
| Team admin enforces strict RBAC so players can't hit 403 walls and captains can't accidentally lock out the team | Players see Create Scrim and Roster CRUD forms that fail with 403; coaches see 'Captain' in invite dropdown (403); captains can demote/delete the last captain via API; non-admins can oracle-search actor emails in audit logs. | FAIL |
| Accidental taps on Delete Roster, Delete Scrim, Revoke Invite, or Reset IGN ask for confirmation and handle errors | All four execute immediately with zero confirmation dialog; Delete Roster and Delete Scrim even lack catch blocks (unhandled promise rejections). | FAIL |
| Consistent branded UI free of native browser popups (<select>, alert/confirm) | Zero native <select>, window.confirm, window.alert, or window.prompt in owned files; PrismSelect and usePrismDialog work well where adopted. | PASS |
| Direct-to-storage cloud uploads avoid Vercel payload limits and merge multi-POV teammate recordings | Signed-URL flow + SHA-256 pre-dedupe + server-side POV merge works cleanly by design, though lacks AbortSignal, sha256 slot matching, and concurrency. | PARTIAL |
| Edit a match's map label or see team logo updates cleanly without breaking image URLs | Custom mapName edits are silently discarded on every known map (getTacticalMapById always wins). Deleting a logo wipes storage before updating DB, risking broken img URLs. | FAIL |
| Switch cleanly between two teams on a multi-team account | Unscoped client caches leak the previous team's scrims/replays/rosters; TeamAdminPage has no abort guard on team switch and leaves blank screen if tab becomes unauthorized. | FAIL |
| Upload a team logo with confidence it won't cut off an esports wordmark or reject Android WebPs | Magic-byte validation & 512x512 WebP compression are solid, but center-crop happens silently with zero preview, empty file.type is rejected, and huge-pixel bombs aren't guarded. | PARTIAL |
| Audit trail and import history are legible to captains for tracking who uploaded/deleted what | Shows raw JSON.stringify(metadata) dumps, raw dot-keys in Team Admin, splits concurrent batches by mutable actorName, and hard-caps Team Admin Audit Log at 120 rows with no pagination. | PARTIAL |

### `replay-coach`

| Expectation | Reality | Verdict |
| --- | --- | --- |
| Opening a cloud replay loads the team's saved drawings and timestamped notes cleanly. | ReplayPage.tsx cloud branch never calls fetchAnnotations() and never clears annotations from the previously opened replay — so saved notes disappear or bleed across matches. | FAIL |
| Renaming a note label works in both local and cloud deployments. | PATCH /api/annotations/:replayId/:annotationId exists in cloud-compat.ts but is missing from annotations.ts — guaranteed HTTP 404 and unhandled rejection in local mode. | FAIL |
| Using the telestrator eraser removes the single stroke I dragged over; Clear clears my unsaved draft. | Eraser fires confirm() dialogs inside a setState updater on every pointermove; Clear wipes every saved annotation across the entire match; Undo deletes server records that Redo can never restore. | FAIL |
| Live Hardpoint scoreboard tracks actual hill control second-by-second. | resolveLiveMatchHudAtTime linearly interpolates pointsScored across unlockMs..endMs, displaying 15-15 at midpoint of a 30-0 / 0-30 split hill. | FAIL |
| Reviewing a replay on a phone held sideways (844x390 landscape) feels like a native esports viewer. | Top bar is forced to 32px clipping 36px buttons; rail buttons shrink to ~22px; Audio popover overflows off the rail; Telestrator flips to a 288px desktop card blocking the canvas; transport shrinks to 22-28px desktop buttons; Inspector covers 304px of 390px height. | FAIL |
| Failed PDF export or POV merge shows a dismissible toast while leaving my replay session intact. | setErrorMsg() hits the top-level early return and wipes the entire viewer, playback position, and unsaved drawings with only a Back to Matches button. | FAIL |
| The Legend accurately explains every line color, icon, and keyboard shortcut. | Legend claims team-colored kill vectors (hardcoded red), cyan/red wavy rotation lines (straight lime/red), purple/cyan Trophy (team-colored); omits P/N/Ctrl+Z/Ctrl+Y; scrubber advertises unbound Home/End keys. | FAIL |
| Map zoom, pan, pinch-to-zoom, tracers, stance FX, and smooth 20Hz interpolation feel crisp. | Core motion interpolation, bullet tracers, elevation arrows, stance chevrons, and pinch-zoom math are genuinely impressive — though zoom-out forgets clampCamera() and drags run flood-fills synchronously. | PARTIAL |

### `stats-debrief`

| Expectation | Reality | Verdict |
| --- | --- | --- |
| 1-Page & Full PDF/PNG exports produce crisp readable handouts for players on Discord/Messenger or paper. | 39 dark-ink Tailwind classes (text-slate-950, text-amber-950, text-rose-700, etc.) stay near-black on #08090a/#101214 in @media print; 'truncate' cuts off coach feedback; PNG buttons always 501 in cloud. | FAIL |
| Metrics like ADR, Trades, and Win Rate mean one consistent thing everywhere with accurate tooltips. | ADR has 3 different formulas (damage/round, damage/min, damage/player/map) averaged together; tooltip claims 'per map'. Draws vanish from Win Rate subtitle and turn red on K/D chart. Trades tooltip confuses trading vs being traded. | FAIL |
| Switching between local SQLite and deployed Supabase cloud returns identical numbers. | Cloud caps matches at 1,000 rows, skips getEquivalentMapIds, fakes position heatmaps >3 matches, strips killer vectors, ignores includeBots on 4 routes, ignores focusSide/focusTeam on single-match debrief, and drops top-level mode keys on replay/:id. | FAIL |
| Clicking a column header sorts the table; clicking a tooltip shows help cleanly. | StatTooltip <button> is nested inside SortableHeader <button> (invalid HTML5). Clicking the header text opens a clipped tooltip instead of sorting. | FAIL |
| Coaches can filter Ranked vs Custom scrims consistently across Stats, Debrief, and Player Profile. | roomType UI is missing/locked to 'Custom Scrims Only' badges, yet localStorage can hold 'ranked'/'all' silently. Ranked debriefs are unreachable. | PARTIAL |
| Switching Utility / Spawns / Scouting sub-tabs shows active filters clearly and lets Retry recover. | Filter bar disappears on those 3 tabs while appliedFilters still silently filter results. Retry always calls loadOverview(). Dual Map selectors fight on Heatmaps/Spawns/Scouting. | FAIL |
| Drawing plays in Playbook works reliably on desktop and mobile phones with safe Undo and map switching. | Eraser floods the 40-slot undo stack on no-op drags; switching maps without saving leaves activeStratId armed to overwrite the previous map's strat; pan/pinch run at half-speed on mobile; delete lacks try/catch. | FAIL |
| Exports (Discord brief & Excel .xlsx) are safe, accurate, and ready to paste/open. | Discord brief allows @everyone/markdown injection and coerces null stats to 0.00. XLSX exports draws as 'L', doesn't strip illegal XML control chars, emits NaN as strings, and leaves CSV formula-prefix chars unneutralized. | FAIL |
| Deep CODM-specific coaching insights (pre-aim error, rotation grids, spawn anchor windows, 9-factor rating). | Geniunely differentiated telemetry primitives exist across @codm/analytics — far deeper than raw scoreboard trackers — but undermined by UI wiring bugs (e.g. PlayerProfilePanel ignoring onOpenReplay). | PASS_WITH_CAVEATS |

### `admin-studio`

| Expectation | Reality | Verdict |
| --- | --- | --- |
| Clicking 'Save & Update Replays' in PointDrawerStudio should be immediately readable and update live cloud calibrations accurately. | Button text is #ffffff on #d4ff3b neon lime (1.16:1 unreadable!). In cloud mode, PUT /api/maps/:slug/point-geometry never updates global_map_calibrations or clears analytics cache, yet the UI prints 'updated 1 replay calibration(s)'. | FAIL |
| MapCalibrator should save a 2-point calibration cleanly in both local and cloud modes. | Saving without moving fine-tune sliders omits worldToPixel; local recomputes it, cloud rejects with HTTP 400. Uploading a custom image 404s in cloud. | FAIL |
| Exporting PNG or SVG from PointDrawerStudio should match what is on screen. | When rotated or mirrored, studioExport transforms only the background image, leaving polygons, pins, and .bin guide dots misaligned. | FAIL |
| Dragging a pin in Pin Align mode should smoothly snap the .bin overlay to the pin. | Freshly placed pins drop drags due to stale closure (no pinsRef), and if a polygon exists for that label, collectUnifiedLandmarks overrides the pin silently. | FAIL |
| Mental check-ins should pair with scrims played on the same local day. | Frontend logs local YYYY-MM-DD while local and cloud backends bucket matches in UTC, shifting 00:00-07:59 UTC+8 scrims onto the previous day. | FAIL |
| Destructive actions (delete team, revoke invite, delete objective, delete mental log) should require confirmation and show errors safely. | Team delete (typed name) and invite revoke (PrismDialog) are strong. Objective delete, Pause/Resume, and mental log delete have ZERO confirm, ZERO try/catch, and ZERO double-click guard. | PARTIAL |
| Platform Admin should safely generate scoped team invites without accidental permanent Captain links. | inviteRole/maxUses/days persist across team switches, and blank maxUses/days silently mint unlimited, never-expiring codes. | FAIL |
| Cloud-unavailable dev/map tools should be hidden or clearly disabled in cloud mode. | Only VOD Proof handles 404 cleanly. Rebuild .bin Data, Sync catalog, MapCalibrator image upload, and MapAlignOverlay Custom upload remain clickable and fail in prod. | FAIL |
| Local dev server should not expose repo-modifying endpoints to arbitrary browser tabs. | app.ts sends CORS Access-Control-Allow-Origin: * with zero auth on maps.ts and development.ts, exposing rebuild-clouds execFile and catalog.json overwrite. | FAIL |

### `broadcast-ui`

| Expectation | Reality | Verdict |
| --- | --- | --- |
| Consistent Snell's Core brand mark everywhere users share, install, or go offline | In-app SVG, favicon, apple-touch-icon, and icons/*.png use Snell's Core, but og-image.png (social embeds!) and offline.html still ship the retired wireframe triangle crosshair mark | FAIL |
| 10-player broadcast top bar and fullscreen spectator HUD read cleanly across laptop (1024-1280px) and landscape phone (844x390) viewports | BroadcastTopBar crushes 5 cards/side into ~44px each at 1024px (inside w-60 sidebar) and clips the h-9 Players button inside the 32px .replay-landscape-bar; SpectatorHudBar overflows Row 2 tiles at 640-960px | FAIL |
| Zero native browser popups/selects/date inputs across the entire web app | Zero <select>, alert(), prompt(), or <input type='date'> in apps/web/src/ (only PrismDialog's unreachable-in-AppShell fallback references window.confirm) | PASS |
| Branded popups (PrismSelect, PrismDialog, PrismDatePicker, ModalDetent, MobileSheet) are keyboard-accessible and properly trap focus | Zero focus traps, zero focus restoration, zero body scroll lock across all 5 primitives; PrismSelect Enter capture bug; PrismDatePicker Escape closes parent sheet; ModalDetent lacks Escape; PrismDialog confirm doesn't focus any button | FAIL |
| True OBS-ready Clean Feed / screenshot export for broadcast creators and content makers | Fullscreen Immersive still keeps SpectatorHudBar and floating bottom scrubber visible; hardcoded US/OPP labels instead of team names/logos; no 16:9 safe-frame, screenshot export, or browser-source URL mode | FAIL |
| Mobile touch targets >=44px and WCAG AA >=4.5:1 text contrast throughout shell and HUD | Bottom tab bar and tablet icon rail hit 44px cleanly, but modal/sheet X buttons (16-40px), password modal buttons (32px), landscape Players button (36px), portrait SpectatorHudBar pips (10x20px), date picker cells (36-40px), slate-600/ink-3/slate-500 text, and rose-500 danger button fail targets/contrast | PARTIAL |
| Resilient app shell that respects prefers-reduced-motion and catches runtime/URL errors gracefully | AuthGatePage and JoinTeamPage render outside MotionConfig/Toast/Dialog providers; no ErrorBoundary; malformed /replays/%E0%A4%A throws uncaught URIError; hidden off-screen <aside> stays tabbable on mobile/tablet | FAIL |

### `sec-api-tests`

| Expectation | Reality | Verdict |
| --- | --- | --- |
| npm run test passes cleanly on main baseline | EXIT_CODE_TEST=1 — 14 failed tests across web.test.tsx (13) and maps.test.ts (1); 2 live Supabase suites skipped | FAIL |
| service_role API routes strictly enforce tenant isolation matching RLS | POST /api/rosters, /api/strats, and /api/reviews allow cross-tenant row overwrite via client-supplied body.id; scrimId unchecked | FAIL |
| Emails remain strictly hidden from non-Platform-Admins as claimed in comments | profiles_select RLS exposes teammate email/codm_player_uid via PostgREST, and teams.ts audit summary logs full email on role change/remove | FAIL |
| PATCH /api/maps/:mapId persists renamed maps in cloud production | Upserts non-existent updated_by column on global_map_names, ignores error, returns HTTP 200 | FAIL |
| No hardcoded secrets or raw DOM XSS sinks | Zero hardcoded secrets/JWTs and zero dangerouslySetInnerHTML/innerHTML/eval hits across scanned source | PASS |
| Local & cloud backends maintain clean route parity | 80 shared, 24 local-only, 17 cloud-only routes; 3 PDF/PNG cloud endpoints return 501 stub | PARTIAL |
| ADB and Drive runners safely handle untrusted paths/IDs | Unquoted remotePath in adb-runner.ts pullReplayHeader/File; flag injection & path traversal in drive.ts/drive-runner.ts | FAIL |
| Production bundle stays lean for mobile PWA users | 1.27 MB raw / 327 KB gz monolithic index JS chunk (zero route-level code splitting) | PARTIAL |

### `browser-qa`

| Expectation | Reality | Verdict |
| --- | --- | --- |
| PR #5 manifest?v=2 & network-first SW deployed live | Both confirmed in live / HTML and /sw.js (9063fc4046) | PASS |
| Navigating to /offline.html while offline displays branded offline page | SW intercepts Accept:text/html as 'navigation' and returns index.html ('Failed to fetch') | FAIL |
| Zero horizontal overflow across 390/844/768/1440 | docEl overflowX=0 on all 70+ route×viewport checks, BUT 4 inner visual clips caught via screenshots (stress Library scrim card, mobile Analysis header, tablet Library table, mobile Point Studio canvas) | PARTIAL |
| Usable 2D Replay in 844x390 landscape phone | Fullscreen broadcast HUD is great, but default non-fullscreen 844x390 crushes canvas to ~130px height with overlapping toolbar | FAIL |
| All mobile controls meet >=44x44px touch target | 14/15 live AuthGate controls and 18–47 controls per local page fail 44px minimum (worst: 13–14px icons/checkboxes) | FAIL |
| HTTP 500 outages show graceful errors without white-screen crash | Zero white screens across all 12 error_500 checks; Library/Stats have Retry+Dismiss, Replay lacks Retry | PASS_WITH_GAPS |
| Zero console errors on populated routes | 0 errors on 9/10 routes; /point-studio fires HTTP 404 on /api/maps/269549672/proof on every load | PARTIAL |
| Zero native <select>, <input type='date'>, window.alert/confirm/prompt | 0 native selects, 0 native date inputs, 0 native JS dialogs observed across entire sweep | PASS |

## Top Likes & Top Churn Risks

### What Works Well (Keep)
- **`auth-onboard`:** Distinctive Obsidian Zero palette (#08090a + #d4ff3b) and clean geometric PrismLogoMark — zero purple-blue gradients or glossy blobs.
- **`captain-ops`:** Local-first PreImportTriageModal concept: inspects headers before uploading, skips ranked/training rooms, auto-matches teams via UID overlap on a single side, and waits for explicit Upload Selected.
- **`replay-coach`:** Genuinely strong core telemetry craft: 20Hz .crep decoding, 5-tap triangular smoothing kernel, solid vs dashed estimated-glide trails, no-teleport breaks on respawn/death, and fresh-view gating on aim cones.
- **`stats-debrief`:** Deep CODM-native telemetry breadth rarely seen in mobile esports tools: Hardpoint rotation arrival grids (P1–P4 cycles), spawn anchor windows (first/mid/last 15s), 9-factor match rating breakdown, pre-aim error degrees, over-slide deaths, and combat spacing bubbles.
- **`admin-studio`:** Delete Team confirmation modal in PlatformAdminPage requires typing the exact team name and clearly states what will be wiped (matches, replays, scrims, playbooks, invites, audit logs).
- **`broadcast-ui`:** Snell's Core geometric prism mark + Obsidian Zero (#08090a / #101214 / #d4ff3b) palette is genuinely distinctive, sharp, and free of generic purple/glow SaaS aesthetics.
- **`sec-api-tests`:** Strong RLS foundation: explicit REVOKE ALL from anon, (select auth.uid()) initPlan wrapping, locked search_path = public, pg_temp on SECURITY DEFINER helpers, and privilege-escalation trigger on profiles.is_platform_admin.
- **`browser-qa`:** Obsidian Zero visual craft is cohesive and distinctive — AuthGate desktop hero, BroadcastTopBar, and fullscreen 844x390 spectator HUD genuinely look pro-grade.

### Top Churn Risks (Fix First)
- **`auth-onboard`:** Wall-of-auth with zero proof of product: no sample 2D replay, screenshot, or GIF before asking for Discord/Google/email.
- **`captain-ops`:** Between-maps mobile workflow feels desktop-shrunk: 12x12px scrim edit/delete icons, 16x16px modal X close icons, 24-32px chips/buttons, missing inline scrim assignment on mobile cards, and main-thread full .bin parsing.
- **`replay-coach`:** Deleting or erasing telestrator strokes triggers confirm-dialog storms and silently nukes notes from other rounds — a coach loses an hour of scrim prep in one click.
- **`stats-debrief`:** Broken PDF print output with invisible near-black player IGNs and headings kills the #1 thing coaches share in Discord after scrims.
- **`admin-studio`:** Unreadable Save button (white text on #d4ff3b lime = 1.16:1 contrast) looks broken immediately on opening PointDrawerStudio.
- **`broadcast-ui`:** Sharing a PRISM link on Discord/X/Messenger still previews the stale wireframe triangle og-image.png — breaks brand trust immediately.
- **`sec-api-tests`:** Three genuine P0 vulnerabilities (cross-tenant upsert hijack, localhost arbitrary .crep write + unlink with CORS *, Android shell injection) expose teams and operators directly.
- **`browser-qa`:** Default non-fullscreen phone landscape (844x390) makes 2D Replay feel broken until the user discovers the fullscreen icon.

## Competitive Benchmark Matrix

| Capability | PRISM (dd3d6a6) | Leetify | Scope.gg | Skybox | Strats |
| --- | --- | --- | --- | --- | --- |
| 2D Packet Replay (CODM .bin/.crep) | Yes (20Hz core) | N/A (CS2 demo) | N/A (CS2 demo) | Yes (CS2/Val) | N/A (strats) |
| Multi-POV Merge & Ghost Overlay | Yes (local; cloud bugs) | No | No | Partial | No |
| Telestrator & Round Notes | Yes (P0 eraser bugs) | No | Yes | Yes | Yes (playbook) |
| Hardpoint Rotation & Arrival Grids | Yes (CODM-native) | No | No | No | No |
| Consistent Cross-Mode ADR / Rating | Buggy (3 units mixed) | Yes (HLTV-grade) | Yes | Partial | No |
| Shareable PDF / Discord Post-Match | PDF broken (dark ink) | Yes (polished) | Yes | Yes | Yes |
| Public Sample / Interactive Demo | No (hard login wall) | Yes | Yes | Yes | Yes |
| Opponent Scouting & Anti-Strat | Yes (raw enum leaks) | Yes | Yes | Yes | Yes |
| Broadcast Clean Feed / OBS Overlay | Partial (no clean feed) | No | No | Yes | No |
| Mobile Landscape Ergonomics | Fullscreen good; default broken | Responsive web | Desktop-first | Desktop-first | Tablet/desktop |
| Multi-Tenant RBAC & Security | Strong RLS base; 3 P0s | Mature SaaS | Mature SaaS | Mature SaaS | Mature SaaS |
| Offline PWA & Live Caching | SW traps /offline.html | Web-only | Web-only | Web-only | Web-only |

### What PRISM Needs Next (Roadmap)

1. **P0 Security & Integrity:** Close `SEC-01`, `ADMN-02`, `SEC-02`, `SEC-03`, `CAPT-01`, `CAPT-02`, `CAPT-03` before opening cloud access to more teams.
2. **P0 Core UX & Math:** Fix dark-ink print tokens (`STAT-01`), unify ADR units (`STAT-02`), paginate PostgREST past 1,000 rows (`STAT-03`), isolate non-fatal replay errors (`REPL-01`), load cloud annotations (`REPL-02`), add local PATCH annotations (`REPL-03`), fix telestrator eraser/clear (`REPL-04`), fix Point Studio 1.16:1 Save button (`ADMN-01`).
3. **P1 Runtime, CI & PWA:** Turn Vitest green (fix 14/155 failures), ship security headers in `vercel.json` (`SEC-13`/`QA-02`), stop SW intercepting `/offline.html` (`QA-01`), default phone landscape replay to fullscreen HUD (`REPL-08`/`QA-03`), unlock Point Studio mobile scroll (`QA-05`), enforce `>=44x44px` touch targets (`DUP-10`).
4. **P1 Growth & Brand:** Add a no-login sample 2D replay preview on `AuthGatePage` (matching Leetify/Scope.gg/Skybox), replace wireframe triangle in `og-image.png` & `offline.html` with Snell's Core (`BRDC-01`/`BRDC-02`), wrap auth pages in `MotionConfig` & providers (`BRDC-09`).
5. **P2 Differentiators:** OBS clean feed / transparent scorebug (`BRDC-11`), shareable timestamp deep-links, automated utility lineup library, collaborative telestrator sessions, and code-splitting the 1.27 MB `index` bundle.

## ALL 18 P0 Findings (Full Detail)

### 1. [ADMN-01] Unreadable primary Save button in PointDrawerStudio (1.16:1 contrast)
- **Worker:** `admin-studio` | **Category:** `accessibility_usability` | **Location:** `apps/web/src/components/PointDrawerStudio.tsx:1786` — Duplicate cluster `DUP-03` (Point Studio Save & Update Replays white text on acid lime (1.16:1))
- **Evidence:** className uses `bg-prism hover:bg-prism ... text-white`. In apps/web/src/index.css:16, `--color-prism` is `#d4ff3b`. Contrast ratio of `#ffffff` on `#d4ff3b` is 1.16:1 (fails WCAG AA 4.5:1 and AAA 7:1 catastrophically; hover is also a no-op).
- **Fix Recommendation:** Switch to `bg-prism hover:bg-prism-soft text-prism-ink` (`#08090a` on `#d4ff3b` = 17.24:1 contrast), matching PlatformAdminPage.tsx:382.

### 2. [ADMN-02] Local server CORS * with zero auth exposes repo file overwrite and script execution
- **Worker:** `admin-studio` | **Category:** `security_boundary` | **Location:** `apps/server/src/app.ts:68`
- **Evidence:** `app.ts:68` sets `Access-Control-Allow-Origin: *` while all 18 routes in `apps/server/src/routes/maps.ts` and all 16 routes in `apps/server/src/routes/development.ts` have zero authentication or origin checks. Any browser tab can POST `http://127.0.0.1:3001/api/maps/rebuild-clouds` (spawning `tools/maps/extract_db_geometry.mjs`), PUT `/api/maps/:slug/point-geometry` with `syncCatalog: true` (overwriting `packages/codm-maps/src/catalog.json` and `tools/maps/user-points.json`), upload 50 MiB images, or delete all objectives/strats/mental logs.
- **Fix Recommendation:** Restrict local CORS strictly to localhost/127.0.0.1 dev origins (mirroring `cloud-app.ts:12-30`) and gate mutating routes like `rebuild-clouds` and `syncCatalog` behind an explicit local CSRF/origin check.

### 3. [CAPT-01] Last-captain lockout: captains can demote or delete themselves or the final captain
- **Worker:** `captain-ops` | **Category:** `rbac_lockout` | **Location:** `apps/server/src/routes/teams.ts:412` — Duplicate cluster `DUP-01` (Last-captain lockout (demote or remove sole captain))
- **Evidence:** PATCH /api/teams/:teamId/members/:userId (lines 412-458) and DELETE /api/teams/:teamId/members/:userId (lines 460-500) never verify how many captains remain before demoting or removing a member, nor prevent self-demotion/self-removal at the API layer (only the UI hides self on TeamAdminPage.tsx:587).
- **Fix Recommendation:** Inside a DB transaction or RPC, count remaining role='captain' rows for teamId and return 409 Conflict if the operation would leave zero captains. Also add an explicit captaincy-transfer endpoint.

### 4. [CAPT-02] Audit log search acts as an email oracle for non-admin captains and coaches
- **Worker:** `captain-ops` | **Category:** `privacy_security` | **Location:** `apps/server/src/routes/teams.ts:388` — Duplicate cluster `DUP-02` (Audit log raw email exposure and ilike search oracle)
- **Evidence:** Line 399 masks actorEmail to null for non-Platform-Admins, yet line 388 unconditionally executes query.or(`summary.ilike.%${safe}%,actor_name.ilike.%${safe}%,actor_email.ilike.%${safe}%`) even when !user.isPlatformAdmin (contrast with cloud-compat.ts:480-482 which properly gates actor_email search).
- **Fix Recommendation:** Only include actor_email.ilike in the OR filter when user.isPlatformAdmin is true, matching cloud-compat.ts:480-482.

### 5. [CAPT-03] Symlink traversal bypass in local folder import allowedRoots check + host path leak
- **Worker:** `captain-ops` | **Category:** `security_path_traversal` | **Location:** `apps/server/src/routes/drive.ts:87`
- **Evidence:** allowedRoots validation checks path.resolve(targetDir) (lines 87-96) without fs.realpathSync(), and listBinFilesInDir (lines 42-65) recurses without realpath validation. A symlink inside samples/ or data/ escapes allowedRoots. Line 99 also echoes the resolved host path in the 403 error message.
- **Fix Recommendation:** Resolve both allowedRoots and targetDir (and each directory/file entry before reading) with fs.realpathSync(), verify prefix containment using path.sep, reject symlinks escaping roots, and stop echoing internal host paths in errors.

### 6. [REPL-01] Non-fatal PDF export / POV merge errors nuke entire replay viewer
- **Worker:** `replay-coach` | **Category:** `reliability` | **Location:** `apps/web/src/pages/ReplayPage.tsx:816`
- **Evidence:** if (errorMsg || !detail) replaces entire ReplayPage with a rose error box + Back button only. Non-fatal handlers call setErrorMsg() at lines 181 (PDF/PNG export), 546 (merge by ID), and 576 (merge file), discarding playback position, unsaved strokes, and inspector state with no Dismiss or Retry button.
- **Fix Recommendation:** Separate fatal loadError from non-fatal actionError toast/banner state; add a Retry button on load failures and keep the viewer mounted on export/merge failures.

### 7. [REPL-02] Cloud replay loader never fetches annotations and stale state bleeds across replay switches
- **Worker:** `replay-coach` | **Category:** `parity` | **Location:** `apps/web/src/pages/ReplayPage.tsx:267`
- **Evidence:** Cloud UUID branch (267-368) runs fetchMapDetail and fetchCloudReplays then returns at line 363 without calling fetchAnnotations(replayId), even though cloud-compat.ts:1395 serves GET /api/annotations/:replayId. Moreover, switching replayId never resets annotations, ghostReplay, ghostReplayId, calibration, userImageUrl, debrief, utilityAnalysis, analytics, or localStrokes (ReplayCanvas.tsx:532).
- **Fix Recommendation:** Call fetchAnnotations(replayId) inside the cloud loader and reset all per-replay states (including ReplayCanvas localStrokes/undo/redo) cleanly when replayId changes.

### 8. [REPL-03] Local annotations route missing PATCH handler (rename always 404s)
- **Worker:** `replay-coach` | **Category:** `parity` | **Location:** `apps/server/src/routes/annotations.ts:101`
- **Evidence:** annotations.ts defines only GET (50), POST (64), and DELETE (88). ReplayPage.tsx:503 calls updateAnnotation() -> api.ts:1076-1082 PATCH /api/annotations/:replayId/:annotationId. cloud-compat.ts:1554-1560 implements it, creating direct local-vs-cloud parity failure.
- **Fix Recommendation:** Add fastify.patch('/api/annotations/:replayId/:annotationId') with strict Zod validation in annotations.ts and add a parity integration test.

### 9. [REPL-04] Telestrator eraser fires confirm-dialog storm inside setState updater; Clear wipes entire match; Undo/Redo corrupts server state
- **Worker:** `replay-coach` | **Category:** `state` | **Location:** `apps/web/src/components/ReplayCanvas.tsx:2529`
- **Evidence:** eraseAtLogicalPoint calls setUndoStack, setRedoStack, and onDeleteAnnotation inside setLocalStrokes updater (2529-2539), omits worldToAlignedPixel from deps (2550), and loops over all annotations on every pointermove without dedupe (2541-2548), spawning stacked confirm() modals (ReplayPage.tsx:483). handleClearStrokes (1079-1094) deletes every persisted annotation across the entire match. handleUndo (1049-1066) deletes server rows that handleRedo (1068-1077) never recreates.
- **Fix Recommendation:** Keep setState updaters pure; move deletion logic outside with an in-flight Set and silent local draft undo vs explicit confirmed Delete for persisted annotations. Scope Clear to unsaved draft strokes only (or prompt explicitly for current round).

### 10. [SEC-01] Cross-tenant record overwrite & hijack via client-supplied body.id in service_role upsert()
- **Worker:** `sec-api-tests` | **Category:** `authorization / cross-tenant-idor` | **Location:** `apps/server/src/routes/cloud-compat.ts:1298`
- **Evidence:** POST /api/rosters (lines 1296-1305), POST /api/strats (lines 1629-1642), and POST /api/reviews (lines 2103-2120) use getAdminSupabaseClient() (bypassing RLS) and call .upsert({ id: body.id ?? crypto.randomUUID(), team_id: ctx.teamId, ... }) without verifying that an existing row with body.id belongs to ctx.teamId. Any captain/coach (for rosters) or any player (for strats/reviews) in Team A who supplies Team B's UUID overwrites and steals that row into Team A.
- **Fix Recommendation:** Either reject client-supplied id on POST (always generate server-side UUID and use PATCH /:id with .eq('team_id', ctx.teamId)), or check existing row ownership before upsert and pass onConflict with an explicit team_id check.

### 11. [SEC-02] Localhost arbitrary .crep write & arbitrary file unlink via POST /api/replays/import + CORS *
- **Worker:** `sec-api-tests` | **Category:** `path-traversal / csrf` | **Location:** `apps/server/src/routes/replays.ts:259`
- **Evidence:** importBundleSchema (replays.ts:67-77) validates replays as z.array(z.any()). Line 259 calls saveCrepFile(dataDir, r.meta.id, r.replay); getCrepFilePath (crep-store.ts:7-9) runs path.join(dataDir, 'parsed', `${id}.crep`) with zero validation (proven: '../../escaped-target' resolves to '/tmp/escaped-target.crep'). Raw bundle r.meta.rawPath is persisted directly into SQLite and unlinked by POST /api/replays/purge-non-custom (db.ts:2068). Paired with unauthenticated local server CORS '*' (app.ts:68), any malicious website visited while PRISM runs locally can trigger destructive requests.
- **Fix Recommendation:** Validate bundle records with strict Zod schemas (UUID id, safe basename), use resolveSafeChildPath inside crep-store.ts and db.ts before read/write/unlink, restrict local CORS to localhost:5173/127.0.0.1:5173, and add a per-session CSRF token.

### 12. [SEC-03] Android device shell injection via unquoted remotePath in DefaultAdbRunner
- **Worker:** `sec-api-tests` | **Category:** `command-injection` | **Location:** `apps/server/src/services/adb-runner.ts:126`
- **Evidence:** pullReplayHeader (line 116) and pullReplayFile (line 126) pass remotePath unquoted to `adb exec-out head -c ... <remotePath>` and `adb exec-out cat <remotePath>` (proven: quotePosixShellArg is unused in both methods). Because adb exec-out executes through /system/bin/sh -c on Android, shell metacharacters ($(...), ;, `, spaces) in filenames returned by find or caller paths execute commands on the connected phone. routes/adb.ts:24 also leaves body.serial unvalidated (flag injection).
- **Fix Recommendation:** Wrap remotePath with quotePosixShellArg() and `--` in both pullReplayHeader and pullReplayFile, verify remotePath starts with `/sdcard/Android/data/${packageName}/`, and validate serial with /^[A-Za-z0-9._:-]{1,64}$/.

### 13. [STAT-01] Print/PDF report renders 39 dark-ink Tailwind classes onto dark obsidian backgrounds (invisible text)
- **Worker:** `stats-debrief` | **Category:** `Print/PDF` | **Location:** `apps/web/src/components/DebriefPrintReport.tsx:149`
- **Evidence:** index.css:218-293 flips .bg-white/.bg-slate-50 to #101214 and .text-slate-900/.text-slate-800 to #f4f5f7, but NEVER overrides text-slate-950, text-amber-950, text-amber-800, text-amber-700, text-rose-700, text-rose-800, text-rose-900, text-sky-700, text-sky-800, text-orange-800, or text-emerald-700 (39 occurrences in DebriefPrintReport.tsx, e.g. lines 149, 153, 258, 365, 369, 386, 456, 466, 696, 718, 742). Player IGNs and h1 headings render #020617 on #08090a/#101214. Also @page uses margin: 0 (hardware clipping on paper) and color-scheme: dark makes text invisible if 'Background graphics' is unchecked in browser Print.
- **Fix Recommendation:** Replace ad-hoc light-theme classes overridden by !important with explicit semantic print tokens (dark-first or light paper-safe mode toggle) and verify WCAG >=4.5:1 contrast for every text/surface pair. Add safe >=8mm @page margin for physical printing (keep 0 only for server Chromium PDF via dedicated CSS class).

### 14. [STAT-02] Three contradictory ADR definitions averaged together across modes + misleading tooltip + unequal-team oppAdr bug
- **Worker:** `stats-debrief` | **Category:** `Metric Math` | **Location:** `apps/web/src/components/StatTooltip.tsx:8`
- **Evidence:** gunfights.ts:651-654,718 defines ADR as damage/rounds in S&D/Control and damage/minutes in Hardpoint. analytics.ts:708,756 and cloud-analytics.ts:714,764 average those incompatible numbers together (adrSum / rest.matches). StatTooltip.tsx:8 tells users ADR is 'Average damage dealt per map'. debrief.ts:1089,1094-1095 sets teamAdr = totalDamage / teamPlayerSlots (per player per map) and oppAdr = oppDamage / (oppMapsDenom * (teamPlayerSlots / mapRows.length)), breaking in 4v5 scrims.
- **Fix Recommendation:** Split into distinct metrics with accurate labels/tooltips: 'S&D ADR' (dmg/round), 'HP Dmg/Min' (dmg/min), and 'Dmg/Map' (dmg/player-map). Never average per-round and per-minute values together. Compute oppAdr using actual oppPlayerSlots.

### 15. [STAT-03] Cloud analytics routes omit fetchAllRows pagination — silent 1,000-row PostgREST truncation
- **Worker:** `stats-debrief` | **Category:** `Cloud Parity / Data Loss` | **Location:** `apps/server/src/routes/cloud-compat-analytics.ts:324`
- **Evidence:** Supabase PostgREST caps unpaginated .select() responses at 1,000 rows. cloud-compat-analytics.ts queries matches directly without fetchAllRows at lines 324-340 (overview + roomCounts), 399-412 (utility), 475-485 (my-stats), 763-769 (spawns), 929-942 (scouting), 1030-1035 (debrief/sessions), and 1113-1118 (debrief/session). Scrims fetch at line 288 also lacks pagination. Active teams silently lose older matches and get skewed win rates/records.
- **Fix Recommendation:** Wrap all matches, scrims, and auxiliary table selects in fetchAllRows() (already implemented in cloud-analytics.ts:170) or move aggregations to Postgres RPC/SQL views.

### 16. [STAT-04] Cloud POST /api/analytics/heatmap fakes position heatmaps (>3 matches), strips killer vectors, and leaves replayIds unchunked
- **Worker:** `stats-debrief` | **Category:** `Cloud Parity` | **Location:** `apps/server/src/routes/cloud-compat-analytics.ts:602`
- **Evidence:** Lines 602-626: when kind==='positions' and rows.length > 3, cloud skips .crep download and fabricates 'positions' from ['spawn','kill','utility_use'] events only (lines 678-687) instead of real position ticks. For kills/deaths (lines 688-697), killer coordinates are missing so killer-origin vectors always return 0. Line 586-588 uses unchunked .in('id', body.replayIds) (fails URL limit on large selections). Lines 594-596 keep training rows if every matching row is training.
- **Fix Recommendation:** Store downsampled position grid bins & killer/victim coords in match_events/analytics_json at ingest; chunk .in('id', ...) at 20-50 IDs; strictly filter training rows when excludeTraining !== false.

### 17. [STAT-05] Cloud single-match endpoints drop query params and response keys vs local analytics.ts
- **Worker:** `stats-debrief` | **Category:** `Cloud Parity` | **Location:** `apps/server/src/routes/cloud-compat-analytics.ts:1244`
- **Evidence:** GET /api/analytics/debrief/:id (lines 1244-1261) ignores focusTeam, focusSide, teamTag, rosterId, and includeBots (flipping Our Team vs Opponent does nothing on cloud) and omits Content-Disposition attachment header on format=markdown. GET /api/analytics/replay/:id (lines 1263-1287) ignores includeBots and omits top-level hardpoint/snd/control keys (local analytics.ts:827-829 returns both modeAnalytics and mode keys). GET /api/analytics/utility/:id (lines 1289-1301) ignores includeBots.
- **Fix Recommendation:** Bring all three cloud handlers to full contract parity with analytics.ts (query schema, focusTeam recomputation from .crep or cached both-sides payload, Content-Disposition header, and top-level hardpoint/snd/control keys).

### 18. [STAT-06] Invalid HTML5 nested <button> inside <button> in SortableHeader + StatTooltip breaks sorting and clips tooltips
- **Worker:** `stats-debrief` | **Category:** `Accessibility / Interaction` | **Location:** `apps/web/src/components/SortableHeader.tsx:56`
- **Evidence:** SortableHeader.tsx:56 renders <button onClick={() => onSort(sortKey)}>, and line 63 renders <StatTooltip /> inside it, which itself renders <button onClick={(e) => { e.stopPropagation(); setOpen(v => !v); }}> (StatTooltip.tsx:46). Clicking the column text opens the tooltip instead of sorting; screen readers/keyboard navigation break; tooltip uses absolute positioning inside overflow-x-auto containers causing clipping on edge columns and top rows.
- **Fix Recommendation:** Make the sort <button> and info tooltip trigger sibling elements inside the <th> (header label inside sort button, small info icon button beside it). Render tooltip via portal (Floating UI / Radix) with collision padding so it never clips.

## Top P1 Highlights (97 raw P1 findings)

- **`SEC-04`** (sec-api-tests, `supabase/migrations/20261222052526_prism_multi_team_and_analytics.sql:756`): profiles RLS exposes teammate emails & allows self-spoofing codm_player_uid to hijack aliases
- **`SEC-05`** (sec-api-tests, `supabase/migrations/20261222052526_prism_multi_team_and_analytics.sql:810`): platform_settings RLS USING (true) leaks all users' team perspectives across tenants
- **`SEC-06`** (sec-api-tests, `supabase/migrations/20261222052526_prism_multi_team_and_analytics.sql:360`): Missing composite tenant FKs & scrimId/matchId ownership checks enable cross-tenant linking
- **`SEC-07`** (sec-api-tests, `apps/server/src/routes/cloud-compat.ts:299`): PATCH /api/maps/:mapId writes non-existent updated_by column to global_map_names & returns HTTP 200
- **`SEC-08`** (sec-api-tests, `apps/server/src/cloud-app.ts:28`): Cloud CORS preview regex allows arbitrary attacker-owned Vercel projects
- **`SEC-09`** (sec-api-tests, `apps/server/src/routes/cloud-replays.ts:177`): ingest-uploaded storagePath check bypassed by '..' & upload-urls allows unthrottled signed URL minting
- **`SEC-10`** (sec-api-tests, `supabase/migrations/20261222052526_prism_multi_team_and_analytics.sql:801`): team_invites RLS allows coaches to mint captain invites; no brute-force protection on 6-char codes
- **`SEC-11`** (sec-api-tests, `apps/server/src/services/drive-runner.ts:84`): Google Drive runner allows CLI flag injection (folderId) and path traversal (fileId); import-local lacks realpathSync
- **`SEC-12`** (sec-api-tests, `apps/web/test/web.test.tsx:1`): Vitest suite fails (14/155 tests red across 2 packages) + 2 live-Supabase security suites skipped
- **`SEC-13`** (sec-api-tests, `vercel.json:11`): Zero HTTP security headers in vercel.json; public map-assets bucket allows image/svg+xml
- **`QA-01`** (browser-qa, `apps/web/public/sw.js:25`): Service worker intercepts /offline.html as HTML navigation, making offline fallback page unreachable
- **`QA-03`** (browser-qa, `apps/web/src/App.tsx:375`): Non-fullscreen 2D Replay at 844x390 landscape phone crushes map canvas to ~130px height and overlays toolbar over map
- **`QA-05`** (browser-qa, `apps/web/src/App.tsx:346`): Point & Site Studio clips entire map canvas off-screen with no scroll on 390x844 and 844x390
- **`QA-06`** (browser-qa, `apps/web/src/pages/ReplayPage.tsx:1414`): Mobile replay inspector drawer ignores Escape key and traps pointer events over playback controls
- **`QA-08`** (browser-qa, `apps/web/src/pages/LibraryPage.tsx:1245`): Long scrim/opponent names overflow right past the Scrim Sessions card border on 390x844
- **`QA-09`** (browser-qa, `apps/web/src/pages/ReplayPage.tsx:1102`): Replay Analysis mode header clips match switcher PrismSelect off right edge on 390x844 mobile
- **`QA-10`** (browser-qa, `apps/web/src/lib/calibrationProof.ts:51`): Point Studio fires an unhandled HTTP 404 console error on every load across all 4 viewports
- **`AUTH-01`** (auth-onboard, `apps/server/src/routes/team-applications.ts:294`): Applicant raw emails leak to captains/coaches via team_audit_logs RLS and ilike oracle
- **`AUTH-05`** (auth-onboard, `apps/web/src/context/AuthContext.tsx:178`): AuthContext.loadAccountState double-fetches on mount and risks stale overwrite after sign-out
- **`AUTH-07`** (auth-onboard, `apps/server/src/routes/team-applications.ts:528`): Application approval is non-transactional and ignoreDuplicates causes role mismatch
- **`AUTH-08`** (auth-onboard, `apps/web/src/pages/AuthGatePage.tsx:326`): Hard login wall with zero product preview, sample replay, or solo/captain workspace creation
- **`CAPT-04`** (captain-ops, `apps/web/src/pages/LibraryPage.tsx:466`): Cloud upload 'Cancel' button is fake — uploads keep running and mutating state after cancel
- **`CAPT-05`** (captain-ops, `apps/web/src/pages/LibraryPage.tsx:267`): Aborted filtered replay fetch falls back to unfiltered fetchCloudReplays()
- **`CAPT-06`** (captain-ops, `apps/web/src/pages/LibraryPage.tsx:151`): Client cache keys omit activeTeam.teamId and initialCacheKey mismatches flaggedView
- **`CAPT-08`** (captain-ops, `apps/server/src/routes/teams.ts:670`): Logo delete wipes storage before DB update + PostgREST 1,000-row cap corrupts stats & leaks storage
- **`CAPT-11`** (captain-ops, `apps/web/src/pages/TeamAdminPage.tsx:717`): UI exposes Captain invite option to coaches and Scrim/Roster CRUD to players despite server 403s
- **`CAPT-12`** (captain-ops, `apps/web/src/pages/TeamAdminPage.tsx:182`): Team Members view queries and renders teammate email addresses to all roles
- **`CAPT-13`** (captain-ops, `apps/web/src/pages/LibraryPage.tsx:1796`): Editing 'Map display label' on any known map saves to DB but is silently ignored in UI
- **`REPL-08`** (replay-coach, `apps/web/src/index.css:125`): 844x390 landscape phone ergonomics severely broken across header, rail, Audio, Telestrator, Scrubber, and Sheets
- **`REPL-09`** (replay-coach, `apps/web/src/components/ReplayCanvas.tsx:3080`): Mobile Enter Fullscreen invokes requestFullscreen inside useEffect, breaking user activation
- **`REPL-12`** (replay-coach, `apps/web/src/components/ReplayCanvas.tsx:3013`): Save-as-Note drops strokes, duplicates auto-persisted drawings, creates invisible (0,0) pins, and never scopes drawings by timestamp
- **`REPL-13`** (replay-coach, `apps/web/src/pages/ReplayPage.tsx:446`): Ghost overlay has race conditions, mode mismatch, unaligned liveStartMs clock, and wrong team perspective
- **`REPL-15`** (replay-coach, `apps/web/src/components/ReplayCanvas.tsx:1623`): 6+ full event scans per 60fps frame, sync 250x250 flood-fill on align drag, 120k yValues sort, rAF churn during drawing, O(K^2) kills list
- **`STAT-13`** (stats-debrief, `apps/web/src/pages/PlaybookPage.tsx:654`): PlaybookPage map switch preserves activeStratId and strokes — saving overwrites the previous map's strat
- **`STAT-14`** (stats-debrief, `apps/web/src/pages/PlaybookPage.tsx:453`): PlaybookPage eraser floods the 40-entry undo stack on no-op pointermoves and misses arrow shafts
- **`STAT-15`** (stats-debrief, `apps/web/src/pages/PlaybookPage.tsx:536`): PlaybookPage pan/pinch use CSS pixels (half-speed drag on mobile) and loadStrat preserves old undo/redo stacks
- **`STAT-19`** (stats-debrief, `apps/web/src/components/TeamRosterDebriefSection.tsx:580`): Expanding RosterDebriefGrid cards hides Cons items instead of showing Pros, Cons, and Focus Next together
- **`ADMN-07`** (admin-studio, `apps/web/src/components/PointDrawerStudio.tsx:1289`): Stale pins closure in PointDrawerStudio drops drag on newly placed pins
- **`ADMN-08`** (admin-studio, `apps/web/src/components/PointDrawerStudio.tsx:808`): handleResetAlignment desyncs shape world coordinates from active displayed matrix
- **`ADMN-09`** (admin-studio, `apps/web/src/components/PointDrawerStudio.tsx:342`): Saving while .bin mirrored wipes smoothWarpAnchors, and maps.ts wipes mirror/flip flags
- **`ADMN-11`** (admin-studio, `apps/web/src/pages/DevelopmentPage.tsx:287`): DevelopmentPage Pause/Delete objective and Delete mental log lack try/catch, confirm, and double-click guards
- **`ADMN-12`** (admin-studio, `apps/web/src/pages/DevelopmentPage.tsx:56`): Local-vs-UTC date mismatch skews Mental x Match Rating Pearson r correlation
- **`ADMN-13`** (admin-studio, `apps/web/src/components/PointDrawerStudio.tsx:389`): Uncaught computeAffineFromTwoPoints/fitAffineFromLandmarks throw on coincident pixels
- **`BRDC-01`** (broadcast-ui, `apps/web/public/og-image.png:1`): og-image.png still displays retired wireframe triangle logo instead of Snell's Core
- **`BRDC-02`** (broadcast-ui, `apps/web/public/offline.html:68`): offline.html embeds retired wireframe triangle SVG mark
- **`BRDC-06`** (broadcast-ui, `apps/web/src/components/PrismDialog.tsx:88`): Zero focus traps, focus restoration, or body scroll locks across all 5 modal/sheet primitives
- **`BRDC-07`** (broadcast-ui, `apps/web/src/App.tsx:436`): Closed mobile/tablet <aside> drawer remains keyboard-tabbable and lacks Escape close
- **`BRDC-08`** (broadcast-ui, `apps/web/src/App.tsx:89`): No React ErrorBoundary and uncaught URIError in parseLocation()
- **`BRDC-09`** (broadcast-ui, `apps/web/src/App.tsx:1025`): AuthGatePage and JoinTeamPage bypass MotionConfig, Toast, Dialog, and Loading providers

## Cross-Worker Duplicate Clusters (10)

| Group | Primary | Members | Shared Root Cause |
| --- | --- | --- | --- |
| `DUP-01` | `CAPT-01` | `CAPT-01`, `SEC-19` | Last-captain lockout (demote or remove sole captain) |
| `DUP-02` | `CAPT-02` | `CAPT-02`, `AUTH-01`, `SEC-17` | Audit log raw email exposure and ilike search oracle |
| `DUP-03` | `ADMN-01` | `ADMN-01`, `QA-04` | Point Studio Save & Update Replays white text on acid lime (1.16:1) |
| `DUP-04` | `SEC-13` | `SEC-13`, `QA-02` | Missing HTTP security headers (CSP, XFO, XCTO, Referrer-Policy) in vercel.json |
| `DUP-05` | `BRDC-02` | `BRDC-02`, `QA-23` | offline.html embeds retired wireframe triangle SVG mark |
| `DUP-06` | `QA-17` | `QA-17`, `ADMN-34` | Literal markdown backticks rendered in PlatformAdminPage UI copy (ADMN-34 also notes trailing-hyphen slug bug) |
| `DUP-07` | `QA-05` | `QA-05`, `ADMN-19` | Point Studio pinToScreen + overflow-hidden clips entire map canvas on mobile/landscape |
| `DUP-08` | `BRDC-09` | `BRDC-09`, `AUTH-20` | AuthGatePage and JoinTeamPage render outside MotionConfig and app providers |
| `DUP-09` | `REPL-08` | `REPL-08`, `QA-03` | Non-fullscreen 844x390 landscape ReplayCanvas crushed (~130px tall) with overlapping controls |
| `DUP-10` | `QA-07` | `QA-07`, `CAPT-15`, `REPL-10`, `AUTH-09`, `STAT-32`, `ADMN-30`, `BRDC-12` | Systemic sub-44x44px mobile touch targets across views (domain lists differ per persona) |

## Complete Findings Index (All 252 Raw Records)

| ID | Sev | Worker | Dup Group | Location | Category | Title |
| --- | --- | --- | --- | --- | --- | --- |
| `ADMN-01` | **P0** | `admin-studio` | DUP-03* | `apps/web/src/components/PointDrawerStudio.tsx:1786` | accessibility_usability | Unreadable primary Save button in PointDrawerStudio (1.16:1 contrast) |
| `ADMN-02` | **P0** | `admin-studio` | — | `apps/server/src/app.ts:68` | security_boundary | Local server CORS * with zero auth exposes repo file overwrite and script execution |
| `CAPT-01` | **P0** | `captain-ops` | DUP-01* | `apps/server/src/routes/teams.ts:412` | rbac_lockout | Last-captain lockout: captains can demote or delete themselves or the final captain |
| `CAPT-02` | **P0** | `captain-ops` | DUP-02* | `apps/server/src/routes/teams.ts:388` | privacy_security | Audit log search acts as an email oracle for non-admin captains and coaches |
| `CAPT-03` | **P0** | `captain-ops` | — | `apps/server/src/routes/drive.ts:87` | security_path_traversal | Symlink traversal bypass in local folder import allowedRoots check + host path leak |
| `REPL-01` | **P0** | `replay-coach` | — | `apps/web/src/pages/ReplayPage.tsx:816` | reliability | Non-fatal PDF export / POV merge errors nuke entire replay viewer |
| `REPL-02` | **P0** | `replay-coach` | — | `apps/web/src/pages/ReplayPage.tsx:267` | parity | Cloud replay loader never fetches annotations and stale state bleeds across replay switches |
| `REPL-03` | **P0** | `replay-coach` | — | `apps/server/src/routes/annotations.ts:101` | parity | Local annotations route missing PATCH handler (rename always 404s) |
| `REPL-04` | **P0** | `replay-coach` | — | `apps/web/src/components/ReplayCanvas.tsx:2529` | state | Telestrator eraser fires confirm-dialog storm inside setState updater; Clear wipes entire match; Undo/Redo corrupts server state |
| `SEC-01` | **P0** | `sec-api-tests` | — | `apps/server/src/routes/cloud-compat.ts:1298` | authorization / cross-tenant-idor | Cross-tenant record overwrite & hijack via client-supplied body.id in service_role upsert() |
| `SEC-02` | **P0** | `sec-api-tests` | — | `apps/server/src/routes/replays.ts:259` | path-traversal / csrf | Localhost arbitrary .crep write & arbitrary file unlink via POST /api/replays/import + CORS * |
| `SEC-03` | **P0** | `sec-api-tests` | — | `apps/server/src/services/adb-runner.ts:126` | command-injection | Android device shell injection via unquoted remotePath in DefaultAdbRunner |
| `STAT-01` | **P0** | `stats-debrief` | — | `apps/web/src/components/DebriefPrintReport.tsx:149` | Print/PDF | Print/PDF report renders 39 dark-ink Tailwind classes onto dark obsidian backgrounds (invisible text) |
| `STAT-02` | **P0** | `stats-debrief` | — | `apps/web/src/components/StatTooltip.tsx:8` | Metric Math | Three contradictory ADR definitions averaged together across modes + misleading tooltip + unequal-team oppAdr bug |
| `STAT-03` | **P0** | `stats-debrief` | — | `apps/server/src/routes/cloud-compat-analytics.ts:324` | Cloud Parity / Data Loss | Cloud analytics routes omit fetchAllRows pagination — silent 1,000-row PostgREST truncation |
| `STAT-04` | **P0** | `stats-debrief` | — | `apps/server/src/routes/cloud-compat-analytics.ts:602` | Cloud Parity | Cloud POST /api/analytics/heatmap fakes position heatmaps (>3 matches), strips killer vectors, and leaves replayIds unchunked |
| `STAT-05` | **P0** | `stats-debrief` | — | `apps/server/src/routes/cloud-compat-analytics.ts:1244` | Cloud Parity | Cloud single-match endpoints drop query params and response keys vs local analytics.ts |
| `STAT-06` | **P0** | `stats-debrief` | — | `apps/web/src/components/SortableHeader.tsx:56` | Accessibility / Interaction | Invalid HTML5 nested <button> inside <button> in SortableHeader + StatTooltip breaks sorting and clips tooltips |
| `ADMN-03` | **P1** | `admin-studio` | — | `apps/web/src/components/MapCalibrator.tsx:348` | cloud_parity | MapCalibrator omits worldToPixel on default save, causing HTTP 400 in cloud mode |
| `ADMN-04` | **P1** | `admin-studio` | — | `apps/server/src/routes/cloud-compat.ts:247` | cloud_parity | Cloud point-geometry PUT lacks Zod validation, skips calibration apply, and UI lies about updating 1 replay |
| `ADMN-05` | **P1** | `admin-studio` | — | `apps/server/src/cloud-app.ts:87` | cloud_parity | Six local maps.ts endpoints missing in cloud-app.ts while UI keeps calling them |
| `ADMN-06` | **P1** | `admin-studio` | — | `apps/web/src/lib/studioExport.ts:118` | correctness_export | studioExport misaligns polygons, pins, and .bin overlays when view is rotated or mirrored |
| `ADMN-07` | **P1** | `admin-studio` | — | `apps/web/src/components/PointDrawerStudio.tsx:1289` | state_corruption | Stale pins closure in PointDrawerStudio drops drag on newly placed pins |
| `ADMN-08` | **P1** | `admin-studio` | — | `apps/web/src/components/PointDrawerStudio.tsx:808` | state_corruption | handleResetAlignment desyncs shape world coordinates from active displayed matrix |
| `ADMN-09` | **P1** | `admin-studio` | — | `apps/web/src/components/PointDrawerStudio.tsx:342` | state_corruption | Saving while .bin mirrored wipes smoothWarpAnchors, and maps.ts wipes mirror/flip flags |
| `ADMN-10` | **P1** | `admin-studio` | — | `apps/web/src/lib/studioAlignment.ts:101` | usability_bug | Polygon centroids silently override dragged pins in Pin Align mode |
| `ADMN-11` | **P1** | `admin-studio` | — | `apps/web/src/pages/DevelopmentPage.tsx:287` | reliability_error_handling | DevelopmentPage Pause/Delete objective and Delete mental log lack try/catch, confirm, and double-click guards |
| `ADMN-12` | **P1** | `admin-studio` | — | `apps/web/src/pages/DevelopmentPage.tsx:56` | data_correctness | Local-vs-UTC date mismatch skews Mental x Match Rating Pearson r correlation |
| `ADMN-13` | **P1** | `admin-studio` | — | `apps/web/src/components/PointDrawerStudio.tsx:389` | reliability_bug | Uncaught computeAffineFromTwoPoints/fitAffineFromLandmarks throw on coincident pixels |
| `ADMN-14` | **P1** | `admin-studio` | — | `apps/web/src/pages/PlatformAdminPage.tsx:181` | security_data_integrity | PlatformAdmin invite form shares state across teams and blank limits silently create permanent unlimited codes |
| `ADMN-15` | **P1** | `admin-studio` | — | `apps/web/src/components/ReplayCanvas.tsx:2935` | reliability_error_handling | MapAlignOverlay Save and Custom Upload trigger unhandled promise rejections on failure |
| `AUTH-01` | **P1** | `auth-onboard` | DUP-02 | `apps/server/src/routes/team-applications.ts:294` | privacy_security | Applicant raw emails leak to captains/coaches via team_audit_logs RLS and ilike oracle |
| `AUTH-02` | **P1** | `auth-onboard` | — | `apps/web/src/components/TeamDirectoryPanel.tsx:228` | bug_ux | TeamDirectoryPanel renders application submit errors behind ModalDetent backdrop |
| `AUTH-03` | **P1** | `auth-onboard` | — | `apps/web/src/components/BinImportGuide.tsx:342` | bug_copy | BinImportGuide falsely claims 'Max 50 MB per file' while backend enforces 25 MB |
| `AUTH-04` | **P1** | `auth-onboard` | — | `apps/server/src/routes/public-stats.ts:31` | bug_integration | public-stats.ts strips logoUrl so team logos never render in TeamMarquee |
| `AUTH-05` | **P1** | `auth-onboard` | — | `apps/web/src/context/AuthContext.tsx:178` | reliability | AuthContext.loadAccountState double-fetches on mount and risks stale overwrite after sign-out |
| `AUTH-06` | **P1** | `auth-onboard` | — | `apps/web/src/context/AuthContext.tsx:262` | reliability_ux | AuthContext.error is never rendered anywhere — failed load silently strands users on blank JoinTeamPage |
| `AUTH-07` | **P1** | `auth-onboard` | — | `apps/server/src/routes/team-applications.ts:528` | data_integrity | Application approval is non-transactional and ignoreDuplicates causes role mismatch |
| `AUTH-08` | **P1** | `auth-onboard` | — | `apps/web/src/pages/AuthGatePage.tsx:326` | product_conversion | Hard login wall with zero product preview, sample replay, or solo/captain workspace creation |
| `BRDC-01` | **P1** | `broadcast-ui` | — | `apps/web/public/og-image.png:1` | brand_consistency | og-image.png still displays retired wireframe triangle logo instead of Snell's Core |
| `BRDC-02` | **P1** | `broadcast-ui` | DUP-05* | `apps/web/public/offline.html:68` | brand_consistency | offline.html embeds retired wireframe triangle SVG mark |
| `BRDC-03` | **P1** | `broadcast-ui` | — | `apps/web/src/components/broadcast/BroadcastTopBar.tsx:328` | responsive_clipping | BroadcastTopBar crushes 10 player cards to ~44px each at 1024px–1279px desktop widths |
| `BRDC-04` | **P1** | `broadcast-ui` | — | `apps/web/src/components/broadcast/SpectatorHudBar.tsx:181` | responsive_clipping | SpectatorHudBar Row 2 overflows and clips inside SpectatorTile at 640px–960px (incl. 844x390 landscape) |
| `BRDC-05` | **P1** | `broadcast-ui` | — | `apps/web/src/components/broadcast/BroadcastTopBar.tsx:218` | responsive_clipping | Landscape .replay-landscape-bar (32px) clips BroadcastTopBar Players button (36px) |
| `BRDC-06` | **P1** | `broadcast-ui` | — | `apps/web/src/components/PrismDialog.tsx:88` | accessibility | Zero focus traps, focus restoration, or body scroll locks across all 5 modal/sheet primitives |
| `BRDC-07` | **P1** | `broadcast-ui` | — | `apps/web/src/App.tsx:436` | accessibility | Closed mobile/tablet <aside> drawer remains keyboard-tabbable and lacks Escape close |
| `BRDC-08` | **P1** | `broadcast-ui` | — | `apps/web/src/App.tsx:89` | reliability | No React ErrorBoundary and uncaught URIError in parseLocation() |
| `BRDC-09` | **P1** | `broadcast-ui` | DUP-08* | `apps/web/src/App.tsx:1025` | accessibility | AuthGatePage and JoinTeamPage bypass MotionConfig, Toast, Dialog, and Loading providers |
| `BRDC-10` | **P1** | `broadcast-ui` | — | `apps/web/src/components/PrismSelect.tsx:280` | keyboard_nav | PrismSelect capture-phase Enter handler hijacks Close button and Tab-focused options |
| `QA-01` | **P1** | `browser-qa` | — | `apps/web/public/sw.js:25` | PWA / Offline | Service worker intercepts /offline.html as HTML navigation, making offline fallback page unreachable |
| `QA-02` | **P1** | `browser-qa` | DUP-04 | `vercel.json:11` | Security Headers / Production | Live production HTML & static routes lack CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, and Permissions-Policy |
| `QA-03` | **P1** | `browser-qa` | DUP-09 | `apps/web/src/App.tsx:375` | Mobile Landscape UX | Non-fullscreen 2D Replay at 844x390 landscape phone crushes map canvas to ~130px height and overlays toolbar over map |
| `QA-04` | **P1** | `browser-qa` | DUP-03 | `apps/web/src/components/PointDrawerStudio.tsx:1786` | Accessibility / Contrast | Point Studio 'Save & Update Replays' button renders white text on acid-lime (#d4ff3b), ~1.1:1 contrast |
| `QA-05` | **P1** | `browser-qa` | DUP-07* | `apps/web/src/App.tsx:346` | Responsive Layout / Clipping | Point & Site Studio clips entire map canvas off-screen with no scroll on 390x844 and 844x390 |
| `QA-06` | **P1** | `browser-qa` | — | `apps/web/src/pages/ReplayPage.tsx:1414` | Accessibility / Keyboard | Mobile replay inspector drawer ignores Escape key and traps pointer events over playback controls |
| `QA-07` | **P1** | `browser-qa` | DUP-10* | `apps/web/src/pages/AuthGatePage.tsx:315` | Touch Ergonomics | Systemic sub-44x44px touch targets across mobile 390x844 routes and live AuthGate |
| `QA-08` | **P1** | `browser-qa` | — | `apps/web/src/pages/LibraryPage.tsx:1245` | Responsive Layout / Inner Overflow | Long scrim/opponent names overflow right past the Scrim Sessions card border on 390x844 |
| `QA-09` | **P1** | `browser-qa` | — | `apps/web/src/pages/ReplayPage.tsx:1102` | Responsive Layout / Clipping | Replay Analysis mode header clips match switcher PrismSelect off right edge on 390x844 mobile |
| `QA-10` | **P1** | `browser-qa` | — | `apps/web/src/lib/calibrationProof.ts:51` | Runtime Console Error / API | Point Studio fires an unhandled HTTP 404 console error on every load across all 4 viewports |
| `QA-11` | **P1** | `browser-qa` | — | `packages/codm-maps/src/catalog.json:1` | Map Calibration / Data Accuracy | Meltdown catalog v1MapMatrix projects bomb sites A and B outside the map building footprint |
| `CAPT-04` | **P1** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:466` | race_condition | Cloud upload 'Cancel' button is fake — uploads keep running and mutating state after cancel |
| `CAPT-05` | **P1** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:267` | race_condition | Aborted filtered replay fetch falls back to unfiltered fetchCloudReplays() |
| `CAPT-06` | **P1** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:151` | cache_isolation_bug | Client cache keys omit activeTeam.teamId and initialCacheKey mismatches flaggedView |
| `CAPT-07` | **P1** | `captain-ops` | — | `apps/server/src/routes/teams.ts:485` | error_swallowing_data_integrity | Unchecked Supabase write errors on member delete and admin team creation |
| `CAPT-08` | **P1** | `captain-ops` | — | `apps/server/src/routes/teams.ts:670` | data_integrity_scaling | Logo delete wipes storage before DB update + PostgREST 1,000-row cap corrupts stats & leaks storage |
| `CAPT-09` | **P1** | `captain-ops` | — | `apps/web/src/components/TeamRosterModal.tsx:251` | destructive_ux_bug | One-tap destructive actions lack confirmations, error handling, and double-submit guards |
| `CAPT-10` | **P1** | `captain-ops` | — | `apps/web/src/components/PreImportTriageModal.tsx:199` | mobile_performance_bug | PreImportTriageModal parses full .bin files on main thread and wipes selections on teams ref change |
| `CAPT-11` | **P1** | `captain-ops` | — | `apps/web/src/pages/TeamAdminPage.tsx:717` | rbac_ui_mismatch | UI exposes Captain invite option to coaches and Scrim/Roster CRUD to players despite server 403s |
| `CAPT-12` | **P1** | `captain-ops` | — | `apps/web/src/pages/TeamAdminPage.tsx:182` | privacy_security | Team Members view queries and renders teammate email addresses to all roles |
| `CAPT-13` | **P1** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:1796` | functional_bug | Editing 'Map display label' on any known map saves to DB but is silently ignored in UI |
| `CAPT-14` | **P1** | `captain-ops` | — | `apps/web/src/components/ImportHistoryPanel.tsx:144` | race_condition | Un-debounced live search without AbortController + TeamAdmin activeTeam switch race & blank tab |
| `CAPT-15` | **P1** | `captain-ops` | DUP-10 | `apps/web/src/pages/LibraryPage.tsx:1564` | mobile_touch_ergonomics | Widespread sub-44px touch targets & missing inline scrim assignment on mobile match cards |
| `CAPT-16` | **P1** | `captain-ops` | — | `apps/server/src/routes/replays.ts:67` | security_reliability | Unvalidated z.array(z.any()) bundle import, orphan files on tx rollback, sync gzipSync & RAM buffering |
| `CAPT-17` | **P1** | `captain-ops` | — | `apps/server/src/routes/teams.ts:37` | security_integrity | Weak 32-bit invite code entropy, no collision retry, and fake ok:true on deleting nonexistent invite |
| `REPL-05` | **P1** | `replay-coach` | — | `apps/server/src/routes/annotations.ts:35` | security | Annotations POST schema accepts arbitrary JSON via z.record(z.unknown()) and lacks validation/auth metadata |
| `REPL-06` | **P1** | `replay-coach` | — | `apps/web/src/lib/telemetry.ts:994` | accuracy | Hardpoint live score linearly interpolates hill points and activeRound snaps back to R1 post-match |
| `REPL-07` | **P1** | `replay-coach` | — | `apps/web/src/lib/crepClient.ts:181` | reliability | CREP IndexedDB cache writes before decode, never evicts corrupt entries, leaks connections, and lacks gzip safeguards |
| `REPL-08` | **P1** | `replay-coach` | DUP-09* | `apps/web/src/index.css:125` | mobile | 844x390 landscape phone ergonomics severely broken across header, rail, Audio, Telestrator, Scrubber, and Sheets |
| `REPL-09` | **P1** | `replay-coach` | — | `apps/web/src/components/ReplayCanvas.tsx:3080` | mobile | Mobile Enter Fullscreen invokes requestFullscreen inside useEffect, breaking user activation |
| `REPL-10` | **P1** | `replay-coach` | DUP-10 | `apps/web/src/components/ReplayCanvas.tsx:3955` | touch | Widespread <44x44px touch targets across ReplayCanvas, ReplayPage, TelestratorToolbar, and Legend |
| `REPL-11` | **P1** | `replay-coach` | — | `apps/web/src/lib/replayAudio.ts:184` | audio | AudioContext leak, 2x voice slot bug starving cues, >600ms drop bug, early throw explosion, and Spacebar mute bug |
| `REPL-12` | **P1** | `replay-coach` | — | `apps/web/src/components/ReplayCanvas.tsx:3013` | telestrator | Save-as-Note drops strokes, duplicates auto-persisted drawings, creates invisible (0,0) pins, and never scopes drawings by timestamp |
| `REPL-13` | **P1** | `replay-coach` | — | `apps/web/src/pages/ReplayPage.tsx:446` | ghost | Ghost overlay has race conditions, mode mismatch, unaligned liveStartMs clock, and wrong team perspective |
| `REPL-14` | **P1** | `replay-coach` | — | `apps/web/src/components/ReplayCanvas.tsx:3958` | camera | Zoom-out button skips clampCamera (map drifts off-screen) and zone_drag clobbers polygon/circle shapes |
| `REPL-15` | **P1** | `replay-coach` | — | `apps/web/src/components/ReplayCanvas.tsx:1623` | performance | 6+ full event scans per 60fps frame, sync 250x250 flood-fill on align drag, 120k yValues sort, rAF churn during drawing, O(K^2) kills list |
| `REPL-16` | **P1** | `replay-coach` | — | `apps/web/src/pages/ReplayPage.tsx:490` | reliability | Swallowed errors and unhandled promise rejections on mutations and cloud fallback |
| `REPL-17` | **P1** | `replay-coach` | — | `apps/web/src/components/TimelineScrubber.tsx:225` | accessibility | Scrubber lacks slider ARIA/keyboard; tabs lack tablist semantics; sheets/modals lack focus traps & Escape; Spacebar hijacks buttons |
| `SEC-04` | **P1** | `sec-api-tests` | — | `supabase/migrations/20261222052526_prism_multi_team_and_analytics.sql:756` | rls / privacy / impersonation | profiles RLS exposes teammate emails & allows self-spoofing codm_player_uid to hijack aliases |
| `SEC-05` | **P1** | `sec-api-tests` | — | `supabase/migrations/20261222052526_prism_multi_team_and_analytics.sql:810` | rls / cross-tenant-leak | platform_settings RLS USING (true) leaks all users' team perspectives across tenants |
| `SEC-06` | **P1** | `sec-api-tests` | — | `supabase/migrations/20261222052526_prism_multi_team_and_analytics.sql:360` | rls / data-integrity | Missing composite tenant FKs & scrimId/matchId ownership checks enable cross-tenant linking |
| `SEC-07` | **P1** | `sec-api-tests` | — | `apps/server/src/routes/cloud-compat.ts:299` | data-loss / schema-drift | PATCH /api/maps/:mapId writes non-existent updated_by column to global_map_names & returns HTTP 200 |
| `SEC-08` | **P1** | `sec-api-tests` | — | `apps/server/src/cloud-app.ts:28` | cors | Cloud CORS preview regex allows arbitrary attacker-owned Vercel projects |
| `SEC-09` | **P1** | `sec-api-tests` | — | `apps/server/src/routes/cloud-replays.ts:177` | path-traversal / abuse | ingest-uploaded storagePath check bypassed by '..' & upload-urls allows unthrottled signed URL minting |
| `SEC-10` | **P1** | `sec-api-tests` | — | `supabase/migrations/20261222052526_prism_multi_team_and_analytics.sql:801` | rbac / privilege-escalation | team_invites RLS allows coaches to mint captain invites; no brute-force protection on 6-char codes |
| `SEC-11` | **P1** | `sec-api-tests` | — | `apps/server/src/services/drive-runner.ts:84` | path-traversal / command-injection | Google Drive runner allows CLI flag injection (folderId) and path traversal (fileId); import-local lacks realpathSync |
| `SEC-12` | **P1** | `sec-api-tests` | — | `apps/web/test/web.test.tsx:1` | tests / ci | Vitest suite fails (14/155 tests red across 2 packages) + 2 live-Supabase security suites skipped |
| `SEC-13` | **P1** | `sec-api-tests` | DUP-04* | `vercel.json:11` | security-headers / xss-hardening | Zero HTTP security headers in vercel.json; public map-assets bucket allows image/svg+xml |
| `STAT-07` | **P1** | `stats-debrief` | — | `apps/web/src/pages/DebriefPage.tsx:444` | Cloud Parity / Exports | 1-Page PNG and Full PNG export buttons always fail with HTTP 501 in serverless cloud mode |
| `STAT-08` | **P1** | `stats-debrief` | — | `apps/server/src/routes/cloud-compat-analytics.ts:330` | Cloud Parity / Data Accuracy | Cloud SQL filters use exact .eq('map_id') without getEquivalentMapIds expansion |
| `STAT-09` | **P1** | `stats-debrief` | — | `apps/server/src/routes/analytics.ts:144` | Data Accuracy / Dates | To-Date filter excludes the entire end date (UTC midnight) and mismatches client heatmap local timezone |
| `STAT-10` | **P1** | `stats-debrief` | — | `apps/server/src/routes/cloud-compat-analytics.ts:391` | Cloud Parity | includeBots toggle is silently broken across 4 cloud endpoints |
| `STAT-11` | **P1** | `stats-debrief` | — | `apps/server/src/routes/analytics.ts:488` | Cloud Parity | focusTeam resolution and flagged-replay filtering diverge between local and cloud, potentially inverting W/L records |
| `STAT-12` | **P1** | `stats-debrief` | — | `apps/server/src/routes/cloud-compat-analytics.ts:491` | Cloud Parity / Multi-User | Cloud my-stats scopes objectives and mental logs to the viewer's user_id instead of the inspected player |
| `STAT-13` | **P1** | `stats-debrief` | — | `apps/web/src/pages/PlaybookPage.tsx:654` | Data Integrity | PlaybookPage map switch preserves activeStratId and strokes — saving overwrites the previous map's strat |
| `STAT-14` | **P1** | `stats-debrief` | — | `apps/web/src/pages/PlaybookPage.tsx:453` | Interaction / State | PlaybookPage eraser floods the 40-entry undo stack on no-op pointermoves and misses arrow shafts |
| `STAT-15` | **P1** | `stats-debrief` | — | `apps/web/src/pages/PlaybookPage.tsx:536` | Mobile / Canvas | PlaybookPage pan/pinch use CSS pixels (half-speed drag on mobile) and loadStrat preserves old undo/redo stacks |
| `STAT-16` | **P1** | `stats-debrief` | — | `apps/web/src/pages/StatsPage.tsx:1196` | Product / Filters | roomType selector is hidden behind hardcoded 'Custom Scrims' badges while state can drift to Ranked/All |
| `STAT-17` | **P1** | `stats-debrief` | — | `apps/web/src/pages/StatsPage.tsx:1186` | Usability / Error Recovery | StatsPage hides the filter bar on Utility, Spawns, and Scouting while silently filtering them; Retry calls wrong fetcher |
| `STAT-18` | **P1** | `stats-debrief` | — | `apps/web/src/pages/StatsPage.tsx:1846` | Usability / State | Conflicting dual Map selectors on Heatmaps, hidden map coupling on Spawns, and unscoped Scouting canvas |
| `STAT-19` | **P1** | `stats-debrief` | — | `apps/web/src/components/TeamRosterDebriefSection.tsx:580` | Bug / Copy | Expanding RosterDebriefGrid cards hides Cons items instead of showing Pros, Cons, and Focus Next together |
| `STAT-20` | **P1** | `stats-debrief` | — | `apps/web/src/lib/xlsxExport.ts:319` | Exports / Security | XLSX export records draws as losses, skips XML control-char stripping, emits NaN as text, and ignores formula-prefix hygiene |
| `STAT-21` | **P1** | `stats-debrief` | — | `apps/web/src/lib/discordBrief.ts:9` | Exports / Security | Discord brief allows mention/markdown injection, skips 2000-char limit, and turns null stats into 0.00/0.0% |
| `STAT-22` | **P1** | `stats-debrief` | — | `apps/web/src/pages/DebriefPage.tsx:1322` | Reliability / Destructive Actions | Missing confirmations, missing try/catch on mutations, and unguarded double-submit objective creation |
| `STAT-23` | **P1** | `stats-debrief` | — | `apps/server/src/routes/analytics.ts:1355` | Backend Reliability / Data Accuracy | Baseline timestamp bleed (<=), silent sessionKey fallback, and unchecked Supabase errors in debrief/session & my-stats |
| `STAT-24` | **P1** | `stats-debrief` | — | `apps/server/src/services/cloud-analytics.ts:1348` | Cloud Parity / Scouting | Cloud scouting merges/splits enemies by IGN, injects 0-kill preset weapons, and drops local-only player metadata |
| `ADMN-16` | **P2** | `admin-studio` | — | `apps/web/src/components/PointDrawerStudio.tsx:1828` | data_loss_ux | Switching maps in PointDrawerStudio silently discards unsaved work |
| `ADMN-17` | **P2** | `admin-studio` | — | `apps/web/src/components/PointDrawerStudio.tsx:520` | state_leak | Previous map's bgImg, floorMaskRef, and vodProofImg linger across map switches |
| `ADMN-18` | **P2** | `admin-studio` | — | `apps/web/src/components/PointDrawerStudio.tsx:456` | usability_undo | Incomplete undo/redo and zero keyboard shortcuts in PointDrawerStudio |
| `ADMN-19` | **P2** | `admin-studio` | DUP-07 | `apps/web/src/components/PointDrawerStudio.tsx:268` | mobile_responsive | PointDrawerStudio defaults to pinToScreen=true with overflow-hidden, clipping mobile canvas and blocking touch scroll |
| `ADMN-20` | **P2** | `admin-studio` | — | `apps/web/src/components/MapAlignOverlay.tsx:95` | mobile_responsive | MapAlignOverlay button row overflows narrow screens and dominates 844x390 landscape canvas |
| `ADMN-21` | **P2** | `admin-studio` | — | `apps/web/src/pages/PlatformAdminPage.tsx:605` | a11y_modals | PlatformAdmin custom Edit/Delete modals lack Escape close, focus trap, aria-labelledby, and busy guards |
| `ADMN-22` | **P2** | `admin-studio` | — | `apps/web/src/components/PngChunksModal.tsx:21` | a11y_reliability | PngChunksModal missing keyboard/backdrop dismissal, crashes on malformed base64, and revokes download URLs synchronously |
| `ADMN-23` | **P2** | `admin-studio` | — | `apps/web/src/lib/studioAlignment.ts:225` | math_edge_case | evaluateSteppingAccuracy reports DRIFT ('bad') when hills have zero inSolo samples |
| `ADMN-24` | **P2** | `admin-studio` | — | `apps/web/src/components/MapCalibrator.tsx:284` | math_boundary | MapCalibrator unclamped clicks, lost fine-tune sliders on reopen, unvalidated JSON import, and blank->0 inputs |
| `ADMN-25` | **P2** | `admin-studio` | — | `apps/server/src/routes/maps.ts:477` | boundary_validation | maps.ts point-geometry skips determinant validation, truncates zoneOverrides at 20, and cannot clear imageFilename |
| `ADMN-26` | **P2** | `admin-studio` | — | `apps/server/src/routes/maps.ts:261` | reliability_performance | Non-atomic repo file writes, discarded rebuild stderr, orphaned image uploads, and redundant multipart buffering |
| `ADMN-27` | **P2** | `admin-studio` | — | `apps/server/src/routes/development.ts:42` | performance_parity | GET /api/objectives N+1 DB loads, rolling7d counts entries not days, and local/cloud DELETE/PATCH parity drift |
| `ADMN-28` | **P2** | `admin-studio` | — | `apps/web/src/pages/DevelopmentPage.tsx:227` | usability_completeness | DevelopmentPage blank target submits 0, silent check-in overwrite, only 7 logs deletable, mobile row crowding |
| `ADMN-29` | **P2** | `admin-studio` | — | `apps/web/src/components/PointDrawerStudio.tsx:1724` | state_corruption | VOD Proof Apply mutates savedMatrix before Save, breaking Reset |
| `ADMN-30` | **P2** | `admin-studio` | DUP-10 | `apps/web/src/pages/DevelopmentPage.tsx:297` | a11y_mobile_touch | Pervasive <44px touch targets and missing aria-labels across admin/studio/dev tools |
| `AUTH-09` | **P2** | `auth-onboard` | DUP-10 | `apps/web/src/pages/AuthGatePage.tsx:545` | mobile_touch | Widespread sub-44px touch targets (14–36px) across all onboarding screens |
| `AUTH-10` | **P2** | `auth-onboard` | — | `apps/web/src/pages/AuthGatePage.tsx:484` | accessibility_contrast | Muted text tokens (#6c7382, slate-500, slate-600) fail WCAG AA 4.5:1 contrast |
| `AUTH-11` | **P2** | `auth-onboard` | — | `apps/web/src/context/AuthContext.tsx:427` | data_integrity | createTeamAsAdmin performs two non-transactional client inserts risking orphan teams |
| `AUTH-12` | **P2** | `auth-onboard` | — | `apps/server/src/routes/team-applications.ts:232` | security_abuse | Zero rate limiting or cooldown on POST /api/teams/:teamId/applications |
| `AUTH-13` | **P2** | `auth-onboard` | — | `apps/server/src/routes/team-applications.ts:117` | privacy | Team directory exposes captain email local-parts via resolveProfileNameMap fallback |
| `AUTH-14` | **P2** | `auth-onboard` | — | `apps/server/src/routes/team-applications.ts:139` | bug_logic | latestAppByTeam in /api/teams/directory does not skip cancelled rows despite comment |
| `AUTH-15` | **P2** | `auth-onboard` | — | `apps/server/src/routes/public-stats.ts:21` | security_info | Raw Supabase/Postgres error.message returned directly in 500 JSON responses |
| `AUTH-16` | **P2** | `auth-onboard` | — | `apps/web/src/pages/AuthGatePage.tsx:275` | bug_auth | handleOAuth lacks try/catch and URL error params from OAuth/expired links are silently dropped |
| `AUTH-17` | **P2** | `auth-onboard` | — | `apps/web/src/context/AuthContext.tsx:379` | reliability | AuthContext.signOut lacks try/finally risking half-signed-out state when offline |
| `AUTH-18` | **P2** | `auth-onboard` | — | `apps/web/src/components/TeamDirectoryPanel.tsx:64` | bug_race | TeamDirectoryPanel.loadDirectory has no AbortController or sequence guard |
| `AUTH-19` | **P2** | `auth-onboard` | — | `apps/web/src/pages/AuthGatePage.tsx:551` | ux_auth | No password visibility toggle on any password input and weak signup password affordance |
| `AUTH-20` | **P2** | `auth-onboard` | DUP-08 | `apps/web/src/pages/AuthGatePage.tsx:328` | accessibility_motion | AuthGatePage and JoinTeamPage render outside MotionConfig reducedMotion='user' |
| `AUTH-21` | **P2** | `auth-onboard` | — | `apps/web/src/components/BinImportGuide.tsx:229` | ux_onboarding | BinImportGuide lacks Shizuku link/instructions and uses desktop-only 'on the left' direction |
| `AUTH-22` | **P2** | `auth-onboard` | — | `apps/server/src/routes/team-applications.ts:66` | ux_scaling | Hard 50/100 row limits without pagination; approved apps vanish past slice(0,4) |
| `BRDC-11` | **P2** | `broadcast-ui` | — | `apps/web/src/components/ReplayCanvas.tsx:4057` | broadcast_readiness | No true Clean Feed / OBS capture mode, team names/logos on scorebug, or PNG screenshot export |
| `BRDC-12` | **P2** | `broadcast-ui` | DUP-10 | `apps/web/src/App.tsx:936` | mobile_touch_targets | Multiple sub-44px interactive touch targets across HUD, popups, and app shell |
| `BRDC-13` | **P2** | `broadcast-ui` | — | `apps/web/src/components/PrismDatePicker.tsx:89` | responsive_clipping | PrismDatePicker clips off-screen on 844x390 landscape phone and detaches on scroll |
| `BRDC-14` | **P2** | `broadcast-ui` | — | `apps/web/src/components/PrismDatePicker.tsx:114` | keyboard_nav | Nested Escape collision in PrismDatePicker; missing Escape in ModalDetent and OperationProgressModal |
| `BRDC-15` | **P2** | `broadcast-ui` | — | `apps/web/src/components/broadcast/SpectatorHudBar.tsx:111` | visual_legibility | Sub-11px micro-type (7.5px–10px) across broadcast HUD degrades stream & mobile legibility |
| `BRDC-16` | **P2** | `broadcast-ui` | — | `apps/web/src/components/broadcast/SelectedPlayerCard.tsx:240` | accessibility_contrast | Multiple WCAG AA contrast failures (<4.5:1) on muted text and danger dialog button |
| `BRDC-17` | **P2** | `broadcast-ui` | — | `apps/web/src/components/PrismDialog.tsx:55` | state_concurrency | PrismDialog drops unresolved Promises if confirm()/prompt() is called while open |
| `BRDC-18` | **P2** | `broadcast-ui` | — | `apps/web/src/components/MotionPrimitives.tsx:349` | ux_errors | Toasts and InlineErrorBanner truncate error messages; sticky toasts lack dismiss button |
| `BRDC-19` | **P2** | `broadcast-ui` | — | `apps/web/src/App.tsx:253` | routing | URL state desync on Analysis mode toggle and replay->library fallback; blank main without replayId |
| `BRDC-20` | **P2** | `broadcast-ui` | — | `apps/web/src/lib/broadcastHud.ts:310` | data_accuracy | broadcastHud.ts misreports targetScore for TDM/Dom/short HP and displays 99% charge as 100% |
| `BRDC-21` | **P2** | `broadcast-ui` | — | `apps/web/src/components/broadcast/SelectedPlayerCard.tsx:43` | mobile_layout | SelectedPlayerCard forces fixed 265-295px width inside MobileSheet and jitters with 1-2 streaks |
| `BRDC-22` | **P2** | `broadcast-ui` | — | `apps/web/src/components/PrismDatePicker.tsx:43` | validation_a11y | PrismDatePicker accepts impossible dates (2026-02-31) and lacks calendar grid keyboard nav |
| `QA-12` | **P2** | `browser-qa` | — | `apps/web/src/pages/ReplayPage.tsx:1100` | Desktop Layout | Desktop 1440x900 ReplayPage pushes TimelineScrubber Play/Pause controls below the fold |
| `QA-13` | **P2** | `browser-qa` | — | `apps/web/src/pages/PlaybookPage.tsx:850` | Accessibility / Forms | 8 visible text inputs rely on placeholder-only labeling without <label> or aria-label |
| `QA-14` | **P2** | `browser-qa` | — | `apps/web/src/pages/LibraryPage.tsx:2042` | Tablet Responsive Layout | Library table at 768x1024 hides Actions column off-screen, clips Scrim select, and wraps Win/Loss badges to 3 lines |
| `QA-15` | **P2** | `browser-qa` | — | `apps/web/src/App.tsx:1025` | Onboarding / Deep Link | Unauthenticated /join route renders identical AuthGatePage with no team-join context or redirect cue |
| `QA-16` | **P2** | `browser-qa` | — | `apps/web/src/components/MotionPrimitives.tsx:49` | Animation / Visibility | RevealBlock leaves below-fold AuthGate sections invisible (opacity:0) until scrolled |
| `QA-17` | **P2** | `browser-qa` | DUP-06* | `apps/web/src/pages/PlatformAdminPage.tsx:273` | Copy / UI Bug | PlatformAdminPage renders literal markdown backticks (`.bin`, `.crep`) in visible UI text |
| `QA-18` | **P2** | `browser-qa` | — | `packages/codm-analytics/src/scouting.ts:8` | Copy / Enum Leak | Opponent Scouting leaks raw snake_case enum value `to_confirm` into user-facing recommendation copy |
| `QA-19` | **P2** | `browser-qa` | — | `apps/web/src/pages/DevelopmentPage.tsx:1` | Analytics UX / Statistical Validity | DevelopmentPage displays 'Pearson r = -1.00' computed from only n = 2 matched days |
| `QA-20` | **P2** | `browser-qa` | — | `apps/web/src/components/TeamRosterDebriefSection.tsx:231` | Visual Spacing / Debrief | Debrief 'Footprint (Us vs Opp)' row lacks gap, jamming label and value together |
| `QA-21` | **P2** | `browser-qa` | — | `apps/web/src/pages/ReplayPage.tsx:1` | Error Recovery / Mobile | ReplayPage HTTP 500 error view has no Retry button and hides mobile AppShell navigation |
| `QA-22` | **P2** | `browser-qa` | — | `apps/web/src/pages/LibraryPage.tsx:1` | Offline / Empty / Error UX | Offline library shows raw 'Failed to fetch'; empty & error states bury empty CTA or display stale 0/0.0% KPIs |
| `CAPT-18` | **P2** | `captain-ops` | — | `apps/web/src/components/TeamRosterModal.tsx:136` | accessibility_modal | All 7 custom role='dialog' modals lack Escape key handling, focus traps & focus restoration |
| `CAPT-19` | **P2** | `captain-ops` | — | `apps/web/src/pages/TeamAdminPage.tsx:714` | accessibility_forms | Unlinked labels, placeholder-only inputs, missing aria-label on desktop revoke & missing role='alert' |
| `CAPT-20` | **P2** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:1687` | ux_friction | Draft/Apply filter pattern forces extra taps and leaves search running on stale data |
| `CAPT-21` | **P2** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:142` | cloud_local_ux | Cloud mode flashes dead local-only import tools before /api/health resolves + hardcoded Drive folder ID |
| `CAPT-22` | **P2** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:494` | multi_team_ux_bug | Multi-team batch upload auto-selects untagged matches, silently drops scrimId & leaks teamTag |
| `CAPT-23` | **P2** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:986` | analytics_logic_bug | Draw matches hidden from W-L counts while lowering Win Rate + scrims.ts tag focus bug |
| `CAPT-24` | **P2** | `captain-ops` | — | `apps/server/src/routes/replays.ts:439` | api_consistency_bug | Merged POVs double-counted/omitted, self-merge allowed, and >100 flagged bulk delete fails |
| `CAPT-25` | **P2** | `captain-ops` | — | `apps/web/src/components/ImportHistoryPanel.tsx:329` | ux_data_display | Raw JSON metadata dumps, broken batch grouping, no Audit Log pagination & float invite bug |
| `CAPT-26` | **P2** | `captain-ops` | — | `apps/web/src/lib/cloudApi.ts:222` | client_api_resilience | Index-matched upload slots, missing fetch timeouts, dropped Zod messages & strict logo MIME check |
| `CAPT-27` | **P2** | `captain-ops` | — | `apps/server/src/routes/teams.ts:560` | input_validation | Boundary validation gaps across drive, adb, teams, and scrims routes |
| `CAPT-28` | **P2** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:1437` | ux_bug | Restore JSON picker fails on re-select, lacks confirm dialog & page dragOver triggers falsely |
| `CAPT-29` | **P2** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:1788` | copy_empty_states | Broken empty-quote states, wrong triage copy, missing IGN empty state & wrong Reset toast |
| `REPL-18` | **P2** | `replay-coach` | — | `apps/web/src/components/ReplayCanvas.tsx:3272` | layout | Popover z-index stacking and incomplete mutual exclusion |
| `REPL-19` | **P2** | `replay-coach` | — | `apps/web/src/components/ReplayLegendPopover.tsx:113` | copy | Legend and tooltips contradict actual renderer colors and keyboard shortcuts |
| `REPL-20` | **P2** | `replay-coach` | — | `apps/web/src/components/TimelineScrubber.tsx:356` | scrubbing | Hidden pre-match clamping bug and ?t=0 deep-link override |
| `REPL-21` | **P2** | `replay-coach` | — | `apps/web/src/pages/ReplayPage.tsx:1673` | telemetry | Mode/team edge cases: raw T1/T2 labels, 'P' on S&D/Control, missing bomb_drop, teamless scorestreaks, hidden Trophy timer, no Play rewind, unfiltered Merge POV |
| `REPL-22` | **P2** | `replay-coach` | — | `apps/web/src/components/TimelineScrubber.tsx:129` | code-health | Dead ternary, abort/timer leaks, file input reuse bug, mobile missing Keep-as-Scrim, POV merge state reset, Safari ctx.filter gap |
| `REPL-23` | **P2** | `replay-coach` | — | `apps/web/src/pages/ReplayPage.tsx:1801` | ux | Missing empty states and silent list truncation in Inspector and Analysis tabs |
| `REPL-24` | **P2** | `replay-coach` | — | `apps/web/src/pages/ReplayPage.tsx:2433` | copy | Coach UI leaks binary opcodes, query params, raw UIDs, device models/account binds, and uses raw emoji |
| `REPL-25` | **P2** | `replay-coach` | — | `apps/web/src/components/ReplayCanvas.tsx:2050` | visual | Sub-10px canvas text/badges illegible on mobile landscape and mobile telestrator omits Redo/Clear |
| `SEC-14` | **P2** | `sec-api-tests` | — | `apps/server/src/routes/cloud-replays.ts:454` | data-truncation / scalability | Silent 250-row / 1,000-row / 100-object truncation across list, stats, admin, and delete routes |
| `SEC-15` | **P2** | `sec-api-tests` | — | `apps/server/src/routes/cloud-compat.ts:636` | dos / availability | Unbounded zlib.gunzipSync (gzip bomb DoS), 512 MiB local bodyLimit & poisoned Vercel cold-start promise |
| `SEC-16` | **P2** | `sec-api-tests` | — | `apps/server/src/routes/cloud-compat.ts:1566` | rbac-mismatch | service_role API routes bypass RLS created_by ownership checks on DELETE & scrim creation |
| `SEC-17` | **P2** | `sec-api-tests` | DUP-02 | `apps/server/src/routes/teams.ts:445` | audit-integrity / privacy | Audit log leaks member emails & plaintext invite codes, writes inside uncommitted tx, and logs fake deletes |
| `SEC-18` | **P2** | `sec-api-tests` | — | `apps/server/src/services/cloud-ingest.ts:355` | data-integrity / storage-leak | Non-atomic Storage/file writes before DB commit & orphaned raw files on delete |
| `SEC-19` | **P2** | `sec-api-tests` | DUP-01 | `apps/server/src/routes/teams.ts:438` | rbac / lockout | Sole captain can demote or remove themselves, stranding the team with zero captains |
| `SEC-20` | **P2** | `sec-api-tests` | — | `apps/web/public/sw.js:52` | pwa / cache | SW cache staleness traps, forced multi-tab reload, IDB connection leak & unscoped cache keys |
| `SEC-21` | **P2** | `sec-api-tests` | — | `apps/server/src/routes/public-stats.ts:33` | api-parity | Local vs Cloud route parity gaps (24 local-only, 17 cloud-only, 80 shared) + missing logoUrl in public-stats |
| `SEC-22` | **P2** | `sec-api-tests` | — | `apps/server/src/routes/cloud-compat.ts:247` | validation / info-leak | Unvalidated z.any() JSON payloads, raw 500 error leaks, and incomplete .or() search sanitization |
| `SEC-23` | **P2** | `sec-api-tests` | — | `apps/web/vite.config.ts:68` | performance / bundle | 1.27 MB raw (327 KB gz) monolithic entry chunk without route-level code splitting |
| `SEC-27` | **P2** | `sec-api-tests` | — | `packages/codm-replay-parser/src/decoders/core-v1.ts:241` | dos / parser-crash | Unbounded recursion in unpackSubpackets() crashes server/worker; Math.max(...vals) stack overflow risk in coaching.ts |
| `SEC-28` | **P2** | `sec-api-tests` | — | `packages/codm-analytics/src/playerStats.ts:562` | analytics / metric-integrity | Divergent isolatedRadiusM (15m vs 12m) & mislabeled firstBloodWinPct in debrief.ts / playerStats.ts |
| `STAT-25` | **P2** | `stats-debrief` | — | `apps/web/src/pages/StatsPage.tsx:1919` | Copy / Theme Consistency | Stale 'Teal'/'Coral' color labels contradict rendered acid-lime and rose visuals |
| `STAT-26` | **P2** | `stats-debrief` | — | `apps/web/src/components/PlayerProfilePanel.tsx:1167` | Copywriting / Clarity | Leaked packet opcode, confused Trades tooltip, ambiguous 'D/K' label, and 'Recent engagements' sorted earliest-first |
| `STAT-27` | **P2** | `stats-debrief` | — | `apps/web/src/components/PlayerProfilePanel.tsx:635` | Metric Presentation | Draws hidden from Win Rate subtitles and painted red as Losses on K/D chart; null opponent prints 'vs null' |
| `STAT-28` | **P2** | `stats-debrief` | — | `apps/web/src/components/DebriefPrintReport.tsx:212` | Print/PDF Quality | DebriefPrintReport truncates coach text, caps Full cons/drills at 5, mixes KPI subtitle, and drifts thresholds |
| `STAT-29` | **P2** | `stats-debrief` | — | `apps/web/src/pages/PlaybookPage.tsx:1050` | Modals / Accessibility | PlaybookPage edit modals lack Escape key, focus trap, aria-labelledby, safe-area styling, and visible error area |
| `STAT-30` | **P2** | `stats-debrief` | — | `apps/web/src/pages/PlaybookPage.tsx:368` | Playbook Features / Leaks | PlaybookPage omits circle/polygon/pin rendering, leaks blobUrl on unmount, ignores fetched maps, and opens context menu on right-drag |
| `STAT-31` | **P2** | `stats-debrief` | — | `apps/web/src/components/CoachingInsightsPanel.tsx:171` | Accessibility | Keyboard-inaccessible clickable table rows, unlabelled range sliders/accordion, and unlabelled canvases |
| `STAT-32` | **P2** | `stats-debrief` | DUP-10 | `apps/web/src/pages/PlaybookPage.tsx:701` | Mobile / Ergonomics | Widespread sub-44px touch targets (10px–36px) and horizontal table scrolling without sticky Player columns |
| `STAT-33` | **P2** | `stats-debrief` | — | `apps/web/src/components/CountUpStat.tsx:21` | Data / A11y | CountUpStat clamps negatives to 0, mismatches aria-label on floats, and renders 0 on NaN/Infinity |
| `STAT-34` | **P2** | `stats-debrief` | — | `apps/web/src/components/PlayerProfilePanel.tsx:62` | React State / Correctness | Unused onOpenReplay prop, stale hook deps, missing anchorPlayerId in roster filter, and mislabelled Discord brief sort |
| `STAT-35` | **P2** | `stats-debrief` | — | `apps/web/src/pages/StatsPage.tsx:290` | Error / Empty States | Swallowed clipboard/metadata errors, missing empty states, unused utility data, and ungated map rename |
| `ADMN-31` | **P3** | `admin-studio` | — | `apps/web/src/lib/calibrationProof.ts:64` | bloat_subtract | Dead duplicate affine helpers in calibrationProof.ts |
| `ADMN-32` | **P3** | `admin-studio` | — | `apps/server/src/routes/maps.ts:384` | bloat_subtract | Orphaned legacy V1 map ZIP export and v1-drawn endpoints with zero UI callers |
| `ADMN-33` | **P3** | `admin-studio` | — | `apps/web/src/components/MapAlignOverlay.tsx:282` | usability_bug | Hidden file inputs never clear e.target.value after upload/import |
| `ADMN-34` | **P3** | `admin-studio` | DUP-06 | `apps/web/src/pages/PlatformAdminPage.tsx:273` | copy_validation | Raw markdown backticks in PlatformAdminPage copy and trailing-hyphen slug bug |
| `ADMN-35` | **P3** | `admin-studio` | — | `apps/web/src/components/MapCalibrator.tsx:403` | visual_polish | MapCalibrator retains pre-rebrand cyan/slate palette, non-DPR canvas, and sync revokeObjectURL |
| `ADMN-36` | **P3** | `admin-studio` | — | `apps/web/src/lib/studioExport.ts:177` | export_polish | SVG badge width overflow, fragile hex alpha, unused PNG export deps, and sync base64 encoding |
| `ADMN-37` | **P3** | `admin-studio` | — | `apps/web/src/pages/DevelopmentPage.tsx:250` | visual_minor | Minor DevelopmentPage polish drift and missing AbortSignal in calibrationProof |
| `ADMN-38` | **P3** | `admin-studio` | — | `apps/server/src/routes/maps.ts:226` | performance_hygiene | Sync file I/O, missing Cache-Control, oversized point stride, and repeated proof dir scans in maps.ts |
| `AUTH-23` | **P3** | `auth-onboard` | — | `apps/web/src/pages/AuthGatePage.tsx:662` | bug_layout | Misplaced scroll-mt-20 on RevealBlock wrapper breaks #how-it-works anchor offset |
| `AUTH-24` | **P3** | `auth-onboard` | — | `apps/web/src/components/TeamDirectoryPanel.tsx:209` | accessibility | Missing ARIA roles, labels, live regions, Escape handlers, focus traps, and lightbox portal |
| `AUTH-25` | **P3** | `auth-onboard` | — | `apps/web/src/pages/AuthGatePage.tsx:334` | visual_taste | Landing page retains template/unslop tells (pill badge, uppercase mono labels, card trios, 01/02/03) |
| `AUTH-26` | **P3** | `auth-onboard` | — | `apps/web/src/pages/JoinTeamPage.tsx:15` | copy_clarity | Hardcoded clan defaults, jargon, wrong Forgot Password subhead, and awkward 'Out' label |
| `AUTH-27` | **P3** | `auth-onboard` | — | `apps/web/src/pages/AuthGatePage.tsx:369` | copy_accuracy | Overstated technical claims and missing legal/affiliation disclosures |
| `AUTH-28` | **P3** | `auth-onboard` | — | `apps/web/src/pages/JoinTeamPage.tsx:144` | bug_ux | JoinTeamPage inline Find & Apply link fails to clear errorMsg; caret jump on uppercase input |
| `AUTH-29` | **P3** | `auth-onboard` | — | `apps/web/src/lib/supabaseClient.ts:12` | auth_hardening | Implicit hash flow, missing URL validation, lost deep-links, no resend email, no Sign Out on password setup |
| `AUTH-30` | **P3** | `auth-onboard` | — | `apps/web/src/components/BinImportGuide.tsx:145` | bug_ux | BinImportGuide clipboard/lightbox polish gaps and InstallPwaBanner iOS/dismissal gaps |
| `AUTH-31` | **P3** | `auth-onboard` | — | `apps/web/src/pages/AuthGatePage.tsx:387` | mobile_ux | Mobile AuthGate buries sign-in below stats & marquee; no in-app WebView OAuth warning |
| `AUTH-32` | **P3** | `auth-onboard` | — | `apps/server/src/routes/team-applications.ts:202` | api_consistency | Minor API schema/query inconsistencies across team-applications.ts and public-stats.ts |
| `BRDC-23` | **P3** | `broadcast-ui` | — | `apps/web/src/index.css:3` | design_system_tokens | Token duplication in index.css, missing component tokens, and widespread raw hex bypass |
| `BRDC-24` | **P3** | `broadcast-ui` | — | `apps/web/src/components/broadcast/BroadcastTopBar.tsx:161` | copy_motion_polish | Wordmark casing split, Unicode heart symbol, 'OS!' exclamation, transition-all, and reduced-motion gaps |
| `BRDC-25` | **P3** | `broadcast-ui` | — | `apps/web/public/icons/icon-512.png:1` | pwa_metadata | PWA icon border/sizing issues, missing manifest rich install fields, and Google Fonts display=swap |
| `BRDC-26` | **P3** | `broadcast-ui` | — | `apps/web/src/components/broadcast/SpectatorHudBar.tsx:262` | a11y_semantics | Duplicate testid, missing aria-pressed/aria-current, Math.random ID, PrismSelect ARIA gaps, portrait lives omission |
| `BRDC-27` | **P3** | `broadcast-ui` | — | `apps/web/src/components/broadcast/WeaponSilhouette.tsx:73` | broadcast_assets | Incomplete WeaponSilhouette, ScorestreakIcon, and compactWeaponLabel coverage |
| `BRDC-28` | **P3** | `broadcast-ui` | — | `apps/web/src/lib/broadcastHud.ts:165` | defensive_code | Latent deathTimes double-count, silent cloud->local fallback, unknown role fallback, missing no-print |
| `QA-23` | **P3** | `browser-qa` | DUP-05 | `apps/web/public/offline.html:68` | Brand Consistency | offline.html uses legacy wireframe triangle SVG instead of Snell's Core logo mark |
| `QA-24` | **P3** | `browser-qa` | — | `apps/web/src/components/InstallPwaBanner.tsx:91` | Visual Polish / Truncation | Minor mobile truncation, orphan wraps, unrounded ADR, 0/0 ammo strip, and 2-team marquee repetition |
| `QA-25` | **P3** | `browser-qa` | — | `apps/web/src/pages/LibraryPage.tsx:1` | Network Hygiene | Initial LibraryPage mount aborts 2–3 duplicate in-flight API requests (net::ERR_ABORTED) |
| `QA-26` | **P3** | `browser-qa` | — | `apps/server/src/app.ts:112` | Replay Canvas / Copy / Info Disclosure | Clustered/long IGN label collisions on canvas, Playbook lacks strat-count badge per map, right toolbar overlaps P2 on mobile, and /api/health exposes Node version |
| `QA-27` | **P3** | `browser-qa` | — | `apps/web/src/pages/TeamAdminPage.tsx:433` | Verification Scope / Caveat | Authenticated Supabase cloud views (/team, /admin, /join post-auth) blocked without cloud credentials; mobile layer trigger timing note |
| `CAPT-30` | **P3** | `captain-ops` | — | `apps/web/src/pages/LibraryPage.tsx:1859` | visual_polish | No-op hover:bg-prism classes, unnecessary local Import History tab & extra audit log fetch |
| `CAPT-31` | **P3** | `captain-ops` | — | `apps/web/src/pages/TeamAdminPage.tsx:1272` | consistency_polish | Raw action keys in Team Admin audit, missing member metadata & unguarded Refresh/modal Cancel |
| `CAPT-32` | **P3** | `captain-ops` | — | `apps/web/src/components/TeamLogoBadge.tsx:6` | minor_polish | Tiny badge initials, blind center-crop on logos & arbitrary alias[0] submission |
| `REPL-26` | **P3** | `replay-coach` | — | `apps/web/src/pages/ReplayPage.tsx:2167` | polish | Markdown revokeObjectURL race, crowded export row, non-modal merge panel, brittle inspector height, non-draggable telestrator |
| `SEC-24` | **P3** | `sec-api-tests` | — | `packages/codm-replay-parser/src/merge-pov.ts:401` | core-packages / edge-cases | Parser & map edge-case bugs: mergePov maxY=-Infinity, O(N^2) merges, encodeCrepV1 overflow, unescaped SVG mapId/mode |
| `SEC-25` | **P3** | `sec-api-tests` | — | `apps/server/src/db.ts:374` | bugs / hygiene | Minor db.ts, api.ts, migration, TLS, and Chromium sandbox issues |
| `SEC-26` | **P3** | `sec-api-tests` | — | `apps/server/src/routes/cloud-compat.ts:698` | validation / dx | Missing UUID validation on 10+ :id params in cloud-compat.ts yields HTTP 500 instead of 400 |
| `SEC-29` | **P3** | `sec-api-tests` | — | `packages/codm-replay-parser/src/quality.ts:109` | core-packages / edge-cases | NaN/div-by-zero/bounds edge cases across quality.ts, core-v1.ts, affine.ts, control.ts, hardpoint.ts, heatmaps.ts & playerStats.ts |
| `STAT-36` | **P3** | `stats-debrief` | — | `apps/web/src/pages/DebriefPage.tsx:391` | Visual Taste / Unslop | 40 uppercase tracked labels, 100+ sub-11px micro-text nodes, decorative prism-ticks, and 4 no-op hover:bg-prism buttons |
| `STAT-37` | **P3** | `stats-debrief` | — | `apps/web/src/pages/DebriefPage.tsx:193` | Polish / UI Consistency | Dual toast systems, un-cleared setTimeouts, 2% bar for 0% deaths, bare Progression chart, and stale session flags |
| `STAT-38` | **P3** | `stats-debrief` | — | `apps/server/src/routes/cloud-compat-analytics.ts:63` | API / Export Hygiene | Malformed x-team-id fallback, unbounded replayIds arrays, utility training fallback, and barebone XLSX packaging |
| `STAT-39` | **P3** | `stats-debrief` | — | `apps/web/src/lib/discordBrief.ts:58` | Copy / Exports | Raw internal mode slugs in Discord brief and By Map table; missing PRISM debrief link in brief |
| `STAT-40` | **P3** | `stats-debrief` | — | `apps/web/src/pages/StatsPage.tsx:2472` | Privacy / Explainability | Scouting surfaces enemy accountBind/deviceModel/OS on local server; magic color thresholds unexplained |

*Asterisk (`*`) indicates the primary canonical finding kept when deduplicating (`252 raw -> 236 unique`).*

## Vitest 14-Failure Breakdown & Bundle Report

- **Typecheck:** exit `0` | **Build:** exit `0` | **Test:** exit `1` (20s) — **118 pass / 14 fail / 23 skip** across 24 files (20 pass, 2 fail, 2 skip).

### Failure Diagnoses
- 12 tests in apps/web/test/web.test.tsx: throw 'useAuth must be used inside AuthProvider' (LibraryPage.tsx:128, ReplayPage.tsx:124, StatsPage.tsx:128) — test suite was not updated after AuthContext became required.
- 1 test in apps/web/test/web.test.tsx (ReplayCanvas): TestingLibraryElementError finding multiple buttons with aria-label='Next round' (TimelineScrubber.tsx:294 and :481).
- 1 test in packages/codm-maps/test/maps.test.ts:195: expected Summit tacticalMapMatrix [0, 10.902569, 790.508097, 10.474117, 0, 1704.892196] but catalog.json ships [0, 10.6, 800, 10.4, 0, 1712].

### Bundle Sizes (`apps/web/dist/assets/`)

- **Total Raw:** `1,980,592 B` (1.89 MB) | **Total Gzip:** `505,632 B` (493.8 KB)

| Asset | Raw Bytes | Gzip Bytes |
| --- | ---: | ---: |
| `index-Dm2e5Dt6.js` | 1,265,878 | 327,016 |
| `react-vendor-Dw1SOEuV.js` | 223,243 | 69,175 |
| `codm-maps-BzE3SH3I.js` | 197,312 | 33,721 |
| `index-wyu8TKsv.css` | 108,141 | 17,683 |
| `codm-parser-Bb_zrhIn.js` | 62,515 | 21,059 |
| `icons-D7d2q5LK.js` | 44,612 | 8,964 |
| `layout-fetched-DcjWKdhP.js` | 39,534 | 12,657 |
| `drag-measure-eKRsnwsY.js` | 15,711 | 5,693 |
| `codm-analytics-BidXpTyk.js` | 13,595 | 5,679 |
| `xlsx-D2CMRl4A.js` | 6,917 | 2,601 |
| `measure-bx85QIQF.js` | 3,134 | 1,384 |

## Live Production PR #5 Check & 4-Viewport QA Metrics

- **Live URL:** `https://prism-codm.vercel.app` — **PR #5 Verified:** `True`
- **Details:** Live / serves <link rel="manifest" href="/manifest.webmanifest?v=2" /> and /apple-touch-icon.png?v=2; live /sw.js (version 9063fc4046) contains handleManifest() with cache: 'no-cache' and precaches ?v=2 manifest/icons.

| Path | HTTP | Bytes | Content-Type | HSTS | CSP | XFO | XCTO |
| --- | ---: | ---: | --- | --- | --- | --- | --- |
| `/` | 200 | 4,901 | `text/html` | Yes | No | No | No |
| `/join` | 200 | 4,901 | `text/html` | Yes | No | No | No |
| `/manifest.webmanifest?v=2` | 200 | 1,097 | `application/manifest+json` | Yes | No | No | No |
| `/icons/icon-192.png?v=2` | 200 | 6,478 | `image/png` | Yes | No | No | No |
| `/icons/icon-512.png?v=2` | 200 | 18,052 | `image/png` | Yes | No | No | No |
| `/icons/icon-maskable-512.png?v=2` | 200 | 8,939 | `image/png` | Yes | No | No | No |
| `/apple-touch-icon.png?v=2` | 200 | 3,705 | `image/png` | Yes | No | No | No |
| `/sw.js` | 200 | 6,170 | `application/javascript` | Yes | No | No | No |
| `/offline.html` | 200 | 2,471 | `text/html` | Yes | No | No | No |
| `/api/public/stats` | 200 | 179 | `application/json` | Yes | No | No | No |
| `/api/health` | 200 | 105 | `application/json` | Yes | No | No | No |

### 4-Viewport Sweep Summary (82 Cells)

| Viewport | Cells | OverflowX > 0 | <44px Targets (sum) | Missing Names | Console Error Cells | White Screens | Native Dialogs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `390x844` | 27 | 0 | 547 | 30 | 7 | 0 | 0 |
| `844x390` | 16 | 0 | 438 | 16 | 1 | 0 | 0 |
| `768x1024` | 10 | 0 | 250 | 8 | 1 | 0 | 0 |
| `1440x900` | 29 | 0 | 747 | 30 | 7 | 0 | 0 |

### Curated Embedded Screenshots (in HTML Certificate)
- `prod_auth_1440x900.png` (1440x900, SHA-256 `e37b01f09702`, embedded JPEG 38.0 KB): Live prod AuthGate (1440x900) — Live https://prism-codm.vercel.app at baseline PR #5. Strong Obsidian Zero visual hierarchy with live counters (50 replays, 2 teams, 119 players), though zero product preview before login.
- `prod_auth_390x844.png` (390x844, SHA-256 `fef351bf74e0`, embedded JPEG 51.4 KB): Live prod AuthGate mobile (390x844) — Live mobile view. Clean Obsidian framing and zero horizontal overflow, but 14 controls measure under 44x44px and sign-in form sits below hero metadata.
- `local_library_1440x900.png` (1440x900, SHA-256 `f92b4ea7076f`, embedded JPEG 35.5 KB): Matches Library desktop (1440x900) — Populated desktop scrim library with crisp win/loss badges, tabular alignment, and scannable table hierarchy.
- `local_stress_library_390x844.png` (390x844, SHA-256 `4ec8887c38ec`, embedded JPEG 53.8 KB): Stress Library overflow (390x844) — QA-08 — Long scrim/opponent names burst past the right card border on 390px mobile, pushing edit/delete icons outside the container (inner overflow undetected by window scrollWidth).
- `local_replay_1440x900.png` (1440x900, SHA-256 `50a1728abd58`, embedded JPEG 41.5 KB): 2D Replay desktop (1440x900) — BroadcastTopBar, SelectedPlayerCard, and 2D canvas look sharp. Note timeline Play/Pause controls sit low near the fold on 900px height.
- `local_replay_844x390.png` (844x390, SHA-256 `9c4190750a28`, embedded JPEG 31.7 KB): Replay landscape crushed (844x390) — REPL-08 / QA-03 — Critical default phone-landscape UX issue: non-fullscreen 844x390 squishes the map canvas to ~130px height and stacks the right toolbar directly over player icons.
- `local_replay_fullscreen_844x390.png` (844x390, SHA-256 `7af8bc26276f`, embedded JPEG 37.3 KB): Replay fullscreen broadcast HUD (844x390) — Contrast with above: fullscreen broadcast HUD unlocks strong 16:9 framing, clean BroadcastTopBar, and SelectedPlayerCard.
- `local_replay_snd_1440x900.png` (1440x900, SHA-256 `b1cb9a21a226`, embedded JPEG 42.0 KB): S&D Meltdown bomb sites bug (1440x900) — Bomb sites A and B project outside the Meltdown map image into the black void, confirming map alignment / catalog drift defects.
- `local_point_studio_1440x900.png` (1440x900, SHA-256 `2626437582a1`, embedded JPEG 42.3 KB): Point Studio lime Save bug (1440x900) — ADMN-01 / QA-04 — Primary Save & Update Replays button renders #ffffff white text on #d4ff3b acid lime (~1.16:1 contrast), making the CTA nearly unreadable.
- `local_point_studio_390x844.png` (390x844, SHA-256 `66ae5592b879`, embedded JPEG 62.5 KB): Point Studio mobile clip (390x844) — QA-05 / ADMN-19 — pinToScreen default plus overflow-hidden clips the entire map canvas off-screen with no vertical scroll on mobile portrait and landscape.
- `local_stats_scouting_1440x900.png` (1440x900, SHA-256 `e5fe095dd66a`, embedded JPEG 39.8 KB): Opponent Scouting desktop (1440x900) — Stats & scouting layout is sharp, though raw internal status enum values leak into visible badges (see stats-debrief & browser-qa).
- `local_offline_html_390x844.png` (390x844, SHA-256 `2d9192b10b87`, embedded JPEG 46.0 KB): Offline /offline.html SW bug (390x844) — QA-01 — Service worker intercepts /offline.html as HTML navigation and serves the cached Matches shell instead, displaying raw 'Failed to fetch' and wrapped '(2-\n0)'.

## Honest Limitations & Unexecuted Cloud Paths

- Authenticated Supabase cloud routes (`/team`, `/admin`, post-auth `/join`, invite redemption, Google/Discord OAuth callbacks) were audited statically and flagged `BLOCKED_NO_CLOUD_CREDS`.
- Live-Supabase test suites `apps/server/test/rls-isolation.test.ts` and `apps/server/test/multi-pov-concurrency.test.ts` were skipped (no cloud creds).
- 21 additional Vitest tests were skipped across `parser.test.ts` (10), `analytics.test.ts` (8), `server.test.ts` (2), and `maps.test.ts` (1).
- Physical Android USB `adb` and Google Drive OAuth CLI pull were not executed live.
- 6 regex false positives from `inventory.json` are documented explicitly as `NON_CONTROL_REGEX_FP`.

## Swarm Sign-Off Ledger

| Worker | Board Seq | Role | Scope | Outcome | Status |
| --- | --- | --- | --- | --- | --- |
| `auth-onboard` | `#1 -> #9 (res #30)` | Wave 1 — New CODM Player / Solo Visitor | 11 files, 61 controls, 7 routes | 32 findings (0 P0, 8 P1, 14 P2, 10 P3), score 5.1/10 | **SIGNED OFF** |
| `captain-ops` | `#2 -> #12 (res #29)` | Wave 1 — Team Captain / IGL | 15 files, 174 controls, 44 routes | 32 findings (3 P0, 14 P1, 12 P2, 3 P3), score 5.4/10 | **SIGNED OFF** |
| `replay-coach` | `#3 -> #10 (res #25)` | Wave 1 — Replay Coach / Analyst | 12 files, 140 controls, 4 routes | 26 findings (4 P0, 13 P1, 8 P2, 1 P3), score 5.4/10 | **SIGNED OFF** |
| `stats-debrief` | `#4 -> #14 (res #27)` | Wave 1 — Stats & Debrief Coach | 14 files, 161 controls, 28 routes | 40 findings (6 P0, 18 P1, 11 P2, 5 P3), score 5.4/10 | **SIGNED OFF** |
| `admin-studio` | `#5 -> #13 (res #26)` | Wave 1 — Platform Admin & Dev | 11 files, 154 controls, 34 routes | 38 findings (2 P0, 13 P1, 15 P2, 8 P3), score 5.0/10 | **SIGNED OFF** |
| `broadcast-ui` | `#6 -> #11 (res #28)` | Wave 1 — Broadcast / Design System | 21 files, 88 controls, 0 routes | 28 findings (0 P0, 10 P1, 12 P2, 6 P3), score 6.0/10 | **SIGNED OFF** |
| `sec-api-tests` | `#7 -> #15 (res #31)` | Wave 1 — Security, RLS, Packages & Inventory | 81 files, 13 controls, 135 routes | 29 findings (3 P0, 10 P1, 12 P2, 4 P3), score 5.4/10; 154 hashes + Vitest/build | **SIGNED OFF** |
| `browser-qa` | `#8 -> #16 (0 gaps)` | Wave 1 — Mobile / PWA Runtime QA | 12 routes, 82 sweep cells, 11 prod GETs | 27 findings (0 P0, 11 P1, 11 P2, 5 P3), score 5.8/10; 67 screenshots | **SIGNED OFF** |
| `verifier-claims` | `#17 -> #32 (bounced #18-#24)` | Wave 2 — Independent Anti-Skip Verifier | 154/154 files, 1,197/1,197 controls, 180/180 routes | PASS — 46 gaps bounced & closed (+3 real bugs SEC-27..29), 19/19 spot-checks | **PASS** |
| `cert-builder` | `#33 -> done` | Wave 3 — Evidence Auditor & Certificate Publisher | Tamper-evident manifest, HTML + MD certificate | Re-verified git clean, 154 file SHA-256s, 67 PNG SHA-256s, 12 embedded JPEGs | **PUBLISHED** |
