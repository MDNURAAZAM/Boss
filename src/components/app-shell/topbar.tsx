"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { CloudDownload, Keyboard, Loader2, LogOut, Menu, Monitor, Moon, Search, Shield, Sun, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSearchDialog } from "@/components/search/search-dialog";
import { useViewer } from "@/components/viewer-context";
import { clearOfflineData } from "@/components/pwa/service-worker-registrar";
import { useOnline } from "@/hooks/use-online";
import { signOutAction } from "@/app/(app)/actions";
import { offlineStore, requestOfflineSync, syncIfStale } from "@/lib/offline-sync";
import { TimeAgo } from "@/components/time-ago";

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const { open } = useSearchDialog();
  const online = useOnline();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // Signed in: keep a fresh copy of every note on the device for offline reading.
  useEffect(() => syncIfStale(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "?" && !t.isContentEditable && !["INPUT", "TEXTAREA"].includes(t.tagName)) setShortcutsOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/80 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/70 sm:px-4">
      <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" onClick={onMenu}>
        <Menu />
      </Button>
      <button
        type="button"
        onClick={open}
        className="flex h-9 w-full max-w-md items-center gap-2 rounded-lg border bg-muted/40 px-3 text-sm text-muted-foreground transition-colors hover:bg-muted"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Search notes…</span>
        <kbd className="hidden rounded border bg-background px-1.5 py-0.5 text-[10px] font-medium sm:inline">Ctrl K</kbd>
      </button>
      <div className="ml-auto flex items-center gap-1">
        {!online && (
          <span className="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400" role="status">
            <WifiOff className="size-3.5" /> <span className="hidden sm:inline">Offline · read-only</span>
          </span>
        )}
        <ThemeToggle />
        <UserMenu onShortcuts={() => setShortcutsOpen(true)} />
      </div>
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </header>
  );
}

function ThemeToggle() {
  const { setTheme, resolvedTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Change theme">
          <Sun className="dark:hidden" />
          <Moon className="hidden dark:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => setTheme("light")}>
          <Sun /> Light
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTheme("dark")}>
          <Moon /> Dark
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTheme("system")}>
          <Monitor /> System
        </DropdownMenuItem>
        <span className="sr-only">Current: {resolvedTheme}</span>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ onShortcuts }: { onShortcuts: () => void }) {
  const viewer = useViewer();
  const initials = (viewer.name || viewer.email).slice(0, 2).toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="ml-1 flex size-8 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand ring-offset-2 ring-offset-background hover:ring-2 hover:ring-brand/40"
        >
          {initials}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <div className="truncate text-sm font-medium">{viewer.name || "Signed in"}</div>
          <div className="truncate text-xs text-muted-foreground">{viewer.email}</div>
          <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">
            {viewer.role === "ADMIN" ? <Shield className="size-3" /> : null}
            {viewer.role === "ADMIN" ? "Admin" : "Reader"}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <OfflineMenuItem />
        <DropdownMenuItem onSelect={onShortcuts}>
          <Keyboard /> Keyboard shortcuts
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            await clearOfflineData();
            await signOutAction();
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Status of the offline copy, with a manual "update now". Hidden when service workers aren't available (dev). */
function OfflineMenuItem() {
  const s = useSyncExternalStore(offlineStore.subscribe, offlineStore.get, offlineStore.getServer);
  const online = useOnline();
  if (!s.supported) return null;
  return (
    <DropdownMenuItem
      disabled={s.syncing || !online}
      onSelect={(e) => {
        e.preventDefault();
        void requestOfflineSync();
      }}
      className="items-start"
    >
      {s.syncing ? <Loader2 className="mt-0.5 animate-spin" /> : <CloudDownload className="mt-0.5" />}
      <span className="flex flex-col">
        <span>{s.syncing ? "Saving for offline…" : s.syncedAt ? "Update offline copy" : "Save for offline reading"}</span>
        <span className="text-xs text-muted-foreground">
          {s.syncing ? (
            s.total ? `${s.done} of ${s.total}` : "Starting…"
          ) : s.error ? (
            <span className="text-destructive">{s.error}</span>
          ) : s.syncedAt ? (
            <>
              {s.topics} topics · saved <TimeAgo date={new Date(s.syncedAt).toISOString()} />
            </>
          ) : (
            "Read all notes without a connection"
          )}
        </span>
      </span>
    </DropdownMenuItem>
  );
}

const SHORTCUTS = [
  ["Ctrl / ⌘ + K", "Open search"],
  ["/", "Open search"],
  ["↑ ↓  Enter", "Navigate search results"],
  ["Ctrl / ⌘ + S", "Save the topic now (editor)"],
  ["Ctrl / ⌘ + B / I / U", "Bold / italic / underline"],
  ["Ctrl / ⌘ + Z / Shift+Z", "Undo / redo"],
  ["?", "Show this help"],
];

function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <dl className="divide-y text-sm">
          {SHORTCUTS.map(([keys, label]) => (
            <div key={label + keys} className="flex items-center justify-between py-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>
                <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">{keys}</kbd>
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
