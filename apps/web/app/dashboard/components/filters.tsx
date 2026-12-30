"use client";

import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

// Presentational: the one filter bar of the portal's lists, inside the list's card: the search first, then which
// group is shown (`Segmented`), then the labelled selects (`FilterSelect`), then what is only on or off
// (`CheckFilter`). Filtering happens in the container; these only show and report the choice.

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

type Option<K extends string> = { key: K; label: string; count?: number };

/**
 * `Segmented`, and a `FilterSelect` in its place on a phone: for the options that don't fit one row there, on a page
 * with more filters than that one.
 */
export function SegmentedOrSelect<K extends string>({
  id,
  ...props
}: {
  id: string;
  label: string;
  value: K;
  options: Option<K>[];
  onChange: (key: K) => void;
}) {
  return (
    <>
      <Segmented {...props} className="max-sm:hidden" />
      <FilterSelect
        id={id}
        label={props.label}
        value={props.value}
        onChange={(value) => props.onChange(value as K)}
        options={props.options.map((o) => ({ value: o.key, label: o.count === undefined ? o.label : `${o.label} (${o.count})` }))}
        className="sm:hidden"
      />
    </>
  );
}

/** A row of mutually exclusive buttons: which group of the list is shown, or how it is grouped. */
export function Segmented<K extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: K;
  options: Option<K>[];
  onChange: (key: K) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("strip-x relative inline-flex max-w-full gap-0.5 rounded-[10px] border bg-raise p-[3px]", className)}
    >
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={value === option.key}
          onClick={() => onChange(option.key)}
          className="inline-flex min-h-[34px] flex-none cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11 aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:text-foreground aria-pressed:shadow-card"
        >
          {option.label}
          {option.count !== undefined && <span className="num text-muted-foreground">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A labelled native select inside a filter pill. */
export function FilterSelect({
  id,
  label,
  value,
  onChange,
  options,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  className?: string;
}) {
  return (
    <div className={cn(filterBox, "max-w-full", className)}>
      <span aria-hidden className="text-muted-foreground">
        {label}
      </span>
      <select id={id} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className={cn(filterControl, "min-w-0 max-w-[260px] truncate pointer-coarse:min-w-11")}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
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
