import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Presentational: the top of every page. The title is the page's name in the menu, or the record's own name; the
 * section is not repeated (the strip above says it, and the phone's top bar). A record's page says what it is and
 * its code in `eyebrow` ("Factura", "PED-049") and leads with its way back (`back`, a BackLink). `status` goes
 * beside the title; `description` is one line on what the page is for; `actions` are on the right, the main one last.
 */
export default function PageHeader({
  back,
  eyebrow,
  title,
  titleId,
  status,
  description,
  actions,
  tabsFollow = false,
}: {
  back?: ReactNode;
  eyebrow?: ReactNode;
  title: ReactNode;
  /** For a form or section named by it (`aria-labelledby`). */
  titleId?: string;
  status?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /**
   * The page's own tabs come next: on a phone they go straight after the title and the actions after them. The
   * header box gives way (`contents`), so it must sit in a flex column whose tabs take `max-sm:-order-1`.
   */
  tabsFollow?: boolean;
}) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-x-8 gap-y-3.5", tabsFollow && "max-sm:contents")}>
      <div
        className={cn(
          "flex min-w-0 flex-col gap-1.5",
          // A long title wraps in its own column; the actions stay on the right.
          Boolean(actions) && "sm:flex-1 sm:basis-80",
          tabsFollow && "max-sm:-order-1",
        )}
      >
        {back}
        {eyebrow && <div className="eyebrow flex flex-wrap items-center gap-x-2.5 gap-y-1">{eyebrow}</div>}
        <div className="relative flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <h1 id={titleId} className="wrap-anywhere">
            {title}
          </h1>
          {status}
        </div>
        {description && <div className="max-w-[80ch] text-sm text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 max-sm:w-full print:hidden">{actions}</div>}
    </header>
  );
}
