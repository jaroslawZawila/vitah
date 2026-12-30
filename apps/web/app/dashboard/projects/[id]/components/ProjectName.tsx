import type { ObraOption } from "../../components/obra-options";

/**
 * Presentational: which project this is, one quiet line on top of every tab: its code, client and address. The tabs'
 * own headers don't repeat any of it.
 */
export default function ProjectName({ project }: { project: Pick<ObraOption, "ref" | "clientName" | "address"> }) {
  return (
    <p className="m-0 min-w-0 text-meta text-muted-foreground wrap-anywhere">
      <b className="num text-brand-ink">{project.ref}</b>
      {[project.clientName, project.address].filter(Boolean).map((part) => ` · ${part}`)}
    </p>
  );
}
