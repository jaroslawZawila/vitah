# When something is wrong

## First five minutes

1. **Is it up?** `curl -s https://portal.vitah.es/api/health` → `status`:
   - `ok`: the portal, the database and the background work are fine. The problem is narrower: go to "A user reports an error".
   - `degraded`: up, but a check needs attention. `checks.ai: attention` means a budget generation failed in the last day, a document review has been waiting over an hour, or a tenant is near its monthly AI limit. `checks.migrations: untracked` means the database has no migration record.
   - `down` (HTTP 503) or no answer: the database cannot be reached, or the deployment is broken.
2. **Did a deploy just go out?** `npx vercel ls vitah-web --scope vitah-s-projects 2>&1 | head -5`. If the trouble started with it, roll back first ([rollback.md](rollback.md)) and investigate after.
3. **What do the logs say?**

```bash
npx vercel logs --project vitah-web --scope vitah-s-projects --query 'level:error' --since 1h --non-interactive
```

Every server error is one JSON line: `event` (`request.error` for an unhandled error, `api.internal_error` for an API 500, `mobile.client_error` for a crash reported by the app), `path`, `error.name`, `error.message`, and `digest` or `id`.

## A user reports an error

Ask for the code on the error page (the `digest`) or in the API answer (`id`), and search for it:

```bash
npx vercel logs --project vitah-web --scope vitah-s-projects --query '<code>' --since 24h --non-interactive
```

## Common causes

| What you see | Likely cause | What to do |
|--------------|--------------|------------|
| Every page of one area answers 500 right after a deploy; the log says a column or table does not exist | The code went out before its migration | Apply the pending file ([database.md](database.md)) or roll back |
| `status: down` | Neon unreachable or paused, or the connection string changed | Check the Neon console and Vercel's environment variables |
| Uploads or downloads fail, pages load | The Blob store or its token | Check the store in the Vercel dashboard; see [secrets.md](secrets.md) |
| The budget draft never finishes, or document reviews stay "pending" | The Anthropic key, the tenant's monthly AI limit, or the provider | The run's log on the budget page; `checks.ai`; the provider's status page |
| "Demasiados intentos" on sign-in for one person | The sign-in throttle (10 failures per address and email in the window) | It clears by itself when the window ends; nothing to reset |
| A staff member is signed out everywhere | Their password was changed or reset, or the account was deactivated | Expected: sessions from before the change stop within a minute |
| Something a user deleted must come back | Soft delete | [database.md](database.md), "Bringing back something a user deleted" |

## Personal data reached someone it shouldn't (a data breach)

A breach is any loss of personal data, or access to it by someone who shouldn't have it: a client seeing another
client's home, a file or a database copy leaked, a repository or log made public with names, addresses, ID numbers
or documents in it, a stolen laptop or password. Under the RGPD (art. 33 and 34) the clock starts when we **learn**
of it.

1. **Stop it** (first hour): take the data down, revoke the key or password (see [secrets.md](secrets.md)), make
   the repository private, deactivate the account. Keep what shows what happened (logs, the commit, the screenshot).
2. **Assess** (same day): whose data, which data (identity only, or ID numbers, health documents of workers,
   money), how many people, who could see it and for how long, whether it is still out there.
3. **Decide and write it down** (within 72 hours): notify the AEPD at https://sedeagpd.gob.es (form "Notificación de
   brechas de datos personales") unless the breach is **unlikely to harm anyone**. If you don't notify, write down
   why. If it is late, notify anyway and say why.
4. **Tell the people affected** without delay when the risk to them is high (ID numbers, health data, financial
   data, anything that could be used against them): what happened, what we did, what they can do, whom to contact.
5. **Breach log**: every breach goes in it, notified or not: date found, what happened, data and people affected,
   the decision and its reason, what was done. Keep it with the company's data-protection records, not in this
   repository.

When the data is another tenant's (a franchisee using the platform), tell that tenant without delay too: it decides
and notifies as the controller, and we help.

## Afterwards

Write down, in the issue or wherever the team keeps notes: when it started and ended, what users saw, the cause, what fixed it, and the one change that would have prevented it or shortened it. If a check should have caught it, add the check.
