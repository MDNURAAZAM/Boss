"use client";

import { useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
  Unlink,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { imageAlignAttrs, type ImageAlign } from "@/components/editor/image-view";
import { ColorSplitButton, FontMenu, FontSizeControl } from "@/components/editor/text-style-menus";

export function EditorToolbar({ editor, onImage }: { editor: Editor; onImage: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      link: e.isActive("link"),
      table: e.isActive("table"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      editable: e.isEditable,
      textAlign: ((["center", "right", "justify"] as const).find((a) => e.isActive({ textAlign: a })) ?? "left") as
        | "left"
        | "center"
        | "right"
        | "justify",
      image: (() => {
        const sel = e.state.selection;
        return sel instanceof NodeSelection && sel.node.type.name === "image"
          ? { align: (sel.node.attrs.align as ImageAlign | null) ?? "center", pct: sel.node.attrs.widthPercent as number | null }
          : null;
      })(),
    }),
  });
  const chain = () => editor.chain().focus();
  const disabled = !s.editable;

  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="sticky top-[6.75rem] z-10 flex flex-wrap items-center gap-0.5 border-b bg-background/95 px-1.5 py-1 backdrop-blur"
    >
      <Btn label="Heading 1" active={s.h1} disabled={disabled} onClick={() => chain().toggleHeading({ level: 1 }).run()} icon={Heading1} />
      <Btn label="Heading 2" active={s.h2} disabled={disabled} onClick={() => chain().toggleHeading({ level: 2 }).run()} icon={Heading2} />
      <Btn label="Heading 3" active={s.h3} disabled={disabled} onClick={() => chain().toggleHeading({ level: 3 }).run()} icon={Heading3} />
      <Sep />
      <Btn label="Bold (Ctrl+B)" active={s.bold} disabled={disabled} onClick={() => chain().toggleBold().run()} icon={Bold} />
      <Btn label="Italic (Ctrl+I)" active={s.italic} disabled={disabled} onClick={() => chain().toggleItalic().run()} icon={Italic} />
      <Btn label="Underline (Ctrl+U)" active={s.underline} disabled={disabled} onClick={() => chain().toggleUnderline().run()} icon={Underline} />
      <Btn label="Strikethrough" active={s.strike} disabled={disabled} onClick={() => chain().toggleStrike().run()} icon={Strikethrough} />
      <LinkButton editor={editor} active={s.link} disabled={disabled} />
      <Sep />
      <FontMenu editor={editor} disabled={disabled} />
      <FontSizeControl editor={editor} disabled={disabled} />
      <ColorSplitButton editor={editor} disabled={disabled} kind="text" />
      <ColorSplitButton editor={editor} disabled={disabled} kind="highlight" />
      <Sep />
      <Btn label="Bullet list" active={s.bullet} disabled={disabled} onClick={() => chain().toggleBulletList().run()} icon={List} />
      <Btn label="Numbered list" active={s.ordered} disabled={disabled} onClick={() => chain().toggleOrderedList().run()} icon={ListOrdered} />
      <Btn label="Quote" active={s.quote} disabled={disabled} onClick={() => chain().toggleBlockquote().run()} icon={Quote} />
      <Btn label="Divider" disabled={disabled} onClick={() => chain().setHorizontalRule().run()} icon={Minus} />
      <TableMenu editor={editor} inTable={s.table} disabled={disabled} />
      <Btn label="Add images or diagrams" disabled={disabled} onClick={onImage} icon={ImagePlus} />
      <Sep />
      <AlignButtons editor={editor} image={s.image} textAlign={s.textAlign} disabled={disabled} />
      <Sep />
      <Btn label="Undo (Ctrl+Z)" disabled={disabled || !s.canUndo} onClick={() => chain().undo().run()} icon={Undo2} />
      <Btn label="Redo (Ctrl+Shift+Z)" disabled={disabled || !s.canRedo} onClick={() => chain().redo().run()} icon={Redo2} />
    </div>
  );
}

