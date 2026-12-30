"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import type { BudgetChapter, BudgetLine, BudgetRevision } from "@repo/core/contract";
import { textMatcher } from "@repo/core/format";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { FilterBar, FilterSelect, SearchFilter } from "../../../../components/filters";
import { codeChip, muted } from "../obra/classes";
import { useObraFormat } from "../obra/format";
import LineTable, { type LineOps, type MenuItem } from "./LineTable";
import PriceBaseButton from "./PriceBasePicker";
import SaveOnBlur from "./SaveOnBlur";

/** The line operations, and what only a chapter's lines offer. */
export type LineHandlers = LineOps & {
  onRename: (chapter: BudgetChapter, name: string) => void;
  onNote: (chapter: BudgetChapter, note: string) => void;
  onDuplicate: (chapter: BudgetChapter, line: BudgetLine) => void;
  onDeduction: (line: BudgetLine) => void;
  onAlternative: (line: BudgetLine) => void;
  onMove: (chapter: BudgetChapter, line: BudgetLine) => void;
};

type Filter = "all" | "estimated" | "noted";

/**
 * Presentational: one chapter's lines beside the list of the twenty; the
 * options have their own tab. `handlers` are set on a draft the caller may edit.
 */
export default function LinesView({
  revision,
  code,
  hrefOf,
  optionsHref,
  handlers,
}: {
  revision: BudgetRevision;
  code: string;
  hrefOf: (code: string) => string;
  optionsHref: string;
  handlers?: LineHandlers;
}) {
  const t = useTranslations("budget.lines");
  const f = useObraFormat();
  const [filter, setFilter] = useState<Filter>("all");
  // What was typed, for the chapter it was typed in, and the lines it hid then: one added or edited since stays in sight.
  const [search, setSearch] = useState<{ chapterId: string; query: string; hidden: ReadonlySet<string> } | null>(null);
  const chapter = revision.chapters.find((c) => c.code === code) ?? revision.chapters[0]!;
  const searched = search?.chapterId === chapter.id ? search : null;
  function searchFor(query: string) {
    const matches = textMatcher(query);
    setSearch({ chapterId: chapter.id, query, hidden: new Set(chapter.lines.filter((l) => !matches(l.code, l.description)).map((l) => l.id)) });
  }
  const { computed, perM2Cents } = chapter;
  const editable = handlers && !computed;
  const average = revision.ratios[chapter.code];
  const offAverage = revision.checks.some((c) => c.kind === "ratio" && c.chapterCode === chapter.code);
  const shown = chapter.lines.filter(
    (l) =>
      (filter === "estimated" ? l.source === "estimated" : filter === "noted" ? Boolean(l.note) : true) &&
      !searched?.hidden.has(l.id),
  );
  const counts: Record<Filter, number> = {
    all: chapter.lines.length,
    estimated: chapter.lines.filter((l) => l.source === "estimated").length,
    noted: chapter.lines.filter((l) => l.note).length,
  };
  const menuFor = (line: BudgetLine): MenuItem[] =>
    handlers
      ? [
          { label: t("edit"), onSelect: () => handlers.onEdit(chapter, line) },
          { label: t("duplicate"), onSelect: () => handlers.onDuplicate(chapter, line) },
          { label: t("deduction"), onSelect: () => handlers.onDeduction(line) },
          { label: t("alternative"), onSelect: () => handlers.onAlternative(line) },
          { label: t("move"), onSelect: () => handlers.onMove(chapter, line) },
          { label: t("delete"), onSelect: () => handlers.onDelete(line), destructive: true },
        ]
      : [];

  return (
    <div className="flex flex-col gap-4.5 xl:flex-row xl:items-start">
      <nav aria-label={t("chapters")} className={cn(cardVariants(), "gap-0.5 p-2.5 xl:w-[240px] xl:flex-none")}>
        <span className="eyebrow px-2.5 pt-1.5 pb-2">{t("chapters")}</span>
        <div className="strip-x relative flex gap-1 md:flex-wrap xl:flex-col xl:flex-nowrap xl:overflow-visible">
          {revision.chapters.map((c) => (
            <Link
              key={c.id}
              href={hrefOf(c.code)}
              aria-current={c.code === chapter.code ? "page" : undefined}
              className={cn(
                "grid min-h-10 flex-none grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-2 rounded-[9px] border-l-[3px] pointer-coarse:min-h-11 border-transparent px-2.5 text-sm hover:bg-raise xl:flex-auto",
                c.code === chapter.code && "border-l-primary bg-brand-soft font-semibold",
              )}
            >
              <span className="num text-muted-foreground">{c.code}</span>
              <span className="hidden truncate xl:block">{c.name}</span>
              <span className="num hidden text-xs text-muted-foreground xl:block">{f.money(c.totalCents)}</span>
            </Link>
          ))}
          <span className="my-1.5 hidden border-t xl:block" />
          <Link href={optionsHref} className="grid min-h-10 flex-none grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-2 rounded-[9px] px-2.5 pointer-coarse:min-h-11 text-sm hover:bg-raise xl:flex-auto">
            <span className="num text-muted-foreground">OP</span>
            <span className="hidden truncate xl:block">{t("options")}</span>
            <span className="num hidden text-xs text-muted-foreground xl:block">{revision.options.length}</span>
          </Link>
        </div>
      </nav>

      <section className={cn(cardVariants(), "min-w-0 flex-1")} aria-labelledby="chapter-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center gap-2.5">
              <span className={codeChip}>{chapter.code}</span>
              {editable ? (
                <SaveOnBlur key={chapter.id + chapter.name} label={t("name")} value={chapter.name} onSave={(name) => handlers.onRename(chapter, name)} className="h-9 min-w-[260px] font-heading text-xl font-bold" />
              ) : (
                <h2 id="chapter-title">{chapter.name}</h2>
              )}
            </div>
            <p className={muted}>
              {t("stats", { count: chapter.lineCount, share: f.share(chapter.shareBp) })}
              {perM2Cents !== null && ` · ${t("perM2", { amount: f.money(perM2Cents) })}`}
              {average ? <span className={cn(offAverage && "text-warn")}> {t("average", { amount: f.money(average) })}</span> : null}
            </p>
          </div>
          <span className="num text-[22px] font-semibold">{f.money(chapter.totalCents)}</span>
        </div>

        {!computed && (
          <label className="flex flex-col gap-1.5 text-meta font-semibold text-muted-foreground">
            <span>
              {t("note")} <span className="font-normal">{t("noteHint")}</span>
            </span>
            <SaveOnBlur key={chapter.id + (chapter.pdfNote ?? "")} label={t("note")} multiline rows={2} value={chapter.pdfNote ?? ""} onSave={editable ? (note) => handlers.onNote(chapter, note) : undefined} />
          </label>
        )}

        <FilterBar bare className="justify-between">
          <SearchFilter label={t("search")} value={searched?.query ?? ""} onChange={searchFor} />
          <FilterSelect
            id="budget-lines-filter"
            label={t("filter")}
            value={filter}
            onChange={setFilter}
            options={(["all", "estimated", "noted"] as const).map((key) => ({ value: key, label: t(`filters.${key}`), count: counts[key] }))}
          />
          {editable && (
            <PriceBaseButton
              label={t("add")}
              chapter={chapter.code}
              onSearch={handlers.onSearch}
              onPick={(item) => handlers.onAddFromBase(chapter, item)}
              onFree={() => handlers.onAddFree(chapter)}
              freeLabel={t("addFree")}
            />
          )}
        </FilterBar>

        {computed && <p className={muted}>{t("computed", { pct: f.share(revision.contingencyBp) })}</p>}
        <LineTable label={`${chapter.code} ${chapter.name}`} lines={shown} onUpdate={editable ? handlers.onUpdate : undefined} menuFor={editable ? menuFor : undefined} />
        {shown.length === 0 && chapter.lines.length > 0 && <p className={cn(muted, "py-3 text-center")}>{t("noMatch")}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={muted}>{editable ? t("saveHint") : ""}</span>
          <strong className="text-sm">{t("subtotal", { code: chapter.code, amount: f.money(chapter.totalCents) })}</strong>
        </div>
      </section>
    </div>
  );
}
