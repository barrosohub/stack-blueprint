---
title: "Template: 3D Scene"
version: "4.7.0"
updated: "2026-12-27"
tier: 2
---

# 3D Scene Template

A three.js scene inside a React page. Read [3D in the browser](../stack/graphics-3d.md) first: most pages do not need
it.

```bash
pnpm add three@^0.188.0
pnpm add -D @types/three@^0.188.0
```

three.js is below 1.0 and has a breaking change in most releases. `^0.188.0` accepts only `0.188.x`.

## The scene

No React here. The function adds a canvas to an element, and returns what controls the scene.

### `src/features/product-scene/scene.ts`

```ts
import {
  AmbientLight,
  BoxGeometry,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";

const MAX_PIXEL_RATIO = 2;
const RADIANS_PER_MS = 0.0005;

export interface SceneControl {
  setAnimate: (animate: boolean) => void;
  stop: () => void;
}

/** Starts a still scene. `onVisible` says when the canvas has something to show, and when it does not. */
export function startScene(
  container: HTMLElement,
  onVisible: (visible: boolean) => void,
): SceneControl {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  const canvas = renderer.domElement;
  canvas.className = "size-full";
  canvas.setAttribute("aria-hidden", "true");
  container.append(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.1, 10);
  camera.position.z = 3;
  const product = new Mesh(
    new BoxGeometry(),
    new MeshStandardMaterial({ color: "tomato" }),
  );
  product.rotation.set(0.5, 0.5, 0);
  const sun = new DirectionalLight("white", 3);
  sun.position.set(1, 2, 3);
  scene.add(product, sun, new AmbientLight("white", 0.5));

  const draw = (): void => {
    renderer.render(scene, camera);
  };

  // Draw only while the canvas is on the screen. The browser stops the loop in a hidden tab.
  let animate = false;
  let onScreen = false;
  let previous = 0;
  const frame = (time: number): void => {
    // After a pause, go on from the same angle.
    if (previous > 0) product.rotation.y += (time - previous) * RADIANS_PER_MS;
    previous = time;
    draw();
  };
  const updateLoop = (): void => {
    previous = 0;
    renderer.setAnimationLoop(animate && onScreen ? frame : null);
  };
  const intersection = new IntersectionObserver((entries) => {
    // The last entry is the newest one.
    onScreen = entries.at(-1)?.isIntersecting ?? false;
    updateLoop();
  });
  intersection.observe(container);

  const resize = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = container;
    if (clientWidth === 0 || clientHeight === 0) return;
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(clientWidth, clientHeight, false);
    draw();
    // A phone that turns while the graphics card is away must keep the image.
    onVisible(!renderer.getContext().isContextLost());
  });
  resize.observe(container);

  // The browser can take the graphics card away at any moment, and give it back later.
  const onLost = (): void => {
    onVisible(false);
  };
  const onRestored = (): void => {
    draw();
    onVisible(true);
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  return {
    setAnimate(value) {
      animate = value;
      updateLoop();
    },
    stop() {
      intersection.disconnect();
      resize.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      renderer.setAnimationLoop(null);
      renderer.dispose();
      // A browser allows about 16 contexts, and `dispose` alone does not give this one back.
      renderer.forceContextLoss();
      canvas.remove();
      onVisible(false);
    },
  };
}
```

Losing the context frees everything that the scene put on the graphics card. An object that leaves **before** the scene
needs its own `dispose()`: its geometry, its material, and its textures.

## The component

The page shows an image first. The 3D code downloads when the image comes near the screen, and the image stays if
WebGL does not work. A canvas says nothing to a screen reader, so the image keeps its `alt`. A movement that does not
end needs a [way to stop it](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html): here, a button.

### `src/features/product-scene/ProductScene.tsx`

```tsx
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { SceneControl } from "@/features/product-scene/scene";
import { cn } from "@/shared/utils/cn";

const LESS_MOTION = "(prefers-reduced-motion: reduce)";

function onPreferenceChange(update: () => void): () => void {
  const query = window.matchMedia(LESS_MOTION);
  query.addEventListener("change", update);
  return () => {
    query.removeEventListener("change", update);
  };
}

interface ProductSceneProps {
  /** An image of the scene, served from your own domain. */
  poster: string;
  /** What the scene shows, for people who cannot see it. */
  description: string;
}

export function ProductScene({
  poster,
  description,
}: ProductSceneProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneControl>(null);
  const animateRef = useRef(false);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  const lessMotion = useSyncExternalStore(
    onPreferenceChange,
    () => window.matchMedia(LESS_MOTION).matches,
    // A server does not know the preference.
    () => true,
  );
  const animate = !lessMotion && !paused;

  useEffect(() => {
    animateRef.current = animate;
    sceneRef.current?.setAnimate(animate);
  }, [animate]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    let cancelled = false;

    async function start(target: HTMLElement): Promise<void> {
      const { startScene } = await import("@/features/product-scene/scene");
      if (cancelled) return;
      sceneRef.current = startScene(target, setVisible);
      sceneRef.current.setAnimate(animateRef.current);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        start(container).catch((error: unknown) => {
          console.warn("The 3D scene did not start; the image stays.", error);
        });
      },
      { rootMargin: "200px" },
    );
    observer.observe(container);

    return () => {
      cancelled = true;
      observer.disconnect();
      sceneRef.current?.stop();
      sceneRef.current = null;
    };
  }, []);

  return (
    <div className="relative aspect-square w-full max-w-sm">
      <img
        src={poster}
        alt={description}
        className={cn("size-full object-contain", visible && "opacity-0")}
      />
      <div ref={containerRef} className="absolute inset-0" />
      {visible && !lessMotion ? (
        <button
          type="button"
          className="absolute right-2 bottom-2 rounded bg-black px-3 py-1 text-white print:hidden"
          onClick={() => {
            setPaused((current) => !current);
          }}
        >
          {paused ? "Play animation" : "Pause animation"}
        </button>
      ) : null}
    </div>
  );
}
```

Any other button or link that belongs to the scene also goes in HTML, next to the canvas.
