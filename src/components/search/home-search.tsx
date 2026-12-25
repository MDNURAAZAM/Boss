"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { SearchResults } from "@/components/search/search-results";
import { resultHref, useSearch } from "@/hooks/use-search";

export function HomeSearch() {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const { status, results } = useSearch(query);
  const router = useRouter();

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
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
              router.push(resultHref(results[active]));
            } else if (e.key === "Escape") {
              setQuery("");
            }
          }}
          placeholder="Search folders, topics, notes and code…"
          aria-label="Search the knowledge base"
          maxLength={100}
          className="h-14 w-full rounded-2xl border bg-card pr-12 pl-12 text-base shadow-sm outline-none transition-shadow placeholder:text-muted-foreground focus:border-brand/50 focus:ring-4 focus:ring-brand/15 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      {status !== "idle" && (
        <div className="mt-2 max-h-[60vh] overflow-y-auto rounded-2xl border bg-card p-2 shadow-sm">
          <SearchResults query={query} status={status} results={results} activeIndex={active} />
        </div>
      )}
    </div>
  );
}
