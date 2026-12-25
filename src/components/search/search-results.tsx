"use client";

import Link from "next/link";
import { ChevronRight, FileText, Folder, Loader2, SearchX, WifiOff } from "lucide-react";
import { Highlight } from "@/components/search/highlight";
import { resultHref, type SearchResult } from "@/hooks/use-search";
import { cn } from "@/lib/utils";

export function SearchResults({
  query,
  status,
  results,
  activeIndex,
  onSelect,
  className,
}: {
  query: string;
  status: "idle" | "loading" | "done" | "error" | "offline";
  results: SearchResult[];
  activeIndex?: number;
  onSelect?: () => void;
  className?: string;
}) {
  if (status === "idle") return null;

  if (status === "offline") {
    return <Empty icon={WifiOff} title="Search needs a connection" text="You can still browse pages you've opened before." />;
  }
  if (status === "error") {
    return <Empty icon={SearchX} title="Search failed" text="Please try again in a moment." />;
  }
  if (status === "loading" && results.length === 0) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Searching…
      </div>
    );
  }
  if (results.length === 0) {
    return (
      <Empty
        icon={SearchX}
        title={`No results for “${query}”`}
        text="Try different keywords, or check the spelling."
      />
    );
  }

  return (
    <ul className={cn("space-y-1", className)} role="listbox" aria-label="Search results">
      {results.map((r, i) => (
        <li key={`${r.kind}-${r.id}`} role="option" aria-selected={i === activeIndex}>
          <Link
            href={resultHref(r)}
            onClick={onSelect}
            data-active={i === activeIndex || undefined}
            className="group flex gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-muted data-active:bg-muted"
          >
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border bg-background">
              {r.kind === "folder" ? (
                <Folder className="size-3.5 text-brand" />
              ) : (
                <FileText className="size-3.5 text-muted-foreground" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                <Highlight text={r.title} query={query} />
              </span>
              {r.path.length > 0 && (
                <span className="flex items-center gap-0.5 truncate text-xs text-muted-foreground">
                  {r.path.map((p, j) => (
                    <span key={j} className="flex items-center gap-0.5 truncate">
                      {j > 0 && <ChevronRight className="size-3 shrink-0" />}
                      {p}
                    </span>
                  ))}
                </span>
              )}
              {r.kind === "topic" && r.snippet && (
                <span className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  <Highlight text={r.snippet} query={query} />
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Empty({ icon: Icon, title, text }: { icon: React.ElementType; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted">
        <Icon className="size-5 text-muted-foreground" />
      </span>
      <p className="text-sm font-medium">{title}</p>
      <p className="max-w-xs text-xs text-muted-foreground">{text}</p>
    </div>
  );
}
