import Link from "next/link";

/** Soft hues (oklch) for folder icons; each folder keeps the same colour (picked from its id). */
const HUES = [250, 160, 300, 55, 195, 15, 85, 130, 225, 340];

export function hueFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return HUES[h % HUES.length];
}

/** Two-tone folder drawing (back with tab + front flap), tinted by --folder-hue. */
export function FolderIcon({ className, hueOf }: { className?: string; hueOf?: string }) {
  return (
    <svg
      viewBox="0 0 64 52"
      aria-hidden="true"
      className={className}
      style={hueOf ? ({ "--folder-hue": hueFor(hueOf) } as React.CSSProperties) : undefined}
    >
      <path className="folder-back" d="M4 8a4 4 0 0 1 4-4h15.2a4 4 0 0 1 3 1.4L30 10h26a4 4 0 0 1 4 4v30a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" />
      <rect className="folder-sheet" x="9" y="13" width="46" height="20" rx="2" />
      <path className="folder-front" d="M4 20a4 4 0 0 1 4-4h48a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" />
    </svg>
  );
}

export type FolderTileData = { id: string; name: string };

/** Desktop-style grid of folders: big friendly icons, names underneath, one tap to open. */
export function FolderGrid({ folders, label = "Folders" }: { folders: FolderTileData[]; label?: string }) {
  return (
    <ul aria-label={label} className="grid grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
      {folders.map((f) => (
        <li key={f.id}>
          <Link
            href={`/folders/${f.id}`}
            title={f.name}
            style={{ "--folder-hue": hueFor(f.id) } as React.CSSProperties}
            className="group flex h-full flex-col items-center gap-2 rounded-2xl px-2 pt-3 pb-2.5 text-center transition-colors outline-none hover:bg-muted/70 focus-visible:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FolderIcon className="h-14 w-auto drop-shadow-sm transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-105 sm:h-16" />
            <span className="line-clamp-2 text-[13px] leading-snug font-medium break-words text-foreground/90 sm:text-sm">
              {f.name}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
