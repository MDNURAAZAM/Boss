"use client";

import { useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { Baseline, Check, ChevronDown, Highlighter, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { FONTS, HIGHLIGHT_COLORS, TEXT_COLORS } from "@/lib/text-styles";

const triggerCls =
  "flex h-8 items-center justify-center gap-1 rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35 data-[state=open]:bg-muted data-[state=open]:text-foreground";

/** Toolbar trigger with a tooltip that opens a popover. */
function MenuTrigger({ label, disabled, className, children }: { label: string; disabled: boolean; className?: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <button type="button" aria-label={label} disabled={disabled} onMouseDown={(e) => e.preventDefault()} className={cn(triggerCls, className)}>
            {children}
          </button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function FontMenu({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const current = useEditorState({ editor, selector: ({ editor: e }) => (e.getAttributes("textStyle").fontFamily as string | undefined) ?? null });
  const font = FONTS.find((f) => f.value === current);
  const pick = (value: string | null) => {
    const chain = editor.chain().focus();
    (value ? chain.setFontFamily(value) : chain.unsetFontFamily()).run();
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <MenuTrigger label="Font" disabled={disabled} className="w-[7.5rem] justify-between px-2 text-xs">
        <span className="truncate" style={font ? { fontFamily: font.value } : undefined}>
          {font?.name ?? "Default font"}
        </span>
        <ChevronDown className="size-3.5 shrink-0" />
      </MenuTrigger>
      <PopoverContent align="start" className="w-60 p-1" onOpenAutoFocus={(e) => e.preventDefault()}>
        <ul role="listbox" aria-label="Fonts">
          {[{ label: "Default (Open Sans)", value: null as string | null }, ...FONTS.map((f) => ({ label: f.label, value: f.value as string | null }))].map((f) => {
            const selected = f.value === (font?.value ?? null);
            return (
              <li key={f.label}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => pick(f.value)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[15px] hover:bg-muted"
                  style={f.value ? { fontFamily: f.value } : undefined}
                >
                  <Check className={cn("size-4 shrink-0 text-brand", !selected && "invisible")} />
                  {f.label}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function Swatches({
  title,
  colors,
  current,
  onPick,
  clearLabel,
  kind,
}: {
  title: string;
  colors: readonly { name: string; value: string }[];
  current: string | null;
  onPick: (value: string | null) => void;
  clearLabel: string;
  kind: "text" | "highlight";
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <div className={cn("grid gap-1.5", colors.length === 6 ? "grid-cols-6" : "grid-cols-5")}>
        {colors.map((c) => {
          const selected = current?.toLowerCase() === c.value;
          return (
            <button
              key={c.value}
              type="button"
              aria-label={`${title}: ${c.name}`}
              aria-pressed={selected}
              title={c.name}
              onClick={() => onPick(c.value)}
              className={cn(
                "flex size-8 items-center justify-center rounded-md border text-sm font-semibold transition-transform hover:scale-110",
                selected && "ring-2 ring-ring ring-offset-1 ring-offset-popover",
              )}
              style={kind === "text" ? { color: c.value } : { backgroundColor: c.value, color: "#1f2937" }}
            >
              A
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={() => onPick(null)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
      >
        <X className="size-4 text-muted-foreground" /> {clearLabel}
      </button>
    </div>
  );
}

export function TextColorMenu({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const current = useEditorState({ editor, selector: ({ editor: e }) => (e.getAttributes("textStyle").color as string | undefined) ?? null });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <MenuTrigger label="Text color" disabled={disabled} className="w-8 flex-col gap-0">
        <Baseline className="size-4" />
        <span className="-mt-0.5 h-1 w-4 rounded-full" style={{ backgroundColor: current ?? "currentColor" }} />
      </MenuTrigger>
      <PopoverContent align="start" className="w-56" onOpenAutoFocus={(e) => e.preventDefault()}>
        <Swatches
          title="Text color"
          kind="text"
          colors={TEXT_COLORS}
          current={current}
          clearLabel="Default color"
          onPick={(value) => {
            const chain = editor.chain().focus();
            (value ? chain.setColor(value) : chain.unsetColor()).run();
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export function HighlightMenu({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const current = useEditorState({
    editor,
    selector: ({ editor: e }) => (e.isActive("highlight") ? ((e.getAttributes("highlight").color as string | undefined) ?? HIGHLIGHT_COLORS[0].value) : null),
  });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <MenuTrigger label="Highlight" disabled={disabled} className={cn("w-8 flex-col gap-0", current && "text-foreground")}>
        <Highlighter className="size-4" />
        <span className="-mt-0.5 h-1 w-4 rounded-full" style={{ backgroundColor: current ?? HIGHLIGHT_COLORS[0].value }} />
      </MenuTrigger>
      <PopoverContent align="start" className="w-64" onOpenAutoFocus={(e) => e.preventDefault()}>
        <Swatches
          title="Highlight"
          kind="highlight"
          colors={HIGHLIGHT_COLORS}
          current={current}
          clearLabel="No highlight"
          onPick={(value) => {
            const chain = editor.chain().focus();
            (value ? chain.setHighlight({ color: value }) : chain.unsetHighlight()).run();
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
