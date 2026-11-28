import { z } from "zod";
import { SALES_CONTRACT_FILE_KINDS } from "../contract";
import { oneOf, optionalText, uploadedFile } from "./fields";

// The bodies of ../contracts' writes. The file's type is checked there, by its bytes.

/** A file of the contract: a Word version (.docx), the signed copy (PDF) or an annex (PDF). */
export const contractFileSchema = z.object({
  kind: oneOf(SALES_CONTRACT_FILE_KINDS),
  file: uploadedFile,
  note: optionalText(500),
});

/** Both signatures confirmed on the signed copy. */
export const contractSignedSchema = z.object({
  companySigned: z.literal(true, { error: "missing_fields" }),
  clientSigned: z.literal(true, { error: "missing_fields" }),
});

/** POST /api/v1/sales/contracts/:contractId/files (multipart). */
export type ContractFileInput = z.input<typeof contractFileSchema>;
/** POST /api/v1/sales/contracts/:contractId/signed. */
export type ContractSignedInput = z.input<typeof contractSignedSchema>;
