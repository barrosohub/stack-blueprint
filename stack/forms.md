---
title: "Forms & Validation"
version: "4.14.0"
updated: "2026-12-31"
tier: 1
---

# Forms & Validation

## React Hook Form

| Attribute   | Value                                            |
| ----------- | ------------------------------------------------ |
| Role        | Form state management (performant, uncontrolled) |
| Min Version | ≥7.55 (`7.93.0`, `@hookform/resolvers 7.0.13`)   |
| Status      | ✅ Core                                          |
| Install     | `pnpm add react-hook-form @hookform/resolvers`   |

## Zod

| Attribute   | Value                                            |
| ----------- | ------------------------------------------------ |
| Role        | Schema validation with TypeScript type inference |
| Min Version | ≥4.6.6 (`4.6.7`)                                 |
| Status      | ✅ Core                                          |
| Install     | `pnpm add zod`                                   |

## Rules

- **Any form with 2+ fields** MUST use React Hook Form + Zod
- RHF handles state; Zod handles validation with type inference
- Use `@hookform/resolvers/zod` to integrate them. Without a form, such as in a Worker, install only `zod`
- Zod schemas also validate API responses, URL params, env vars
- NEVER add Formik — React Hook Form is the standard
- **In a project that exists,** a library that works can stay. When [`stack.yaml`](../stack.yaml) bans it, the owner records a [decision](../guides/agent-consumption.md#decisions).

## Integration Pattern

```typescript
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { ApiError, reasonFor } from "@/shared/api/request";

// 1. Define schema with Zod 4. The length of a password is a rule of the sign-up, and not of the login.
const loginSchema = z.object({
  email: z.email("Invalid email"),
  password: z.string().min(1, "Write your password"),
});

// 2. Infer type from schema
type LoginForm = z.infer<typeof loginSchema>;

interface LoginFormProps {
  /** Rejects when the server refuses the login. */
  onAuthenticate: (data: LoginForm) => Promise<void>;
}

// 3. Use in component
export function LoginForm({
  onAuthenticate,
}: LoginFormProps): React.JSX.Element {
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginForm): Promise<void> => {
    try {
      await onAuthenticate(data);
    } catch (error: unknown) {
      // A server says "Unauthorized", or less than that.
      const isRefused = error instanceof ApiError && error.status === 401;
      setError("root", {
        message: isRefused
          ? "The email or the password is wrong."
          : reasonFor(error, "Could not sign in. Try again."),
      });
      // The button was off, so it lost the focus.
      setFocus("password");
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      {errors.root && <p role="alert">{errors.root.message}</p>}

      <label htmlFor="login-email">Email</label>
      <input
        id="login-email"
        type="email"
        autoComplete="username"
        aria-invalid={Boolean(errors.email)}
        aria-describedby={errors.email ? "login-email-error" : undefined}
        {...register("email")}
      />
      {errors.email && (
        <span id="login-email-error">{errors.email.message}</span>
      )}

      <label htmlFor="login-password">Password</label>
      <input
        id="login-password"
        type="password"
        autoComplete="current-password"
        aria-invalid={Boolean(errors.password)}
        aria-describedby={errors.password ? "login-password-error" : undefined}
        {...register("password")}
      />
      {errors.password && (
        <span id="login-password-error">{errors.password.message}</span>
      )}

      <button type="submit" disabled={isSubmitting}>
        Sign In
      </button>
    </form>
  );
}
```

`ApiError` and `reasonFor` come from [the API client](../templates/api-client.md). After a login that works, call
[`startAgain`](state-and-data.md#when-the-person-changes), so that no data of another person stays in the page. Never say which one was
wrong, the email or the password: it tells a stranger who has an account.

## Zod Beyond Forms

In TypeScript, Zod is the standard validation library for ALL external data. Rust uses
[types and serde](rust.md), Go uses [Huma](go.md), and Python uses [Pydantic](python.md). When the API is in the same repository, do not write the schemas of its
responses by hand: Orval [generates them](api-boundaries.md#runtime-contracts).

Give an array from outside a `.max()`. Zod before 4.6.6 could use all the memory with a large one
([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)).

```typescript
// API response validation
const userSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: z.enum(["admin", "user", "viewer"]),
});

type User = z.infer<typeof userSchema>;

// Validate API response
const user: User = userSchema.parse(apiResponse);
```

See [templates/zod-form-example.md](../templates/zod-form-example.md) for complete examples.

## Bot Protection (Public Forms)

When unauthenticated public forms require automated abuse protection, pair React
Hook Form + Zod submission with **Cloudflare Turnstile** and validate the widget
token server-side via `siteverify` ([rationale/why-cloudflare-turnstile.md](../rationale/why-cloudflare-turnstile.md)).
