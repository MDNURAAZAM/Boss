"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { forgetOfflineSync, initOfflineSync } from "@/lib/offline-sync";

/** Registers /sw.js in production builds (dev keeps it off to avoid stale caches). */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production" && !process.env.NEXT_PUBLIC_ENABLE_SW_IN_DEV) {
      // A worker left over from a production run on the same origin would keep
      // serving stale JS chunks in dev (causing bogus hydration mismatches).
      void (async () => {
        const regs = await navigator.serviceWorker.getRegistrations();
        if (regs.length === 0) return;
        await Promise.all(regs.map((r) => r.unregister()));
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith("notes-")).map((k) => caches.delete(k)));
        console.info("Removed a stale service worker; reload the page to load fresh code.");
      })().catch(() => {});
      return;
    }
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() =>
        initOfflineSync((topics) =>
          toast.success("Saved for offline reading", {
            description: `${topics} topic${topics === 1 ? "" : "s"} can now be read without a connection.`,
          }),
        ),
      )
      .catch((err) => {
        console.warn("Service worker registration failed", err);
      });
  }, []);
  return null;
}

/** Wipes cached pages/images (called on sign-out so the next user sees nothing). */
export async function clearOfflineData() {
  try {
    forgetOfflineSync();
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("notes-")).map((k) => caches.delete(k)));
    }
    navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_CACHES" });
  } catch {
    /* ignore */
  }
}
