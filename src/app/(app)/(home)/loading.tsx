import { Skeleton } from "@/components/ui/skeleton";

export default function HomeLoading() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12" aria-busy="true" aria-label="Loading">
      <div className="mb-10 flex flex-col items-center gap-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-80" />
        <Skeleton className="mt-4 h-14 w-full max-w-2xl rounded-2xl" />
      </div>
      <div className="grid grid-cols-3 gap-x-2 gap-y-4 rounded-3xl border p-5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="flex flex-col items-center gap-2 pt-3">
            <Skeleton className="h-14 w-16 rounded-lg sm:h-16 sm:w-20" />
            <Skeleton className="h-3.5 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
