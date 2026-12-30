---
title: "Next.js: Stay or Leave"
version: "4.13.0"
updated: "2026-12-30"
tier: 2
---

# Next.js: Stay or Leave

**Stay is the default answer.** We recommend Vite for a new project, and that is not a reason to rewrite one that works. In a project that
people depend on, an agent does not propose to leave Next.js: a person asks for it first. The [stage of the project](project-stage.md) says
which one you have.

## If you stay

Most of the value is here, without a migration.

### Use a version with support

For most projects, this is more urgent than anything else on this page:

| Line         | Support                                                              | Lowest version without a published vulnerability |
| ------------ | -------------------------------------------------------------------- | ------------------------------------------------ |
| 16           | Active                                                               | 16.5.2                                           |
| 15           | Only security, [until 2027-01-31](https://nextjs.org/support-policy) | 15.5.31                                          |
| 14 and older | Ended                                                                | None                                             |

- **First install the corrected version of your own line, today:** 15.5.31, or 16.5.2 or later.
- **Then plan the move to 16,** because 15 loses its support on 2027-01-31. Move one major version at a time, with the
  [upgrade guides](https://nextjs.org/docs/app/guides/upgrading) and their [codemods](https://nextjs.org/docs/app/guides/upgrading/codemods). From 14 or older,
  15.5.31 is a stop on the way, and not the end. A large application can need weeks.
- **Do not wait for your scanner.** On 2026-12-29, `npm audit` found nothing in 16.5.1, two weeks after Next.js published eight vulnerabilities that
  16.5.2 corrects. Follow its [security posts](https://nextjs.org/blog/security), also by [RSS](https://nextjs.org/feed.xml). They announce most releases days
  before, so reserve the time.

The versions come from the [advisories of Next.js](https://github.com/vercel/next.js/security/advisories), read on 2026-12-29. They had 59 entries for 2026, and 25 were high or critical.

### Check the person where the data is

- **In each server function, route handler, and read of data.** Anybody can call a server function with a direct POST, also when no page uses it.
  Next.js says to [verify who calls and what they may do in each one](https://nextjs.org/docs/app/guides/data-security).
- **Not only in [Proxy](https://nextjs.org/docs/app/api-reference/file-conventions/proxy), or in a layout.** Since 2026-12-15, Next.js treats a way around Proxy as
  [a normal bug, and not as a vulnerability](https://nextjs.org/blog/december-2026-security-release), so nobody will warn you. A layout
  [does not run again](https://nextjs.org/docs/app/guides/authentication) when the person goes to another page.
- **In the query too,** as in [Access to Each Object](../stack/security.md#access-to-each-object).

### Try to solve the problem where it is

- **A slow build or a slow computer:** the newest version first, then Turbopack, and the guides about
  [memory](https://nextjs.org/docs/app/guides/memory-usage) and [local development](https://nextjs.org/docs/app/guides/local-development).
- **An application that is too large:** several applications [on one domain](https://nextjs.org/docs/app/guides/multi-zones).
- **No page needs a server:** [a static export](https://nextjs.org/docs/app/guides/static-exports). The redirects and the security headers then move to the host.

### Record that it stays

Use the profile `browser-app`. The owner writes one [decision](agent-consumption.md#decisions) for each of these, without a date to leave. An agent
never writes them alone. Only this one has `packages`:

```json
{
  "id": "core.no-banned-packages",
  "packages": ["next"],
  "reason": "The product works on Next.js, and a migration would bring nothing to its customers.",
  "owner": "web-team",
  "decided": "2026-12-29"
}
```

| When                                                  | Decisions                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| Always                                                | `core.no-banned-packages`, `frontend.vite`, `frontend.vite-config` |
| The unit tests do not use Vitest                      | Also `frontend.vitest` and `frontend.vitest-config`                |
| They use Jest                                         | Also `jest` in `packages`                                          |
| The configuration of Vitest is in `vitest.config.mts` | Also `frontend.vitest-config`, or call the file `.ts`              |
| The project cannot use TypeScript 7 yet               | Also `frontend.typescript`                                         |

On 2026-12-29, `eslint-config-next` 16.5.3 does not accept TypeScript 7, so many projects need the last one.

The blueprint has no template for Next.js yet, and the checker does not look at what is special in it. A pass does not replace the two first parts of
this page.

## When leaving can make sense

Ask for a number, and for what the team already tried:

| It can make sense                                                                                    | It is not enough                                          |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| A cost or a delay that you measured, and that the steps above did not solve                          | "Vite is faster", or "the blueprint recommends it"        |
| Almost everything is behind a login and runs in the browser, and the team works around the framework | A new version of Next.js that is hard to install          |
| That part will be written again anyway                                                               | One slow page                                             |
| The application is small, and its tests cover what people do                                         | A large application with few tests: write the tests first |

The people who use the product may not see a difference. Two companies published how they left, and both were happy with it:

|                   | [Railway](https://blog.railway.com/p/moving-railways-frontend-off-nextjs) | [Lovable](https://lovable.dev/blog/how-we-migrated-lovable-dev-away-from-nextjs)                                                                        |
| ----------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Size              | More than 200 routes, still on the Pages Router                           | Almost 400 routes, and 350,000 lines that became 850,000 during the work                                                                                |
| Reason            | Layouts, and builds of more than 10 minutes. Next.js was 6 of them        | Mainly to use its own product                                                                                                                           |
| How               | Two pull requests                                                         | Route by route in six months, with both frameworks running                                                                                              |
| For the team      | Builds of less than 2 minutes                                             | Builds from more than 12 minutes to between 6 and 9                                                                                                     |
| For the customers | No number published                                                       | Most measures were equal. The first byte came 49% earlier in the median. For the slowest answers it was first up to 2 times worse, and later 16% better |
| What it cost      | The optimization of images moved to Fastly, at the edge                   | 17 build plugins of its own, and an incident of 11 minutes, because the server had no memory left                                                       |

These are stories that each company tells about itself, and not a test of ours. Read on 2026-12-29. Both went to TanStack Start, which we still have
[under evaluation](../backlog/under-evaluation.md).

## How to leave, when you decided

In a large application, try one real route before you write a date, and before you prepare all the code. Prepare only what that route uses.

### Before the first change

1. **Write the numbers of today:** the time of a build and which part belongs to Next.js, the Web Vitals of real people, the errors, and the memory of the
   server. Without them, nobody can say if it was worth it.
2. **Choose one target for the whole application.** If a page needs a server, use the framework mode of React Router 8
   for everything. A public page that search engines read counts as one. If none does, use a
   Vite single-page application with [one router](../stack/core.md).
3. **Write when to stop.** For example: the errors rise, or the measure does not get better after two groups of routes.
4. **Write when it should end.** Only `next` moves from the decision to a [waiver](agent-consumption.md#waivers) with that date, and with its name in `packages`. If you stop, the owner writes the
   decision again.

### The code, still on Next.js

1. **Put `next/link` and `next/navigation` behind one module of your own,** which still uses Next.js. Do not replace them with `<a>` now: each click would
   load a complete page.
2. **Replace `next/image` and `next/font` only when something else does their work.** Compare LCP and CLS before and after.
3. **Keep the shared code in one folder** that does not import `next`, and let the linter refuse it there. The module of step 1 stays outside.

### What people forget

- **The login.** Both applications read the same session: the name of the cookie, its domain, its format, and its key. Only one of them renews it. Test
  to log in and to log out in both directions. The session stays in an `HttpOnly` cookie.
- **What runs on the server.** A Server Component that reads the database becomes an endpoint that everybody can call, so it needs its own check of the
  person and of the input. Server functions compare `Origin` with `Host`, and your own API must
  [refuse changes from another site](../stack/security.md#credentials-sessions-and-storage) by itself.
- **`next.config` and `proxy.ts` or `middleware.ts`.** Redirects, rewrites, languages, and security headers need a new place, with a test for each one.
- **Search engines.** The addresses, the HTML of the server, the titles and canonical links of `metadata`, the sitemap, `robots.txt`, and the codes 301, 308, and 404 stay
  equal. Compare the old and the new with a crawler before you open a group.
- **Variables.** `NEXT_PUBLIC_*` becomes `VITE_*`. A variable of the server never gets that prefix, because it would go to the browser.

### A small application

Change the framework in one pull request, without a new design or a new feature in it. Test how to go back, and keep the old deploy for some days.

### A large application

1. **Try one real route first,** with the real login and data. It shows the login, the navigation, the Web Vitals, and the memory of the server. It does not show
   the time of the whole build. If the problem is still there, stop here.
2. **Group the routes by journey.** To go from one framework to the other loads a complete page, so move together the routes that people use together.
3. **Run both, with a proxy in front.** A flag says which one answers, and each person stays on the same one inside a group.
4. **Look at the caches.** The flag is part of the key of a cached page, or that page is not cached. A change in one application does not clear the cache of the
   other. Each one has its own path for its files, and the old files stay for the tabs that are open.
5. **Open one group at a time:** the team, 1% of the people, and then more. Test how to go back before you need it.
6. **Measure the memory of a server that renders pages.** A Worker has
   [128 MB for each isolate](https://developers.cloudflare.com/workers/platform/limits/). Do not read a large JSON file when it starts.
7. **Update both** while both run. A group is complete before the next one starts, so that the project can stay there if you stop.

Delete the old application when no route uses it, nobody needs to go back, and no open tab asks for its files. Then remove the waiver and the decisions.

## What we did not verify

- We did not migrate a large application.
- We did not test Next.js on Cloudflare or on Vercel for this page.
