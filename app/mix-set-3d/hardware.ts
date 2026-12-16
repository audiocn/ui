import {
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import type { Material, Object3D } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

import type { MixSet } from "@/components/blocks/mix-set/use-mix-set";
import { dbToLevel } from "@/lib/audio/decibels";
import { formatClock } from "@/lib/mix-set/controls";

import type { Bindings, Range, Switch } from "./controls";
import { taper } from "./controls";
import {
  bay,
  dialY,
  height,
  lettering,
  low,
  panel,
  pitch,
  print,
  stripX,
  switchY,
  travel,
  vuFace,
  walnut,
} from "./print";

type Target =
  | { kind: "key"; read: () => Switch }
  | { kind: "gain" | "pan" | "intensity" | "seek"; read: () => Range };
const black = 0x14_17_1c;
const ivory = 0xde_db_cf;
const amber = 0xff_67_25;

const plate = (
  parent: Object3D,
  w: number,
  h: number,
  map: CanvasTexture | Material,
  px: number,
  y: number,
  z: number
) => {
  const part = new Mesh(
    new PlaneGeometry(w, h),
    map instanceof CanvasTexture
      ? new MeshBasicMaterial({ map, transparent: true })
      : map
  );
  parent.add(part);
  part.position.set(px, y, z);
  return part;
};
const ladder = () =>
  new ShaderMaterial({
    fragmentShader: `
 varying vec2 vUv;
 uniform vec2 levels;
 void main(){
 float row=floor(vUv.y*32.);
 float level=vUv.x<.5?levels.x:levels.y;
 vec3 tint=row>=30.?vec3(1.,.18,.08):row>=25.?vec3(1.,.72,.12):vec3(.21,1.,.68);
 vec2 d=abs(fract(vUv*vec2(2.,32.))-.5);
 float led=1.-smoothstep(.31,.47,max(d.x,d.y));
 float power=step(row+0.5,level*32.);
 gl_FragColor=vec4(vec3(.036,.054,.06)+tint*(led*(.10+power*.88)+power*.09),1.);
 }`,
    uniforms: { levels: { value: [0, 0] } },
    vertexShader: `
 varying vec2 vUv;
 void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
 `,
  });

export const makeHardware = (
  root: Group,
  mix: MixSet,
  read: () => Bindings,
  canvas: HTMLCanvasElement,
  draw: () => void
) => {
  const width = mix.strips.length * pitch + 4.35;
  const center = bay(width);
  const x = center - 0.71;
  const updates: (() => void)[] = [];
  const detach: (() => void)[] = [];
  const targets = new Map<Object3D, Target>();
  const shapes = new Map<string, RoundedBoxGeometry>();
  const metals = new Map<number, MeshStandardMaterial>();
  const metal = (color: number) => {
    let material = metals.get(color);
    if (!material) {
      material = new MeshStandardMaterial({
        color,
        metalness: 0.38,
        roughness: 0.39,
      });
      metals.set(color, material);
    }
    return material;
  };
  const box = (
    parent: Object3D,
    w: number,
    h: number,
    d: number,
    r: number,
    material: number | Material,
    px: number,
    y: number,
    z: number
  ) => {
    const key = [w, h, d, r].join(",");
    let geo = shapes.get(key);
    if (!geo) {
      geo = new RoundedBoxGeometry(w, h, d, 1, r);
      shapes.set(key, geo);
    }
    const part = new Mesh(
      geo,
      typeof material === "number" ? metal(material) : material
    );
    parent.add(part);
    part.position.set(px, y, z);
    return part;
  };
  const shadow = print(2, 2, (ctx) => {
    const gradient = ctx.createRadialGradient(0, 0, 0.33, 0, 0, 1);
    gradient.addColorStop(0, "#000e");
    gradient.addColorStop(0.6, "#0006");
    gradient.addColorStop(1, "#0000");
    ctx.fillStyle = gradient;
    ctx.fillRect(-1, -1, 2, 2);
  });
  const shade = new MeshBasicMaterial({
    depthWrite: false,
    map: shadow,
    transparent: true,
  });
  const contact = (
    parent: Object3D,
    px: number,
    y: number,
    w: number,
    h: number
  ) => plate(parent, w, h, shade, px + 0.045, y - 0.073, 0.009);
  box(root, width + 0.18, height + 0.15, 0.68, 0.11, black, 0, 0, -0.38);
  box(root, width + 0.06, height + 0.06, 0.13, 0.048, 0x53_58_60, 0, 0, -0.066);
  plate(
    root,
    width,
    height,
    new MeshStandardMaterial({
      map: panel(
        width,
        mix.strips.map((s) => s.title)
      ),
      metalness: 0.24,
      roughness: 0.58,
    }),
    0,
    0,
    0.002
  );
  const floorShadow = print(
    width + 3,
    height + 3,
    (ctx) => {
      ctx.shadowBlur = 26;
      ctx.shadowColor = "black";
      ctx.fillStyle = "#000d";
      ctx.fillRect(-width / 2, -height / 2, width, height);
    },
    24
  );
  plate(root, width + 3, height + 3, floorShadow, 0, 0, -0.8);
  const wood = new MeshStandardMaterial({ map: walnut(), roughness: 0.42 });
  for (const sign of [-1, 1]) {
    box(
      root,
      0.34,
      height + 0.21,
      0.82,
      0.055,
      wood,
      sign * (width / 2 + 0.18),
      0,
      -0.3
    );
  }
  const labels = new Map<string, CanvasTexture>();
  const label = (title: string) => {
    let map = labels.get(title);
    if (!map) {
      map = print(
        0.6,
        0.4,
        (ctx) =>
          lettering(
            ctx,
            title,
            0,
            0,
            title.length > 2 ? 0.158 : 0.265,
            "#101418",
            "sans-serif"
          ),
        220
      );
      labels.set(title, map);
    }
    return map;
  };
  let pressed: Target | null = null;
  const key = (
    px: number,
    y: number,
    w: number,
    h: number,
    readKey: () => Switch,
    title: string,
    color: number
  ) => {
    const target: Target = { kind: "key", read: readKey };
    contact(root, px, y, w * 1.65, h * 1.74);
    box(root, w + 0.065, h + 0.065, 0.079, 0.04, black, px, y, 0.032);
    const material = new MeshStandardMaterial({ roughness: 0.32 });
    const cap = box(root, w, h, 0.155, 0.05, material, px, y, 0.12);
    targets.set(cap, target);
    const glyph = plate(cap, 0.53, 0.355, label(title), 0, 0, 0.079);
    const pause =
      title === "▶" ? plate(cap, 0.53, 0.355, label("Ⅱ"), 0, 0, 0.08) : null;
    const lit = new Color(color);
    updates.push(() => {
      const { on } = readKey();
      const down = pressed === target;
      cap.position.z = on ? 0.095 : 0.126;
      if (down) {
        cap.position.z = 0.063;
      }
      material.color.set(on || down ? color : 0x9a_a2_a7);
      material.emissive.copy(lit).multiplyScalar(on || down ? 0.58 : 0);
      if (pause) {
        pause.visible = on;
        glyph.visible = !on;
      }
    });
  };
  // All pots share two buffers, including the larger intensity dial.
  const smooth = new CylinderGeometry(0.97, 1, 1, 80);
  const knurled = smooth.clone();
  const attr = knurled.attributes.position;
  for (let i = 0; i < attr.count; i += 1) {
    const a = attr.getX(i);
    const b = attr.getZ(i);
    if (Math.cos(Math.atan2(a, b) * 40) < 0) {
      attr.setXYZ(i, a * 0.94, attr.getY(i), b * 0.94);
    }
  }
  knurled.computeVertexNormals();
  const dial = (
    px: number,
    y: number,
    r: number,
    target: Extract<Target, { read: () => Range }>
  ) => {
    contact(root, px, y, 3.8 * r, 3.8 * r);
    const node = new Group();
    root.add(node);
    node.position.set(px, y, 0);
    const drum = (
      radius: number,
      z: number,
      d: number,
      color: number,
      ridges = false
    ) => {
      const geo = ridges ? knurled : smooth;
      const mesh = new Mesh(geo, metal(color));
      mesh.scale.set(radius, d, radius);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.z = z;
      node.add(mesh);
      targets.set(mesh, target);
    };
    drum(r * 1.1, 0.045, 0.086, 0x09_0b_0d);
    drum(r, 0.194, 0.274, 0x23_25_2a, true);
    drum(r * 0.94, 0.343, 0.042, 0x87_89_8a);
    drum(r * 0.87, 0.37, 0.025, 0x33_39_40);
    box(node, 0.049, r * 0.79, 0.021, 0.009, amber, 0, r * 0.555, 0.392);
    updates.push(() => {
      const { value, min, max } = target.read();
      node.rotation.z = (0.5 - (value - min) / (max - min)) * Math.PI * 1.5;
    });
  };
  const slide = (px: number, get: () => Range, master = false) => {
    const target: Target = { kind: "gain", read: get };
    const track = box(
      root,
      0.56,
      travel + 0.17,
      0.01,
      0.004,
      new MeshBasicMaterial({ visible: false }),
      px,
      low + travel / 2,
      0.016
    );
    targets.set(track, target);
    const group = new Group();
    root.add(group);
    group.position.x = px;
    contact(group, 0, 0, 1.15, 1.28);
    const cap = box(
      group,
      0.553,
      0.745,
      0.215,
      0.056,
      master ? amber : ivory,
      0,
      0,
      0.141
    );
    targets.set(cap, target);
    box(group, 0.55, 0.047, 0.012, 0.003, black, 0, 0, 0.25);
    for (const side of [-1, 1]) {
      const lip = box(
        group,
        0.55,
        0.211,
        0.085,
        0.029,
        master ? amber : ivory,
        0,
        side * 0.244,
        0.24
      );
      lip.rotation.x = side * 0.21;
    }
    updates.push(() => {
      group.position.y = low + travel * taper.toPosition(get().value);
    });
  };
  const meter = (px: number, id: string) => {
    const material = ladder();
    plate(root, 0.163, travel, material, px + 0.44, low + travel / 2, 0.008);
    const source = id === "master" ? mix.meters.master : mix.meters.strip(id);
    const levels = [0, 0];
    detach.push(
      source.meter.subscribe(({ channels }) => {
        levels[0] = dbToLevel(channels[0]?.peakDb);
        levels[1] = dbToLevel(channels[1]?.peakDb);
      })
    );
    const current = material.uniforms.levels.value;
    updates.push(() => {
      for (const i of [0, 1]) {
        current[i] = read().play.on
          ? Math.max(levels[i], current[i] - 0.033)
          : 0;
      }
    });
    return levels;
  };
  const strip = (index: number) => {
    const px = stripX(width, index);
    const get = () => read().strips[index];
    dial(px, dialY, 0.317, { kind: "pan", read: () => get().pan });
    key(px - 0.263, switchY, 0.414, 0.429, () => get().mute, "M", 0xff_45_26);
    key(px + 0.263, switchY, 0.414, 0.429, () => get().solo, "S", 0xff_bf_22);
    slide(px - 0.025, () => get().gain);
    meter(px - 0.025, get().id);
    const dim = plate(
      root,
      1.035,
      0.45,
      new MeshBasicMaterial({ color: 0, opacity: 0.64, transparent: true }),
      px,
      3.56,
      0.012
    );
    updates.push(() => {
      dim.visible = get().dim || get().mute.on;
    });
  };
  const master = () => {
    const px = center + 1.04;
    slide(px, () => read().master, true);
    const levels = meter(px, "master");
    const face = vuFace();
    for (const i of [0, 1]) {
      const ax = center + (i - 0.5) * 1.69;
      box(root, 1.65, 1.29, 0.135, 0.062, black, ax, 2.52, 0.07);
      plate(root, 1.54, 1.16, face, ax, 2.52, 0.14);
      const needle = new Group();
      root.add(needle);
      needle.position.set(ax, 2.03, 0.154);
      box(needle, 0.018, 0.92, 0.012, 0.003, 0x28_19_14, 0, 0.46, 0);
      box(root, 0.46, 0.12, 0.05, 0.024, black, ax, 2.015, 0.17);
      updates.push(() => {
        const peak = read().play.on ? levels[i] : 0;
        const angle = 0.63 - 1.26 * Math.max(0, 2 * peak - 1);
        needle.rotation.z += 0.27 * (angle - needle.rotation.z);
      });
    }
    key(px, switchY, 0.77, 0.395, () => read().mute, "MUTE", 0xff_45_26);
    dial(x, 0.29, 0.505, { kind: "intensity", read: () => read().intensity });
    key(x - 0.443, -1.309, 0.78, 0.578, () => read().stop, "■", amber);
    key(x + 0.443, -1.309, 0.78, 0.578, () => read().play, "▶", 0x31_ff_ad);
    key(x - 0.443, -2.066, 0.78, 0.578, () => read().prev, "◀◀", amber);
    key(x + 0.443, -2.066, 0.78, 0.578, () => read().next, "▶▶", amber);
    let position = 0;
    const seek: Target = {
      kind: "seek",
      read: () => ({ ...read().position, text: formatClock(position) }),
    };
    const rail = box(
      root,
      1.84,
      0.422,
      0.024,
      0.01,
      new MeshBasicMaterial({ visible: false }),
      x,
      -3.12,
      0.016
    );
    targets.set(rail, seek);
    const cursor = box(
      root,
      0.123,
      0.305,
      0.123,
      0.028,
      amber,
      x,
      -3.12,
      0.077
    );
    targets.set(cursor, seek);
    detach.push(
      mix.position.subscribe(({ seconds }) => {
        if (seconds === position) {
          return;
        }
        position = seconds;
        if (!read().play.on) {
          draw();
        }
        cursor.position.x =
          x + 1.64 * (Math.min(1, seconds / read().position.max) - 0.5);
      })
    );
    updates.push(() => {
      canvas.dataset.peak = String(Math.max(...levels) * 60 - 60);
    });
  };
  return {
    dispose: () => {
      for (const fn of detach) {
        fn();
      }
    },
    master,
    press: (target: Target | null) => {
      pressed = target;
    },
    seekX: x,
    strip,
    targets,
    update: () => {
      for (const update of updates) {
        update();
      }
    },
    width,
  };
};
export type { Target };
