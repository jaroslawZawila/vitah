"use client";

// Container for the strip on top of every tab of a project: its code, client, address and stage, and the switch to
// another project, which opens on the same tab. The tabs' own headers don't repeat any of it.

import { useRouter } from "next/navigation";
import ObraPicker from "../../components/ObraPicker";
import type { ObraOption } from "../../components/obra-options";
import { sameTabHref } from "./same-tab";

export default function ProjectStrip({ projectId, options }: { projectId: string; options: ObraOption[] }) {
  const router = useRouter();
  // A project that isn't there: its page says so.
  if (!options.some((o) => o.id === projectId)) return null;
  return (
    <ObraPicker
      className="print:hidden"
      options={options}
      currentId={projectId}
      onSelect={(id) => {
        const { pathname, search } = window.location;
        router.push(sameTabHref(pathname, new URLSearchParams(search).get("vista"), id));
      }}
    />
  );
}
