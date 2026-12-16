import { Plane, Raycaster, Vector2, Vector3 } from "three";
import type { PerspectiveCamera } from "three";

import { clamp } from "@/lib/audio/decibels";

export const view = (
  camera: PerspectiveCamera,
  width: number,
  draw: () => void
) => {
  const ray = new Raycaster();
  const plane = new Plane(new Vector3(0, 0, 1), 0);
  const point = new Vector3();
  const mouse = new Vector2();
  let bounds: Pick<DOMRect, "left" | "top" | "width" | "height">;
  const project = (x: number, y: number) => {
    mouse.set(
      (2 * (x - bounds.left)) / bounds.width - 1,
      1 - (2 * (y - bounds.top)) / bounds.height
    );
    ray.setFromCamera(mouse, camera);
    ray.ray.intersectPlane(plane, point);
    return point;
  };
  const fullWidth = (width + 1.05) * 1.1;
  const height = 9.05;
  let zoom = 1;
  let span = height;
  let panX = 0;
  let panY = 0;
  let portrait: boolean | undefined;
  let intro = 1;
  let tilt = 0;
  let goal = 0;
  const fitScale = () => Math.min(1, (height * camera.aspect) / fullWidth);
  const apply = () => {
    const { aspect } = camera;
    span = height / (portrait ? zoom : zoom * fitScale());
    const limitX = Math.max(0, (fullWidth - span * aspect) / 2);
    const limitY = Math.max(0, (height - span) / 2);
    panX = clamp(panX, -limitX, limitX);
    panY = clamp(panY, -limitY, limitY);
    const ease = intro ** 3;
    const distance =
      (span * (1 - 0.18 * ease)) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const pitch = 0.39 + ease * 0.39;
    const y = panY - 0.34;
    camera.position.set(
      panX + tilt * distance,
      y - Math.sin(pitch) * distance,
      Math.cos(pitch) * distance
    );
    camera.lookAt(panX, y, 0);
    camera.updateMatrixWorld();
  };
  const move = (x: number, y: number) => {
    panX = x;
    panY = y;
    apply();
    draw();
  };
  const magnify = (scale: number, x: number, y: number) => {
    const anchor = project(x, y);
    const ax = anchor.x;
    const ay = anchor.y;
    zoom = clamp(scale, portrait ? fitScale() : 0.6, 2.8);
    apply();
    project(x, y);
    move(panX + ax - point.x, panY + ay - point.y);
  };
  return {
    animate: (dt: number, reduced: boolean, playing: boolean) => {
      if (intro === 0 && (reduced ? tilt === 0 : tilt === goal || !playing)) {
        return false;
      }
      intro = reduced ? 0 : Math.max(0, intro - dt / 1.2);
      tilt = reduced ? 0 : tilt + (goal - tilt) * (1 - Math.exp(-7 * dt));
      if (!reduced && Math.abs(goal - tilt) < 0.0001) {
        tilt = goal;
      }
      apply();
      return intro > 0;
    },
    freeze: () => {
      intro = 0;
      goal = tilt;
      apply();
      draw();
    },
    magnify,
    mouse,
    pan: (x: number, y: number) => {
      const px = panX;
      const py = panY;
      return (event: PointerEvent) =>
        move(
          px - ((event.clientX - x) * span) / bounds.height,
          py + ((event.clientY - y) * span) / bounds.height
        );
    },
    parallax: (x: number) => {
      goal = 0.024 * clamp(x, -1, 1);
    },
    project,
    ray,
    resize: (rect: typeof bounds) => {
      bounds = rect;
      const narrow = camera.aspect < 1;
      if (portrait !== narrow) {
        portrait = narrow;
        zoom = 1;
        panY = 0;
        // Start on the master bay with transport in reach on narrow screens.
        panX = portrait
          ? Math.min(
              width / 2 - 2.04,
              Math.max(0, (width + 1.25 - height * camera.aspect) / 2)
            )
          : 0;
      }
      apply();
      draw();
    },
    scale: () => zoom,
    zoom: (dir: number) => {
      intro = 0;
      if (dir === 0) {
        zoom = portrait ? fitScale() : 1;
        move(0, 0);
        return;
      }
      magnify(
        zoom * 1.25 ** dir,
        bounds.left + bounds.width / 2,
        bounds.top + bounds.height / 2
      );
    },
  };
};
