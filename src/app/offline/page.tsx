import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { RetryButton } from "./retry-button";

export const metadata: Metadata = { title: "Offline" };
export const dynamic = "force-static";

/** Fallback shown by the service worker for pages that were never cached. */
export default function OfflinePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted">
        <WifiOff className="size-6 text-muted-foreground" />
      </span>
      <div>
        <h1 className="text-lg font-semibold">You&apos;re offline</h1>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          This page hasn&apos;t been saved for offline reading yet. Pages and images you&apos;ve opened before are
          still available.
        </p>
      </div>
      <RetryButton />
    </main>
  );
}
