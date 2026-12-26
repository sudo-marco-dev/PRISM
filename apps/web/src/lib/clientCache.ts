import { getPrismAuthHeaders } from "../context/AuthContext";

const L1_MAX_ENTRIES = 64;
const l1Cache = new Map<string, { data: unknown; updatedAt: number }>();

const LS_PREFIX = "codm-tactical:v3:";
const IDB_NAME = "codm-tactical-cache";
const IDB_STORE = "replays";
const IDB_VERSION = 3;
const IDB_MAX_REPLAYS = 4;

let idbPromise: Promise<IDBDatabase | null> | null = null;

function getCacheTeamScope(): string {
  try {
    const teamId = getPrismAuthHeaders()["X-Team-Id"];
    return teamId && teamId.trim().length > 0 ? teamId.trim() : "local";
  } catch {
    return "local";
  }
}

function scopedKey(key: string): string {
  return `${getCacheTeamScope()}::${key}`;
}

export function getMemoryCache<T>(key: string, maxAgeMs = 120_000): T | null {
  const sk = scopedKey(key);
  const entry = l1Cache.get(sk);
  if (!entry) return null;
  if (Date.now() - entry.updatedAt > maxAgeMs) {
    l1Cache.delete(sk);
    return null;
  }
  l1Cache.delete(sk);
  l1Cache.set(sk, entry);
  return entry.data as T;
}

export function setMemoryCache<T>(key: string, data: T): void {
  const sk = scopedKey(key);
  if (l1Cache.size >= L1_MAX_ENTRIES) {
    const oldest = l1Cache.keys().next().value;
    if (oldest !== undefined) l1Cache.delete(oldest);
  }
  l1Cache.set(sk, { data, updatedAt: Date.now() });
}

export function getLocalSnapshot<T>(key: string): T | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(`${LS_PREFIX}${scopedKey(key)}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: T; updatedAt: number };
    return parsed?.data ?? null;
  } catch {
    return null;
  }
}

export function setLocalSnapshot<T>(key: string, data: T): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(
      `${LS_PREFIX}${scopedKey(key)}`,
      JSON.stringify({ data, updatedAt: Date.now() }),
    );
  } catch {
    // Ignore quota or private-browsing storage errors
  }
}

function openReplayIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (db.objectStoreNames.contains(IDB_STORE)) {
          db.deleteObjectStore(IDB_STORE);
        }
        db.createObjectStore(IDB_STORE, { keyPath: "id" });
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          idbPromise = null;
        };
        db.onclose = () => {
          idbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        idbPromise = null;
        resolve(null);
      };
    } catch {
      idbPromise = null;
      resolve(null);
    }
  });
  return idbPromise;
}

export interface CachedReplayBundle<TDetail = unknown, TAnalytics = unknown, TDebrief = unknown, TUtil = unknown> {
  id: string;
  updatedAt: number;
  detail: TDetail;
  analytics?: TAnalytics | null;
  debrief?: TDebrief | null;
  utility?: TUtil | null;
}

export async function getCachedReplayBundle<TDetail, TAnalytics, TDebrief, TUtil>(
  replayId: string,
): Promise<CachedReplayBundle<TDetail, TAnalytics, TDebrief, TUtil> | null> {
  const memHit = getMemoryCache<CachedReplayBundle<TDetail, TAnalytics, TDebrief, TUtil>>(
    `replay-bundle:${replayId}`,
    600_000,
  );
  if (memHit) return memHit;

  const db = await openReplayIdb();
  if (!db) return null;

  const idbKey = scopedKey(replayId);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(idbKey);
      req.onsuccess = () => {
        const raw = (req.result as CachedReplayBundle<TDetail, TAnalytics, TDebrief, TUtil> | undefined) ?? null;
        const val = raw ? { ...raw, id: replayId } : null;
        if (val) {
          setMemoryCache(`replay-bundle:${replayId}`, val);
        }
        resolve(val);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setCachedReplayBundle<TDetail, TAnalytics, TDebrief, TUtil>(
  bundle: Omit<CachedReplayBundle<TDetail, TAnalytics, TDebrief, TUtil>, "updatedAt">,
): Promise<void> {
  const record: CachedReplayBundle<TDetail, TAnalytics, TDebrief, TUtil> = {
    ...bundle,
    updatedAt: Date.now(),
  };
  setMemoryCache(`replay-bundle:${bundle.id}`, record);

  const db = await openReplayIdb();
  if (!db) return;

  const storedRecord = { ...record, id: scopedKey(bundle.id) };
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      store.put(storedRecord);
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const items = (allReq.result as CachedReplayBundle[]) ?? [];
        if (items.length > IDB_MAX_REPLAYS) {
          items.sort((a, b) => a.updatedAt - b.updatedAt);
          for (const stale of items.slice(0, items.length - IDB_MAX_REPLAYS)) {
            store.delete(stale.id);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function invalidateMapDetailCache(mapId?: number | string): void {
  if (mapId !== undefined && mapId !== null) {
    l1Cache.delete(scopedKey(`map-detail:${String(mapId)}`));
    return;
  }
  for (const key of Array.from(l1Cache.keys())) {
    if (key.includes("::map-detail:")) {
      l1Cache.delete(key);
    }
  }
}

const ANALYTICS_PREFIXES = [
  "overview:",
  "utility:",
  "spawns:",
  "scouting:",
  "heatmap:",
  "debrief:",
  "player:",
  "mental:",
];

const REPLAY_PREFIXES = ["replays:", "replay-bundle:", "map-detail:", "scrims:", "teams"];

function stripScopePrefix(fullKey: string): string {
  const idx = fullKey.indexOf("::");
  return idx >= 0 ? fullKey.slice(idx + 2) : fullKey;
}

export function invalidateClientCache(scope: "replays" | "analytics" | "all" = "all"): void {
  for (const key of Array.from(l1Cache.keys())) {
    const bare = stripScopePrefix(key);
    if (
      scope === "all" ||
      (scope === "replays" && REPLAY_PREFIXES.some((p) => bare.startsWith(p))) ||
      (scope === "analytics" && ANALYTICS_PREFIXES.some((p) => bare.startsWith(p)))
    ) {
      l1Cache.delete(key);
    }
  }
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (!k || (!k.startsWith(LS_PREFIX) && !k.startsWith("codm-tactical:v2:"))) continue;
        if (k.startsWith("codm-tactical:v2:")) {
          window.localStorage.removeItem(k);
          continue;
        }
        const bare = stripScopePrefix(k.slice(LS_PREFIX.length));
        if (
          scope === "all" ||
          (scope === "replays" && REPLAY_PREFIXES.some((p) => bare.startsWith(p))) ||
          (scope === "analytics" && ANALYTICS_PREFIXES.some((p) => bare.startsWith(p)))
        ) {
          window.localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // ignore
  }
  if (scope === "all" || scope === "replays") {
    void openReplayIdb()
      .then((db: IDBDatabase | null) => {
        if (!db) return;
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).clear();
      })
      .catch(() => {});
  }
}

export async function clearReplayIdbCache(): Promise<void> {
  l1Cache.clear();
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k?.startsWith(LS_PREFIX) || k?.startsWith("codm-tactical:v2:")) {
          window.localStorage.removeItem(k);
        }
      }
    }
  } catch {
    // ignore
  }
  const db = await openReplayIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
