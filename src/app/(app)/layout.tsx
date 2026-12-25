import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell/app-shell";
import { getViewer } from "@/lib/authz";
import { getAllFolders } from "@/lib/queries";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const folders = await getAllFolders();
  return (
    <AppShell viewer={viewer} folders={folders}>
      {children}
    </AppShell>
  );
}
