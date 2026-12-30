-- Downloading a whole project (an admin, from its General tab): one row per download started, with who, when and
-- which part, because the ZIP holds the client's and the workers' personal data. The ZIP itself is never stored.
-- Expand only: a new table, read and written only by the new code. Run it BEFORE the code: the General tab reads it
-- for admins. Safe to run twice.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "project_exports" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "project_id" text NOT NULL,
  "part" integer NOT NULL,
  "parts" integer NOT NULL,
  "includes_deleted" boolean NOT NULL,
  "files" integer NOT NULL,
  "size_bytes" bigint NOT NULL,
  "created_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "project_exports_project_id_tenant_fk"
    FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id"),
  CONSTRAINT "project_exports_part_check"
    CHECK ("part" between 1 and "parts" and "files" >= 0 and "size_bytes" >= 0)
);
CREATE INDEX IF NOT EXISTS "project_exports_project_idx" ON "project_exports" ("project_id", "created_at");
