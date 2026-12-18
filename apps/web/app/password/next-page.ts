/** Where to go on to: the dashboard page that was asked for (`?next=`, from `proxy.ts`), never another site. */
export function nextPage(next: string | string[] | undefined): string {
  return typeof next === "string" && /^\/dashboard(?:[/?]|$)/.test(next) ? next : "/dashboard";
}
