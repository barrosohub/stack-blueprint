// Builds a page from the animation and 3D templates, and opens it in Chromium:
// what it downloads, what it draws, and what changes with less motion.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import {
  documentedPackages,
  writeDocumentedFiles,
  writeFile,
  writeFrontend,
} from "./template-project.mjs";

// gzip, in kB. Raise one only on purpose, and change the documents with it.
const LIMITS = { motion: 65, scene: 145 };

const project = mkdtempSync(resolve(tmpdir(), "blueprint-animation-"));
const write = (path, content) => writeFile(project, path, content);
const exec = promisify(execFile);
const failures = [];
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail && ` (${detail})`}`);
  if (!ok) failures.push(name);
};

async function pnpm(...args) {
  try {
    const env = { ...process.env, CI: "true" };
    await exec("pnpm", args, { cwd: project, env, maxBuffer: 2 ** 26 });
    return true;
  } catch (error) {
    console.error(`${error.stdout ?? ""}${error.stderr ?? error.message}`);
    return false;
  }
}

function serve(directory) {
  const types = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
  };
  const server = createServer(({ url }, response) => {
    const path = new URL(url, "http://localhost").pathname;
    try {
      const file = join(directory, path === "/" ? "index.html" : path);
      const body = readFileSync(file);
      response.writeHead(200, { "content-type": types[extname(file)] ?? "" });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => done(server));
  });
}

function writePage() {
  const packages = documentedPackages(["animation", "three-scene"]);
  writeFrontend(project, { devDependencies: packages });
  writeDocumentedFiles("animation", project);
  writeDocumentedFiles("three-scene", project);
  const css = resolve(project, "src/app/app.css");
  const [first, ...rest] = readFileSync(css, "utf8").split(
    /(?<=@import "tailwindcss";\n)/,
  );
  writeFileSync(
    css,
    [first, '@import "./animations.css";\n', ...rest].join(""),
  );
  write(
    "public/poster.svg",
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="gray"/></svg>\n',
  );
  write(
    "src/app/App.test.tsx",
    'it("has a page", () => {\n  expect(1).toBe(1);\n});\n',
  );
  write(
    "src/app/App.tsx",
    `import { lazy, Suspense, useState } from "react";

import { ProductScene } from "@/features/product-scene/ProductScene";
import { DetailsPanel } from "@/shared/components/DetailsPanel";
import { FadeIn } from "@/shared/components/FadeIn";

const SwipeList = lazy(async () => {
  const { SwipeList: component } = await import(
    "@/shared/components/SwipeList"
  );
  return { default: component };
});

