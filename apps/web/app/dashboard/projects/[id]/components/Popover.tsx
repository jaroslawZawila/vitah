"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Presentational: a panel anchored under its trigger (the price base picker,
 * a line's menu, a person's tile). Closes on Escape or a click outside; the focus it
 * held goes back to its trigger (the `aria-expanded` element beside it).
 */
export default function Popover({
  open,
  onClose,
  className,
  label,
  children,
}: {
  open: boolean;
  onClose: () => void;
  className?: string;
  label: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.parentElement?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open, onClose]);
  useEffect(() => {
    if (!open) return;
    const anchor = ref.current?.parentElement;
    return () => {
      // Lost with the panel, unless something else has taken it. Never scrolling: a click elsewhere closes it too.
      if (document.activeElement === document.body) anchor?.querySelector<HTMLElement>("[aria-expanded]")?.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      className={cn("absolute top-full right-0 z-20 mt-1.5 flex flex-col rounded-[14px] border bg-popover shadow-modal", className)}
    >
      {children}
    </div>
  );
}
