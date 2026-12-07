"use client";

// Container for the AI's review of a quote request's folder (CV-05, «la IA solo avisa»): each PDF and e-mail's
// warnings, with «Visto» (go on as it is) and «Revisar de nuevo» (after correcting it). Never blocks anything. Those
// who keep the folder (Administración, admins) act; the others read. Re-reads the page while a review runs.

import type { PurchaseDocumentCheck } from "@repo/core/contract";
import { dismissCheckAction, recheckDocumentAction } from "../../../../actions/purchase-checks";
import { useObraAction } from "../../../projects/[id]/components/obra/useObraAction";
import { DocumentChecks, reviewing } from "../../../projects/[id]/components/purchasing/DocumentCheckViews";
import { useRefreshWhile } from "../../../projects/[id]/components/purchasing/useRefreshWhile";

export default function QuoteChecks({ checks, canManage }: { checks: PurchaseDocumentCheck[]; canManage: boolean }) {
  const review = useObraAction();
  useRefreshWhile(reviewing(checks));
  if (checks.length === 0) return null;
  return (
    <DocumentChecks
      checks={checks}
      canManage={canManage}
      pending={review.pending}
      error={review.state?.error}
      onRecheck={(check) => review.run(() => recheckDocumentAction(check.id))}
      onDismiss={(check) => review.run(() => dismissCheckAction(check.id))}
    />
  );
}
