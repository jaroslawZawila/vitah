import type { OrderMilestone, PurchaseSupplierItem, SupplierPurchasing, TenantSuppliers } from "@repo/core/contract";
import { TODAY, invoiceItem, payment } from "./invoice-fixture";
import { orderItem } from "./purchasing-fixture";

// Static Compras › Proveedores data (19 Oct 2026): Montajes Steel Norte is owed
// 13.500 € (none past due), Piedra de Liébana 4.200 € past due; Yesos y Placas
// has no orders yet. Montajes Steel Norte has two certificates expired and one
// document pending; its contract on line 03.01 is paid by three milestones (stored from position 0).

export function supplierItem(overrides: Partial<PurchaseSupplierItem> = {}): PurchaseSupplierItem {
  return {
    id: "sup-msn",
    legalName: "Montajes Steel Norte S.L.",
    supplierCode: "PRV001",
    taxId: "B39123450",
    kind: "company",
    suppliesOnly: false,
    caeStatus: "pendiente",
    docs: { available: 6, pending: 1, expired: 2 },
    orders: 3,
    projects: 2,
    contractedCents: 8_700_000,
    invoicedCents: 6_000_000,
    paidCents: 4_200_000,
    outstandingCents: 1_350_000,
    overdueCents: 0,
    retainedCents: 300_000,
    lastOrderOn: "2026-09-12",
    ...overrides,
  };
}

export const tenantSuppliers: TenantSuppliers = {
  suppliers: [
    supplierItem(),
    supplierItem({
      id: "sup-liebana",
      legalName: "Piedra de Liébana S.L.",
      supplierCode: "PRV002",
      taxId: "B39654322",
      suppliesOnly: true,
      docs: null,
      caeStatus: "apta",
      orders: 1,
      projects: 1,
      contractedCents: 312_000,
      invoicedCents: 312_000,
      paidCents: 0,
      outstandingCents: 420_000,
      overdueCents: 420_000,
      retainedCents: 0,
      lastOrderOn: "2026-10-03",
    }),
    supplierItem({
      id: "sup-yesos",
      legalName: "Yesos y Placas del Norte S.L.",
      // From before every company had a code, and no offer yet.
      supplierCode: null,
      taxId: "B39777881",
      suppliesOnly: true,
      docs: null,
      caeStatus: "apta",
      orders: 0,
      projects: 0,
      contractedCents: 0,
      invoicedCents: 0,
      paidCents: 0,
      outstandingCents: 0,
      retainedCents: 0,
      lastOrderOn: null,
    }),
  ],
  summary: {
    active: 2,
    contractedCents: 9_012_000,
    outstandingCents: 1_770_000,
    overdueCents: 420_000,
    overdueSuppliers: 1,
    retainedCents: 300_000,
  },
  canManage: true,
};

function milestone(overrides: Partial<OrderMilestone>): OrderMilestone {
  return {
    id: "m-1",
    position: 0,
    concept: "Inicio de fabricación",
    amountCents: 3_000_000,
    progress: "paid",
    invoices: [],
    invoicedCents: 3_000_000,
    paidCents: 3_000_000,
    outstandingCents: 0,
    retainedCents: 150_000,
    ...overrides,
  };
}

