import type { PerspectiveCamera } from "three";

import { view } from "./camera";
import { clicks, faderDb, rotate, seekTime, taper } from "./controls";
import type { makeHardware, Target } from "./hardware";
import { low, travel } from "./print";

const distance = (a: PointerEvent, b: PointerEvent) =>
  Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
export const controls = (
  canvas: HTMLCanvasElement,
  camera: PerspectiveCamera,
  desk: ReturnType<typeof makeHardware>,
  draw: () => void,
  describe: (text: string) => void
) => {
  const lens = view(camera, desk.width, draw);
  const hits = [...desk.targets.keys()];
  const locate = (event: PointerEvent) => {
    lens.project(event.clientX, event.clientY);
    const [hit] = lens.ray.intersectObjects(hits, false);
    return hit ? desk.targets.get(hit.object) : undefined;
  };
  let active: Target | undefined;
  let hover: Target | undefined;
  let focus: Target | undefined;
  let drag: ((event: PointerEvent) => void) | undefined;
  const fingers = new Map<number, PointerEvent>();
  const tap = clicks<Target>();
  let pinch = 0;
  let hint = "";
  const refresh = () => {
    const target = active ?? focus ?? hover;
    const value = target?.read();
    let next = "";
    if (value) {
      next = "text" in value ? `${value.label}   ${value.text}` : value.label;
    }
    if (next !== hint) {
      hint = next;
      describe(next);
    }
    if (desk.highlight(target, Boolean(active))) {
      draw();
    }
  };
  const cancel = () => {
    tap.cancel();
    active = undefined;
    hover = undefined;
    drag = undefined;
    canvas.style.cursor = "grab";
    refresh();
  };
  const down = (event: PointerEvent) => {
    if (
      event.button !== 0 ||
      fingers.size >= 2 ||
      (!event.isPrimary && fingers.size === 0)
    ) {
      return;
    }
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, event);
    if (fingers.size === 2) {
      cancel();
      const [a, b] = fingers.values();
      pinch = lens.scale() / Math.max(1, distance(a, b));
      return;
    }
    lens.freeze();
    const target = locate(event);
    const { clientX, clientY } = event;
    active = target;
    hover = undefined;
    refresh();
    canvas.style.cursor = "grabbing";
    if (!target) {
      tap.cancel();
      drag = lens.pan(clientX, clientY);
      return;
    }
    if (target.kind === "key") {
      tap.cancel();
      return;
    }
    canvas.style.cursor = target.kind === "seek" ? "ew-resize" : "ns-resize";
    tap.down(event);
    const control = target.read();
    const start = (control.value - control.min) / (control.max - control.min);
    const origin = lens.project(clientX, clientY).y;
    const pos = taper.toPosition(control.value);
    const absolute = Math.abs(origin - low - pos * travel) > 0.52;
    drag = (e) => {
      const point = lens.project(e.clientX, e.clientY);
      const fine = e.altKey ? 0.2 : 1;
      if (target.kind === "gain") {
        control.set(
          faderDb(
            absolute
              ? (point.y - low) / travel
              : pos + ((point.y - origin) * fine) / travel,
            e.altKey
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
    if (
      event.pointerType !== "touch" &&
      (target.kind === "seek" || (target.kind === "gain" && absolute))
    ) {
      drag(event);
    }
  };
  const move = (event: PointerEvent) => {
    if (fingers.size) {
      if (!fingers.has(event.pointerId)) {
        return;
      }
      fingers.set(event.pointerId, event);
      if (fingers.size === 2) {
        const [a, b] = fingers.values();
        lens.magnify(
          distance(a, b) * pinch,
          (a.clientX + b.clientX) / 2,
          (a.clientY + b.clientY) / 2
        );
      } else if (tap.move(event)) {
        drag?.(event);
      }
      return;
    }
    if (event.pointerType === "mouse") {
      hover = locate(event);
      lens.parallax(lens.mouse.x);
      canvas.style.cursor = hover ? "pointer" : "grab";
      refresh();
    }
  };
  const end = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId)) {
      return;
    }
    if (event.type !== "pointerup" || pinch) {
      cancel();
      if (!fingers.size) {
        pinch = 0;
      }
      return;
    }
    const target = locate(event);
    if (active && active.kind !== "key") {
      if (tap.up(active, event)) {
        const control = active.read();
        control.set(control.reset);
      } else if (
        active.kind === "seek" ||
        (event.pointerType === "touch" && active.kind === "gain")
      ) {
        drag?.(event);
      }
    } else if (active && active === target) {
      active.read().press();
    }
    active = undefined;
    drag = undefined;
    hover = event.pointerType === "mouse" ? target : undefined;
    canvas.style.cursor = hover ? "pointer" : "grab";
    refresh();
  };
  const abort = new AbortController();
  const { signal } = abort;
  canvas.addEventListener("pointerdown", down, { signal });
  canvas.addEventListener("pointermove", move, { signal });
  canvas.addEventListener("pointerup", end, { signal });
  canvas.addEventListener("pointercancel", end, { signal });
  canvas.addEventListener("lostpointercapture", end, { signal });
  canvas.addEventListener(
    "pointerleave",
    () => {
      if (!fingers.size) {
        hover = undefined;
        lens.parallax(0);
        refresh();
      }
    },
    { signal }
  );
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      lens.freeze();
      lens.magnify(
        lens.scale() * Math.exp(-event.deltaY * 0.001),
        event.clientX,
        event.clientY
      );
    },
    { passive: false, signal }
  );
  return {
    ...lens,
    dispose: () => abort.abort(),
    focus: (label: string | null) => {
      focus = label
        ? [...desk.targets.values()].find((item) => item.read().label === label)
        : undefined;
      refresh();
    },
    refresh,
  };
};
