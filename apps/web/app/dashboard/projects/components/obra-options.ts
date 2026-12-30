import type { ObraStage } from "@repo/core/contract";
import { textMatcher } from "@repo/core/format";

/** An obra as the pickers and the project list name it (`getObras`). */
export type ObraOption = {
  id: string;
  ref: string;
  address: string;
  clientName: string | null;
  /** Its stage, shown where the picker is the project's own strip. */
  stage?: ObraStage;
};

/** Whether an obra matches a typed search: its code, client or address. */
export function obraMatcher(query: string) {
  const matches = textMatcher(query);
  return ({ ref, clientName, address }: ObraOption) => matches(ref, clientName, address);
}
