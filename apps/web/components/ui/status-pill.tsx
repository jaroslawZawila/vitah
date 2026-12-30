import type { ComponentProps } from "react";
import type { VariantProps } from "class-variance-authority";
import { Badge, type badgeVariants } from "@/components/ui/badge";

/**
 * What a status means, whatever record it is of. One colour each, so the same colour never says two things:
 * - `idle`: not started, or it doesn't apply (grey)
 * - `active`: under way, nothing to do about it (blue)
 * - `attention`: someone has to act (yellow)
 * - `late`: past its date or about to be (orange)
 * - `blocked`: refused, overdue, expired or cancelled (red)
 * - `done`: finished and good (green)
 */
export type StatusTone = "idle" | "active" | "attention" | "late" | "blocked" | "done";

const TONE_VARIANT = {
  idle: "outline",
  active: "info",
  attention: "yel",
  late: "warn",
  blocked: "destructive",
  done: "good",
} as const satisfies Record<StatusTone, VariantProps<typeof badgeVariants>["variant"]>;

/** A tone's text, for an icon or a dot on the card itself. */
export const TONE_TEXT: Record<StatusTone, string> = {
  idle: "text-muted-foreground",
  active: "text-info",
  attention: "text-yel",
  late: "text-warn",
  blocked: "text-bad",
  done: "text-good",
};

/** A tone's soft background with its text, for an icon's box. */
export const TONE_SOFT: Record<StatusTone, string> = {
  idle: "bg-raise text-muted-foreground",
  active: "bg-info-soft text-info",
  attention: "bg-yel-soft text-yel",
  late: "bg-warn-soft text-warn",
  blocked: "bg-bad-soft text-bad",
  done: "bg-good-soft text-good",
};

/** The small dot a status pill leads with. */
export const Dot = () => <span aria-hidden className="size-1.5 flex-none rounded-full bg-current" />;

/**
 * A record's status: a dot and its name, coloured by what it means (`tone`). Every status in the portal is one of
 * these; a plain `Badge` is for what isn't a status (a kind, a count, a code). Other Badge props pass through.
 */
export function StatusPill({ tone, children, ...props }: { tone: StatusTone } & Omit<ComponentProps<typeof Badge>, "variant">) {
  return (
    <Badge variant={TONE_VARIANT[tone]} {...props}>
      <Dot />
      {children}
    </Badge>
  );
}
