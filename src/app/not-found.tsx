import Link from "next/link";
import { FolderX } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted">
        <FolderX className="size-6 text-muted-foreground" />
      </span>
      <div>
        <h1 className="text-lg font-semibold">Not found</h1>
        <p className="mt-1 text-sm text-muted-foreground">This folder or page doesn&apos;t exist — it may have been moved or deleted.</p>
      </div>
      <Button asChild>
        <Link href="/">Back to home</Link>
      </Button>
    </div>
  );
}
