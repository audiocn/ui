import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";

import type { MixSet } from "@/components/blocks/mix-set/use-mix-set";
import { clamp } from "@/lib/audio/decibels";

import { faderDb, rotate, seekTime, taper } from "./controls";
import type { Bindings } from "./controls";
import { makeHardware } from "./hardware";
import type { Target } from "./hardware";
import { low, travel } from "./print";

type Hardware = ReturnType<typeof makeHardware>;
const frame = () => {
  const { promise, resolve } = Promise.withResolvers<number>();
  requestAnimationFrame(resolve);
  return promise;
};
const controls = (
  canvas: HTMLCanvasElement,
  camera: PerspectiveCamera,
  desk: Hardware,
  draw: () => void,
  describe: (text: string) => void
) => {
  const ray = new Raycaster();
  const plane = new Plane(new Vector3(0, 0, 1), 0);
  const point = new Vector3();
  const hits = [...desk.targets.keys()];
  const locate = (event: PointerEvent) => {
    const bounds = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new Vector2(
        (2 * (event.clientX - bounds.left)) / bounds.width - 1,
        1 - (2 * (event.clientY - bounds.top)) / bounds.height
      ),
      camera
    );
    ray.ray.intersectPlane(plane, point);
    const [hit] = ray.intersectObjects(hits, false);
    return hit ? desk.targets.get(hit.object) : undefined;
  };
  let panX = 0;
  let panY = 0;
  let zoom = 1;
  let span = 10;
  const fit = () => {
    const { aspect } = camera;
    const fullWidth = (desk.width + 1.4) * 1.12;
    const portrait = aspect < 1;
    span =
      Math.max(
        9.5,
        portrait ? Math.min(fullWidth / aspect, 11) : fullWidth / aspect
      ) / zoom;
    panX = clamp(
      panX,
      -Math.max(0, (fullWidth - span * aspect) / 2),
      Math.max(0, (fullWidth - span * aspect) / 2)
    );
    panY = clamp(
      panY,
      -Math.max(0, (9.5 - span) / 2),
      Math.max(0, (9.5 - span) / 2)
    );
    const distance = span / (2 * Math.tan((camera.fov * Math.PI) / 360));
    camera.position.set(panX, panY - 0.48 * distance - 0.38, 0.877 * distance);
    camera.lookAt(panX, panY - 0.38, 0);
    camera.updateMatrixWorld();
    draw();
  };
  const magnify = (scale: number) => {
    zoom = clamp(
      scale,
      Math.min(0.45, (11 * camera.aspect) / ((desk.width + 1.4) * 1.12)),
      2.4
    );
    fit();
  };
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    magnify(zoom * Math.exp(-event.deltaY * 0.001));
  };
  let drag: ((e: PointerEvent) => void) | undefined;
  let last: Target | undefined;
  let time = 0;
  const hint = (target?: Target) => {
    const control = target?.read();
    if (!control) {
      describe("");
      return;
    }
    describe(
      "text" in control ? `${control.label}   ${control.text}` : control.label
    );
  };
  const down = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) {
      return;
    }
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    const target = locate(event);
    const { clientX, clientY } = event;
    const px = panX;
    const py = panY;
    const reset = target === last && event.timeStamp - time < 350;
    time = event.timeStamp;
    last = target;
    hint(target);
    if (!target) {
      drag = (e) => {
        panX = px - ((e.clientX - clientX) * span) / canvas.clientHeight;
        panY = py + ((e.clientY - clientY) * span) / canvas.clientHeight;
        fit();
      };
      return;
    }
    if (target.kind === "key") {
      desk.press(target);
      target.read().press();
      draw();
      return;
    }
    const control = target.read();
    if (reset) {
      control.set(control.reset);
      last = undefined;
      return;
    }
    const start = (control.value - control.min) / (control.max - control.min);
    const origin = point.y;
    const pos = taper.toPosition(control.value);
    const absolute = Math.abs(origin - low - pos * travel) > 0.48;
    drag = (e) => {
      locate(e);
      const fine = e.shiftKey ? 0.2 : 1;
      if (target.kind === "gain") {
        control.set(
          faderDb(
            absolute
              ? (point.y - low) / travel
              : pos + ((point.y - origin) * fine) / travel,
            e.shiftKey
          )
        );
      } else if (target.kind === "seek") {
        control.set(seekTime((point.x - desk.seekX) / 1.64 + 0.5));
      } else {
        control.set(
          rotate(start, (clientY - e.clientY) * fine, target.kind === "pan")
        );
      }
    };
    if (target.kind === "seek" || (target.kind === "gain" && absolute)) {
      drag(event);
    }
  };
  const move = (event: PointerEvent) => {
    if (!event.isPrimary) {
      return;
    }
    if (canvas.hasPointerCapture(event.pointerId)) {
      drag?.(event);
      hint(last);
      return;
    }
    const target = locate(event);
    hint(target);
    canvas.style.cursor = target ? "pointer" : "grab";
  };
  const up = (event: PointerEvent) => {
    if (!event.isPrimary) {
      return;
    }
    drag = undefined;
    desk.press(null);
    draw();
    describe("");
  };
  const abort = new AbortController();
  const { signal } = abort;
  canvas.addEventListener("pointerdown", down, { signal });
  canvas.addEventListener("pointermove", move, { signal });
  canvas.addEventListener("lostpointercapture", up, { signal });
  canvas.addEventListener("pointerleave", () => describe(""), { signal });
  canvas.addEventListener("wheel", wheel, { passive: false, signal });
  return {
    dispose: () => abort.abort(),
    fit,
    zoom: (dir: number) => {
      if (dir === 0) {
        panX = 0;
        panY = 0;
        magnify(
          Math.min(1, (11 * camera.aspect) / ((desk.width + 1.4) * 1.12))
        );
        return;
      }
      magnify(zoom * 1.25 ** dir);
    },
  };
};

