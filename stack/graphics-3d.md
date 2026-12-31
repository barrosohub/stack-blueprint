---
title: "3D in the Browser (optional)"
version: "4.14.0"
updated: "2026-12-31"
tier: 1
scope: "optional-capability-gated"
---

# 3D in the Browser (optional)

No project gets 3D by default. It costs more to download than React itself, it uses the battery, and a person with a
screen reader does not see it.

## Do you need it?

**Stop at the first step that does the job** ([ADR-055](../docs/adr/0029-animation-ladder-and-3d.md)):

| Step                                | Use it for                                          | Adds to the page |
| ----------------------------------- | --------------------------------------------------- | ---------------- |
| 1. **An image, a video, or CSS 3D** | A product that does not need to turn, a tilted card | Nothing          |
| 2. **COBE or Paper Shaders**        | Only a globe (COBE), or only an animated background | About 8 kB       |
| 3. **three.js**                     | A real scene: a product to turn, a model, a map     | 131 kB           |

The sizes are gzip, from [our measurement](../docs/research/2026-12-animation-and-3d.md). We have no template for step 2.
Paper Shaders is below 1.0, so pin the exact version.

## three.js, the default

| Attribute | Value                                                             |
| --------- | ----------------------------------------------------------------- |
| Role      | 3D scenes                                                         |
| Version   | `0.188.x` only                                                    |
| Status    | ✅ Optional                                                       |
| Install   | `pnpm add three@^0.188.0` and `pnpm add -D @types/three@^0.188.0` |
| Template  | [A scene in a React page](../templates/three-scene.md)            |

- **It is below 1.0, and most releases break something.** `^0.188.0` accepts only `0.188.x`. We look at it again on 2027-03-31. Read its
  [migration guide](https://github.com/mrdoob/three.js/wiki/Migration-Guide) before each update.
- **Use `WebGLRenderer`.** `WebGPURenderer` adds 91 kB more. Choose it only when a measurement of your scene shows a gain.

## Rules

- **Load the scene on demand,** with `import()`, after the main content. Show an image first, and keep it when WebGL does
  not work.
- **Draw only when somebody can see it.** Stop the loop when the canvas is off the screen. The browser stops it in a hidden
  tab.
- **Show the image again when the browser takes the graphics card away.** It can happen at any moment, and most often on a
  phone.
- **Respect a person who asked for less motion,** also when the preference changes while the page is open. Draw one still
  frame.
- **Give a movement that does not end a button to stop it,** in HTML.
- **Limit the pixel ratio to 2.** A phone with a ratio of 3 draws more than twice the pixels for no visible gain.
- **Give the graphics card back** when the component leaves: `dispose()` and `forceContextLoss()` of the renderer. A browser
  allows about 16 scenes at a time, and then drops the oldest one. An object that leaves before the scene needs its own
  `dispose()`.
- **A canvas is not accessible.** The information and every action also exist in HTML.
- **Serve everything from your own domain:** the library, the models, and any WebAssembly.
- **Compress a model** with [glTF Transform](https://gltf-transform.dev/) before you publish it. We have not tested this
  step.

## Other options, only with a recorded reason

| Library           | Reason that can justify it                      | Know this first                                                                                          |
| ----------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| React Three Fiber | The scene shares much state with the React page | It adds 109 kB to three.js. Version `9.8.2` accepts React `>=19 <19.4`: check it before you update React |
| OGL               | You write your own shaders                      | Its last version is from January 2025                                                                    |

**Do not use Spline:** its runtime adds 271 kB before it loads a scene.

**Watching:** [Babylon Lite](../backlog/under-evaluation.md) is small, and works only with WebGPU. Game engines are out of
scope.
