"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FolderPlus, Home, Users } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/app-shell/logo";
import { Topbar } from "@/components/app-shell/topbar";
import { ConfirmProvider } from "@/components/confirm-dialog";
import { FolderActionsProvider, useFolderActions } from "@/components/folders/folder-actions";
import { FolderTree } from "@/components/folders/folder-tree";
import { SearchDialogProvider } from "@/components/search/search-dialog";
import { ViewerProvider, useIsAdmin, type ClientViewer } from "@/components/viewer-context";
import type { FlatFolder } from "@/lib/folder-tree";
import { cn } from "@/lib/utils";

export function AppShell({
  viewer,
  folders,
  children,
}: {
  viewer: ClientViewer;
  folders: FlatFolder[];
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <ViewerProvider viewer={viewer}>
      <ConfirmProvider>
        <FolderActionsProvider folders={folders}>
          <SearchDialogProvider>
            <div className="flex min-h-dvh">
              <aside className="sticky top-0 hidden h-dvh w-72 shrink-0 border-r bg-sidebar lg:flex lg:flex-col">
                <SidebarContent />
              </aside>
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetContent side="left" className="w-[85vw] max-w-80 gap-0 bg-sidebar p-0">
                  <SheetTitle className="sr-only">Navigation</SheetTitle>
                  <SidebarContent onNavigate={() => setMobileOpen(false)} />
                </SheetContent>
              </Sheet>
              <div className="flex min-w-0 flex-1 flex-col">
                <Topbar onMenu={() => setMobileOpen(true)} />
                <main className="flex-1">{children}</main>
              </div>
            </div>
          </SearchDialogProvider>
        </FolderActionsProvider>
      </ConfirmProvider>
    </ViewerProvider>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const isAdmin = useIsAdmin();
  const { create } = useFolderActions();
  const pathname = usePathname();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <Link href="/" onClick={onNavigate} className="flex items-center gap-2.5 font-semibold tracking-tight">
          <Logo />
          Learning Notes
        </Link>
      </div>
      <nav className="space-y-px px-2 pb-2">
        <NavLink href="/" icon={Home} active={pathname === "/"} onClick={onNavigate}>
          Home
        </NavLink>
        {isAdmin && (
          <NavLink href="/admin/users" icon={Users} active={pathname.startsWith("/admin")} onClick={onNavigate}>
            Users
          </NavLink>
        )}
      </nav>
      <div className="flex items-center justify-between px-4 pt-3 pb-1">
        <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Knowledge base</span>
        {isAdmin && (
          <Button variant="ghost" size="icon-xs" aria-label="New folder" title="New folder" onClick={() => create(null)}>
            <FolderPlus />
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
        <FolderTree onNavigate={onNavigate} />
      </div>
    </div>
  );
}

function NavLink({
  href,
  icon: Icon,
  active,
  onClick,
  children,
}: {
  href: string;
  icon: React.ElementType;
  active: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn(
        "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
        active ? "bg-brand-soft font-medium text-brand" : "text-foreground/85 hover:bg-muted",
      )}
    >
      <Icon className="size-4" />
      {children}
    </Link>
  );
}
