"use client";

/**
 * Client side of "save everything for offline reading". The service worker
 * does the downloading (message SYNC_OFFLINE); this module starts it when the
 * app opens online (if the copy is older than STALE_MS), tracks progress, and
 * remembers when the last full copy was saved.
 */
import type { SearchResult } from "@/hooks/use-search";

const STORAGE_KEY = "notes-offline-sync";
const STALE_MS = 10 * 60_000;
export const OFFLINE_INDEX_URL = "/__offline/index.json";

export type OfflineState = {
  supported: boolean;
  syncing: boolean;
  done: number;
  total: number;
  syncedAt: number | null;
  topics: number;
  error: string | null;
};

const initial: OfflineState = { supported: false, syncing: false, done: 0, total: 0, syncedAt: null, topics: 0, error: null };
let state: OfflineState = initial;
const listeners = new Set<() => void>();

function set(patch: Partial<OfflineState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const offlineStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => state,
  getServer: () => initial,
};

let loaded = false;
function load() {
  if (loaded) return;
  loaded = true;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as { at: number; topics: number } | null;
    if (saved) set({ syncedAt: saved.at, topics: saved.topics });
  } catch {
    /* ignore */
  }
}

let started = false;
/** Called once by the service-worker registrar after registration. */
export function initOfflineSync(onFirstSave?: (topics: number) => void) {
  if (started || !("serviceWorker" in navigator)) return;
  started = true;
  load();
  set({ supported: true });

  navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
    const msg = e.data ?? {};
    if (msg.type === "SYNC_PROGRESS") set({ syncing: true, done: msg.done, total: msg.total });
    if (msg.type === "SYNC_DONE") {
      const first = state.syncedAt === null;
      set({ syncing: false, syncedAt: msg.at, topics: msg.topics, error: null });
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ at: msg.at, topics: msg.topics }));
      if (first) onFirstSave?.(msg.topics);
    }
    if (msg.type === "SYNC_ERROR") set({ syncing: false, error: msg.status === 401 ? null : msg.message });
  });
}

let signedIn = false;
/**
 * Called by the signed-in app shell: refreshes the offline copy when it is
 * missing or older than STALE_MS, now and whenever the connection returns.
 * (Not started from the registrar: on the login page the server refuses.)
 */
export function syncIfStale() {
  if (!("serviceWorker" in navigator)) return;
  load();
  const maybeSync = () => {
    if (navigator.onLine && (!state.syncedAt || Date.now() - state.syncedAt > STALE_MS)) void requestOfflineSync();
  };
  if (!signedIn) {
    signedIn = true;
    window.addEventListener("online", maybeSync);
  }
  void navigator.serviceWorker.ready.then(maybeSync);
}

/** Asks the service worker to (re)download everything for offline reading. */
export async function requestOfflineSync() {
  if (!("serviceWorker" in navigator) || state.syncing || !navigator.onLine) return;
  const reg = await navigator.serviceWorker.ready;
  const worker = reg.active ?? navigator.serviceWorker.controller;
  if (!worker) return;
  set({ syncing: true, done: 0, total: 0, error: null });
  worker.postMessage({ type: "SYNC_OFFLINE" });
}

export function forgetOfflineSync() {
  localStorage.removeItem(STORAGE_KEY);
  set({ syncedAt: null, topics: 0, done: 0, total: 0, syncing: false, error: null });
}

// ─── Offline search over the saved index ─────────────────────────────────────
type Index = {
  folders: { id: string; name: string; path: string[] }[];
  topics: { id: string; title: string; folderId: string; path: string[]; text: string; updatedAt: string }[];
};

export async function searchOffline(query: string, limit = 30): Promise<SearchResult[] | null> {
  if (!("caches" in window)) return null;
  const res = await caches.match(OFFLINE_INDEX_URL);
  if (!res) return null;
  const index = (await res.json()) as Index;
  const q = query.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const matches = (s: string) => terms.every((t) => s.includes(t));

  const folders = index.folders
    .filter((f) => matches(f.name.toLowerCase()))
    .slice(0, 10)
    .map((f) => ({ kind: "folder" as const, id: f.id, title: f.name, path: f.path, folderId: f.id }));

  const topics = index.topics
    .map((t) => {
      const title = t.title.toLowerCase();
      const text = t.text.toLowerCase();
      if (!matches(`${title} ${text}`)) return null;
      const score = (title === q ? 3 : 0) + (title.includes(q) ? 1.5 : 0) + terms.filter((term) => title.includes(term)).length;
      const at = text.indexOf(terms[0]);
      const snippet = (at > 0 ? t.text.slice(Math.max(0, at - 70), at + 150) : t.text.slice(0, 220)).replace(/\s+/g, " ").trim();
      return { score, r: { kind: "topic" as const, id: t.id, title: t.title, path: t.path, folderId: t.folderId, snippet, updatedAt: t.updatedAt } };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.r);

  return [...folders, ...topics];
}
