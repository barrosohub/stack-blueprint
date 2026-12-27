---
title: "Template: Animation"
version: "4.7.0"
updated: "2026-12-27"
tier: 2
---

# Animation Template

Four small files, one for each step of the [animation ladder](../stack/styling.md#animation). Copy only the one
that you need. The first three add no library.

## 1. CSS

### `src/shared/components/FadeIn.tsx`

The element fades in when it appears. `starting:` is the state before the first frame, so React does nothing.

```tsx
import type { ComponentProps } from "react";

import { cn } from "@/shared/utils/cn";

export function FadeIn({
  className,
  ...props
}: ComponentProps<"div">): React.JSX.Element {
  return (
    <div
      className={cn(
        "transition duration-300 ease-out motion-reduce:transition-none",
        "starting:translate-y-2 starting:opacity-0",
        className,
      )}
      {...props}
    />
  );
}
```

### `src/app/animations.css`

Import it in `src/app/app.css`, after Tailwind: `@import "./animations.css";`. The class `reveal` follows the
scroll. A browser without `animation-timeline` shows the content at once. So does a printed page, and the browser of
a person who asked for less motion. **React does not turn off `<ViewTransition>` for that person.** The last rule does.

```css
@keyframes reveal {
  from {
    opacity: 0;
    transform: translateY(1rem);
  }
}

@media screen and (prefers-reduced-motion: no-preference) {
  @supports (animation-timeline: view()) {
    .reveal {
      animation: reveal linear both;
      animation-timeline: view();
      animation-range: entry 0% entry 60%;
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  ::view-transition-group(*),
  ::view-transition-old(*),
  ::view-transition-new(*) {
    animation: none !important;
  }
}
```

## 2. `<ViewTransition>`

### `src/shared/components/DetailsPanel.tsx`

For something that enters, leaves, or changes place. It animates only an update inside `startTransition`,
`useDeferredValue`, or `<Suspense>`. **It needs React 19.3 or later.** In React 19.2, use step 1.

```tsx
import { startTransition, useId, useState, ViewTransition } from "react";

interface DetailsPanelProps {
  title: string;
  children: React.ReactNode;
}

export function DetailsPanel({
  title,
  children,
}: DetailsPanelProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const id = useId();

  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          startTransition(() => {
            setOpen((current) => !current);
          });
        }}
      >
        {title}
      </button>
      <div id={id}>
        {open ? (
          <ViewTransition>
            <div>{children}</div>
          </ViewTransition>
        ) : null}
      </div>
    </section>
  );
}
```

## 3. Motion

```bash
pnpm add motion@^15.0.2
```

### `src/shared/components/SwipeList.tsx`

For drag, gestures, springs, and items that make room for each other. Dragging always needs another way to do the
same thing: here, a button. `reducedMotion="user"` is not the default. When an item leaves, its button leaves too, so
the focus of the keyboard goes to the list. In a long list, send it to the button of the next item instead, so that the
person keeps their place.

```tsx
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useRef } from "react";

const DISMISS_DISTANCE = 120;

export interface SwipeItem {
  id: string;
  text: string;
}

interface SwipeListProps {
  /** What the list has, for people who cannot see it. */
  label: string;
  items: SwipeItem[];
  onDismiss: (id: string) => void;
}

export function SwipeList({
  label,
  items,
  onDismiss,
}: SwipeListProps): React.JSX.Element {
  const listRef = useRef<HTMLUListElement>(null);

  return (
    <MotionConfig reducedMotion="user">
      <ul
        ref={listRef}
        aria-label={label}
        tabIndex={-1}
        className="overflow-hidden"
      >
        <AnimatePresence initial={false}>
          {items.map(({ id, text }) => (
            <motion.li
              key={id}
              layout
              drag="x"
              dragSnapToOrigin
              exit={{ opacity: 0 }}
              onDragEnd={(_event, { offset }) => {
                if (Math.abs(offset.x) > DISMISS_DISTANCE) onDismiss(id);
              }}
            >
              {text}
              <button
                type="button"
                aria-label={`Dismiss ${text}`}
                // A drag that starts on the button would end as a click.
                onPointerDownCapture={(event) => {
                  event.stopPropagation();
                }}
                onClick={() => {
                  onDismiss(id);
                  listRef.current?.focus();
                }}
              >
                Dismiss
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </MotionConfig>
  );
}
```

Load it with `lazy()` when it is not on the first screen, inside an [Error Boundary](../stack/core.md). Without one, a
download that fails takes the whole page with it.
