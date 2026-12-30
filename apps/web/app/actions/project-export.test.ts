import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDocument, createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { NOT_FOUND, TO_FORBIDDEN, TO_LOGIN } from "../../test/navigation";
import { signInAs } from "../../test/session";
import { getProjectExport } from "./project-export";

// The service is covered in packages/core; these tests cover the adapter.

vi.mock("@repo/core/storage", () => import("@repo/core/testing"));
vi.mock("@repo/auth/context", async () => (await import("../../test/session")).sessionMock);

beforeEach(resetDatabase);

describe("getProjectExport", () => {
  it("gives an admin what the download would hold, and sends anyone else away", async () => {
    const tenant = await createTestTenant();
    const project = await createTestProject(tenant.id);
    await createTestDocument(tenant.id, project.id);
    const as = async (role: "admin" | "manager") => signInAs({ tenantId: tenant.id, userId: (await createTestUser(tenant.id, { role })).id, role });

    await as("admin");
    expect(await getProjectExport(project.id)).toEqual({
      name: expect.stringMatching(new RegExp(`^${project.ref}_\\d{4}-\\d\\d-\\d\\d$`)),
      size: { files: 1, sizeBytes: 1024, parts: [{ files: 1, sizeBytes: 1024 }] },
      withDeleted: null,
      last: null,
    });
    await expect(getProjectExport("nope")).rejects.toEqual(NOT_FOUND);
    await as("manager");
    await expect(getProjectExport(project.id)).rejects.toEqual(TO_FORBIDDEN);
    signInAs(null);
    await expect(getProjectExport(project.id)).rejects.toEqual(TO_LOGIN);
  });
});
