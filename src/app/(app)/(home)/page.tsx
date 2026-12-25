import { getViewer } from "@/lib/authz";
import { getAllFolders } from "@/lib/queries";
import { HomeSearch } from "@/components/search/home-search";
import { NewFolderButton } from "@/components/folders/new-folder-button";
import { FolderGrid, FolderIcon } from "@/components/folders/folder-grid";

export default async function HomePage() {
  const viewer = (await getViewer())!;
  const folders = await getAllFolders();
  const roots = folders.filter((f) => !f.parentId);
  const isAdmin = viewer.role === "ADMIN";
  const firstName = viewer.name?.split(" ")[0];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <section className="mb-10 text-center">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {firstName ? `Welcome back, ${firstName}` : "Your learning notes"}
        </h1>
        <p className="mt-1.5 text-muted-foreground">Open a folder, or search everything you&apos;ve learned.</p>
        <div className="mx-auto mt-6 max-w-2xl text-left">
          <HomeSearch />
        </div>
      </section>

      {roots.length === 0 ? (
        <EmptyInstall isAdmin={isAdmin} />
      ) : (
        <section aria-labelledby="folders-heading" className="rounded-3xl border bg-card/60 p-3 sm:p-5">
          <header className="mb-2 flex items-center justify-between px-2">
            <h2 id="folders-heading" className="text-sm font-medium text-muted-foreground">
              Folders
            </h2>
            {isAdmin && <NewFolderButton />}
          </header>
          <FolderGrid folders={roots} />
        </section>
      )}
    </div>
  );
}

function EmptyInstall({ isAdmin }: { isAdmin: boolean }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed px-6 py-16 text-center">
      <FolderIcon className="h-14 w-auto opacity-80" />
      <div>
        <h2 className="text-lg font-semibold">Your knowledge base is empty</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          {isAdmin
            ? "Start by creating a folder — for example “Anatomy” — then add subfolders and topics inside it."
            : "The admin hasn't added any learning materials yet. Check back soon."}
        </p>
      </div>
      {isAdmin && <NewFolderButton size="default" />}
    </div>
  );
}
