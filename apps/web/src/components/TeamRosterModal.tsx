import React, { useEffect, useMemo, useState } from "react";
import { Check, Loader2, Plus, Trash2, Users, X } from "lucide-react";
import {
  createRoster,
  deleteRoster,
  fetchKnownPlayers,
  setPerspective,
  updateRoster,
  type KnownPlayerRecord,
  type PerspectiveSettings,
  type TeamRosterRecord,
} from "../lib/api";
import { usePrismDialog } from "./PrismDialog";
import { PrismSelect } from "./PrismSelect";

export interface TeamRosterModalProps {
  open: boolean;
  rosters: TeamRosterRecord[];
  perspective: PerspectiveSettings;
  canManageRosters?: boolean;
  onClose: () => void;
  onSaved: (next: { rosterId?: string | null; playerId?: string | null }) => void;
}

export const TeamRosterModal: React.FC<TeamRosterModalProps> = ({
  open,
  rosters,
  perspective,
  canManageRosters = true,
  onClose,
  onSaved,
}) => {
  const { confirm } = usePrismDialog();
  const [players, setPlayers] = useState<KnownPlayerRecord[]>([]);
  const [loadingPlayers, setLoadingPlayers] = useState(false);
  const [search, setSearch] = useState("");
  const [myPlayerId, setMyPlayerId] = useState<string>(perspective.playerId ?? "");
  const [editingRosterId, setEditingRosterId] = useState<string>("");
  const [rosterName, setRosterName] = useState<string>("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMyPlayerId(perspective.playerId ?? "");
    const active = rosters.find((r) => r.id === perspective.rosterId) ?? rosters[0];
    if (active) {
      setEditingRosterId(active.id);
      setRosterName(active.name);
      setSelectedMemberIds(active.memberIds);
      if (!perspective.playerId && active.anchorPlayerId) {
        setMyPlayerId(active.anchorPlayerId);
      }
    } else {
      setEditingRosterId("");
      setRosterName("");
      setSelectedMemberIds(perspective.playerId ? [perspective.playerId] : []);
    }
    setLoadingPlayers(true);
    setErr(null);
    const controller = new AbortController();
    fetchKnownPlayers({ signal: controller.signal })
      .then((res) => setPlayers(res.players ?? []))
      .catch((e) => {
        if (e instanceof Error && e.name === "AbortError") return;
        setErr(e instanceof Error ? e.message : "Failed to load players");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingPlayers(false);
      });
    return () => controller.abort();
  }, [open, perspective.playerId, perspective.rosterId, rosters]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return players;
    return players.filter(
      (p) =>
        p.ign.toLowerCase().includes(q) ||
        p.allIgns.some((a) => a.toLowerCase().includes(q)) ||
        p.id.includes(q),
    );
  }, [players, search]);

  if (!open) return null;

  const toggleMember = (id: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSavePerspectiveOnly = async () => {
    setBusy(true);
    setErr(null);
    try {
      await setPerspective({ playerId: myPlayerId || null });
      onSaved({ playerId: myPlayerId || null, rosterId: perspective.rosterId });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to save IGN");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRoster = async (roster: TeamRosterRecord) => {
    const ok = await confirm({
      title: "Delete team roster",
      message: `Delete saved roster "${roster.name}" (${roster.memberIds.length} player${roster.memberIds.length === 1 ? "" : "s"})? Match replays will not be deleted.`,
      confirmLabel: "Delete roster",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    setErr(null);
    try {
      await deleteRoster(roster.id);
      if (editingRosterId === roster.id) {
        setEditingRosterId("");
        setRosterName("");
        setSelectedMemberIds(myPlayerId ? [myPlayerId] : []);
      }
      if (perspective.rosterId === roster.id) {
        await setPerspective({ playerId: myPlayerId || null, rosterId: null }).catch(() => {});
      }
      onSaved({
        playerId: myPlayerId || null,
        rosterId: perspective.rosterId === roster.id ? null : perspective.rosterId,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to delete team roster");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRoster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageRosters) return;
    const cleanName = rosterName.trim();
    if (!cleanName) return;
    setBusy(true);
    setErr(null);
    try {
      // Respect user checkbox choices instead of silently re-adding an unchecked anchor.
      const members = Array.from(new Set(selectedMemberIds));
      const saved = editingRosterId
        ? await updateRoster(editingRosterId, {
            name: cleanName,
            anchorPlayerId: myPlayerId || null,
            memberIds: members,
            isDefault: true,
          })
        : await createRoster({
            name: cleanName,
            anchorPlayerId: myPlayerId || null,
            memberIds: members,
            isDefault: true,
          });
      await setPerspective({
        playerId: myPlayerId || null,
        rosterId: saved.roster.id,
      });
      onSaved({ playerId: myPlayerId || null, rosterId: saved.roster.id });
      onClose();
    } catch (errVal) {
      setErr(errVal instanceof Error ? errVal.message : "Failed to save team roster");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="prism-roster-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-t-[14px] md:rounded-xl border-t border-x md:border border-white/15 bg-[#101214] shadow-2xl overflow-hidden flex flex-col max-h-[90dvh] prism-safe-bottom md:pb-0">
        <div className="flex items-center justify-between border-b border-white/10 px-4 md:px-5 py-3">
          <div id="prism-roster-modal-title" className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Users className="w-4 h-4 text-prism" />
            {canManageRosters ? "My IGN & Combined Team Rosters" : "My IGN (Perspective Anchor)"}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close roster modal"
            className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto text-xs">
          {err && (
            <div role="alert" className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-200">
              {err}
            </div>
          )}

          {/* Step 1: Primary IGN */}
          <div className="rounded-lg border border-white/10 bg-[#08090a] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-100">1. My IGN (Perspective Anchor)</div>
                <div className="text-[11px] text-[#949ca8]">
                  Orients Wins/Losses, Us vs Opponent, Map Control, and 2D Replay around your team—even on opponent-recorded .bin files.
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleSavePerspectiveOnly}
                className="min-h-[44px] sm:min-h-[34px] px-3 rounded border border-prism/40 bg-prism/15 text-prism-hi hover:bg-prism/25 font-medium disabled:opacity-50"
              >
                Apply My IGN
              </button>
            </div>
            <PrismSelect
              aria-label="My primary player"
              value={myPlayerId}
              onChange={(e) => {
                const nextId = e.target.value;
                setMyPlayerId(nextId);
                if (nextId && !selectedMemberIds.includes(nextId)) {
                  setSelectedMemberIds((prev) => [nextId, ...prev]);
                }
              }}
              className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#101214] px-2.5 text-slate-100"
            >
              <option value="">Auto (.bin POV recorder)</option>
              {players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.ign} · {p.customCount} custom · {p.matchesCount} total
                </option>
              ))}
            </PrismSelect>
          </div>

          {/* Step 2: Combined Teammates + Subs Roster (staff only in cloud mode) */}
          {canManageRosters ? (
            <form onSubmit={handleSaveRoster} className="rounded-lg border border-white/10 bg-[#08090a] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-100">
                    2. Combined Team Roster (You + Teammates + Subs)
                  </div>
                  <div className="text-[11px] text-[#949ca8]">
                    Matches by Player UID—include sub-players with different clans or no clan.
                  </div>
                </div>
                {rosters.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setEditingRosterId("");
                      setRosterName("");
                      setSelectedMemberIds(myPlayerId ? [myPlayerId] : []);
                    }}
                    className="min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1 px-2.5 rounded border border-white/10 bg-[#101214] text-slate-300 hover:text-white disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5 text-prism" />
                    New Roster
                  </button>
                )}
              </div>

              {rosters.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {rosters.map((r) => (
                    <div
                      key={r.id}
                      className={`inline-flex items-center rounded border overflow-hidden ${
                        editingRosterId === r.id
                          ? "border-prism/50 bg-prism/15 text-prism-hi"
                          : "border-white/10 bg-[#101214] text-slate-300"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setEditingRosterId(r.id);
                          setRosterName(r.name);
                          setSelectedMemberIds(r.memberIds);
                          if (r.anchorPlayerId) setMyPlayerId(r.anchorPlayerId);
                        }}
                        className="min-h-[44px] sm:min-h-[32px] px-2.5 text-left"
                      >
                        {r.name} ({r.memberIds.length})
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Delete roster ${r.name}`}
                        onClick={() => void handleDeleteRoster(r)}
                        className="min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] inline-flex items-center justify-center border-l border-white/10 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="sr-only">Team or roster name</span>
                  <input
                    type="text"
                    placeholder="Team / Roster name (e.g. AE Main + Subs)"
                    value={rosterName}
                    onChange={(e) => setRosterName(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#101214] px-2.5 text-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="sr-only">Search player IGN or UID</span>
                  <input
                    type="text"
                    placeholder="Search player IGN or UID..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[36px] rounded border border-white/10 bg-[#101214] px-2.5 text-slate-100"
                  />
                </label>
              </div>

              <div className="max-h-56 overflow-y-auto divide-y divide-white/5 rounded border border-white/10 bg-[#101214]">
                {loadingPlayers ? (
                  <div className="p-4 flex items-center justify-center gap-2 text-slate-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-prism" />
                    Loading players...
                  </div>
                ) : filteredPlayers.length === 0 ? (
                  <div className="p-4 text-center text-[#949ca8]">No players found</div>
                ) : (
                  filteredPlayers.map((p) => {
                    const checked = selectedMemberIds.includes(p.id);
                    const isAnchor = myPlayerId === p.id;
                    return (
                      <label
                        key={p.id}
                        className="min-h-[44px] sm:min-h-[36px] flex items-center justify-between gap-2 px-3 py-1.5 cursor-pointer hover:bg-white/[0.03]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMember(p.id)}
                            className="w-4 h-4 accent-prism shrink-0"
                          />
                          <span className="font-medium text-slate-200 truncate">{p.ign}</span>
                          {isAnchor && (
                            <span className="px-1.5 py-0.5 rounded bg-prism/20 text-prism-soft font-mono text-[10px] shrink-0">
                              YOU
                            </span>
                          )}
                          {p.allIgns.length > 1 && (
                            <span className="text-[10px] text-[#949ca8] truncate">
                              aka {p.allIgns.filter((n) => n !== p.ign).join(", ")}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-[#949ca8] shrink-0" title={`UID ${p.id}`}>
                          …{p.id.slice(-6)} · {p.customCount}C/{p.matchesCount}M
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-400">
                  Selected: <span className="text-slate-200 font-semibold">{selectedMemberIds.length}</span> players
                </span>
                <button
                  type="submit"
                  disabled={busy || !rosterName.trim()}
                  className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-4 rounded bg-prism hover:bg-prism-soft text-slate-950 font-semibold disabled:opacity-40"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  {editingRosterId ? "Save & Use Roster" : "Create & Use Roster"}
                </button>
              </div>
            </form>
          ) : (
            <div className="rounded-lg border border-white/10 bg-[#08090a] p-3.5 text-[11px] text-[#949ca8]">
              Shared team rosters are managed by Captains and Coaches.
              {rosters.length > 0 && (
                <span className="block mt-1 text-slate-300">
                  Active team rosters: {rosters.map((r) => `${r.name} (${r.memberIds.length})`).join(" · ")}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