export const mount = (
  canvas: HTMLCanvasElement,
  mix: MixSet,
  read: () => Bindings,
  describe: (text: string) => void,
  failed: () => void
) => {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, canvas });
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
  let settle = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const render = () => {
    pending = 0;
    if (document.hidden || disposed || !hardware) {
      return;
    }
    hardware.update();
    renderer.render(scene, camera);
    canvas.dataset.frames = String(renderer.info.render.frame);
    settle -= 1;
    if (read().play.on || settle > 0) {
      pending = requestAnimationFrame(render);
    }
  };
  const draw = () => {
    settle = reduced.matches ? 1 : 16;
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
    input?.fit();
  };
  const observer = new ResizeObserver(resize);
  const build = async () => {
    await frame();
    if (disposed) {
      return;
    }
    hardware = makeHardware(root, mix, read, canvas, draw);
    for (let i = 0; i < mix.strips.length; i += 1) {
      if (i === 0 || i % 3 === 1) {
        // oxlint-disable-next-line no-await-in-loop -- yield to input between batches of strips
        await frame();
      }
      if (disposed) {
        return;
      }
      hardware.strip(i);
    }
    await frame();
    if (disposed) {
      return;
    }
    hardware.master();
    await frame();
    if (disposed) {
      return;
    }
    // Submit uploads apart from shader compilation and the first visible frame.
    root.traverse((node) => {
      if (node instanceof Mesh && node.material.map) {
        renderer.initTexture(node.material.map);
      }
    });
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
  document.addEventListener("visibilitychange", draw);
  canvas.addEventListener("webglcontextlost", failed);
  return {
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(pending);
      observer.disconnect();
      document.removeEventListener("visibilitychange", draw);
      canvas.removeEventListener("webglcontextlost", failed);
      input?.dispose();
      hardware?.dispose();
      scene.traverse((node) => {
        if (node instanceof Mesh) {
          node.geometry.dispose();
          node.material.map?.dispose();
          node.material.dispose();
        }
      });
      renderer.dispose();
    },
    draw,
    zoom: (dir: number) => input?.zoom(dir),
  };
};
