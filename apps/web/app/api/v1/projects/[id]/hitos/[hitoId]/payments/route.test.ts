import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase } from "@repo/db/testing";
import { files } from "@repo/core/testing";
import {
  apiRequest,
  routeParams,
  seededObraProject,
  staffToken,
} from "../../../../../../../../test/api";
import { POST as addPayment } from "./route";
import { DELETE as cancelPayment } from "./[paymentId]/route";
import { GET as proof } from "./[paymentId]/proof/route";
import { PUT as salesState } from "../sales-state/route";
import { GET as getHito } from "../route";
import { GET as listHitos } from "../../route";
import { GET as invoiceable } from "../../../../../sales/invoiceable/route";
import { POST as seen } from "../../../../../sales/invoiceable/[requestId]/seen/route";
import { GET as counts } from "../../../../../sales/counts/route";

vi.mock("@repo/auth", () => ({ auth: vi.fn() }));
vi.mock("@repo/core/storage", () => import("@repo/core/testing"));

beforeEach(async () => {
  await resetDatabase();
  files.clear();
});

type HitoJson = {
  id: string;
  code: string;
  totalCents: number;
  collectedCents: number;
  salesState: string;
};

async function hitoNotInvoiced(token: string, projectId: string) {
  const hitos: HitoJson[] = await (
    await listHitos(apiRequest(token), routeParams({ id: projectId }))
  ).json();
  return hitos.find((h) => h.code === "H4")!;
}

describe("/api/v1 a hito in Ventas", () => {
  it("is marked to invoice by the técnico, listed for Administración, put back and seen", async () => {
    const { tenant, project } = await seededObraProject();
    const { token: tech } = await staffToken(tenant.id, "manager");
    const { token: office } = await staffToken(tenant.id, "administration");
    const h4 = await hitoNotInvoiced(tech, project.id);
    const params = routeParams({ id: project.id, hitoId: h4.id });

    expect(
      (
        await salesState(
          apiRequest(office, { method: "PUT", body: { state: "requested" } }),
          params,
        )
      ).status,
    ).toBe(403);
    const marked = await salesState(
      apiRequest(tech, { method: "PUT", body: { state: "requested" } }),
      params,
    );
    expect(await marked.json()).toEqual({
      hitoId: h4.id,
      state: "requested",
      changed: true,
    });
    expect(await (await counts(apiRequest(office))).json()).toEqual({
      toInvoice: 1,
      withdrawn: 0,
    });
    const { hitos } = await (await invoiceable(apiRequest(office))).json();
    expect(hitos).toMatchObject([{ hitoId: h4.id, source: "manual" }]);

    await salesState(
      apiRequest(tech, { method: "PUT", body: { state: "pending" } }),
      params,
    );
    const { withdrawn } = await (await invoiceable(apiRequest(office))).json();
    expect(withdrawn).toMatchObject([{ hitoId: h4.id }]);
    expect(
      (
        await seen(
          apiRequest(office, { method: "POST" }),
          routeParams({ requestId: withdrawn[0].requestId }),
        )
      ).status,
    ).toBe(200);
    expect(await (await counts(apiRequest(office))).json()).toEqual({
      toInvoice: 0,
      withdrawn: 0,
    });
  });

  it("collects in parts, with a proof, as JSON or multipart", async () => {
    const { tenant, project } = await seededObraProject();
    const { token: office } = await staffToken(tenant.id, "administration");
    const { token: viewer } = await staffToken(tenant.id, "viewer");
    const h4 = await hitoNotInvoiced(office, project.id);
    const params = routeParams({ id: project.id, hitoId: h4.id });

    const json = await addPayment(
      apiRequest(office, {
        method: "POST",
        body: { paidOn: "2026-10-01", amountCents: 1000 },
      }),
      params,
    );
    expect(json.status).toBe(201);
    const form = new FormData();
    form.set(
      "data",
      JSON.stringify({
        paidOn: "2026-10-02",
        amountCents: 2000,
        note: "Segundo",
      }),
    );
    form.set(
      "file",
      new File(["%PDF-1.7 justificante"], "j.pdf", { type: "application/pdf" }),
    );
    const multipart = await addPayment(
      apiRequest(office, { method: "POST", body: form }),
      params,
    );
    expect(multipart.status).toBe(201);
    const { paymentId } = await multipart.json();
    expect(
      await (
        await addPayment(
          apiRequest(office, {
            method: "POST",
            body: { paidOn: "2026-10-02", amountCents: h4.totalCents },
          }),
          params,
        )
      ).json(),
    ).toEqual({
      error: "exceeds_amount",
    });
    expect(
      (
        await addPayment(
          apiRequest(viewer, {
            method: "POST",
            body: { paidOn: "2026-10-02", amountCents: 1 },
          }),
          params,
        )
      ).status,
    ).toBe(403);

    const hito = await (await getHito(apiRequest(viewer), params)).json();
    expect(hito).toMatchObject({
      collectedCents: 3000,
      balanceCents: h4.totalCents - 3000,
      paidOn: null,
    });
    expect(
      hito.payments.map((p: { amountCents: number }) => p.amountCents),
    ).toEqual([1000, 2000]);
    const file = await proof(
      apiRequest(viewer),
      routeParams({ id: project.id, hitoId: h4.id, paymentId }),
    );
    expect(await file.text()).toBe("%PDF-1.7 justificante");

    expect(
      (
        await cancelPayment(
          apiRequest(office, { method: "DELETE" }),
          routeParams({ id: project.id, hitoId: h4.id, paymentId }),
        )
      ).status,
    ).toBe(200);
    expect(
      (await (await getHito(apiRequest(viewer), params)).json()).collectedCents,
    ).toBe(1000);

    const other = await seededObraProject();
    const { token: stranger } = await staffToken(
      other.tenant.id,
      "administration",
    );
    expect(
      (
        await addPayment(
          apiRequest(stranger, {
            method: "POST",
            body: { paidOn: "2026-10-01", amountCents: 1 },
          }),
          params,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await proof(
          apiRequest(stranger),
          routeParams({ id: project.id, hitoId: h4.id, paymentId }),
        )
      ).status,
    ).toBe(404);
  });
});
