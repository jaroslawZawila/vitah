"use client";

// Presentational: a hito's history (Historial), in words, with the PDF each
// entry names. HitoScreen passes the events and how to link a file.

import { useTranslations } from "next-intl";
import type {
  HitoEvent,
  HitoFileFacts,
  HitoFileKind,
  HitoPaymentFacts,
} from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { touchLink } from "../../../../components/touch";
import { cardHead, muted, textLink } from "./classes";
import { useObraFormat } from "./format";

/** The link to a PDF of the history: the one an event uploaded or removed, or (`previous`) the one it replaced. */
export type HitoEventFileUrl = (kind: HitoFileKind, eventId: string, previous?: boolean) => string;

/** One entry of the history in words, with its figures. */
function HitoEventText({ event }: { event: HitoEvent }) {
  const t = useTranslations("obra.hito.history");
  const f = useObraFormat();
  const file = (facts: HitoFileFacts) => ({
    date: f.date(facts.date),
    size: facts.sizeBytes === null ? "—" : f.fileSize(facts.sizeBytes),
  });
  const payment = (facts: HitoPaymentFacts) => ({
    date: f.date(facts.paidOn),
    amount: facts.amountCents === null ? "—" : f.money(facts.amountCents),
  });

  switch (event.action) {
    case "acta_uploaded":
    case "invoice_uploaded": {
      const kind = event.action === "acta_uploaded" ? "acta" : "invoice";
      const { previous } = event.detail;
      if (!previous) return t(`${kind}Uploaded`, file(event.detail));
      const was = file(previous);
      return t(`${kind}Replaced`, { ...file(event.detail), previousDate: was.date, previousSize: was.size });
    }
    case "acta_removed":
      return t("actaRemoved", file(event.detail));
    case "invoice_removed":
      return t("invoiceRemoved", file(event.detail));
    case "payment_registered": {
      const { previous } = event.detail;
      if (!previous) return t("paymentRegistered", payment(event.detail));
      const was = payment(previous);
      return t("paymentCorrected", { ...payment(event.detail), previousDate: was.date, previousAmount: was.amount });
    }
    case "payment_cancelled":
      return t("paymentCancelled", payment(event.detail));
    case "invoice_requested":
      return t(`requested.${event.detail.source}`);
    case "invoice_request_withdrawn":
      return t("requestWithdrawn");
  }
}

/** The entries that name a PDF. */
const FILE_ACTIONS = new Set<HitoEvent["action"]>(["acta_uploaded", "acta_removed", "invoice_uploaded", "invoice_removed"]);

/** The PDFs an entry names, to download: the one it uploaded or removed, and the one an upload replaced. */
function HitoEventFiles({ event, fileUrl }: { event: HitoEvent; fileUrl: HitoEventFileUrl }) {
  const t = useTranslations("obra.hito.history");
  if (!FILE_ACTIONS.has(event.action)) return null;
  const kind: HitoFileKind = event.action.startsWith("acta") ? "acta" : "invoice";
  const uploaded = event.action === "acta_uploaded" || event.action === "invoice_uploaded" ? event : null;
  const link = cn(textLink, touchLink);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <a href={fileUrl(kind, event.id)} download className={link}>
        {t("download")}
      </a>
      {uploaded?.current && <Badge variant="outline">{t("current")}</Badge>}
      {uploaded?.detail.previous && (
        <a href={fileUrl(kind, event.id, true)} download className={link}>
          {t("downloadPrevious")}
        </a>
      )}
    </span>
  );
}

/**
 * Every acta, invoice and payment registered, corrected or cancelled on the
 * hito, and each time it went on Ventas' list to invoice or back to «Pendiente», newest first, with who did it, and every PDF it ever had to download
 * (the current one marked). Staff only: the client's app has no such history.
 */
export function HitoHistory({ events, fileUrl }: { events: HitoEvent[]; fileUrl: HitoEventFileUrl }) {
  const t = useTranslations("obra.hito.history");
  const f = useObraFormat();
  return (
    <section className={cardVariants()} aria-labelledby="hito-history-title">
      <div className={cardHead}>
        <h2 id="hito-history-title">{t("title")}</h2>
        <span className={muted}>{t("hint")}</span>
      </div>
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="m-0 list-none p-0" aria-labelledby="hito-history-title">
          {events.map((event) => (
            <li
              key={event.id}
              className="grid gap-x-4 gap-y-0.5 border-b py-2.5 text-sm last:border-b-0 sm:grid-cols-[150px_minmax(0,1fr)]"
            >
              <time dateTime={event.at} className="num text-meta text-muted-foreground">
                {f.dateTime(event.at)}
              </time>
              <div className="flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere]">
                <span>
                  <HitoEventText event={event} />
                  {event.userName && <span className="text-muted-foreground"> · {event.userName}</span>}
                </span>
                <HitoEventFiles event={event} fileUrl={fileUrl} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
