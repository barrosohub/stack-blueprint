---
title: "Animation and 3D in the Browser — 2026-12-26"
version: "4.6.0"
updated: "2026-12-26"
tier: 3
---

# Animation and 3D in the Browser — 2026-12-26

Evidence for [ADR-055](../adr/0029-animation-ladder-and-3d.md).

## What each library downloads

One small React page for each library, built with Vite and opened in Chromium. The numbers are JavaScript with gzip, over
the same page without the library (67.4 kB).

| Library                           | Version   | Adds     | Notes                                                                                 |
| --------------------------------- | --------- | -------- | ------------------------------------------------------------------------------------- |
| CSS and Tailwind                  | —         | 0        |                                                                                       |
| React `<ViewTransition>`          | `19.3.1`  | 0.1 kB   |                                                                                       |
| AutoAnimate                       | `0.11.0`  | 3.8 kB   | Below 1.0                                                                             |
| dotLottie                         | `0.22.5`  | 14.3 kB  | And 497 kB of WebAssembly, which it takes from `cdn.jsdelivr.net` by default          |
| anime.js                          | `5.1.0`   | 16.6 kB  |                                                                                       |
| GSAP                              | `3.15.1`  | 26.8 kB  | 43.9 kB with ScrollTrigger and `useGSAP`. [Its license][gsap] is not MIT              |
| Motion, a fade with `LazyMotion`  | `15.0.3`  | 33.1 kB  | Only 2.3 kB less than without it                                                      |
| Motion, a fade                    | `15.0.3`  | 35.4 kB  |                                                                                       |
| Motion, drag and layout           | `15.0.3`  | 55.5 kB  |                                                                                       |
| COBE                              | `2.2.1`   | 7.5 kB   | A globe, and nothing else                                                             |
| Paper Shaders                     | `0.0.84`  | 8.0 kB   | Animated backgrounds. Below 1.0                                                       |
| Babylon Lite                      | `1.48.0`  | 11.9 kB  | Before it draws. It needs WebGPU: this browser had none, and it stopped with an error |
| OGL                               | `1.0.11`  | 12.5 kB  | You write the shaders. Last version in January 2025                                   |
| three.js with `WebGLRenderer`     | `0.188.0` | 131.4 kB |                                                                                       |
| three.js with `WebGPURenderer`    | `0.188.0` | 222.6 kB | Without WebGPU it uses WebGL 2                                                        |
| React Three Fiber, with three.js  | `9.8.2`   | 240.1 kB | Accepts React `>=19 <19.4`                                                            |
| Spline                            | `2.0.259` | 271.2 kB | Before it loads a scene                                                               |

[gsap]: https://gsap.com/community/standard-license/

- **How:** `node measure-animation-libraries.mjs`, [this script](scripts/measure-animation-libraries.mjs), on 2026-12-26,
  with Vite 8.4.6 and Chromium 161, on Linux for Arm. Two runs gave the same numbers, within 0.2 kB.
- **Limits:** each page does the smallest useful thing, so a real page downloads more. The script measures the size, and
  not the frames per second, the battery, or the memory of the graphics card. The browser drew without a graphics card.

## What the browsers and React do

| Fact                                                                                                | Source, read on 2026-12-26                         |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `animation-timeline` works in Chrome 115, Safari 26, and Firefox 159                                | [MDN][timeline]                                    |
| `<ViewTransition>` animates only inside a transition, `useDeferredValue`, or `<Suspense>`           | [React][vt]                                        |
| React does not turn off `<ViewTransition>` for a person who asked for less motion                   | [React][vt], and the test of our template          |
| WebGPU is partial in Firefox for desktop, and missing in Firefox for Android                        | [MDN][webgpu]                                      |
| GSAP is free, and its license forbids a visual animation builder that competes with Webflow         | [GSAP][gsap]                                       |

[timeline]: https://developer.mozilla.org/en-US/docs/Web/CSS/animation-timeline
[vt]: https://react.dev/reference/react/ViewTransition
[webgpu]: https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API

## Not verified

- Babylon Lite in a browser with WebGPU.
- Safari and Firefox with our templates. CI opens them only in Chromium.
- A model file: loading, compression, and memory.