export function App(): React.JSX.Element {
  const [list, setList] = useState(false);
  const [scene, setScene] = useState(true);
  const [items, setItems] = useState([
    { id: "a", text: "First" },
    { id: "b", text: "Second" },
  ]);

  return (
    <main>
      <FadeIn data-testid="fade">Hello</FadeIn>
      <DetailsPanel title="Details">More</DetailsPanel>
      <button
        type="button"
        onClick={() => {
          setList(true);
        }}
      >
        Show list
      </button>
      {list ? (
        <Suspense fallback={null}>
          <SwipeList
            label="Messages"
            items={items}
            onDismiss={(id) => {
              setItems((current) => current.filter((item) => item.id !== id));
            }}
          />
        </Suspense>
      ) : null}
      <div style={{ height: "200vh" }} />
      <p className="reveal" data-testid="reveal">
        Revealed
      </p>
      {scene ? (
        <ProductScene poster="/poster.svg" description="A red box" />
      ) : null}
      <button
        type="button"
        onClick={() => {
          setScene((current) => !current);
        }}
      >
        Toggle scene
      </button>
      <div style={{ height: "200vh" }} />
    </main>
  );
}
`,
  );
}

// Everything that a visitor with this preference sees and downloads.
async function visit(browser, url, reducedMotion) {
  const reduced = reducedMotion === "reduce";
  const label = reduced ? "less motion" : "default";
  const context = await browser.newContext({
    reducedMotion,
    viewport: { width: 400, height: 400 },
    deviceScaleFactor: 3,
  });
  const page = await context.newPage();
  const scripts = [];
  const problems = [];
  page.on("request", (request) => {
    const target = request.url();
    if (target.startsWith("data:") || target.startsWith("blob:")) return;
    if (!target.startsWith(url)) problems.push(`external: ${target}`);
    if (target.endsWith(".js")) scripts.push(target.slice(url.length));
  });
  page.on("pageerror", (error) => problems.push(error.message));
  // Counts the frames that the page asks for, to prove that a hidden scene stops.
  await page.addInitScript(() => {
    globalThis.frames_ = 0;
    const original = globalThis.requestAnimationFrame.bind(globalThis);
    globalThis.requestAnimationFrame = (callback) => {
      globalThis.frames_ += 1;
      return original(callback);
    };
  });
  const frames = async () => {
    const before = await page.evaluate(() => globalThis.frames_);
    await page.waitForTimeout(400);
    return (await page.evaluate(() => globalThis.frames_)) - before;
  };
  // A slow machine can need a moment. A scene that never gets there still fails.
  const becomes = async (moving) => {
    for (let turn = 0; turn < 8; turn += 1) {
      if ((await frames()) > 0 === moving) return true;
    }
    return false;
  };
  const size = (names) =>
    names.reduce(
      (sum, name) =>
        sum +
        gzipSync(readFileSync(join(project, "dist", name)), { level: 9 })
          .length /
          1000,
      0,
    );
  const button = (name) => page.getByRole("button", { name });
  // The part of a picture that has the color of the box. The image under it is gray.
  const painter = await browser.newPage();
  const drawn = async (png) =>
    painter.evaluate(
      async (source) => {
        const picture = new Image();
        picture.src = source;
        await picture.decode();
        const canvas = document.createElement("canvas");
        canvas.width = picture.width;
        canvas.height = picture.height;
        const context = canvas.getContext("2d");
        context.drawImage(picture, 0, 0);
        const { data } = context.getImageData(
          0,
          0,
          canvas.width,
          canvas.height,
        );
        let red = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] > data[i + 1] + 40) red += 1;
        }
        return red / (data.length / 4);
      },
      `data:image/png;base64,${png.toString("base64")}`,
    );
  const imageIs = (opacity) =>
    page.waitForFunction(
      (expected) =>
        getComputedStyle(document.querySelector("img")).opacity === expected,
      opacity,
    );

  await page.goto(url, { waitUntil: "networkidle" });
  const first = [...scripts];

  // 1. CSS
  const fade = await page
    .getByTestId("fade")
    .evaluate((element) => getComputedStyle(element).transitionProperty);
  check(
    `${label}: FadeIn ${reduced ? "is still" : "moves"}`,
    (fade === "none") === reduced,
    fade,
  );
  const reveal = await page
    .getByTestId("reveal")
    .evaluate((element) => getComputedStyle(element).animationName);
  check(
    `${label}: reveal ${reduced ? "is still" : "follows the scroll"}`,
    (reveal === "none") === reduced,
    reveal,
  );
  await page.emulateMedia({ media: "print" });
  check(
    `${label}: reveal shows its content on paper`,
    (await page
      .getByTestId("reveal")
      .evaluate((element) => getComputedStyle(element).opacity)) === "1",
  );
  await page.emulateMedia({ media: "screen" });

  // 2. ViewTransition
  // Slow enough to see on a busy machine. It does not start an animation that is off.
  const slow = await page.addStyleTag({
    content:
      "::view-transition-old(*), ::view-transition-new(*) { animation-duration: 3s; }",
  });
  const transition = await page.evaluate(async (still) => {
    const button = [...document.querySelectorAll("button")].find(
      ({ textContent }) => textContent === "Details",
    );
    button.click();
    const names = new Set();
    let end = performance.now() + 10_000;
    while (performance.now() < end && names.size === 0) {
      for (const { effect, animationName } of document.getAnimations()) {
        if (!effect.pseudoElement?.startsWith("::view-transition")) continue;
        // React adds animations of 0 ms that hide what did not change.
        if (effect.getTiming().duration > 0) names.add(animationName);
      }
      if (still && document.body.innerText.includes("More")) {
        end = Math.min(end, performance.now() + 500);
      }
      await new Promise((next) => setTimeout(next, 10));
    }
    return [...names];
  }, reduced);
  await slow.evaluate((element) => element.remove());
  check(
    `${label}: ViewTransition ${reduced ? "is still" : "moves"}`,
    (transition.length === 0) === reduced,
    transition.join(" | "),
  );
  check(`${label}: the panel opened`, await page.getByText("More").isVisible());

  // 3. Motion
  check(
    `${label}: no library before it is needed`,
    scripts.length === first.length,
    first.join(", "),
  );
  await button("Show list").click();
  await button("Dismiss First").waitFor();
  await page.waitForLoadState("networkidle");
  const motion = size(scripts.slice(first.length));
  check(
    `${label}: Motion fits its limit`,
    motion > 0 && motion <= LIMITS.motion,
    `${motion.toFixed(1)} of ${LIMITS.motion} kB`,
  );
  // When the first item leaves, the second one takes its place.
  const moves = await page.evaluate(async () => {
    const [first, second] = document.querySelectorAll("li");
    first.querySelector("button").click();
    const transforms = new Set();
    const end = performance.now() + 1000;
    while (performance.now() < end) {
      transforms.add(getComputedStyle(second).transform);
      await new Promise((next) => setTimeout(next, 10));
    }
    return transforms.size;
  });
  check(
    `${label}: the list ${reduced ? "is still" : "moves"}`,
    moves > 2 === !reduced,
    `${moves} positions`,
  );
  await button("Dismiss First").waitFor({ state: "detached" });
  check(
    `${label}: the focus goes to the list`,
    await page
      .getByRole("list", { name: "Messages" })
      .evaluate((list) => list === document.activeElement),
  );
  // A drag that starts on the button, and is too short to dismiss.
  const grip = await button("Dismiss Second").boundingBox();
  await page.mouse.move(grip.x + 5, grip.y + 5);
  await page.mouse.down();
  await page.mouse.move(grip.x + 105, grip.y + 5, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  check(
    `${label}: a short drag from the button dismisses nothing`,
    await button("Dismiss Second").isVisible(),
  );
  const box = await page.getByText("Second").boundingBox();
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 5, { steps: 8 });
  await page.mouse.up();
  await button("Dismiss Second").waitFor({ state: "detached" });
  check(`${label}: an item leaves with the button and with a drag`, true);

  // 4. 3D
  const before = scripts.length;
  const canvas = page.locator("canvas");
  const place = page.locator("div:has(> img)");
  await place.scrollIntoViewIfNeeded();
  await imageIs("0");
  const scene = size(scripts.slice(before));
  check(
    `${label}: the scene fits its limit`,
    scene > 0 && scene <= LIMITS.scene,
    `${scene.toFixed(1)} of ${LIMITS.scene} kB`,
  );
  await page.waitForTimeout(300);
  const one = await canvas.screenshot();
  await page.waitForTimeout(400);
  const two = await canvas.screenshot();
  const share = await drawn(one);
  check(
    `${label}: the scene has a box`,
    share > 0.1,
    `${(share * 100).toFixed(0)}% of the pixels`,
  );
  check(
    `${label}: the scene ${reduced ? "is still" : "moves"}`,
    one.equals(two) === reduced,
  );
  const ratio = await canvas.evaluate(
    ({ width, clientWidth }) => width / clientWidth,
  );
  check(`${label}: at most 2 pixels for each one`, ratio === 2, `${ratio}`);

  if (reduced) {
    check(`${label}: no button to pause`, !(await button("Pause").count()));
  } else {
    await button("Pause animation").click();
    check(`${label}: the button pauses the scene`, await becomes(false));
    const paused = await canvas.screenshot();
    await page.setViewportSize({ width: 300, height: 400 });
    await page.waitForTimeout(200);
    await page.setViewportSize({ width: 400, height: 400 });
    await page.waitForTimeout(200);
    check(
      `${label}: a new size keeps the angle`,
      paused.equals(await canvas.screenshot()),
    );
    await button("Play animation").click();
    check(`${label}: the button starts it again`, await becomes(true));
    await page.emulateMedia({ reducedMotion: "reduce" });
    check(
      `${label}: the scene stops when the preference changes`,
      await becomes(false),
    );
    await page.emulateMedia({ reducedMotion });
  }

  // The browser takes the graphics card away, and gives it back.
  await canvas.evaluate((element) => {
    globalThis.lost_ = element
      .getContext("webgl2")
      .getExtension("WEBGL_lose_context");
    globalThis.lost_.loseContext();
  });
  await imageIs("1");
  await page.setViewportSize({ width: 300, height: 400 });
  await page.waitForTimeout(300);
  await imageIs("1");
  await page.evaluate(() => globalThis.lost_.restoreContext());
  await imageIs("0");
  const again = await drawn(await canvas.screenshot());
  check(
    `${label}: the scene comes back after the browser drops it`,
    again > 0.1,
    `${(again * 100).toFixed(0)}% of the pixels`,
  );
  await page.setViewportSize({ width: 400, height: 400 });
  const moved = await becomes(!reduced);
  await page.evaluate(() => scrollTo(0, 0));
  check(
    `${label}: a scene off the screen draws nothing`,
    moved && (await becomes(false)),
  );
  // A browser allows about 16 contexts at a time, and then drops the oldest one.
  await place.scrollIntoViewIfNeeded();
  const removed = await canvas.elementHandle();
  await button("Toggle scene").evaluate((element) => element.click());
  await canvas.waitFor({ state: "detached" });
  check(
    `${label}: a removed scene gives its context back`,
    await removed.evaluate((element) =>
      element.getContext("webgl2").isContextLost(),
    ),
  );
  await button("Toggle scene").evaluate((element) => element.click());
  await imageIs("0");
  await button("Toggle scene").evaluate((element) => element.click());
  await canvas.waitFor({ state: "detached" });
  check(`${label}: a removed scene draws nothing`, await becomes(false));
  check(
    `${label}: no error, and nothing from another domain`,
    problems.length === 0,
    problems.join("; "),
  );

  await painter.close();
  await context.close();
  return one;
}

// Without WebGL the image must stay.
async function visitWithoutWebgl(browser, url) {
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  const warning = page.waitForEvent("console", {
    predicate: (message) => message.text().includes("the image stays"),
  });
  await page.goto(url);
  await page.getByRole("img").scrollIntoViewIfNeeded();
  await warning;
  const opacity = await page
    .getByRole("img", { name: "A red box" })
    .evaluate((image) => getComputedStyle(image).opacity);
  check("without WebGL, the image stays", opacity === "1");
  await page.close();
}

// A project with server rendering runs the components without a browser.
async function rendersOnServer() {
  write(
    "src/server.tsx",
    `import { renderToString } from "react-dom/server";
