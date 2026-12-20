"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { CustomerOption } from "@repo/core/contract";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fieldStyles as f } from "../../../components/wizard/fields";
import SummaryList from "../../../components/wizard/SummaryList";
import type {
  ProjectDraft,
  ProjectFlowOptions,
  ProjectStepProps,
} from "../draft";

/** Show a search box once the list gets longer than this. */
const SEARCH_THRESHOLD = 6;

function matches(client: CustomerOption, query: string) {
  const q = query.trim().toLowerCase();
  return !q || `${client.code} ${client.name}`.toLowerCase().includes(q);
}

/** Step: optionally the home's customer (Ventas › Clientes); their app account, if any, will see it. */
export function ClientStep({ draft, onChange, options }: ProjectStepProps) {
  const t = useTranslations("newProjectPage.client");
  const [query, setQuery] = useState("");
  const { clients } = options;
  const visible = clients.filter((client) => matches(client, query));

  return (
    <fieldset className={f.choices}>
      <legend className={f.intro}>{t("intro")}</legend>

      {clients.length > SEARCH_THRESHOLD && (
        <Field>
          <Label htmlFor="client-search">{t("search")}</Label>
          <Input
            id="client-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
          />
        </Field>
      )}

      <label className={f.choice}>
        <input
          type="radio"
          name="customerId"
          value=""
          checked={draft.customerId === ""}
          onChange={() => onChange({ customerId: "" })}
        />
        <span className={f.choiceText}>
          <span>{t("none")}</span>
          <span className={f.choiceHint}>{t("noneHint")}</span>
        </span>
      </label>

      {visible.map((client) => (
        <label key={client.id} className={f.choice}>
          <input
            type="radio"
            name="customerId"
            value={client.id}
            checked={draft.customerId === client.id}
            onChange={() => onChange({ customerId: client.id })}
          />
          <span className={f.choiceText}>
            <span>{client.name}</span>
            <span className={f.choiceHint}>
              {client.code}
              {client.hasApp ? ` · ${t("hasApp")}` : ""}
            </span>
          </span>
        </label>
      ))}

      {clients.length === 0 && <p className={f.intro}>{t("noClients")}</p>}
      {clients.length > 0 && visible.length === 0 && (
        <p className={f.intro}>{t("noMatches")}</p>
      )}
    </fieldset>
  );
}

export function ClientSummary({
  draft,
  options,
}: {
  draft: ProjectDraft;
  options: ProjectFlowOptions;
}) {
  const t = useTranslations("newProjectPage.client");
  const client = options.clients.find((c) => c.id === draft.customerId);

  return (
    <SummaryList
      items={[
        {
          label: t("label"),
          value: client ? `${client.code} · ${client.name}` : t("none"),
        },
      ]}
    />
  );
}
