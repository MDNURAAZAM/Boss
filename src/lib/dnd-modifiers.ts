import type { Modifier } from "@dnd-kit/core";

/** Locks dragging to the vertical axis (avoids pulling in @dnd-kit/modifiers). */
export const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });
