"use client";

import { useEffect, useState } from "react";
import { searchOffline } from "@/lib/offline-sync";

export type SearchResult =
  | { kind: "folder"; id: string; title: string; path: string[]; folderId: string }
  | { kind: "topic"; id: string; title: string; path: string[]; folderId: string; snippet: string; updatedAt: string };

type Status = "idle" | "loading" | "done" | "error" | "offline";
type State = { status: Status; results: SearchResult[]; error?: string };
type Settled = State & { query: string };

/**
 * Debounced search against /api/search; stale requests are aborted.
 * Status is derived: a query that has not settled yet is "loading".
 */
export function useSearch(query: string, delay = 250): State {
  const q = query.trim();
  const [settled, setSettled] = useState<Settled>({ query: "", status: "idle", results: [] });

  useEffect(() => {
    if (!q) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      // Offline: search the copy saved for offline reading (if there is one).
      const offline = async () => {
        const results = await searchOffline(q).catch(() => null);
        if (ctrl.signal.aborted) return;
        setSettled(results ? { query: q, status: "done", results } : { query: q, status: "offline", results: [] });
      };
      if (!navigator.onLine) return void offline();
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? "Search failed");
        setSettled({ query: q, status: "done", results: body.results ?? [] });
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        if (!navigator.onLine) return void offline();
        setSettled({
          query: q,
          status: navigator.onLine ? "error" : "offline",
          results: [],
          error: (err as Error).message,
        });
      }
    }, delay);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, delay]);

  if (!q) return { status: "idle", results: [] };
  // Keep showing the previous results while the new query loads.
  if (settled.query !== q) return { status: "loading", results: settled.results };
  return settled;
}

export function resultHref(r: SearchResult) {
  return r.kind === "folder" ? `/folders/${r.id}` : `/folders/${r.folderId}?topic=${r.id}`;
}
