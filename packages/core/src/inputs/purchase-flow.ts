import { z } from "zod";
import { PURCHASE_FLOW_STAGES, PURCHASE_KINDS } from "../contract";
import { oneOf, orNull } from "./fields";

// What narrows ../purchase-flow's list, as a URL carries it: "all", "" or
// nothing is every stage or kind; anything else not listed is `invalid_input`.

export const purchaseFlowSchema = z.object({
  stage: orNull(oneOf(["all", ...PURCHASE_FLOW_STAGES])),
  kind: orNull(oneOf(["all", ...PURCHASE_KINDS])),
  // Never refused: anything but true, "1" or "true" is all of them.
  late: z
    .unknown()
    .optional()
    .transform((late) => late === true || late === "1" || late === "true"),
});
