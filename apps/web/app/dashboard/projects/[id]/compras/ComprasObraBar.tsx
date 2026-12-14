"use client";

// Container for the obra picker on top of the project's Compras views (the
// one list, the offers to approve): another obra opens on the same view.

import { useRouter } from "next/navigation";
import ObraPicker from "../../components/ObraPicker";
import type { ObraOption } from "../../components/obra-options";
import { offersViewHref, purchasesHref } from "../components/purchasing/links";

export default function ComprasObraBar({ projectId, options, offers = false }: { projectId: string; options: ObraOption[]; offers?: boolean }) {
  const router = useRouter();
  return (
    <ObraPicker
      // On a phone the layout's gap is enough.
      className="sm:mb-[18px]"
      options={options}
      currentId={projectId}
      onSelect={(id) => router.push(offers ? offersViewHref(id) : purchasesHref(id))}
    />
  );
}
