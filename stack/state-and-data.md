---
title: "State & Data"
version: "4.14.0"
updated: "2026-12-31"
tier: 1
---

# State & Data

## Zustand (Client State)

| Attribute   | Value                   |
| ----------- | ----------------------- |
| Role        | Client state management |
| Min Version | ≥5.0 (`5.1.0`)          |
| Status      | ✅ Core                 |
| Install     | `pnpm add zustand`      |

### Why Zustand

- Minimal API — no boilerplate (no reducers, no actions, no dispatchers)
- Tiny bundle (~1KB)
- Type-safe with TypeScript out of the box
- No providers needed — stores work outside React tree
- Middleware ecosystem (persist, devtools, immer)
- Battle-tested in production (used by thousands of apps)
- Excellent LLM/AI agent training data

### Rules

- Use for UI state, user preferences, local app state
- NO Redux, NO MobX — Zustand is the standard
- **In a project that exists,** a library that works can stay. When [`stack.yaml`](../stack.yaml) bans it, the owner records a [decision](../guides/agent-consumption.md#decisions).
- Keep stores small and focused — one per feature/domain
- Stores live in `src/features/<feature>/store.ts`

### Pattern

```typescript
import { create } from "zustand";

interface ThemeState {
  mode: "light" | "dark";
  accentColor: string;
  toggleMode: () => void;
}

export const useThemeStore = create<ThemeState>((set) => ({
  mode: "light",
  accentColor: "#3b82f6",
  toggleMode: () =>
    set((s) => ({
      mode: s.mode === "light" ? "dark" : "light",
    })),
}));

// In component:
function ThemeToggle(): React.JSX.Element {
  const { mode, toggleMode } = useThemeStore();
  return <button onClick={toggleMode}>{mode}</button>;
}
```

> TanStack Store remains under evaluation while it is pre-1.0 (`0.11.3`). Reaching v1 is a
> review trigger, not an automatic replacement decision. Zustand remains the
> approved default until evidence, migration cost, and ecosystem fit are assessed.

---

## TanStack Query ≥5.60 (Server State)

| Attribute   | Value                                                           |
| ----------- | --------------------------------------------------------------- |
| Role        | Server state, cache, data fetching                              |
| Min Version | ≥5.60 (`5.108.7`)                                               |
| Status      | ✅ Core                                                         |
| Install     | `pnpm add @tanstack/react-query @tanstack/react-query-devtools` |

### Why TanStack Query

- Automatic caching and deduplication
- Background refetching
- Optimistic updates
- Infinite queries and pagination
- Devtools for debugging
- Type-safe with TypeScript

### Rules

- Use for ALL async/server state — API calls, data fetching
- NEVER store server data in client state (Zustand)
- Query keys must be consistent and descriptive; keep reusable keys alongside
  the feature's hooks (see [Project Structure](../guides/project-structure.md#co-location-for-changes-and-review))
- Custom hooks wrap queries: `useUsers()`, not inline `useQuery()`
- Always handle loading, empty, error, and success states; loading without data shows a [skeleton](ui.md#loading-states)

### Pattern

```typescript
import {
  useMutation,
  type UseMutationResult,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";

// Custom hook wrapping a query
export function useUsers(): UseQueryResult<User[]> {
  return useQuery({
    queryKey: ["users"],
    queryFn: () => api.getUsers(),
  });
}

// Mutation with cache invalidation
export function useCreateUser(): UseMutationResult<
  User,
  Error,
  CreateUserInput
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateUserInput) => api.createUser(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}
```

### Default Options

Without options, TanStack Query asks four times for an address that does not exist, or that the person cannot see. Create the client with
this function, and use it once in `src/app/providers.tsx`:

```typescript
// src/shared/api/query-client.ts
import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "@/shared/api/request";

const TEMPORARY = new Set([408, 500, 502, 503, 504]);

/** Zero when the same answer would come again, or when the server says how long to wait. */
function retriesFor(error: Error): number {
  if (!(error instanceof ApiError) || error.hasRetryAfter) return 0;
  // The person already waited for the time limit of the request.
  if (error.kind === "timeout") return 1;
  if (error.kind === "network") return 2;
  return error.kind === "http" && TEMPORARY.has(error.status ?? 0) ? 2 : 0;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failures, error) => failures < retriesFor(error),
        // About 1 and 2 seconds. The random part keeps many browsers from asking at the same time.
        retryDelay: (failures) => 1000 * 2 ** failures * (0.5 + Math.random()),
      },
    },
  });
}
```

`ApiError` comes from [the API client](../templates/api-client.md). TanStack Query does not repeat a mutation by itself. Keep it so,
because the first request can have worked.

### When the Person Changes

The cache does not know who asked. If one person signs out and another one signs in, the second person sees the data of the first
one until each request ends. `queryClient.clear()` is not enough: a page that is open keeps its data, and so do the stores of
Zustand and the other tabs. Load the page again, in every tab, after each sign-in and each sign-out:

```typescript
// src/shared/api/session.ts
const KEY = "session-changed";

/** Null also when the person blocks the data of sites. */
function readChange(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

const lastChange = readChange();

function loadAgain(): void {
  // The data leaves the screen now, also when the new page is slow or the person answers "stay". The old elements
  // stay together, because React still closes an open dialog.
  document.body = document.createElement("body");
  // Not the router: only a new page is empty.
  window.location.replace(import.meta.env.BASE_URL);
}

// Each other tab gets this event.
window.addEventListener("storage", ({ key }) => {
  if (key === KEY) loadAgain();
});

// "Back" can show a page from before the change, which did not get the event.
window.addEventListener("pageshow", ({ persisted }) => {
  if (persisted && readChange() !== lastChange) loadAgain();
});

/** Call it after a sign-in and after a sign-out that worked. */
export function startAgain(): void {
  try {
    localStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Blocked or full. Only this tab loads again.
  }
  loadAgain();
}
```

- Import this file in `src/main.tsx`, so that each tab listens from the start.
- **A login that ends with a redirect,** as with OAuth: send the person to a small page of the application that calls `startAgain`.
- **A 401:** the session ended. Ask for the session again, and show the login in place of the page. Do not call `startAgain` for a 401,
  because two tabs would load each other again without end. The sign-in calls it.
- **A sign-out that fails:** say it. The person is still signed in.
- A tab loses what the person did not save, also when the same person signs in again. After the answer "stay", it is empty, and the
  person loads it again.
- It does not empty `localStorage`, `sessionStorage`, IndexedDB, or the cache of a service worker. Do not write private data there,
  or remove it before you call `startAgain`. The API client keeps answers out of the cache of the browser.

### State Boundary

| Data Source                        | Solution                                |
| ---------------------------------- | --------------------------------------- |
| API responses, remote data         | TanStack Query                          |
| UI state, preferences, local flags | Zustand                                 |
| Form state                         | React Hook Form                         |
| URL state                          | Router (TanStack Router / React Router) |
