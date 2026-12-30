"use client";

import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

// Presentational: the one filter bar of the portal's lists, inside the list's card: the search first, then a
// labelled dropdown per filter (`FilterSelect`), then what is only on or off (`CheckFilter`). Filtering happens in the
// container; these only show and report the choice.

/** The box a labelled control of a filter bar sits in. */
export const filterBox =
  "inline-flex min-h-[40px] items-center gap-2 rounded-[10px] border bg-card px-3 text-sm pointer-coarse:min-h-11";

/** A control inside a `filterBox`. */
export const filterControl = "min-h-9 cursor-pointer border-0 bg-transparent font-semibold outline-none pointer-coarse:min-h-11";

/** The bar itself, at the top of a list's card (`cardVariants({ size: "flush" })`); `bare` where its box pads already. */
export function FilterBar({ children, bare = false, className }: { children: React.ReactNode; bare?: boolean; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2.5", !bare && "px-[18px] pt-4 pb-3.5", className)}>{children}</div>
  );
}

/** A search box in a filter bar. */
export function SearchFilter({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Where the bar is opened to type in it. */
  autoFocus?: boolean;
}) {
  return (
    <label className={cn(filterBox, "min-w-0 flex-[1_1_220px] text-muted-foreground sm:max-w-[320px]")}>
      <Search aria-hidden className="size-4 flex-none" />
      <input
        type="search"
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
        className="min-h-9 w-full min-w-0 bg-transparent text-foreground outline-none pointer-coarse:min-h-11"
      />
    </label>
  );
}

/**
 * One filter of a list: a labelled dropdown, with how many each option keeps where the list knows it. Every filter
 * that picks one of several values is one of these, however few the values.
 */
export function FilterSelect<V extends string>({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: V;
  onChange: (value: V) => void;
  options: { value: V; label: string; count?: number }[];
}) {
  return (
    <div className={cn(filterBox, "max-w-full")}>
      <span aria-hidden className="text-muted-foreground">
        {label}
      </span>
      <select
        id={id}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value as V)}
        className={cn(filterControl, "field-sizing-content min-w-0 max-w-[260px] truncate pointer-coarse:min-w-11")}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.count === undefined ? option.label : `${option.label} (${option.count})`}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A checkbox filter ("Solo con retraso"). */
export function CheckFilter({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-[18px] accent-primary"
      />
      {label}
    </label>
  );
}
