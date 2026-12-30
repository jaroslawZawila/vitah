"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Presentational: a value that is picked or not (oficios, EPIs, chapters): several at once (`aria-pressed`). */
export default function ToggleChip({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-full border bg-card px-3 text-sm font-semibold text-muted-foreground transition-colors hover:border-primary pointer-coarse:min-h-11",
        on && "border-primary bg-brand-soft text-brand-ink",
      )}
    >
      {children}
    </button>
  );
}
