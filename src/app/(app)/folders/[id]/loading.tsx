import { Skeleton } from "@/components/ui/skeleton";

export default function FolderLoading() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-8" aria-busy="true" aria-label="Loading">
      <Skeleton className="mb-4 h-4 w-48" />
      <Skeleton className="mb-8 h-9 w-72" />
      <div className="mb-8 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-14 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
