"use client";

import { useCallback, useRef, useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { AArrowDown, AArrowUp, Baseline, Check, ChevronDown, Highlighter, Pipette, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DEFAULT_HIGHLIGHT,
  DEFAULT_TEXT_COLOR,
  FONT_SIZES,
  FONTS,
  HIGHLIGHT_COLORS,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  STANDARD_COLORS,
  THEME_GRID,
  fontSizeValue,
  hexColor,
  type NamedColor,
} from "@/lib/text-styles";

const triggerCls =
  "flex h-8 items-center justify-center gap-1 rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35 data-[state=open]:bg-muted data-[state=open]:text-foreground";

/** Toolbar button with a tooltip (keeps the editor selection on mousedown). */
function TipButton({
  label,
  disabled,
  className,
  onClick,
  asPopoverTrigger,
  children,
}: {
  label: string;
  disabled: boolean;
  className?: string;
  onClick?: () => void;
  asPopoverTrigger?: boolean;
  children: React.ReactNode;
}) {
  const button = (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(triggerCls, className)}
    >
      {children}
    </button>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>{asPopoverTrigger ? <PopoverTrigger asChild>{button}</PopoverTrigger> : button}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// ─── Font family ─────────────────────────────────────────────────────────────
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
      <TipButton label="Font" disabled={disabled} asPopoverTrigger className="w-[7.5rem] justify-between px-2 text-xs">
        <span className="truncate" style={font ? { fontFamily: font.value } : undefined}>
          {font?.name ?? "Default font"}
        </span>
        <ChevronDown className="size-3.5 shrink-0" />
      </TipButton>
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

// ─── Font size ───────────────────────────────────────────────────────────────
/** Size at the cursor: the explicit size if set, else what the browser renders (headings are bigger). */
function sizeAtSelection(e: Editor): number {
  const explicit = fontSizeValue(e.getAttributes("textStyle").fontSize);
  if (explicit) return parseInt(explicit, 10);
  try {
    const { node } = e.view.domAtPos(e.state.selection.from);
    const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement);
    if (el) return Math.round(parseFloat(getComputedStyle(el).fontSize));
  } catch {
    /* view not mounted yet */
  }
  return 16;
}

export function FontSizeControl({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const size = useEditorState({ editor, selector: ({ editor: e }) => sizeAtSelection(e) });
  const [draft, setDraft] = useState("");

  const apply = (n: number | null) => {
    const chain = editor.chain().focus();
    if (n === null) chain.unsetFontSize().run();
    else {
      const v = fontSizeValue(Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(n))));
      if (v) chain.setFontSize(v).run();
    }
    setOpen(false);
  };
  const step = (dir: 1 | -1) => {
    const next = dir > 0 ? FONT_SIZES.find((s) => s > size) : [...FONT_SIZES].reverse().find((s) => s < size);
    if (next) apply(next);
  };

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) setDraft(String(size));
        }}
      >
        <TipButton label="Font size" disabled={disabled} asPopoverTrigger className="w-14 justify-between px-2 text-xs tabular-nums">
          <span>{size}</span>
          <ChevronDown className="size-3.5 shrink-0" />
        </TipButton>
        <PopoverContent align="start" className="w-36 p-1.5" onOpenAutoFocus={(e) => e.preventDefault()}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(draft);
              if (Number.isFinite(n) && n > 0) apply(n);
            }}
            className="mb-1"
          >
            <input
              aria-label="Custom font size"
              inputMode="numeric"
              value={draft}
              onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
              placeholder={`${MIN_FONT_SIZE}–${MAX_FONT_SIZE}`}
              className="h-8 w-full rounded-md border bg-background px-2 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </form>
          <ul role="listbox" aria-label="Font sizes" className="max-h-64 overflow-y-auto">
            <li>
              <button type="button" onClick={() => apply(null)} className="w-full rounded-md px-2 py-1 text-left text-sm text-muted-foreground hover:bg-muted">
                Default size
              </button>
            </li>
            {FONT_SIZES.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  role="option"
                  aria-selected={s === size}
                  onClick={() => apply(s)}
                  className={cn("flex w-full items-center justify-between rounded-md px-2 py-1 text-sm tabular-nums hover:bg-muted", s === size && "bg-brand-soft text-brand")}
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
      <TipButton label="Increase font size" disabled={disabled || size >= MAX_FONT_SIZE} onClick={() => step(1)} className="w-8">
        <AArrowUp className="size-4" />
      </TipButton>
      <TipButton label="Decrease font size" disabled={disabled || size <= MIN_FONT_SIZE} onClick={() => step(-1)} className="w-8">
        <AArrowDown className="size-4" />
      </TipButton>
    </>
  );
}

// ─── Colour picker (office-style) ────────────────────────────────────────────
type Kind = "text" | "highlight";
const KIND = {
  text: { title: "Font color", icon: Baseline, fallback: DEFAULT_TEXT_COLOR, noneLabel: "Automatic" },
  highlight: { title: "Highlight", icon: Highlighter, fallback: DEFAULT_HIGHLIGHT, noneLabel: "No color" },
} as const;

