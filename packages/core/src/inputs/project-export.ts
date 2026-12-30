import { z } from "zod";

// Which part of a project's download is asked for (../project-export), as a
// URL carries it. Missing: the first part, without the deleted records.

export const projectExportSchema = z.object({
  part: z.coerce.number({ error: "invalid_input" }).int({ error: "invalid_input" }).min(1, { error: "invalid_input" }).default(1),
  deleted: z
    .enum(["0", "1"], { error: "invalid_input" })
    .default("0")
    .transform((value) => value === "1"),
});
