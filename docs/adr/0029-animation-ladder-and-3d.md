---
title: "ADR-055: Animate Without a Library First, and three.js for 3D"
version: "4.6.0"
updated: "2026-12-26"
tier: 3
---

# ADR-055: Animate Without a Library First, and three.js for 3D

- **Status:** Accepted (`2026-12-26`)
- **Changes:** the rule "use Motion for all animations" of [Styling & Animation](../../stack/styling.md). Motion stays
  approved.
- **Related:** [Styling & Animation](../../stack/styling.md#animation), [3D in the browser](../../stack/graphics-3d.md),
  [the measurements](../research/2026-12-animation-and-3d.md), [ADR-050](0024-manifesto.md)

## Context

The blueprint asked for Motion in every animation. A fade then cost 35 kB, more than half of what React itself downloads.
In 2026 the platform caught up: React 19.3 has `<ViewTransition>`, and Firefox 159 was the last major browser to get
animations that follow the scroll. Principle 5 of the [manifesto](../../MANIFESTO.md) says that the best component is the
one that you do not add.

The blueprint said nothing about 3D, so an agent chose a library by itself.

## Decision

1. **Animation is a ladder:** CSS with Tailwind, then `<ViewTransition>`, then Motion. Stop at the first step that does the
   job.
2. **3D is optional, and also a ladder:** an image or CSS, then COBE for a globe or Paper Shaders for a background, then
   three.js with `WebGLRenderer`.
3. **Less motion, a button to pause, a still image without WebGL, and a loop that stops off the screen are rules,** and the
   templates have them.
4. **Every other library needs a recorded reason.** We measured them. They have no template, and neither has step 2 of 3D.

The owner of the project sent this proposal on `2026-12-26`, and asked for it on the same day: "depois da v4.6.0, começa a
parte de animação e 3D".

## Evidence

CI builds a page from the [animation](../../templates/animation.md) and [3D](../../templates/three-scene.md) templates and
opens it in Chromium, with and without less motion, and without WebGL. It fails when Motion or the scene passes its size
limit, when a hidden or removed scene still draws, when the scene does not come back after the browser drops it, or when
something comes from another domain.

## Cost

$0. The libraries run in the browser of the visitor, who pays with data and battery. That is why the first step is the
default.

## How to leave

- **Motion:** one component for each effect, so you replace them one at a time.
- **three.js:** the scene is one file without React. The page keeps its image when you delete it.

## What would change this decision

- WebGPU works in every major browser. Then compare `WebGPURenderer` and Babylon Lite again.
- three.js reaches 1.0, or React Three Fiber stops limiting the version of React.
- A project needs the same optional library twice. Then it gets a template.

## Alternatives

- **Keep Motion for everything:** one way to do it, but every page pays for it.
- **React Three Fiber as the default for 3D:** pleasant to write, but it adds 109 kB, and it can block an update of React.
- **Babylon Lite:** the smallest one. It stopped with an error in a browser without WebGPU.
- **GSAP as the third step:** its license is not open source, and Motion fits React better.

## Versioning

**MINOR.** Motion stays approved, and a project that uses it for simple effects still conforms.
