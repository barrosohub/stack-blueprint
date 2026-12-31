---
title: "Styling & Animation"
version: "4.14.0"
updated: "2026-12-31"
tier: 1
---

# Styling & Animation

## Tailwind CSS ≥4

| Attribute   | Value                                       |
| ----------- | ------------------------------------------- |
| Role        | Utility-first CSS framework                 |
| Min Version | ≥4.0                                        |
| Current     | `4.3.5`                                     |
| Status      | ✅ Core                                     |
| Install     | `pnpm add -D tailwindcss @tailwindcss/vite` |
| Engine      | Oxide (Rust) + Lightning CSS                |

### Rules

- Integrate Tailwind only through the first-party `@tailwindcss/vite` plugin; do not add a PostCSS-based Tailwind pipeline to Vite projects

- Tailwind is the ONLY styling solution for a new project: no CSS-in-JS, no styled-components, no Emotion, and no CSS modules for components
- **In a project that exists,** a library that works can stay. When [`stack.yaml`](../stack.yaml) bans it, the owner records a [decision](../guides/agent-consumption.md#decisions).
- Use Tailwind utility classes directly in JSX
- Always combine conditional classes with `cn()` (see below)

## clsx + tailwind-merge (cn() utility)

| Technology         | Role                                     | Install                   |
| ------------------ | ---------------------------------------- | ------------------------- |
| **clsx**           | Conditional class concatenation          | `pnpm add clsx`           |
| **tailwind-merge** | Smart Tailwind class conflict resolution | `pnpm add tailwind-merge` |

### cn() Helper — Required with Tailwind

Every project that uses Tailwind MUST have `src/shared/utils/cn.ts`. With shadcn/ui, it is one line,
`export { cn } from "cn"`, because the components already use
[that package](../templates/cn-utility.md#with-shadcnui). Without shadcn/ui, install the two packages above:

```typescript
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
```

### Usage

```typescript
// ✅ CORRECT — use cn() for conditional classes
<div className={cn(
  "rounded-lg border p-4",
  isActive && "border-blue-500 bg-blue-50",
  isDisabled && "opacity-50 cursor-not-allowed"
)} />

// ✅ CORRECT — cn() resolves conflicts automatically
<div className={cn("px-4 py-2", className)} />
// If className="px-8", result is "py-2 px-8" (px-4 removed)

// ❌ WRONG — template literal concatenation
<div className={`rounded-lg ${isActive ? 'bg-blue-50' : ''}`} />

// ❌ WRONG — string concatenation
<div className={"rounded-lg " + (isActive ? "bg-blue-50" : "")} />
```

Agents MUST use `cn()` whenever combining Tailwind classes conditionally.

---

## DESIGN.md Integration (Optional)

When a project activates the
[DESIGN.md Design Contract](design-system.md), visual tokens originate in the
root `DESIGN.md` and are exported to Tailwind 4 CSS:

```text
DESIGN.md -> src/app/design-tokens.css -> Tailwind utilities -> components
```

- `DESIGN.md` is the source of truth for product design intent and source token values
- `src/app/design-tokens.css` is generated and MUST NOT be hand-edited
- `app.css` imports Tailwind and the generated token file
- shadcn/ui and the declared primitive base (Base UI, Radix UI, or React Aria) remain responsible for component structure and behavior
- Agents MUST read root `DESIGN.md` before creating or restyling UI

```css
@import "tailwindcss";
@import "./design-tokens.css";
```

Do not duplicate the same token in `DESIGN.md`, a handwritten `@theme` block,
and component classes. See [the full contract](design-system.md) for activation,
validation, and stability rules.

---

## Animation

Most animations need no library. **Stop at the first step that does the job** ([ADR-055](../docs/adr/0029-animation-ladder-and-3d.md)):

| Step                         | Use it for                                                                | Adds to the page |
| ---------------------------- | ------------------------------------------------------------------------- | ---------------- |
| 1. **CSS, with Tailwind**    | Hover, focus, a fade when something appears, an effect that follows a scroll | Nothing          |
| 2. **`<ViewTransition>`**    | Something that enters, leaves, or changes place; a change of screen       | 0.1 kB           |
| 3. **Motion**                | Drag, gestures, springs, and a layout that moves with them                | 35 to 56 kB      |

The [animation template](../templates/animation.md) has one small file for each step. The sizes are gzip, from
[our measurement](../docs/research/2026-12-animation-and-3d.md).

For 3D, a globe, or an animated background, read [3D in the browser](graphics-3d.md).

### Rules

- **Respect a person who asked for less motion.** Use `motion-reduce:` in Tailwind and `reducedMotion="user"` in Motion.
  React does not turn off `<ViewTransition>` by itself, so copy the last rule of
  [`animations.css`](../templates/animation.md#srcappanimationscss).
- **Animate `transform` and `opacity`.** The browser can draw them without a new layout. Avoid `width`, `height`, `top`,
  and `left`.
- **An animation never carries the information alone.** The page works before it, after it, and without it.
- **`<ViewTransition>` needs React 19.3,** and animates only an update inside `startTransition`, `useDeferredValue`, or
  `<Suspense>`. The blueprint also accepts React 19.2: use CSS there.
- **Dragging needs another way to do the same thing,** such as a button.
- **A movement that starts by itself and lasts more than five seconds needs a [button to stop
  it](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html).**
- **One animation library for each project.** A second one needs a recorded reason.

### Motion (formerly Framer Motion)

| Attribute   | Value                                         |
| ----------- | --------------------------------------------- |
| Role        | Drag, gestures, springs, and layout animation |
| Min Version | ≥15.0 (`15.0.2`)                              |
| Status      | ✅ Core, when steps 1 and 2 are not enough    |
| Package     | `motion` (successor to `framer-motion`)       |
| Install     | `pnpm add motion@^15.0.2`                     |

- Import from `motion/react`, not from `framer-motion`.
- Load the component with `lazy()` when it is not on the first screen, inside an Error Boundary. `LazyMotion` saved only
  2.3 kB in our measurement, because the animation needs its features anyway.
- In Motion 15, SVG attributes such as `cx`, `r`, and `strokeWidth` are written as CSS styles where supported. The
  features for `layout` and `drag` load on demand: call `preloadFeatures()` in tests, or import from `motion/react-sync`
  for a bundle in one file. See the [upgrade guide](https://motion.dev/docs/react-upgrade-guide).
- **A project that already uses Motion for simple effects keeps them.** Change one when you touch it for another reason.

### Other libraries, only with a recorded reason

We measured these, and have no template for them:

| Library      | Reason that can justify it                                 | Know this first                                                                                                                              |
| ------------ | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| AutoAnimate  | Lists that add, remove, and sort, with no other animation  | It is below 1.0                                                                                                                              |
| anime.js     | Long sequences outside React                               |                                                                                                                                              |
| GSAP         | A page with a complex choreography                         | Free, but [its license](https://gsap.com/community/standard-license/) is not MIT. It forbids a visual animation builder that competes with Webflow |
| dotLottie    | An animation that a designer exports as a file             | About 500 kB of WebAssembly, from another domain by default. Serve it from your own                                                          |
