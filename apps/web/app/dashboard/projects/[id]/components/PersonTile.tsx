"use client";

import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import Popover from "./Popover";

/** What changes who the tile names: a panel under it, opened by its pencil (or by `pick` while nobody is). */
export type TileEditor = {
  /** The pencil's accessible name, and the panel's. */
  label: string;
  /** Said in place of the name while there is nobody ("Elegir cliente"). */
  pick: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  panel: React.ReactNode;
};

/** Presentational: one of the project's people on the General tab, their name and one detail beside it. */
export default function PersonTile({
  label,
  name,
  none,
  detail,
  editor,
}: {
  label: string;
  /** Null: nobody. */
  name: React.ReactNode | null;
  none: string;
  detail?: React.ReactNode;
  /** Omitted for those who only read it. */
  editor?: TileEditor;
}) {
  const toggle = () => editor?.onOpenChange(!editor.open);

  return (
    <section aria-label={label} className={cn(cardVariants(), "relative gap-0.5 pt-2.5 pb-3.5")}>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h2 className="eyebrow font-sans">{label}</h2>
        {editor && name && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="-mr-1.5 pointer-coarse:-my-2 pointer-coarse:-mr-3"
            aria-label={editor.label}
            aria-expanded={editor.open}
            onClick={toggle}
          >
            <Pencil aria-hidden />
          </Button>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm">
        {name ? (
          <span className="min-w-0 font-semibold wrap-anywhere">{name}</span>
        ) : editor ? (
          <Button type="button" variant="link" aria-expanded={editor.open} onClick={toggle}>
            {editor.pick}
          </Button>
        ) : (
          <span className="text-muted-foreground">{none}</span>
        )}
        {name && detail}
      </div>
      {editor && (
        <Popover
          open={editor.open}
          onClose={() => editor.onOpenChange(false)}
          label={name ? editor.label : editor.pick}
          className="w-full gap-3 p-4 sm:max-w-[380px]"
        >
          {editor.panel}
        </Popover>
      )}
    </section>
  );
}
