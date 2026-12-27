// Builds one small React page for each animation or 3D library, opens it in Chromium, and
// prints what the browser downloaded: JavaScript with gzip, over the same page without the
// library. It needs the network, and the Chromium of Playwright.
//
//   node measure-animation-libraries.mjs [example ...]
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const packages = {
  "@babylonjs/lite": "1.48.0",
  "@formkit/auto-animate": "0.11.0",
  "@gsap/react": "2.1.2",
  "@lottiefiles/dotlottie-react": "0.22.5",
  "@paper-design/shaders-react": "0.0.84",
  "@react-three/fiber": "9.8.2",
  "@splinetool/runtime": "2.0.259",
  "@vitejs/plugin-react": "6.4.0",
  animejs: "5.1.0",
  cobe: "2.2.1",
  gsap: "3.15.1",
  motion: "15.0.3",
  ogl: "1.0.11",
  playwright: "1.66.1",
  react: "19.3.1",
  "react-dom": "19.3.1",
  three: "0.188.0",
  vite: "8.4.6",
};

// A component that gives a canvas to `start`, which returns what stops it.
const onCanvas = (imports, start) => `
import { useEffect, useRef } from "react";
${imports}
export function App() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    ${start}
  }, []);
  return <canvas ref={ref} width={300} height={300} />;
}`;

const threeScene = (renderer, from) =>
  onCanvas(
    `import { AmbientLight, BoxGeometry, DirectionalLight, Mesh, MeshStandardMaterial,
      PerspectiveCamera, Scene, ${renderer} } from "${from}";`,
    `const renderer = new ${renderer}({ canvas, antialias: true });
    const scene = new Scene();
    const camera = new PerspectiveCamera(50, 1, 0.1, 10);
    camera.position.z = 3;
    const box = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ color: "tomato" }));
    scene.add(box, new DirectionalLight("white", 3), new AmbientLight("white", 0.5));
    renderer.setAnimationLoop(() => {
      box.rotation.y += 0.01;
      renderer.render(scene, camera);
    });
    return () => renderer.dispose();`,
  );

const examples = {
  base: `export const App = () => <p>box</p>;`,
  "view-transition": `
import { startTransition, useState, ViewTransition } from "react";
export function App() {
  const [open, setOpen] = useState(false);
  return <>
    <button onClick={() => startTransition(() => setOpen(!open))}>toggle</button>
    {open ? <ViewTransition><p>box</p></ViewTransition> : null}
  </>;
}`,
  "motion-fade": `
import { motion } from "motion/react";
export const App = () => <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }}>box</motion.p>;`,
  "motion-lazy": `
import { domAnimation, LazyMotion } from "motion/react";
import * as m from "motion/react-m";
export const App = () => <LazyMotion features={domAnimation} strict>
  <m.p initial={{ opacity: 0 }} animate={{ opacity: 1 }}>box</m.p>
</LazyMotion>;`,
  "motion-drag": `
import { AnimatePresence, motion, MotionConfig } from "motion/react";
export const App = () => <MotionConfig reducedMotion="user"><AnimatePresence>
  <motion.p layout drag exit={{ opacity: 0 }}>box</motion.p>
</AnimatePresence></MotionConfig>;`,
  "auto-animate": `
import { useState } from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
export function App() {
  const [items, setItems] = useState([1, 2]);
  const [ref] = useAutoAnimate();
  return <ul ref={ref} onClick={() => setItems([items.length + 1, ...items])}>
    {items.map((item) => <li key={item}>{item}</li>)}
  </ul>;
}`,
  animejs: onCanvas(
    `import { animate, createTimeline } from "animejs";`,
    `createTimeline().add(canvas, { opacity: [0, 1] });
    animate(canvas, { x: 20 });`,
  ),
  gsap: onCanvas(
    `import gsap from "gsap";`,
    `gsap.from(canvas, { opacity: 0 });`,
  ),
  "gsap-scroll": `
import { useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
gsap.registerPlugin(ScrollTrigger, useGSAP);
export function App() {
  const ref = useRef(null);
  useGSAP(() => { gsap.from(ref.current, { opacity: 0, scrollTrigger: ref.current }); });
  return <p ref={ref}>box</p>;
}`,
  dotlottie: `
import { DotLottieReact } from "@lottiefiles/dotlottie-react";
const data = JSON.stringify({ v: "5.7.0", fr: 30, ip: 0, op: 60, w: 300, h: 300, layers: [] });
export const App = () => <DotLottieReact data={data} autoplay loop />;`,
  "paper-shaders": `
import { MeshGradient } from "@paper-design/shaders-react";
export const App = () => <MeshGradient colors={["#5100ff", "#00ff80"]} style={{ width: 300, height: 300 }} />;`,
  cobe: onCanvas(
    `import createGlobe from "cobe";`,
    `const globe = createGlobe(canvas, { devicePixelRatio: 1, width: 300, height: 300, phi: 0,
      theta: 0, dark: 0, diffuse: 1.2, mapSamples: 16000, mapBrightness: 6,
      baseColor: [0.3, 0.3, 0.9], markerColor: [1, 0, 0], glowColor: [1, 1, 1], markers: [] });
    return () => globe.destroy();`,
  ),
  ogl: onCanvas(
    `import { Mesh, Program, Renderer, Triangle } from "ogl";`,
    `const renderer = new Renderer({ canvas, width: 300, height: 300 });
    const program = new Program(renderer.gl, {
      vertex: "attribute vec2 position; void main() { gl_Position = vec4(position, 0., 1.); }",
      fragment: "precision highp float; void main() { gl_FragColor = vec4(1., 0., 0., 1.); }",
    });
    renderer.render({ scene: new Mesh(renderer.gl, { geometry: new Triangle(renderer.gl), program }) });`,
  ),
  "three-webgl": threeScene("WebGLRenderer", "three"),
  "three-webgpu": threeScene("WebGPURenderer", "three/webgpu"),
  "react-three-fiber": `
import { Canvas } from "@react-three/fiber";
export const App = () => <Canvas>
  <ambientLight /><directionalLight />
  <mesh><boxGeometry /><meshStandardMaterial color="tomato" /></mesh>
</Canvas>;`,
  "babylon-lite": onCanvas(
    `import { addToScene, createBox, createDefaultCamera, createEngine, createHemisphericLight,
      createSceneContext, registerScene, startEngine } from "@babylonjs/lite";`,
    `(async () => {
      const engine = await createEngine(canvas);
      const scene = createSceneContext(engine);
      addToScene(scene, createBox(engine, 1));
      addToScene(scene, createHemisphericLight([0, 1, 0], 1));
      createDefaultCamera(scene);
      await registerScene(scene);
      await startEngine(engine);
    })().catch((error) => console.error(String(error)));`,
  ),
  spline: onCanvas(
    `import { Application } from "@splinetool/runtime";`,
    `new Application(canvas);`,
  ),
};

