"use client";

import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function RetryButton() {
  return (
    <div className="flex gap-2">
      <Button variant="outline" onClick={() => history.back()}>
        Go back
      </Button>
      <Button onClick={() => location.reload()}>
        <RotateCcw /> Retry
      </Button>
    </div>
  );
}
