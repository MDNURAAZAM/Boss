"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { SearchResults } from "@/components/search/search-results";
import { resultHref, useSearch } from "@/hooks/use-search";

const SearchDialogContext = createContext<{ open: () => void } | null>(null);
export const useSearchDialog = () => useContext(SearchDialogContext)!;

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** Global search palette – Ctrl/⌘+K or "/" anywhere. */
export function SearchDialogProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const openDialog = useCallback(() => setOpen(true), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "/" && !isTyping(e.target)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <SearchDialogContext.Provider value={{ open: openDialog }}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="top-[12%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogTitle className="sr-only">Search notes</DialogTitle>
          {open && <SearchPalette onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </SearchDialogContext.Provider>
  );
}

function SearchPalette({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const { status, results } = useSearch(query);
  const router = useRouter();

  return (
    <>
      <div className="flex items-center gap-2 border-b px-3">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && results[active]) {
              e.preventDefault();
              router.push(resultHref(results[active]));
              onClose();
            }
          }}
          placeholder="Search folders, topics, code…"
          aria-label="Search"
          className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          maxLength={100}
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="rounded p-1 text-muted-foreground hover:bg-muted">
            <X className="size-4" />
          </button>
        )}
        <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">ESC</kbd>
      </div>
      <div className="max-h-[60vh] overflow-y-auto p-2">
        {status === "idle" ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">
            Type to search across all folders, topics and code snippets.
          </p>
        ) : (
          <SearchResults query={query} status={status} results={results} activeIndex={active} onSelect={onClose} />
        )}
      </div>
    </>
  );
}
