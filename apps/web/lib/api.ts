import { CoreError, type Ctx } from "@repo/core";
import { getRequestContext } from "@repo/auth/context";
import { authenticateMobileRequest, type MobileTokenPayload } from "@repo/auth/mobile";
import { logError, newErrorId } from "./log";
import { apiJson, noContent } from "./responses";

// Shared plumbing for /api route handlers: resolve the caller, run the core
// function, and map errors to JSON `{ error: code }` responses. A handler may
// also return a ready-made `Response` (e.g. a file download). An unexpected
// error answers `{ error: "internal_error", id }`: the id is in the log line
// (lib/log.ts), for the caller to quote.

/** A file answer, with its security headers (lib/responses.ts). */
export { fileResponse } from "./responses";

const unauthorized = () => apiJson({ error: "unauthorized" }, { status: 401 });

async function respond(request: Request, handler: () => Promise<unknown>, successStatus: number) {
  try {
    const data = await handler();
    if (data instanceof Response) return data;
    if (successStatus === 204) return noContent();
    return apiJson(data, { status: successStatus });
  } catch (err) {
    if (err instanceof CoreError) {
      return apiJson({ error: err.code }, { status: err.status });
    }
    const id = newErrorId();
    logError("api.internal_error", err, { id, method: request.method, path: new URL(request.url).pathname });
    return apiJson({ error: "internal_error", id }, { status: 500 });
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Bearer calls authenticate by token (see getRequestContext); all others by cookie. */
const isBearer = (request: Request) =>
  request.headers.get("authorization")?.toLowerCase().startsWith("bearer ") ?? false;

/**
 * CSRF guard for cookie-authenticated changes: a browser always sends
 * `Origin` on a cross-origin POST/PUT/PATCH/DELETE, so one that isn't this
 * host is another site riding the staff member's session. Bearer requests
 * carry no ambient credentials and don't need it.
 */
export function isCrossSiteWrite(request: Request) {
  if (SAFE_METHODS.has(request.method) || isBearer(request)) return false;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/** /api/v1: staff, via Bearer token or session cookie. */
export async function withContext(
  request: Request,
  handler: (ctx: Ctx) => Promise<unknown>,
  successStatus = 200,
) {
  if (isCrossSiteWrite(request)) {
    return apiJson({ error: "forbidden" }, { status: 403 });
  }
  const ctx = await getRequestContext(request);
  if (!ctx) return unauthorized();
  return respond(request, () => handler(ctx), successStatus);
}

/** /api/mobile: a signed-in, still active mobile-app client. */
export async function withMobileClient(
  request: Request,
  handler: (client: MobileTokenPayload) => Promise<unknown>,
) {
  const client = await authenticateMobileRequest(request);
  if (!client) return unauthorized();
  return respond(request, () => handler(client), 200);
}

/**
 * `?projectId=`: which of the client's projects an /api/mobile call is about.
 * Builds from before clients had several projects don't send it and get the
 * default one (the newest not yet handed over).
 */
export function projectParam(request: Request): string | undefined {
  return new URL(request.url).searchParams.get("projectId") || undefined;
}

/** A paged list's query string (lib/list-query.ts). */
export { asksForPage, queryOf } from "./list-query";

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    if (body && typeof body === "object" && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  throw new CoreError("invalid_body", 400);
}

/** A JSON object body, or {} when there is none (for bodies that became optional). */
export async function readOptionalJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  return readJson(new Request(request.url, { method: "POST", body: text }));
}

export async function readForm(request: Request): Promise<Record<string, unknown>> {
  try {
    return Object.fromEntries(await request.formData());
  } catch {
    throw new CoreError("invalid_body", 400);
  }
}

/**
 * A form that carries a file: its fields as JSON in a `data` part (numbers
 * and lists keep their types) and the file, if any, in `file`. The server
 * actions and the multipart API bodies share it.
 */
export function fieldsWithFile(form: FormData): Record<string, unknown> {
  const data = form.get("data");
  let parsed: unknown = {};
  try {
    parsed = typeof data === "string" ? JSON.parse(data) : {};
  } catch {
    throw new CoreError("invalid_body", 400);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new CoreError("invalid_body", 400);
  const file = form.get("file");
  return { ...parsed, ...(file instanceof Blob ? { file } : {}) };
}

/**
 * A form that carries several files: its fields as JSON in a `data` part and the files in `files` (repeated).
 * The server actions and the multipart API bodies share it.
 */
export function fieldsWithFiles(form: FormData): {
  fields: Record<string, unknown>;
  files: Blob[];
} {
  const fields = fieldsWithFile(form);
  delete fields.file;
  return {
    fields,
    files: form
      .getAll("files")
      .filter((part): part is File => part instanceof File),
  };
}

/** A body with several files (`fieldsWithFiles`), or JSON with none; the `Idempotency-Key` header joins the fields. */
export async function readWithFiles(
  request: Request,
): Promise<{ fields: Record<string, unknown>; files: Blob[] }> {
  const key = request.headers.get("idempotency-key");
  const withKey = (fields: Record<string, unknown>) =>
    key === null ? fields : { ...fields, idempotencyKey: key };
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data"))
    return { fields: withKey(await readJson(request)), files: [] };
  try {
    const { fields, files } = fieldsWithFiles(await request.formData());
    return { fields: withKey(fields), files };
  } catch (error) {
    if (error instanceof CoreError) throw error;
    throw new CoreError("invalid_body", 400);
  }
}

/** A body that may carry a file: JSON, or multipart as `fieldsWithFile` reads it. */
export async function readWithFile(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return readJson(request);
  try {
    return fieldsWithFile(await request.formData());
  } catch (error) {
    if (error instanceof CoreError) throw error;
    throw new CoreError("invalid_body", 400);
  }
}

/**
 * The body of a POST that creates a record, with the caller's idempotency key
 * in it for core (`idempotencyKey`): the standard `Idempotency-Key` header,
 * else the body's own field, else none. Sent again with the same key, the
 * create is applied once and answers what it answered first
 * (packages/core/src/idempotency.ts). `read` is `readWithFile` for a body that
 * may carry a file.
 */
export async function readCreate(request: Request, read: (request: Request) => Promise<Record<string, unknown>> = readJson) {
  const body = await read(request);
  const key = request.headers.get("idempotency-key");
  return key === null ? body : { ...body, idempotencyKey: key };
}
