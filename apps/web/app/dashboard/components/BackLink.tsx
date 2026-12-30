"use client";

// "← Volver a Facturas", "← Volver al pedido": the way back above a page below a list. It always names where it
// goes. A page opened from several places (an order from the project's Compras, the company-wide list or a supplier's
// page) goes back to the one it was opened from, with the filters it had; opened straight from a URL or a new tab, to
// `href`, the page's parent. Forms are passed over: back from an order just saved is its list, not its form.
// Its `data-back-link` hides the project layout's "Volver a Proyectos": one way back.

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { backLinkClass } from "./back-link-class";
import { backPlaceOf, type BackPlace } from "./back-place";

type Visit = { path: string; url: string };

// The portal pages visited in this tab, oldest first, each once: coming back to one drops those after it.
const MAX_VISITED = 50;
let visits: readonly Visit[] = [];
// Whether the page on screen was opened from the one before it, so the browser's own back leads there too
// (and restores its scroll).
let direct = false;
const listeners = new Set<() => void>();

const lastVisitTo = (path: string) => visits.findIndex((v) => v.path === path);

function record(path: string, search: string) {
  const visit = { path, url: search ? `${path}?${search}` : path };
  const top = visits.at(-1);
  if (top?.path === path) {
    if (top.url === visit.url) return;
    visits = [...visits.slice(0, -1), visit];
    direct = false;
  } else {
    const seen = lastVisitTo(path);
    direct = seen === -1;
    visits = [...(direct ? visits : visits.slice(0, seen)), visit].slice(-MAX_VISITED);
  }
  for (const listener of listeners) listener();
}

/** Records the portal's client-side navigations; mounted once by the dashboard layout. */
export function NavigationTracker() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => record(pathname, search), [pathname, search]);
  return null;
}

/** For tests: forget the visits. */
export const resetVisited = () => {
  visits = [];
  direct = false;
};

/** The last page before `pathname` that is somewhere to go back to (never a form). */
function previousVisit(pathname: string): Visit | null {
  const at = lastVisitTo(pathname);
  const before = at === -1 ? visits : visits.slice(0, at);
  return before.filter((v) => backPlaceOf(v.path) !== null).at(-1) ?? null;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** "Volver a Facturas", "Volver al pedido"; just "Volver" for an address with no name. */
function useBackLabel() {
  const t = useTranslations("navigation");
  const sidebar = useTranslations("sidebar");
  const topbar = useTranslations("topbar.titles");
  return (place: BackPlace) => {
    if (!place) return t("back");
    if ("record" in place) return t(`to.${place.record}`);
    return t("backTo", { place: "part" in place ? sidebar(place.part) : topbar(place.title) });
  };
}

export default function BackLink({ href, className }: { href: string; className?: string }) {
  const label = useBackLabel();
  const pathname = usePathname();
  const parent = href.split("?")[0]!;
  const visited = useSyncExternalStore(
    subscribe,
    () => previousVisit(pathname),
    () => null,
  );
  // A view of the same page (`?vista=…`) goes back to that page, wherever it was opened from.
  const previous = parent === pathname ? null : visited;

  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    // Ctrl/⌘-click and the like open the link in a new tab as usual.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!previous || !direct || visits.at(-2) !== previous) return;
    event.preventDefault();
    // What router.back() does; the app router restores the page, its scroll too, on popstate.
    window.history.back();
  }

  return (
    <Link href={previous?.url ?? href} onClick={onClick} data-back-link className={cn(backLinkClass, className)}>
      ← {label(backPlaceOf(previous?.path ?? parent))}
    </Link>
  );
}
