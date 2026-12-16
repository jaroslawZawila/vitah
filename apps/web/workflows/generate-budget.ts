import { FatalError } from "workflow";
import {
  extractProject,
  failGeneration,
  failureOf,
  forgetInputFiles,
  generateGroup,
  GenerationStopped,
  isFinal,
  prepareInputs,
  saveDraft,
} from "@repo/core/budget-pipeline";

// ─── Drafting a budget with the AI ────────────────────────────────────────────
// The durable run behind "Generar el borrador" (features/budget/TECH_DESIGN.md
// §6.2). Each step is one function of @repo/core's pipeline, which stores its
// result: a retried step returns at once. Claude's rate limits and outages
// are retried (the default 3 times); a refusal, a cut-off or malformed answer,
// or a cancel stop the run. Whatever ends it, the generation row says how.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Runs a pipeline step. A failure no retry will fix is recorded on the
 * generation there and then (a cancel needs nothing), and ends the run.
 */
async function attempt<T>(generationId: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isFinal(error)) throw error;
    if (!(error instanceof GenerationStopped)) {
      const { code, message } = failureOf(error);
      await failGeneration(generationId, code, message);
    }
    throw new FatalError(error instanceof Error ? error.message : String(error));
  }
}

async function prepare(generationId: string) {
  "use step";
  return attempt(generationId, () => prepareInputs(generationId));
}

async function extract(generationId: string) {
  "use step";
  await attempt(generationId, () => extractProject(generationId));
}

async function group(generationId: string, index: number) {
  "use step";
  await attempt(generationId, () => generateGroup(generationId, index));
}

async function save(generationId: string) {
  "use step";
  await attempt(generationId, () => saveDraft(generationId));
}

/** Deletes the copies Claude's Files API holds of the documents read (retried like any step). */
async function forget(generationId: string) {
  "use step";
  await forgetInputFiles(generationId);
}

/** Whatever else ended the run (retries spent): unless it was already recorded or cancelled. */
async function fail(generationId: string, message: string) {
  "use step";
  await failGeneration(generationId, "unexpected", message);
}

export async function generateBudget(generationId: string) {
  "use workflow";
  try {
    // A step 0 recorded by an older deployment returned nothing: it shared a prefix.
    const prepared: { sharedPrefix: boolean } | undefined = await prepare(generationId);
    const sharedPrefix = prepared?.sharedPrefix ?? true;
    await extract(generationId);
    // The first group writes the prompt cache the others then read; parts that share nothing (placing a
    // read budget's lines) all run at once.
    if (sharedPrefix) await group(generationId, 0);
    await Promise.all((sharedPrefix ? [1, 2, 3] : [0, 1, 2, 3]).map((index) => group(generationId, index)));
    await save(generationId);
  } catch (error) {
    await fail(generationId, error instanceof Error ? error.message : String(error));
  } finally {
    // However it ended. Should the Files API stay down past the retries, the run still lists them (`state.uploads`).
    await forget(generationId).catch(() => undefined);
  }
}
