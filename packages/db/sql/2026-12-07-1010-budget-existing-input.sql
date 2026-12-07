-- CV-06: a budget's AI first draft may start from an existing budget (PDF, Excel or BC3 with prices), which it
-- copies into Rev.0 instead of estimating. That document is a fifth kind of budget input, 'existing'.
--
-- Run it BEFORE the code: the new code may register an 'existing' input, which the old constraint refuses.
-- The old code never writes the new value, so it keeps working on the new constraint.

-- Never queue the portal behind this file: if a lock is not free in 5 s it fails, whole, and is run again.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "project_documents" DROP CONSTRAINT IF EXISTS "project_documents_budget_input_check";
ALTER TABLE "project_documents" ADD CONSTRAINT "project_documents_budget_input_check"
  CHECK (budget_input IN ('plans', 'basic', 'execution', 'measurements', 'existing')) NOT VALID;
ALTER TABLE "project_documents" VALIDATE CONSTRAINT "project_documents_budget_input_check";