import { App } from "@/app/App";
console.log(renderToString(<App />));
`,
  );
  if (
    !(await pnpm(
      "exec",
      "vite",
      "build",
      "--ssr",
      "src/server.tsx",
      "--outDir",
      "server",
    ))
  )
    return false;
  const { stdout } = await exec("node", ["server/server.js"], {
    cwd: project,
  }).catch((error) => ({ stdout: error.stderr }));
  if (!stdout.includes('alt="A red box"')) console.error(stdout);
  return stdout.includes('alt="A red box"');
}

let browser;
let server;
try {
  writePage();
  if (!(await pnpm("install", "--no-frozen-lockfile")))
    throw new Error("Install failed.");
  // A computer in CI also needs the libraries of the system.
  const system = process.env.CI ? ["--with-deps"] : [];
  if (!(await pnpm("exec", "playwright", "install", ...system, "chromium")))
    throw new Error("Chromium did not install.");
  const require = createRequire(resolve(project, "package.json"));
  const { chromium } = require("@playwright/test");
  await Promise.all(
    ["typecheck", "lint", "build"].map(async (name) => {
      check(name, await pnpm(name));
    }),
  );
  if (failures.length === 0) {
    check("the page renders on a server", await rendersOnServer());
    server = await serve(resolve(project, "dist"));
    const url = `http://127.0.0.1:${server.address().port}/`;
    // Computers in CI have no graphics card.
    browser = await chromium.launch({
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    const drawn = await visit(browser, url, "no-preference");
    if (process.env.SCREENSHOT) writeFileSync(process.env.SCREENSHOT, drawn);
    await visit(browser, url, "reduce");
    await visitWithoutWebgl(browser, url);
  }
  if (failures.length > 0) process.exitCode = 1;
  else console.log("Animation and 3D templates OK.");
} finally {
  await browser?.close();
  server?.close();
  rmSync(project, { recursive: true, force: true });
}
