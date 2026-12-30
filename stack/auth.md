---
title: "Authentication in TypeScript (optional)"
version: "4.12.1"
updated: "2026-12-30"
tier: 1
---

# Authentication in TypeScript (optional)

> This page is for a TypeScript server or Worker. A new backend starts in Rust, and Go and Python have their reasons
> ([ADR-054](../docs/adr/0028-go-second-backend-language.md)). The login of Rust is [in its page](rust.md#login). For [Go](go.md#not-covered-yet) and
> [Python](python.md#not-covered-yet), we have no tested login.

## Better Auth ≥1.7.16

| Attribute   | Value                                                            |
| ----------- | ---------------------------------------------------------------- |
| Role        | Authentication and session management when a project needs login |
| Min Version | ≥1.7.16                                                          |
| Current     | `1.7.30`                                                         |
| Status      | ⭐ Recommended optional                                          |
| Install     | `pnpm add better-auth`                                           |
| Tooling     | `pnpm dlx auth@1.7.30 <command>`                                 |

Earlier releases have a critical flaw
([GHSA-965c-763c-88jm](https://github.com/advisories/GHSA-965c-763c-88jm)) and a high one
([GHSA-q747-mqgr-4gh7](https://github.com/advisories/GHSA-q747-mqgr-4gh7)).

### When to Use

- Use Better Auth when the project needs sign-up, sign-in, sessions, OAuth, passkeys, or auth plugins
- Do NOT install it for public or static apps that do not need authentication
- Treat authentication as a dedicated feature module: `src/features/auth/`

### Boundary

- Better Auth owns auth endpoints, session lifecycle, cookies/tokens, and auth-specific plugins
- A server-side runtime is required to mount the auth handler; frontend-only static apps are out of scope
- In React clients, create the client from `better-auth/react`
- Use Better Auth client APIs and `useSession()` for auth session state
- TanStack Query remains the standard for non-auth server state
- Zustand remains the standard for local UI state
- Never mirror auth session or tokens into Zustand
- On the free plan of Workers, a login with a password [does not fit](../guides/cost.md#complete-stacks-at-zero) in the CPU of a
  request
- Behind Hyperdrive, give Better Auth a connection [without the cache](managed-services.md#hyperdrive-cache). Otherwise a
  session can work for up to 75 seconds after the logout

### Official CLI-First + Impact Preflight

- Better Auth provides an official CLI for `init`, `generate`, `migrate`, and `secret`
- Apply Impact Preflight before any Better Auth CLI command: files created/modified, overwrite risk, structural conflicts, and config compatibility
- If impact is non-trivial or uncertain, ask the developer before running the CLI
- As of `2026-12-26`, the official [`init` command](https://better-auth.com/docs/concepts/cli) supports Next.js only; generic Vite/React projects should follow the installation docs manually and use CLI commands such as `generate`, `migrate`, or `secret` only when applicable

### Rules

- If a TypeScript server needs authentication, Better Auth is the default recommendation
- Keep auth business logic in hooks and auth-specific utilities, never inline in components
- Keep the client instance in a dedicated shared/auth lib, then consume it from feature hooks/components
- Keep auth provider configuration, plugins, and secrets outside presentation components
- The client answers with `{ data, error }`, and does not throw when the server refuses. Without a check of `error`, a refused login looks
  like one that worked. It throws when there is no connection
- After a sign-in and after a sign-out, load the page again in every tab, with
  [`startAgain`](state-and-data.md#when-the-person-changes). A login with a redirect needs a page that calls it

```typescript
// The property `onAuthenticate` of the login form in the forms page
const { error } = await authClient.signIn.email(data);
if (error) {
  throw new ApiError("http", "Sign-in failed", error.status, {
    // A 5xx can have internal text.
    reason: error.status < 500 ? error.message : undefined,
  });
}
startAgain();
```

### References

- Official docs: [Installation](https://better-auth.com/docs/installation)
- Official docs: [Client](https://better-auth.com/docs/concepts/client)
- Official docs: [CLI](https://better-auth.com/docs/concepts/cli)
