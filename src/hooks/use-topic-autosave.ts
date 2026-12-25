"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { updateTopic } from "@/actions/topics";
import type { JSONContent } from "@/lib/content";

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error" | "conflict" | "offline";
type Patch = { title?: string; content?: JSONContent };

const DEBOUNCE_MS = 1000;
const MAX_RETRY_MS = 30_000;

// ─── Global "unsaved changes" guard (one listener for all topics) ──────────
const dirtyTopics = new Set<string>();
let guardInstalled = false;
function installGuard() {
  if (guardInstalled || typeof window === "undefined") return;
  guardInstalled = true;
  window.addEventListener("beforeunload", (e) => {
    if (dirtyTopics.size > 0) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

/**
 * Debounced, serialised, conflict-aware auto-save for one topic.
 *  - Merges rapid edits; at most one request in flight.
 *  - "saved" only after the server confirms the DB write.
 *  - Optimistic concurrency via `version`; conflicts never overwrite.
 *  - Failed saves keep the changes and retry with exponential backoff.
 *  - Pauses while offline and resumes when the connection returns.
 *  - Flushes on unmount (in-app navigation) and warns on tab close.
 */
export function useTopicAutosave({
  topicId,
  initialVersion,
  initialTitle,
  initialContent,
}: {
  topicId: string;
  initialVersion: number;
  initialTitle: string;
  initialContent: JSONContent;
}) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);

  const version = useRef(initialVersion);
  const pending = useRef<Patch | null>(null);
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryDelay = useRef(2000);
  const halted = useRef(false); // true while in conflict state
  const saved = useRef({ title: initialTitle, content: JSON.stringify(initialContent) });
  const flushRef = useRef<() => Promise<void>>(async () => {});
  // Read through a function so TS does not narrow the ref across awaits.
  const latest = () => pending.current as Patch | null;

  const setDirty = useCallback(
    (dirty: boolean) => {
      if (dirty) dirtyTopics.add(topicId);
      else dirtyTopics.delete(topicId);
    },
    [topicId],
  );

  const schedule = (ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), ms);
  };

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (inFlight.current || halted.current || !pending.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      return;
    }

    // Drop fields identical to what the server already has.
    const patch = { ...pending.current };
    pending.current = null;
    let contentJson: string | undefined;
    if (patch.title !== undefined && patch.title === saved.current.title) delete patch.title;
    if (patch.content !== undefined) {
      contentJson = JSON.stringify(patch.content);
      if (contentJson === saved.current.content) delete patch.content;
    }
    if (patch.title === undefined && patch.content === undefined) {
      setStatus((s) => (s === "pending" ? "saved" : s));
      setDirty(false);
      return;
    }

    inFlight.current = true;
    setStatus("saving");
    try {
      // ProseMirror attrs are null-prototype objects, which React's server
      // action serializer would send as opaque references. Send plain JSON.
      const payload = {
        ...patch,
        ...(contentJson !== undefined && patch.content !== undefined ? { content: JSON.parse(contentJson) } : {}),
      };
      const res = await updateTopic({ id: topicId, expectedVersion: version.current, ...payload });
      if (res.ok) {
        version.current = res.data.version;
        if (patch.title !== undefined) saved.current.title = patch.title;
        if (contentJson !== undefined && patch.content !== undefined) saved.current.content = contentJson;
        retryDelay.current = 2000;
        setError(null);
        setLastSavedAt(new Date(res.data.updatedAt));
        if (latest()) {
          setStatus("pending");
          schedule(150); // newer edits arrived while saving
        } else {
          setStatus("saved");
          setDirty(false);
        }
      } else {
        // Keep the unsaved changes (newer edits win over the failed patch).
        pending.current = { ...patch, ...(latest() ?? {}) };
        setError(res.error);
        if (res.code === "CONFLICT" || res.code === "NOT_FOUND") {
          halted.current = true;
          setStatus("conflict");
        } else if (res.code === "VALIDATION" || res.code === "FORBIDDEN" || res.code === "UNAUTHENTICATED") {
          setStatus("error"); // retrying would not help; wait for manual retry
        } else {
          setStatus("error");
          schedule(retryDelay.current);
          retryDelay.current = Math.min(retryDelay.current * 2, MAX_RETRY_MS);
        }
      }
    } catch {
      // Network failure / server unreachable.
      pending.current = { ...patch, ...(latest() ?? {}) };
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      setStatus(offline ? "offline" : "error");
      setError(offline ? "You are offline. Changes will be saved when you reconnect." : "Could not reach the server.");
      if (!offline) {
        schedule(retryDelay.current);
        retryDelay.current = Math.min(retryDelay.current * 2, MAX_RETRY_MS);
      }
    } finally {
      inFlight.current = false;
    }
  }, [setDirty, topicId]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  /** Queue a change; saved after the debounce window. */
  const queue = useCallback((patch: Patch) => {
    installGuard();
    pending.current = { ...pending.current, ...patch };
    setDirty(true);
    if (halted.current) return;
    setStatus("pending");
    schedule(DEBOUNCE_MS);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Manual retry (also used for "save now" / Ctrl+S). */
  const retry = useCallback(() => {
    retryDelay.current = 2000;
    void flushRef.current();
  }, []);

  /** Accept the server's state (after reload or an image deletion that edited the doc). */
  const adoptServerState = useCallback(
    (next: { version: number; title?: string; content?: JSONContent }, { discardPending = false } = {}) => {
      version.current = next.version;
      if (next.title !== undefined) saved.current.title = next.title;
      if (next.content !== undefined) saved.current.content = JSON.stringify(next.content);
      halted.current = false;
      setError(null);
      if (discardPending) {
        pending.current = null;
        setDirty(false);
        setStatus("saved");
      } else if (pending.current) {
        setStatus("pending");
        schedule(DEBOUNCE_MS);
      }
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Resume when connectivity returns.
  useEffect(() => {
    const onOnline = () => {
      if (pending.current && !halted.current) void flushRef.current();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  // Flush on unmount (navigating away inside the app).
  useEffect(
    () => () => {
      if (pending.current && !halted.current) void flushRef.current();
    },
    [],
  );

  return { status, error, lastSavedAt, queue, retry, adoptServerState, getVersion: () => version.current };
}
