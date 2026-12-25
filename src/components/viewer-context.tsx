"use client";

import { createContext, useContext } from "react";

export type ClientViewer = { id: string; name: string | null; email: string; role: "ADMIN" | "USER" };

const ViewerContext = createContext<ClientViewer | null>(null);

export function ViewerProvider({ viewer, children }: { viewer: ClientViewer; children: React.ReactNode }) {
  return <ViewerContext.Provider value={viewer}>{children}</ViewerContext.Provider>;
}

export function useViewer() {
  const v = useContext(ViewerContext);
  if (!v) throw new Error("useViewer must be used inside ViewerProvider");
  return v;
}

/**
 * UI-only check used to hide admin controls. It is NOT a security boundary:
 * every write is re-authorised on the server.
 */
export function useIsAdmin() {
  return useViewer().role === "ADMIN";
}
