import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  PerspectiveCamera,
  ACESFilmicToneMapping,
  PMREMGenerator,
  Scene,
  WebGLRenderer,
} from "three";
import type { Texture } from "three";

import type { MixSet } from "@/components/blocks/mix-set/use-mix-set";
import { MAX_FRAME_GAP_MS } from "@/lib/audio/frame-loop";

import type { Bindings } from "./controls";
import { makeHardware } from "./hardware";
import { controls } from "./input";
import { softboxes } from "./print";

type Hardware = ReturnType<typeof makeHardware>;
const frame = () => {
  const { promise, resolve } = Promise.withResolvers<number>();
  requestAnimationFrame(resolve);
  return promise;
};
export const mount = (
  canvas: HTMLCanvasElement,
  mix: MixSet,
  read: () => Bindings,
  describe: (text: string) => void,
  failed: () => void,
  ready: () => void
) => {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, canvas });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  const resources = new Set<{ dispose: () => void }>();
  const scene = new Scene();
  const camera = new PerspectiveCamera(31, 1, 0.1, 100);
  const root = new Group();
  const key = new DirectionalLight(0xff_e6_c6, 2.28);
  key.position.set(-5, 6, 8);
  const rim = new DirectionalLight(0xac_ca_ff, 1.81);
  rim.position.set(6, 5, 4);
  scene.add(root, key, rim, new HemisphereLight(0xf1_f6_ff, 0xb7_bd_d0, 1.22));
  let hardware: Hardware | undefined;
  let input: ReturnType<typeof controls> | undefined;
  let disposed = false;
  let pending = 0;
  let last = 0;
  let first = true;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const render = (now: number) => {
    pending = 0;
    if (document.hidden || disposed || !hardware) {
      return;
    }
    const dt = Math.max(0, Math.min(now - last, MAX_FRAME_GAP_MS)) / 1000;
    last = now;
    const playing = read().play.on;
    const moving = input?.animate(dt, reduced.matches, playing);
    hardware.update(dt, reduced.matches || !playing);
    renderer.render(scene, camera);
    if (first) {
      first = false;
      ready();
    }
    if (playing || moving) {
      pending = requestAnimationFrame(render);
    }
  };
  const draw = () => {
    if (!pending && !document.hidden && input) {
      pending = requestAnimationFrame(render);
    }
  };
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) {
      return;
    }
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, 1.5, Math.sqrt(3_000_000 / (w * h)))
    );
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    input?.resize(canvas.getBoundingClientRect());
  };
  const observer = new ResizeObserver(resize);
  const build = async () => {
    await frame();
    if (disposed) {
      return;
    }
    const desk = makeHardware(root, mix, read, resources, draw);
    hardware = desk;
    // Keep procedural drawing, environment capture, geometry and uploads on
    // separate frames so an Exit or a transport command can interrupt the build.
    const pmrem = new PMREMGenerator(renderer);
    resources.add(pmrem);
    const environment = () => {
      const room = softboxes();
      try {
        const studio = pmrem.fromEquirectangular(room);
        resources.add(studio);
        scene.environment = studio.texture;
        scene.environmentIntensity = 1.4;
      } finally {
        room.dispose();
        resources.delete(pmrem);
        pmrem.dispose();
      }
    };
    const uploaded = new Set<Texture>();
    const upload = () => {
      root.traverse((node) => {
        if (
          node instanceof Mesh &&
          node.material.map &&
          !uploaded.has(node.material.map)
        ) {
          uploaded.add(node.material.map);
          renderer.initTexture(node.material.map);
        }
      });
    };
    const stages = [
      desk.faceplate,
      upload,
      desk.chassis,
      () => {
        pmrem.compileEquirectangularShader();
      },
      environment,
    ];
    const count = mix.strips.length;
    for (let i = 0; i < count; i += 3) {
      stages.push(() => {
        for (let j = i; j < Math.min(i + 3, count); j += 1) {
          desk.strip(j);
        }
      });
    }
    stages.push(desk.master, upload);
    for (const stage of stages) {
      // oxlint-disable-next-line no-await-in-loop -- one batch per frame
      await frame();
      if (disposed) {
        return;
      }
      stage();
    }
    await frame();
    if (disposed) {
      return;
    }
    if (renderer.extensions.has("KHR_parallel_shader_compile")) {
      await renderer.compileAsync(scene, camera);
    } else {
      renderer.compile(scene, camera);
      await frame();
    }
    if (disposed) {
      return;
    }
    input = controls(canvas, camera, hardware, draw, describe);
    resize();
    observer.observe(canvas);
  };
  const init = async () => {
    try {
      await build();
    } catch {
      if (!disposed) {
        failed();
      }
    }
  };
  init();
  const lost = (event: Event) => {
    event.preventDefault();
    failed();
  };
  document.addEventListener("visibilitychange", draw);
  reduced.addEventListener("change", draw);
  canvas.addEventListener("webglcontextlost", lost);
  return {
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(pending);
      observer.disconnect();
      document.removeEventListener("visibilitychange", draw);
      reduced.removeEventListener("change", draw);
      canvas.removeEventListener("webglcontextlost", lost);
      input?.dispose();
      hardware?.dispose();
      scene.traverse((node) => {
        if (node instanceof Mesh) {
          resources.add(node.geometry);
          if (node.material.map) {
            resources.add(node.material.map);
          }
          resources.add(node.material);
        }
      });
      for (const resource of resources) {
        resource.dispose();
      }
      resources.clear();
      renderer.dispose();
      if (!renderer.getContext().isContextLost()) {
        renderer.forceContextLoss();
      }
    },
    focus: (label: string | null) => input?.focus(label),
    sync: () => {
      input?.refresh();
      draw();
    },
    zoom: (dir: number) => input?.zoom(dir),
  };
};