// The toolbar only renders client-side after "Edit" is clicked, so reading localStorage on first render is safe.
const readStorage = (key: string) => (typeof window === "undefined" ? null : localStorage.getItem(key));

function useStoredColor(key: string, fallback: string) {
  const [value, setValue] = useState(() => hexColor(readStorage(key)) ?? fallback);
  const save = useCallback(
    (v: string) => {
      setValue(v);
      localStorage.setItem(key, v);
    },
    [key],
  );
  return [value, save] as const;
}

function useRecentColors(key: string) {
  const [list, setList] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(readStorage(key) ?? "[]");
      return Array.isArray(saved) ? saved.map(hexColor).filter((c): c is string => !!c).slice(0, 10) : [];
    } catch {
      return [];
    }
  });
  const add = useCallback(
    (c: string) =>
      setList((prev) => {
        const next = [c, ...prev.filter((x) => x !== c)].slice(0, 10);
        localStorage.setItem(key, JSON.stringify(next));
        return next;
      }),
    [key],
  );
  return [list, add] as const;
}

function Swatch({ color, label, selected, onPick, large }: { color: string; label: string; selected?: boolean; onPick: () => void; large?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={label}
      onClick={onPick}
      className={cn(
        "rounded-[3px] border border-black/10 transition-transform hover:z-10 hover:scale-125 hover:shadow-md focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring dark:border-white/15",
        large ? "size-6" : "size-[18px]",
        selected && "ring-2 ring-brand ring-offset-1 ring-offset-popover",
      )}
      style={{ backgroundColor: color }}
    />
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{title}</p>
      {children}
    </div>
  );
}

