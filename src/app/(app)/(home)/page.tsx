import Link from "next/link";
import { ChevronRight, Clock, Eye, FileText, Folder, Image as ImageIcon } from "lucide-react";
import { getViewer } from "@/lib/authz";
import {
  getAllFolders,
  getRecentlyOpenedTopics,
  getRecentlyUpdatedTopics,
  getStats,
} from "@/lib/queries";
import { HomeSearch } from "@/components/search/home-search";
import { NewFolderButton } from "@/components/folders/new-folder-button";
import { TimeAgo } from "@/components/time-ago";

export default async function HomePage() {
  const viewer = (await getViewer())!;
  const [stats, updated, opened, folders] = await Promise.all([
    getStats(),
    getRecentlyUpdatedTopics(8),
    getRecentlyOpenedTopics(viewer.id, 6),
    getAllFolders(),
  ]);
  const roots = folders.filter((f) => !f.parentId);
  const isAdmin = viewer.role === "ADMIN";
  const firstName = viewer.name?.split(" ")[0];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <section className="mb-10 text-center">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {firstName ? `Welcome back, ${firstName}` : "Your learning notes"}
        </h1>
        <p className="mt-1.5 text-muted-foreground">Search everything you&apos;ve learned — folders, topics and code.</p>
        <div className="mx-auto mt-6 max-w-2xl text-left">
          <HomeSearch />
        </div>
      </section>

      <section className="mb-10 grid grid-cols-3 gap-2 sm:gap-4">
        <Stat icon={Folder} label="Folders" value={stats.folders} />
        <Stat icon={FileText} label="Topics" value={stats.topics} />
        <Stat icon={ImageIcon} label="Images" value={stats.images} />
      </section>

      {stats.folders === 0 ? (
        <EmptyInstall isAdmin={isAdmin} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-5">
          <div className="space-y-8 lg:col-span-3">
            <Panel title="Recently updated" icon={Clock}>
              {updated.length === 0 ? (
                <Muted>No topics yet.</Muted>
              ) : (
                <ul className="divide-y">
                  {updated.map((t) => (
                    <TopicRow key={t.id} id={t.id} folderId={t.folderId} title={t.title} path={t.path} date={t.updatedAt} />
                  ))}
                </ul>
              )}
            </Panel>
            {opened.length > 0 && (
              <Panel title="Recently opened" icon={Eye}>
                <ul className="divide-y">
                  {opened.map((t) => (
                    <TopicRow key={t.id} id={t.id} folderId={t.folderId} title={t.title} path={t.path} date={t.viewedAt} />
                  ))}
                </ul>
              </Panel>
            )}
          </div>
          <div className="lg:col-span-2">
            <Panel title="Knowledge base" icon={Folder} action={isAdmin ? <NewFolderButton /> : undefined}>
              <ul className="space-y-1 p-1.5">
                {roots.map((f) => {
                  const subCount = folders.filter((x) => x.parentId === f.id).length;
                  return (
                    <li key={f.id}>
                      <Link
                        href={`/folders/${f.id}`}
                        className="group flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-muted"
                      >
                        <span className="flex size-8 items-center justify-center rounded-md bg-brand-soft">
                          <Folder className="size-4 text-brand" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{f.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {subCount} folder{subCount === 1 ? "" : "s"} · {f.topicCount} topic{f.topicCount === 1 ? "" : "s"}
                          </span>
                        </span>
                        <ChevronRight className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: number }) {
  return (
    <div className="rounded-xl border bg-card p-3 sm:p-5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground sm:text-sm">
        <Icon className="size-4" /> {label}
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums sm:text-3xl">{value.toLocaleString()}</div>
    </div>
  );
}

function Panel({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon: React.ElementType;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <header className="flex items-center justify-between border-b px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Icon className="size-4 text-muted-foreground" /> {title}
        </h2>
        {action}
      </header>
      {children}
    </section>
  );
}

function TopicRow({
  id,
  folderId,
  title,
  path,
  date,
}: {
  id: string;
  folderId: string;
  title: string;
  path: string[];
  date: Date;
}) {
  return (
    <li>
      <Link href={`/folders/${folderId}?topic=${id}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/60">
        <FileText className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{path.join(" / ")}</span>
        </span>
        <TimeAgo date={date.toISOString()} className="shrink-0 text-xs text-muted-foreground" />
      </Link>
    </li>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

function EmptyInstall({ isAdmin }: { isAdmin: boolean }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-brand-soft">
        <Folder className="size-6 text-brand" />
      </span>
      <div>
        <h2 className="text-lg font-semibold">Your knowledge base is empty</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          {isAdmin
            ? "Start by creating a folder — for example “Programming” — then add subfolders and topics inside it."
            : "The admin hasn't added any learning materials yet. Check back soon."}
        </p>
      </div>
      {isAdmin && <NewFolderButton size="default" />}
    </div>
  );
}