export const supplierPurchasing: SupplierPurchasing = {
  supplier: supplierItem(),
  orders: [
    orderItem({
      id: "order-4",
      number: 4,
      kind: "subcontract",
      subcontractorId: "sup-msn",
      supplierName: "Montajes Steel Norte S.L.",
      suppliesOnly: false,
      description: "Estructura Steel Frame",
      status: "contracted",
      expectedOn: null,
      lateDays: null,
    }),
  ],
  profile: {
    trades: ["steel_frame"],
    address: "Polígono Raos 4",
    postalCode: "39600",
    city: "Maliaño",
    province: "Cantabria",
    legalRep: "Ana Ruiz Gómez",
    siteContact: "Lucía Álvarez",
    siteContactPhone: "600 11 22 33",
    phone: "942 26 41 70",
    email: "administracion@msn.example",
    createdAt: "2026-03-14T10:00:00.000Z",
    terms: { paymentDays: [30], retentionBp: [500], vatKinds: ["reverse_charge"] },
  },
  contracts: [
    {
      projectId: "p-1",
      projectRef: "VTH-26-001",
      projectAddress: "Calle Caviedes 12, Llanes",
      clientName: "Marta García Ortiz",
      lines: [
        {
          lineageId: "lin-0301",
          chapterCode: "03",
          code: "03.01",
          description: "Estructura LSF",
          costCents: 8_000_000,
          contractedCents: 8_700_000,
          othersCents: 0,
          contracting: "closed",
          deviationCents: 700_000,
          deviationBp: 875,
          uncontractedCents: 0,
          progress: "invoiced",
          invoicedCents: 6_000_000,
          paidCents: 4_200_000,
          outstandingCents: 1_350_000,
          retainedCents: 300_000,
          overdue: false,
          orders: [
            {
              id: "order-4",
              number: 4,
              kind: "subcontract",
              status: "contracted",
              description: "Estructura Steel Frame",
              milestones: [
                milestone({ invoices: [{ id: "inv-112", number: "MSN-2026/112", state: "paid", issuedOn: "2026-06-30", dueOn: "2026-07-30" }] }),
                milestone({
                  id: "m-2",
                  position: 1,
                  concept: "Entrega en obra",
                  progress: "invoiced",
                  paidCents: 1_500_000,
                  outstandingCents: 1_350_000,
                  invoices: [{ id: "inv-148", number: "MSN-2026/148", state: "partial", issuedOn: "2026-09-22", dueOn: "2026-10-22" }],
                }),
                milestone({
                  id: "m-3",
                  position: 2,
                  concept: "Fin de montaje",
                  amountCents: 2_700_000,
                  progress: "contracted",
                  invoicedCents: 0,
                  paidCents: 0,
                  retainedCents: 0,
                }),
              ],
              invoices: [
                { id: "inv-112", number: "MSN-2026/112", state: "paid", issuedOn: "2026-06-30", baseCents: 3_000_000 },
                { id: "inv-148", number: "MSN-2026/148", state: "partial", issuedOn: "2026-09-22", baseCents: 3_000_000 },
              ],
              payments: [
                { id: "pay-1", invoiceId: "inv-112", paidOn: "2026-07-28", amountCents: 2_850_000, hasProof: true },
                { id: "pay-2", invoiceId: "inv-148", paidOn: "2026-10-05", amountCents: 1_500_000, hasProof: false },
              ],
              documents: [{ id: "doc-1", title: "Contrato firmado", versionId: "ver-2", versions: 2 }],
            },
          ],
        },
      ],
    },
  ],
  documentation: {
    obras: [
      { projectId: "p-1", projectRef: "VTH-26-001", projectAddress: "Calle Caviedes 12, Llanes" },
      { projectId: "p-4", projectRef: "VTH-26-004", projectAddress: "Avenida de la Playa 3, Ribadesella" },
    ],
    documents: [
      { requirementId: "cert_aeat_contratistas", documentId: "d-1", projectId: null, projectRef: null, state: "validated", availability: "available", expiresAt: "2027-02-03", daysLeft: 107, versionId: "v-1", versions: 2 },
      { requirementId: "cert_tgss", documentId: "d-2", projectId: null, projectRef: null, state: "expired", availability: "expired", expiresAt: "2026-09-30", daysLeft: -19, versionId: "v-2", versions: 1 },
      { requirementId: "evaluacion_riesgos", documentId: null, projectId: null, projectRef: null, state: "missing", availability: "pending", expiresAt: null, daysLeft: null, versionId: null, versions: 0 },
      { requirementId: "adhesion_pss", documentId: "d-4", projectId: "p-4", projectRef: "VTH-26-004", state: "validated", availability: "available", expiresAt: null, daysLeft: null, versionId: "v-4", versions: 1 },
    ],
    workers: [
      { id: "w-1", name: "Iván Suárez Méndez", idDocumentMasked: "72•••231L", category: "foreman", trade: "steel_frame", availability: "available", docsAvailable: 5, reasons: [] },
      { id: "w-2", name: "Rubén Castro Llano", idDocumentMasked: "71•••196T", category: "officer_1", trade: "steel_frame", availability: "expired", docsAvailable: 4, reasons: [{ code: "expired", requirementId: "aptitud_medica" }] },
    ],
  },
  invoices: [invoiceItem()],
  payments: [payment],
  deviation: { closedLines: 1, deviationCents: 700_000, deviationBp: 875 },
  canManage: true,
  today: TODAY,
};