export function ColorSplitButton({ editor, disabled, kind }: { editor: Editor; disabled: boolean; kind: Kind }) {
  const k = KIND[kind];
  const Icon = k.icon;
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [last, setLast] = useStoredColor(`notes-last-${kind}-color`, k.fallback);
  const [recent, addRecent] = useRecentColors(`notes-recent-${kind}-colors`);
  const current = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      kind === "text"
        ? hexColor(e.getAttributes("textStyle").color)
        : e.isActive("highlight")
          ? (hexColor(e.getAttributes("highlight").color) ?? DEFAULT_HIGHLIGHT)
          : null,
  });

  const apply = (color: string | null, { remember = true, isCustom = false } = {}) => {
    const chain = editor.chain().focus();
    if (kind === "text") (color ? chain.setColor(color) : chain.unsetColor()).run();
    else (color ? chain.setHighlight({ color }) : chain.unsetHighlight()).run();
    if (color && remember) setLast(color);
    if (color && isCustom) addRecent(color);
    setOpen(false);
    setCustom(false);
  };
  const pick = (c: NamedColor) => apply(c.value);

  return (
    <div className="flex items-center">
      <TipButton label={`${k.title} (${last})`} disabled={disabled} onClick={() => apply(last)} className="w-7 flex-col gap-0 rounded-r-none">
        <Icon className="size-4" />
        <span className="-mt-0.5 h-1 w-4 rounded-full border border-black/10" style={{ backgroundColor: last }} />
      </TipButton>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setCustom(false);
        }}
      >
        <TipButton label={`${k.title} menu`} disabled={disabled} asPopoverTrigger className="w-4 rounded-l-none">
          <ChevronDown className="size-3" />
        </TipButton>
        <PopoverContent align="start" className="w-auto p-2.5" onOpenAutoFocus={(e) => e.preventDefault()}>
          {custom ? (
            <CustomColorPicker
              title={k.title}
              initial={current ?? last}
              onCancel={() => setCustom(false)}
              onApply={(c) => apply(c, { isCustom: true })}
            />
          ) : (
            <div className="space-y-3" role="group" aria-label={`${k.title} palette`}>
              <button
                type="button"
                onClick={() => apply(null, { remember: false })}
                className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted"
              >
                {kind === "text" ? (
                  <span className="size-[18px] rounded-[3px] border bg-foreground" aria-hidden />
                ) : (
                  <X className="size-[18px] text-muted-foreground" />
                )}
                {k.noneLabel}
                {current === null && <Check className="ml-auto size-4 text-brand" />}
              </button>

              {kind === "text" ? (
                <>
                  <Section title="Theme colors">
                    <div className="space-y-[3px]">
                      {THEME_GRID.map((row, r) => (
                        <div key={r} className={cn("flex gap-[3px]", r === 0 && "mb-1.5")}>
                          {row.map((c) => (
                            <Swatch key={c.value + r} color={c.value} label={`${k.title}: ${c.name}`} selected={current === c.value} onPick={() => pick(c)} />
                          ))}
                        </div>
                      ))}
                    </div>
                  </Section>
                  <Section title="Standard colors">
                    <div className="flex gap-[3px]">
                      {STANDARD_COLORS.map((c) => (
                        <Swatch key={c.value} color={c.value} label={`${k.title}: ${c.name}`} selected={current === c.value} onPick={() => pick(c)} />
                      ))}
                    </div>
                  </Section>
                </>
              ) : (
                <Section title="Highlight colors">
                  <div className="grid grid-cols-5 gap-1.5">
                    {HIGHLIGHT_COLORS.map((c) => (
                      <Swatch key={c.value} large color={c.value} label={`${k.title}: ${c.name}`} selected={current === c.value} onPick={() => pick(c)} />
                    ))}
                  </div>
                </Section>
              )}

              {recent.length > 0 && (
                <Section title="Recent colors">
                  <div className="flex gap-[3px]">
                    {recent.map((c) => (
                      <Swatch key={c} color={c} label={`${k.title}: ${c}`} selected={current === c} onPick={() => apply(c)} />
                    ))}
                  </div>
                </Section>
              )}

              <button
                type="button"
                onClick={() => setCustom(true)}
                className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted"
              >
                <span
                  className="size-[18px] rounded-full"
                  style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
                  aria-hidden
                />
                More colors…
              </button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

// ─── Custom colour (spectrum + hue + hex + eyedropper) ───────────────────────
type HSV = { h: number; s: number; v: number };

function hexToHsv(hex: string): HSV {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

function hsvToHex({ h, s, v }: HSV) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return `#${[f(5), f(3), f(1)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** Drag handler for a 1D/2D area: reports x/y in 0..1. */
function useDrag(onMove: (x: number, y: number) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const handle = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    onMove(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
  };
  return {
    ref,
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      handle(e);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) handle(e);
    },
  };
}

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

function CustomColorPicker({ title, initial, onApply, onCancel }: { title: string; initial: string; onApply: (c: string) => void; onCancel: () => void }) {
  const [hsv, setHsv] = useState<HSV>(() => hexToHsv(initial));
  const hex = hsvToHex(hsv);
  // While typing in the hex box its text wins; otherwise it shows the picked colour.
  const [draft, setDraft] = useState<string | null>(null);
  const sv = useDrag((x, y) => setHsv((p) => ({ ...p, s: x, v: 1 - y })));
  const hue = useDrag((x) => setHsv((p) => ({ ...p, h: x * 359.9 })));
  const EyeDropper = typeof window !== "undefined" ? (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper : undefined;

  const nudge = (key: string, axis: "s" | "v" | "h") => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[key];
    if (!d) return false;
    setHsv((p) => ({ ...p, [axis]: axis === "h" ? (p.h + d * 5 + 360) % 360 : Math.min(1, Math.max(0, p[axis] + d * 0.02)) }));
    return true;
  };

  return (
    <div className="w-60 space-y-3" role="group" aria-label={`Custom ${title.toLowerCase()}`}>
      <p className="text-sm font-medium">Custom {title.toLowerCase()}</p>
      <div
        {...sv}
        role="slider"
        aria-label="Saturation and brightness"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.v * 100)}
        aria-valuetext={hex}
        tabIndex={0}
        onKeyDown={(e) => {
          const axis = e.key === "ArrowLeft" || e.key === "ArrowRight" ? "s" : "v";
          if (nudge(e.key, axis)) e.preventDefault();
        }}
        className="relative h-36 cursor-crosshair touch-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}
      >
        <span
          className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex }}
        />
      </div>
      <div
        {...hue}
        role="slider"
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        tabIndex={0}
        onKeyDown={(e) => nudge(e.key, "h") && e.preventDefault()}
        className="relative h-3 cursor-pointer touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
      >
        <span
          className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
          style={{ left: `${(hsv.h / 360) * 100}%`, backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
        />
      </div>
      <div className="flex items-center gap-2">
        <div className="flex h-8 w-12 overflow-hidden rounded-md border" title="New / current">
          <span className="flex-1" style={{ backgroundColor: hex }} />
          <span className="flex-1" style={{ backgroundColor: initial }} />
        </div>
        <input
          aria-label="Hex color"
          value={draft ?? hex}
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            setDraft(e.target.value);
            const c = hexColor(e.target.value);
            if (c) setHsv(hexToHsv(c));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onApply(hexColor(draft) ?? hex);
              setDraft(null);
            }
          }}
          spellCheck={false}
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 font-mono text-sm uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {EyeDropper && (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Pick a color from the screen"
            title="Pick a color from the screen"
            onClick={async () => {
              try {
                const res = await new EyeDropper().open();
                const c = hexColor(res.sRGBHex);
                if (c) setHsv(hexToHsv(c));
              } catch {
                /* cancelled */
              }
            }}
          >
            <Pipette />
          </Button>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Back
        </Button>
        <Button type="button" size="sm" onClick={() => onApply(hex)}>
          Apply
        </Button>
      </div>
    </div>
  );
}
