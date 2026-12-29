---
title: "Next.js: Stay or Leave"
version: "4.11.0"
updated: "2026-12-29"
tier: 2
---

# Next.js: Stay or Leave

**Stay is the default answer.** We recommend Vite for a new project, and that is not a reason to rewrite one that works. An agent
proposes to leave Next.js only when a person asks for it. The [stage of the project](project-stage.md) decides what comes first.

## If you stay

Most of the value is here, and it costs days and not months:

1. **Use a version with support.** For most projects, this is more urgent than any migration.

   | Line         | Support                                                              | Lowest version without a published vulnerability |
   | ------------ | -------------------------------------------------------------------- | ------------------------------------------------ |
   | 16           | Active                                                               | 16.5.2                                           |
   | 15           | Only security, [until 2027-01-31](https://nextjs.org/support-policy) | 15.5.31                                          |
   | 14 and older | Ended                                                                | None                                             |

   The versions come from the [advisories of Next.js](https://github.com/vercel/next.js/security/advisories), read on 2026-12-29. They had 59
   entries for 2026, and 25 were high or critical. Look at that list each month, because a scanner can get a new entry days later.

2. **Check the person inside each server function.** Anybody can call one with a direct POST, also when no page uses it. Next.js says to
   [verify who calls, and what they may do, in each one](https://nextjs.org/docs/app/guides/data-security), and not to rely on
   [Proxy](https://nextjs.org/docs/app/api-reference/file-conventions/proxy) alone. Put the person in the query too, as in
   [Access to Each Object](../stack/security.md#access-to-each-object).
3. **Try to solve the problem where it is.** For a slow build or a slow computer: the newest version, Turbopack, and the guides of Next.js about
   [memory](https://nextjs.org/docs/app/guides/memory-usage) and
   [local development](https://nextjs.org/docs/app/guides/local-development). For an application that is too large, several applications
   [on one domain](https://nextjs.org/docs/app/guides/multi-zones). When no page needs a server,
   [a static export](https://nextjs.org/docs/app/guides/static-exports).
4. **Record that it stays.** Use the profile `browser-app`, and these [decisions](agent-consumption.md#decisions). They have no date to
   leave. Take out the last one when the project uses Vitest:

   ```json
   {
     "decisions": [
       {
         "id": "core.no-banned-packages",
         "packages": ["next"],
         "reason": "The product works on Next.js, and a migration would bring nothing to its customers.",
         "owner": "web-team",
         "decided": "2026-12-29"
       },
       {
         "id": "frontend.vite",
         "reason": "Next.js builds the application.",
         "owner": "web-team",
         "decided": "2026-12-29"
       },
       {
         "id": "frontend.vite-config",
         "reason": "Next.js builds the application.",
         "owner": "web-team",
         "decided": "2026-12-29"
       },
       {
         "id": "frontend.vitest",
         "reason": "The unit tests run with another tool.",
         "owner": "web-team",
         "decided": "2026-12-29"
       }
     ]
   }
   ```

   The blueprint has no template for Next.js yet, and the checker does not look at what is special in it. A pass does not replace steps 1 and 2.

## When leaving can make sense

Ask for a number, and for what the team already tried:

| It can make sense                                                                                    | It is not enough                                          |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| A cost or a delay that you measured, and that the steps above did not solve                          | "Vite is faster", or "the blueprint recommends it"        |
| Almost everything is behind a login and runs in the browser, and the team works around the framework | A new version of Next.js that is hard to install          |
| That part will be written again anyway                                                               | One slow page                                             |
| The application is small, and a few days are enough                                                  | A large application with few tests: write the tests first |

The people who use the product may not see a difference. Two companies published how they left, and both were happy with it:

|                   | [Railway](https://blog.railway.com/p/moving-railways-frontend-off-nextjs)              | [Lovable](https://lovable.dev/blog/how-we-migrated-lovable-dev-away-from-nextjs)                                          |
| ----------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Size              | More than 200 routes                                                                   | Almost 400 routes, and 350,000 lines that became 850,000 during the work                                                  |
| Reason            | Builds of more than 10 minutes, in an application that runs almost only in the browser | Mainly to use its own product                                                                                             |
| How               | Two pull requests                                                                      | Route by route in six months, with both frameworks running                                                                |
| For the team      | Builds of less than 2 minutes                                                          | Builds from more than 12 minutes to between 6 and 9                                                                       |
| For the customers | No number published                                                                    | Most measures were equal. The first byte came 49% earlier in the median, and the slowest answers were worse for some time |
| What went wrong   | Corrections on the same day                                                            | An incident of 11 minutes, because the server had no memory left                                                          |

These are stories that each company tells about itself, and not a test of ours. Read on 2026-12-29. Both went to TanStack Start, which we still have
[under evaluation](../backlog/under-evaluation.md).

## How to leave, when you decided

Write the numbers of today first: the time of a build, the Web Vitals of real people, the errors, and the memory of the server. Without them,
nobody can say if it was worth it.

### In every application

1. **Take out what is only of Next.js, and stay on it.** Replace `next/image`, `next/link`, `next/font`, `next/head`, and
   `next/navigation` with the platform or with small components of your own. Each change goes to production alone, and it is useful also when you
   stop here.
2. **Change the framework in another pull request.** Do not mix it with a new design or a new feature.
3. **Choose the target for each page.** A page behind a login becomes a Vite single-page application with
   [TanStack Router or React Router](../stack/core.md). A page that needs a server uses the framework mode of React Router 8.
4. **Move the server parts.** API routes and server functions go to the existing backend, or to a Worker with `@cloudflare/vite-plugin`. Check the
   person and the input again in each one.
5. **Look at the names and the headers.** `NEXT_PUBLIC_*` becomes `VITE_*`. The redirects, the security headers, and the cache of `next.config` need a
   new place, with a test for each one.

### In a large application

1. **Try one real route first,** with the login and the data that it really uses. Measure again. If the problem is still there, stop.
2. **Group the routes by journey.** A person who goes from one framework to the other loads a complete page. So move together the
   routes that people use together.
3. **Run both, with a proxy in front.** A flag says which one answers. Keep each person on the same one inside a group, and let a test choose it.
4. **Share the code.** Keep it in one folder that imports neither framework, and let the linter refuse an import of `next` there.
5. **Open it slowly:** the team, 1% of the people, and then more. One group at a time. Test how to go back before you need it.
6. **Measure the memory of the server before you start.** A Worker has [128 MB for each isolate](https://developers.cloudflare.com/workers/platform/limits/).
   Do not read a large JSON file when the server starts, and keep the code that is only for the browser out of the server.
7. **Write when to stop.** For example: the errors rise, the measure does not get better after two groups, or the date passed. The project must be able to
   stay with both for a long time, so each group must be complete.

Delete the old application only when no route uses it. Then remove the decisions for Next.js from `blueprint.config.json`.

## What we did not verify

- We did not migrate an application of this size.
- We did not test Next.js on Cloudflare or on Vercel for this page.