/**
 * One set of alignment buttons: with an image selected they place the image
 * (text wraps beside it); otherwise they align the current paragraph or heading.
 */
function AlignButtons({
  editor,
  image,
  textAlign,
  disabled,
}: {
  editor: Editor;
  image: { align: ImageAlign; pct: number | null } | null;
  textAlign: "left" | "center" | "right" | "justify";
  disabled: boolean;
}) {
  const chain = () => editor.chain().focus();
  const buttons = [
    { value: "left", icon: AlignLeft, text: "Align text left", img: "Image left (text wraps on the right)" },
    { value: "center", icon: AlignCenter, text: "Center text", img: "Image center" },
    { value: "right", icon: AlignRight, text: "Align text right", img: "Image right (text wraps on the left)" },
    { value: "justify", icon: AlignJustify, text: "Justify text", img: null },
  ] as const;
  return (
    <>
      {buttons.map((b) =>
        image ? (
          <Btn
            key={b.value}
            label={b.img ?? "Justify – not available for images"}
            icon={b.icon}
            active={image.align === b.value}
            disabled={disabled || b.value === "justify"}
            onClick={() => b.value !== "justify" && chain().updateAttributes("image", imageAlignAttrs(b.value, image.pct)).run()}
          />
        ) : (
          <Btn
            key={b.value}
            label={b.text}
            icon={b.icon}
            active={textAlign === b.value}
            disabled={disabled}
            onClick={() => (b.value === "left" ? chain().unsetTextAlign().run() : chain().setTextAlign(b.value).run())}
          />
        ),
      )}
    </>
  );
}

function Sep() {
  return <span className="mx-1 h-5 w-px bg-border" aria-hidden />;
}

function Btn({
  label,
  icon: Icon,
  active,
  disabled,
  onClick,
}: {
  label: string;
  icon: React.ElementType;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClick}
          className={cn(
            "flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35",
            active && "bg-brand-soft text-brand hover:bg-brand-soft hover:text-brand",
          )}
        >
          <Icon className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function LinkButton({ editor, active, disabled }: { editor: Editor; active: boolean; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  const apply = () => {
    const value = url.trim();
    if (!value) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return setOpen(false);
    }
    const href = /^(https?:|mailto:|\/|#)/i.test(value) ? value : `https://${value}`;
    if (!/^(https?:|mailto:|\/(?!\/)|#)/i.test(href)) return setError("Only http(s), mailto and relative links are allowed.");
    const { empty } = editor.state.selection;
    if (empty && !active) {
      editor.chain().focus().insertContent({ type: "text", text: value, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setUrl((editor.getAttributes("link").href as string) ?? "");
          setError(null);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Link"
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          className={cn(
            "flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-35",
            active && "bg-brand-soft text-brand",
          )}
        >
          <Link2 className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
          className="flex gap-2"
        >
          <Input autoFocus placeholder="https://example.com" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Button type="submit" size="sm" className="h-8">
            Apply
          </Button>
        </form>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {active && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
              setOpen(false);
            }}
          >
            <Unlink /> Remove link
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function TableMenu({ editor, inTable, disabled }: { editor: Editor; inTable: boolean; disabled: boolean }) {
  const c = () => editor.chain().focus();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Table"
          disabled={disabled}
          className={cn(
            "flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-35",
            inTable && "bg-brand-soft text-brand",
          )}
        >
          <Table2 className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuItem onSelect={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
          Insert table (3×3)
        </DropdownMenuItem>
        {inTable && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => c().addRowBefore().run()}>Add row above</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => c().addRowAfter().run()}>Add row below</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => c().addColumnBefore().run()}>Add column left</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => c().addColumnAfter().run()}>Add column right</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => c().toggleHeaderRow().run()}>Toggle header row</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => c().deleteRow().run()}>Delete row</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => c().deleteColumn().run()}>Delete column</DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => c().deleteTable().run()}>
              Delete table
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
