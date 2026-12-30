// The underlined tabs under a page's title (Obra, Presupuesto, a company's ficha), written once.

/**
 * The row of tabs. Its rule is drawn inside it (a shadow, not a border), so the current tab's underline covers it
 * without a pixel leaving the strip, which would make it scroll up and down.
 */
export const tabStrip = "strip-x relative -mx-1 flex gap-0.5 px-1 shadow-[inset_0_-1px_0_var(--border)]";

/** A tab in it. */
export const tabItem =
  "inline-flex min-h-11 flex-none items-center gap-1.5 border-b-2 border-transparent px-3.5 text-sm font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground";

/** Added to the one the user is on. */
export const tabCurrent = "border-primary text-foreground";