const wanted = process.argv.slice(2);
const names = Object.keys(examples).filter(
  (name) => name === "base" || wanted.length === 0 || wanted.includes(name),
);
const project = mkdtempSync(join(tmpdir(), "animation-libraries-"));
writeFileSync(
  join(project, "package.json"),
  JSON.stringify({ private: true, type: "module", dependencies: packages }),
);
execFileSync(
  "npm",
  ["install", "--no-audit", "--no-fund", "--ignore-scripts"],
  {
    cwd: project,
    stdio: ["ignore", "ignore", "inherit"],
  },
);
const require = createRequire(join(project, "package.json"));
const load = (name) => import(pathToFileURL(require.resolve(name)).href);
const { build } = await load("vite");
const { default: react } = await load("@vitejs/plugin-react");
const { chromium } = require("playwright");

for (const name of names) {
  const root = join(project, name);
  mkdirSync(root);
  writeFileSync(join(root, "App.jsx"), examples[name]);
  writeFileSync(
    join(root, "main.jsx"),
    `import { createRoot } from "react-dom/client";
import { App } from "./App";
createRoot(document.getElementById("root")).render(<App />);`,
  );
  writeFileSync(
    join(root, "index.html"),
    '<!doctype html><div id="root"></div><script type="module" src="/main.jsx"></script>',
  );
  await build({
    root,
    base: `/${name}/dist/`,
    configFile: false,
    logLevel: "error",
    plugins: [react()],
    build: { chunkSizeWarningLimit: 5000 },
  });
}

const types = { ".html": "text/html", ".js": "text/javascript" };
const server = createServer(({ url }, response) => {
  try {
    const file = join(project, url.endsWith("/") ? `${url}index.html` : url);
    const body = readFileSync(file);
    response.writeHead(200, { "content-type": types[extname(file)] ?? "" });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

const kB = (bytes) => (bytes / 1000).toFixed(1);
console.log(`Chromium ${browser.version()}`);
console.log(
  "example | JavaScript kB | over the page kB | other | from | problems",
);
let base = 0;
for (const name of names) {
  const page = await browser.newPage();
  const bodies = [];
  const hosts = new Set();
  const problems = new Set();
  let script = 0;
  let other = 0;
  page.on("response", (response) => {
    const target = response.url();
    if (!target.startsWith("http")) return;
    if (!target.startsWith(origin)) hosts.add(new URL(target).host);
    bodies.push(
      response.body().then(
        (body) => {
          const size = gzipSync(body, { level: 9 }).length;
          if (target.endsWith(".js")) script += size;
          else if (!target.endsWith("/")) other += size;
        },
        () => {},
      ),
    );
  });
  page.on("pageerror", ({ message }) => problems.add(message.slice(0, 90)));
  page.on("console", (message) => {
    if (message.type() === "error") problems.add(message.text().slice(0, 90));
  });
  await page.goto(`${origin}/${name}/dist/`);
  await page.waitForTimeout(2000);
  await Promise.all(bodies);
  await page.close();
  if (name === "base") base = script;
  console.log(
    [
      name,
      kB(script),
      kB(script - base),
      other ? kB(other) : "",
      [...hosts].join(" "),
      [...problems].join(" / "),
    ].join(" | "),
  );
}
await browser.close();
server.close();
rmSync(project, { recursive: true });
