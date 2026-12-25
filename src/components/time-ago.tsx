"use client";

import { useSyncExternalStore } from "react";
import { formatDate, timeAgo } from "@/lib/format";

// A shared once-a-minute clock. On the server (and during hydration) the
// snapshot is null, so relative times render only on the client – no
// server/client clock hydration mismatch.
const listeners = new Set<() => void>();
const currentMinute = () => Math.floor(Date.now() / 60_000);
let interval: ReturnType<typeof setInterval> | undefined;

function subscribe(cb: () => void) {
  listeners.add(cb);
  interval ??= setInterval(() => listeners.forEach((l) => l()), 30_000);
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && interval) {
      clearInterval(interval);
      interval = undefined;
    }
  };
}

export function TimeAgo({ date, className }: { date: string; className?: string }) {
  const now = useSyncExternalStore(subscribe, currentMinute, () => null);
  return (
    <time dateTime={date} title={formatDate(date)} className={className} suppressHydrationWarning>
      {now === null ? "\u00a0" : timeAgo(date, now * 60_000)}
    </time>
  );
}
