# PRISM Full-App Audit Remediation — Handoff

> **Branch:** `fix/full-audit-remediation` (branched from `main` at `dd3d6a6c1748ba534bc3d4fcd184d80f1f2ea449`, after PR #5 merged)
> **Reason Stopped:** User requested stop + repo handoff after 6 of 7 parallel remediation workers hit `gemini-helium-xhigh` individual quota exhaustion mid-run (`auth-onboard` finished cleanly first).
> **Repo State in This Commit:** 108 modified files + 1 new Supabase migration (`supabase/migrations/20261226000000_audit_security_and_rls_hardening.sql`) saved **as-is as WIP** — **NOT** yet typechecked, built, full-test-verified, or browser-QA-verified after the partial edits.

---

## Copy-Paste Starter Prompt for the Next Chat

```text
Resume PRISM full-app audit remediation on branch `fix/full-audit-remediation`.
Read `docs/HANDOFF_FULL_AUDIT_REMEDIATION.md` and `docs/audit/prism_audit_certificate.md`
(full machine-readable backlog of all 252 raw / 236 deduplicated findings is in
`docs/audit/audit_manifest.json`).

First verify the current WIP diff (`git status`, `npm run typecheck`, `npm run build`,
`npm run test`) because 6 of 7 parallel workers stopped mid-edit on quota. Finish
all remaining untouched files/findings, fix any broken/partial edits, fix all 14
previously red Vitest tests, run a 4-viewport Playwright QA sweep (390x844, 844x390,
768x1024, 1440x900), verify zero P0/P1 regressions, then open a PR targeting `main`.
Do NOT merge to `main` or push unrelated changes without my confirmation.
```

---

## Current Repository History & Context (`main` Baseline)

| PR | Merge Commit | Summary |
| --- | --- | --- |
| PR #1 | `185619e` | Mobile/tablet layouts, 3-tier shell, WebP maps (`41.0 MB -> 3.4 MB`), PWA foundation |
| PR #2 | `76fb361` | Branded popups (`PrismSelect`, `PrismDialog`, `PrismDatePicker`) replacing native `<select>` / `confirm` / `prompt` / `<input type="date">` |
| PR #3 | `90bb63d` | **Snell's Core** logo + lowercase `prism` wordmark + regenerated PWA icons + custom team logo upload/replace/remove (`supabase/migrations/20261225070000_team_logos.sql`) |
| PR #4 | `b030c2f` | Removed 1-year `immutable` headers on `/icons/*` & `/apple-touch-icon.png`; bumped icon URLs to `?v=2` |
| PR #5 | `dd3d6a6` | Versioned `<link rel="manifest" href="/manifest.webmanifest?v=2" />`, network-first `manifest` SW handler, `updateViaCache: "none"` (verified live on `https://prism-codm.vercel.app`) |
| Audit | `dd3d6a6` | 10-worker read-only swarm audit: **252 raw / 236 dedup findings** (`18 P0`, `97 P1`, `95 P2`, `42 P3` raw), `154/154` files, `1,197/1,197` controls, `180/180` routes, `67/67` screenshots, **FAIL — Not Production-Ready (5.44 / 10)**. Manifest SHA-256: `c650a6e457b2c32b4c8164c7c4a3c37b493dfec3d334d0dec7a27e03ca1b181e` |

### Hard User Constraints (Do Not Violate)
- **No repo copies of user team logos** (`RV LUMIELLE`, `AE NERIOUS RV`) and no seed scripts for them — user uploads them manually in-app once `20261225070000_team_logos.sql` is applied to live Supabase.
- **No `gr/os` line-up builder or Messenger GC template** — explicitly dropped earlier by the user.
- **Never edit historical Supabase migrations** (especially `20261222052526_prism_multi_team_and_analytics.sql`) — keep RLS/storage/schema hardening in new idempotent migration `supabase/migrations/20261226000000_audit_security_and_rls_hardening.sql`.
- **No `.env` or `.bin` replay files exist in the cloud VM** — local testing uses SQLite (`apps/server/src/app.ts`) + Playwright mocking; live `https://prism-codm.vercel.app` checks must be strictly read-only `GET`.
- **Remember to clean up `docs/audit/` (or confirm with the user)** before merging to `main` if they don't want the 1.1 MB audit manifest committed permanently on `main`.

---

## Audit Docs Included in This Branch

| Path | Size | Purpose |
| --- | --- | --- |
| `docs/audit/prism_audit_certificate.md` | ~117 KB | Complete brutal critique report, all 18 P0s in full detail, Expected vs Got, benchmarks, Vitest failure breakdown, P0–P3 index |
| `docs/audit/audit_manifest.json` | ~988 KB | Full machine-readable record of all 252 raw findings (`duplicate_group`, exact `file:line`, evidence, fix recommendation), 154 baseline SHA-256s, 1,197 controls, 180 routes, scorecards |
| `docs/audit/audit_manifest.sha256` | 86 B | SHA-256 digest of `audit_manifest.json` (`c650a6e457b2c32b...`) |

*(The interactive 2.1 MB HTML certificate and 67 PNG screenshots were kept out of git to avoid bloating the repo.)*

---

## Worker-by-Worker WIP Status on `fix/full-audit-remediation`

### 1. `auth-onboard` — **COMPLETED & TARGETED TESTS PASSED** (needs final global build/QA check)
- **Reported:** Remediated `AUTH-01..AUTH-32` + `QA-07/15/24` across 12 owned files:
  - `apps/web/src/pages/AuthGatePage.tsx`, `apps/web/src/pages/JoinTeamPage.tsx`
  - `apps/web/src/components/{TeamDirectoryPanel,TeamMarquee,BinImportGuide,InstallPwaBanner}.tsx`
  - `apps/web/src/context/AuthContext.tsx`, `apps/web/src/lib/supabaseClient.ts`
  - `apps/server/src/routes/{public-stats,team-applications}.ts`
  - `apps/web/test/onboardingAndApplications.test.tsx`, `apps/server/test/public-stats-and-applications.test.ts`
- **Targeted tests passed before handoff:** `npx vitest run apps/web/test/onboardingAndApplications.test.tsx apps/server/test/public-stats-and-applications.test.ts` -> **2/2 files, 9/9 passed**.
- **Untouched finding files:** `0`.
- *(Note: `OAuthIcons.tsx` had no diff needed / untouched.)*

### 2. `admin-studio` — **INTERRUPTED BY QUOTA (15/15 finding files touched, UNVERIFIED)**
- **Modified:** `PlatformAdminPage.tsx`, `DevelopmentPage.tsx`, `PointDrawerStudio.tsx`, `MapAlignOverlay.tsx`, `MapCalibrator.tsx`, `PngChunksModal.tsx`, `calibrationProof.ts`, `studioAlignment.ts`, `studioExport.ts`, `development.ts`, `maps.ts` (plus cross-referenced `ReplayCanvas.tsx`, `app.ts`, `cloud-app.ts`, `cloud-compat.ts`).
- **Still TODO / verify:**
  - Confirm every single `ADMN-01..ADMN-38` + `QA-04/05/07/10/17/19` edit is syntactically complete and didn't stop mid-function.
  - Run `npx vitest run apps/web/test/studioAlignment.test.ts apps/web/test/studioExport.test.ts`.
  - Add/update tests where appropriate.

### 3. `captain-ops` — **INTERRUPTED BY QUOTA (10/10 finding files touched, UNVERIFIED)**
- **Modified:** `LibraryPage.tsx` (`+2591/-...` diff — inspect carefully!), `TeamAdminPage.tsx`, `TeamLogoBadge.tsx`, `TeamLogoManager.tsx`, `TeamRosterModal.tsx`, `PreImportTriageModal.tsx`, `ImportHistoryPanel.tsx`, `PlayerAliasModal.tsx`, `teamLogo.ts`, `cloudApi.ts`, `replays.ts`, `scrims.ts`, `teams.ts`, `adb.ts`, `drive.ts`, `apps/web/test/importHistoryAndFlags.test.tsx`, `apps/web/test/teamLogo.test.tsx`.
- **Still TODO / verify:**
  - Inspect large diffs in `LibraryPage.tsx` and `TeamAdminPage.tsx` for completeness, type safety, and clean compilation.
  - Verify `CAPT-01..CAPT-32`, `SEC-02`, `SEC-11` (`drive.ts`), `SEC-17`/`SEC-19` (`teams.ts`), `QA-08`, `QA-14`, `QA-22`, `QA-25`.
  - Run `npx vitest run apps/web/test/teamLogo.test.tsx apps/web/test/importHistoryAndFlags.test.tsx apps/server/test/teamLogoValidation.test.ts`.

### 4. `broadcast-ui` — **INTERRUPTED BY QUOTA (15/15 finding files touched, UNVERIFIED)**
- **Modified:** `BroadcastTopBar.tsx`, `SelectedPlayerCard.tsx`, `SpectatorHudBar.tsx`, `WeaponSilhouette.tsx`, `broadcastHud.ts`, `PrismSelect.tsx`, `PrismDialog.tsx`, `PrismDatePicker.tsx`, `MotionPrimitives.tsx`, `LoadingUI.tsx`, `index.css`, `index.html`, `App.tsx`, `manifest.webmanifest`, `offline.html`, `og-image.png`, `apple-touch-icon.png`, `icons/icon-{192,512}.png`, `icons/icon-maskable-512.png`, `tools/pwa/generate_pwa_assets.py`.
- **Still TODO / verify:**
  - **`apps/web/test/web.test.tsx` was NOT updated yet** (13 pre-existing failing tests in `SEC-12`!).
  - Visually inspect regenerated `og-image.png`, `apple-touch-icon.png`, and `icons/*.png` (note: `generate_pwa_assets.py` modified all 4 PWA PNGs — verify Snell's Core quality & contrast and ensure `?v=2`/`?v=3` cache-busting if icon bytes changed!).
  - Verify `App.tsx` route-level `React.lazy` splitting (`SEC-23`), `ErrorBoundary`, `MotionConfig`, `/join` intent, and `844x390` landscape shell.
  - Run `npx vitest run apps/web/test/brandPopups.test.tsx apps/web/test/broadcastHud.test.tsx apps/web/test/mobileShell.test.tsx apps/web/test/web.test.tsx`.

### 5. `replay-coach` — **INTERRUPTED BY QUOTA (8/9 finding files touched, `ReplayPage.tsx` UNTOUCHED)**
- **Modified:** `ReplayCanvas.tsx`, `TimelineScrubber.tsx`, `TelestratorToolbar.tsx`, `ReplayLegendPopover.tsx`, `replayAudio.ts`, `crepClient.ts`, `canvasIcons.ts`, `telemetry.ts`, `zoneShapes.ts`, `annotations.ts`.
- **NOT modified yet:**
  - **`apps/web/src/pages/ReplayPage.tsx`** — **12 findings incl. 2 P0s (`REPL-01`, `REPL-02`)**, `REPL-13`, `REPL-16`, `REPL-21`, `REPL-23`, `REPL-24`, `REPL-26`, `QA-06`, `QA-09`, `QA-12`, `QA-21`.
  - Check `apps/web/src/lib/replayCamera.ts` (verify zoom/clamp updates if needed).
- **Still TODO / verify:**
  - Finish `ReplayPage.tsx` completely (cloud annotation load + reset on replayId switch, non-fatal error isolation, Retry + mobile shell on HTTP 500, Ghost overlay guards, `1440x900` above-the-fold scrubber, `390x844` Analysis switcher, `844x390` landscape map height, Escape/pointer cleanup on mobile inspector drawer, Clean Feed/PNG snapshot wiring).
  - Verify `ReplayCanvas.tsx` (massive partial diff `+1092/-...` — check tail completeness!).
  - Run `npx vitest run apps/web/test/replayCamera.test.ts apps/web/test/telemetry.test.ts apps/web/test/zoneShapes.test.ts`.

### 6. `stats-debrief` — **INTERRUPTED BY QUOTA (12/15 finding files touched, 3 major UI files UNTOUCHED)**
- **Modified:** `DebriefPage.tsx`, `DebriefPrintReport.tsx`, `TeamRosterDebriefSection.tsx`, `CoachingInsightsPanel.tsx`, `SortableHeader.tsx`, `StatTooltip.tsx`, `CountUpStat.tsx`, `discordBrief.ts`, `xlsxExport.ts`, `analytics.ts`, `cloud-compat-analytics.ts`, `cloud-analytics.ts`.
- **NOT modified yet:**
  - **`apps/web/src/pages/StatsPage.tsx`** — `STAT-16`, `STAT-17`, `STAT-18`, `STAT-25`, `STAT-35`, `STAT-40`.
  - **`apps/web/src/pages/PlaybookPage.tsx`** — `STAT-13`, `STAT-14`, `STAT-15`, `STAT-29`, `STAT-30`, `STAT-32`, `QA-13`, `QA-26`.
  - **`apps/web/src/components/PlayerProfilePanel.tsx`** — `STAT-26`, `STAT-27`, `STAT-34`.
- **Still TODO / verify:**
  - Complete all 3 untouched UI files above.
  - Check `DebriefPrintReport.tsx` visually in print emulation (`@media print` / light-vs-dark contrast for `STAT-01`).
  - Run `npx vitest run apps/web/test/xlsxExport.test.ts`.

### 7. `sec-api-tests` — **INTERRUPTED BY QUOTA (14/19 finding files touched, key files UNTOUCHED)**
- **Modified:** `api/index.ts`, `vercel.json`, `apps/server/src/{app,cloud-app}.ts`, `apps/server/src/routes/{cloud-compat,cloud-replays}.ts`, `apps/server/src/services/{adb-runner,audit-log,cloud-ingest,crep-store,drive-runner,supabase}.ts`, `packages/codm-analytics/src/{affine,coaching,control,hardpoint,heatmaps,playerStats}.ts`, `packages/codm-maps/src/schematic.ts`, `packages/codm-replay-parser/src/{crep,merge-pov,proto,quality}.ts`, `packages/codm-replay-parser/src/decoders/core-v1.ts`, `packages/codm-replay-parser/src/registries/index.ts`.
- **New untracked migration (now committed in this handoff):** `supabase/migrations/20261226000000_audit_security_and_rls_hardening.sql` — **REVIEW FULL SQL CAREFULLY** before applying to live Supabase!
- **NOT modified yet:**
  - **`apps/web/public/sw.js`** — **`QA-01`** (`/offline.html` trapped by `accept.includes("text/html")` check) and **`SEC-20`** (cache staleness / IDB / unscoped cache keys).
  - **`apps/web/vite.config.ts`** — **`SEC-23`** (chunking / SW precache check).
  - **`apps/server/src/db.ts`** — **`SEC-25`** (minor db.ts hardening).
  - **`packages/codm-maps/src/catalog.json`** — **`QA-11`** (Meltdown `v1MapMatrix` + pre-existing `maps.test.ts` failure!).
  - **`packages/codm-analytics/src/scouting.ts`** — **`QA-18`** (raw `to_confirm` enum leaked in recommendation copy).
  - **`packages/codm-analytics/src/debrief.ts`** — verify `SEC-28` (`isolatedRadiusM` 15m vs 12m, `firstBloodWinPct` = `firstBloodSharePct`).
  - **`apps/web/src/lib/{pwa,mapAssets,clientCache,api}.ts`** — verify `SEC-20`, `SEC-25`, team-scoped cache keys.
  - **`apps/web/test/web.test.tsx`** — **`SEC-12`** (13 failing tests; owned by `broadcast-ui` in the earlier split).
  - **`apps/web/test/pwa.test.ts`**, **`apps/server/test/{cloud-import-history,multi-pov-concurrency,rls-isolation,server}.test.ts`**, **`packages/codm-maps/test/maps.test.ts`** — not yet updated/run.

---

## Remaining P0 Checklist (Verify Every Single One at Runtime/Tests)

| ID | File | Status | Action in Next Chat |
| --- | --- | --- | --- |
| `ADMN-01` | `PointDrawerStudio.tsx` | WIP edited | Verify contrast (`#08090a` on `#d4ff3b`, >14:1) in browser |
| `ADMN-02` | `apps/server/src/app.ts` | WIP edited | Verify localhost-only CORS blocks arbitrary origins |
| `CAPT-01` | `apps/server/src/routes/teams.ts` | WIP edited | Verify sole-captain demote/delete returns 400 |
| `CAPT-02` | `apps/server/src/routes/teams.ts` | WIP edited | Verify non-admin audit search cannot oracle emails |
| `CAPT-03` | `apps/server/src/routes/drive.ts` | WIP edited | Verify `realpathSync` symlink check & no host path leak |
| `REPL-01` | `apps/web/src/pages/ReplayPage.tsx` | **UNTOUCHED** | Isolate non-fatal PDF/POV merge errors from viewer |
| `REPL-02` | `apps/web/src/pages/ReplayPage.tsx` | **UNTOUCHED** | Fetch cloud annotations + reset/abort on `replayId` change |
| `REPL-03` | `apps/server/src/routes/annotations.ts` | WIP edited | Verify `PATCH` route exists + tested |
| `REPL-04` | `apps/web/src/components/ReplayCanvas.tsx` | WIP edited | Verify no `confirm()` in `setState`, safe Clear/Undo/Redo |
| `SEC-01` | `apps/server/src/routes/cloud-compat.ts` | WIP edited | Verify client `body.id` cannot overwrite cross-tenant rows |
| `SEC-02` | `apps/server/src/routes/replays.ts` | WIP edited | Verify no arbitrary `.crep` write or file unlink |
| `SEC-03` | `apps/server/src/services/adb-runner.ts` | WIP edited | Verify strict validation + POSIX quoting on `remotePath` |
| `STAT-01` | `apps/web/src/components/DebriefPrintReport.tsx` | WIP edited | Verify print/PDF legibility in Chrome print media emulation |
| `STAT-02` | `StatTooltip.tsx` + analytics | WIP partial | Verify `debrief.ts` / `StatsPage.tsx` / `PlayerProfilePanel.tsx` unified ADR & `oppAdr` |
| `STAT-03` | `apps/server/src/routes/cloud-compat-analytics.ts` | WIP edited | Verify `fetchAllRows` pagination removes 1,000-row cap |
| `STAT-04` | `apps/server/src/routes/cloud-compat-analytics.ts` | WIP edited | Verify real >3-match heatmap, killer vectors, chunked `replayIds` |
| `STAT-05` | `apps/server/src/routes/cloud-compat-analytics.ts` | WIP edited | Verify single-match query params & response keys parity |
| `STAT-06` | `SortableHeader.tsx` + `StatTooltip.tsx` | WIP edited | Verify zero nested `<button>` in DOM + WCAG 1.4.13 Escape |

---

## Verification Steps Required Before Opening PR to `main`

1. Run full monorepo static checks and fix every error from partial edits:
   ```bash
   npm run typecheck
   npm run build
   npm run test
   ```
   Target: **0 typecheck errors**, **0 build errors**, **0 failed Vitest tests** (including fixing the 14 previously failing tests in `web.test.tsx` and `maps.test.ts` — the 2 live-Supabase security suites may legitimately remain skipped without cloud creds).
2. Re-check `apps/web/public/icons/*.png`, `apple-touch-icon.png`, and `og-image.png` visually (if PNG bytes changed from `tools/pwa/generate_pwa_assets.py`, bump `?v=3` on `index.html`, `manifest.webmanifest`, and `vite.config.ts`).
3. Audit `supabase/migrations/20261226000000_audit_security_and_rls_hardening.sql` carefully and note in the PR description that the user must apply both `20261225070000_team_logos.sql` (if not yet applied) and `20261226000000_audit_security_and_rls_hardening.sql` to live Supabase.
4. Run a fresh 4-viewport Playwright QA pass (`390x844`, `844x390`, `768x1024`, `1440x900`) against local SQLite server + mocked rich states (empty, populated, long-string stress, HTTP 500, offline `/offline.html`) using `/usr/bin/google-chrome` + Python Playwright.
5. Check bundle size (`apps/web/dist/assets/`) to confirm route-level `React.lazy` splitting shrank the main entry chunk from `1.27 MB` raw / `327 KB` gz.
6. Confirm zero stray background servers or SQLite `.db` files in the repo, then open a PR from `fix/full-audit-remediation` targeting `main`.
