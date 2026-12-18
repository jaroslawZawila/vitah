import "next-auth";
import "next-auth/jwt";
import type { UserRole } from "@repo/db";

declare module "next-auth" {
  interface User {
    role?: UserRole;
    tenantId?: string;
    /** Whether this sign-in passed two-step verification (see JWT.mfa). */
    mfa?: boolean;
    /** The password is one an admin chose (see JWT.mustChangePassword). */
    mustChangePassword?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role?: UserRole;
    tenantId?: string;
    /** When the user was last found active (ms); see ./session.ts. */
    checkedAt?: number;
    /** When this session signed in with the password (ms); see ./session.ts. */
    authAt?: number;
    /**
     * This session signed in with a two-step verification code as well as the
     * password. Absent for an account without it, and for a session from before
     * its user switched it on. For features that must require it; nothing does yet.
     */
    mfa?: boolean;
    /**
     * The user's password is one an admin chose (`users.must_change_password`):
     * the portal shows only the page to choose their own (`proxy.ts`). Set at
     * sign-in and by the re-check; absent when false. An admin's reset ends the
     * user's sessions, so the next sign-in carries it; the user's own change
     * signs that browser in again without it. Their other sessions keep it
     * until the re-check (a minute) and end after the grace (./credentials.ts),
     * as does one set by hand.
     */
    mustChangePassword?: true;
  }
}
