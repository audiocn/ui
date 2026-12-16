import {
  AdditiveBlending,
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
import { barBeatAt, formatBarBeat, formatClock } from "@/lib/mix-set/controls";
import { KANAL_FABLE as song } from "@/lib/mix-set/kanal-fable";

import type { Bindings, Range, Switch } from "./controls";
import { displayedBeat, taper } from "./controls";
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
      ? new MeshBasicMaterial({ map, toneMapped: false, transparent: true })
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
 uniform vec2 levels, peaks;
 void main(){
 float row=floor(vUv.y*32.);
 float level=vUv.x<.5?levels.x:levels.y;
 vec3 tint=row>=30.?vec3(1.,.18,.08):row>=25.?vec3(1.,.72,.12):vec3(.21,1.,.68);
 vec2 d=abs(fract(vUv*vec2(2.,32.))-.5);
 float led=1.-smoothstep(.31,.47,max(d.x,d.y));
 float peak=vUv.x<.5?peaks.x:peaks.y;
 float held=step(.001,peak)*(1.-step(.5,abs(row-min(31.,floor(peak*32.)))));
 float power=max(held,step(row+0.5,level*32.));
 if(row==31.){power=step(1.,peak);tint=vec3(1.,.04,.01);}
 gl_FragColor=vec4(vec3(.036,.054,.06)+tint*(led*(.10+power*.88)+power*(.16-.11*d.x)),1.);
 }`,
    uniforms: { levels: { value: [0, 0] }, peaks: { value: [0, 0] } },
    vertexShader: `
 varying vec2 vUv;
 void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
 `,
  });

export const makeHardware = (
  root: Group,
  mix: MixSet,
  read: () => Bindings,
  resources: Set<{ dispose: () => void }>,
  draw: () => void
) => {
  const width = mix.strips.length * pitch + 4.35;
  const center = bay(width);
  const x = center - 0.71;
  const updates: ((dt: number, snap: boolean) => void)[] = [];
  const detach: (() => void)[] = [];
  const targets = new Map<Object3D, Target>();
  const shapes = new Map<string, RoundedBoxGeometry>();
  const metals = new Map<number, MeshStandardMaterial>();
  const metal = (color: number) => {
    let material = metals.get(color);
    if (!material) {
      material = new MeshStandardMaterial({
        color,
        metalness: 0.61,
        roughness: 0.31,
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
  resources.add(shade);
  resources.add(shadow);
  // Additive contact light stays local to the emitter, with no full-screen pass.
  const glow = print(
    2,
    2,
    (ctx) => {
      const gradient = ctx.createRadialGradient(0, 0, 0.22, 0, 0, 1);
      gradient.addColorStop(0, "#fff");
      gradient.addColorStop(0.52, "#fff6");
      gradient.addColorStop(1, "#fff0");
      ctx.fillStyle = gradient;
      ctx.fillRect(-1, -1, 2, 2);
    },
    48
  );
  const halo = (color: number, w: number, h: number, px: number, y: number) => {
    const material = new MeshBasicMaterial({
      blending: AdditiveBlending,
      color,
      depthWrite: false,
      map: glow,
      toneMapped: false,
      transparent: true,
    });
    const mesh = plate(root, w, h, material, px, y, 0.025);
    return { material, mesh };
  };
  const accent = halo(0xff_a2_55, 1, 1, 0, 0);
  accent.mesh.visible = false;
  const anchors = new Map<Target, Object3D>();
  const contact = (
    parent: Object3D,
    px: number,
    y: number,
    w: number,
    h: number
  ) => plate(parent, w, h, shade, px + 0.045, y - 0.073, 0.009);
  box(root, width + 0.18, height + 0.15, 0.68, 0.11, black, 0, 0, -0.38);
  box(root, width + 0.06, height + 0.06, 0.13, 0.048, 0x53_58_60, 0, 0, -0.066);
  const faceplate = () => {
    plate(
      root,
      width,
      height,
      new MeshStandardMaterial({
        envMapIntensity: 0.18,
        map: panel(
          width,
          mix.strips.map((s) => s.title)
        ),
        metalness: 0.12,
        roughness: 0.78,
      }),
      0,
      0,
      0.002
    );
  };
  const chassis = () => {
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
  };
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
  let highlighted: Target | undefined;
  let grabbed = false;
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
    const material = new MeshStandardMaterial({
      envMapIntensity: 0.25,
      roughness: 0.42,
    });
    const cap = box(root, w, h, 0.155, 0.05, material, px, y, 0.12);
    targets.set(cap, target);
    anchors.set(target, cap);
    const light = halo(color, 2.4 * w, 2.5 * h, px, y);
    light.material.opacity = 0.46;
    const glyph = plate(cap, 0.53, 0.355, label(title), 0, 0, 0.079);
    const pause =
      title === "▶" ? plate(cap, 0.53, 0.355, label("Ⅱ"), 0, 0, 0.08) : null;
    const lit = new Color(color);
    updates.push(() => {
      const { on } = readKey();
      const down = grabbed && highlighted === target;
      light.mesh.visible = down || on;
      cap.position.z = on ? 0.095 : 0.126;
      if (down) {
        cap.position.z = 0.063;
      }
      material.color.set(on || down ? color : 0x80_89_92);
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
  resources.add(smooth);
  resources.add(knurled);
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
    anchors.set(target, node);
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
    anchors.set(target, group);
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
    const peaks = material.uniforms.peaks.value;
    const hold = [0, 0];
    updates.push((dt) => {
      for (let i = 0; i < 2; i += 1) {
        const level = read().play.on ? levels[i] : 0;
        current[i] = read().play.on ? Math.max(level, current[i] - dt * 2) : 0;
        hold[i] -= dt;
        if (!read().play.on || level >= peaks[i] || hold[i] <= 0) {
          peaks[i] = current[i];
          hold[i] = level >= 1 ? 1.5 : 0.65;
        }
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
      updates.push((dt, snap) => {
        const peak = read().play.on ? levels[i] : 0;
        const angle = 0.63 - 1.26 * Math.max(0, 2 * peak - 1);
        needle.rotation.z = snap
          ? angle
          : angle + (needle.rotation.z - angle) * Math.exp(-19 * dt);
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
    anchors.set(seek, cursor);
    box(root, 3.35, 0.66, 0.08, 0.034, black, center, 3.65, 0.041);
    const lcd = print(3.21, 0.53, null, 180);
    const screen = lcd.image.getContext("2d");
    if (!screen) {
      throw new Error("Missing display context");
    }
    plate(root, 3.21, 0.53, lcd, center, 3.65, 0.085);
    let shown = -1;
    const display = (seconds: number) => {
      const beat = displayedBeat(seconds);
      if (beat === shown) {
        return;
      }
      shown = beat;
      screen.fillStyle = "#061d1d";
      screen.fillRect(-1.61, -0.27, 3.22, 0.54);
      lettering(screen, song.title.toUpperCase(), -0.72, 0, 0.181, "#adfbe3");
      lettering(
        screen,
        formatBarBeat(barBeatAt(beat, song)),
        0.43,
        0,
        0.24,
        "#66ffd4"
      );
      lettering(screen, formatClock(beat), 1.18, 0, 0.2, "#80cfc0");
      lcd.needsUpdate = true;
    };
    display(0);
    detach.push(
      mix.position.subscribe(({ seconds }) => {
        if (seconds === position) {
          return;
        }
        position = seconds;
        display(seconds);
        if (!read().play.on) {
          draw();
        }
        cursor.position.x =
          x + 1.64 * (Math.min(1, seconds / read().position.max) - 0.5);
      })
    );
  };
  return {
    chassis,
    dispose: () => {
      for (const fn of detach) {
        fn();
      }
    },
    faceplate,
    highlight: (target: Target | undefined, down: boolean) => {
      if (highlighted === target && grabbed === down) {
        return false;
      }
      highlighted = target;
      grabbed = down;
      accent.mesh.visible = Boolean(target);
      accent.material.opacity = down ? 1 : 0.62;
      const size = target?.kind === "intensity" ? 2.2 : 1.55;
      accent.mesh.scale.set(size, size, 1);
      return true;
    },
    master,
    seekX: x,
    strip,
    targets,
    update: (dt: number, snap: boolean) => {
      for (const update of updates) {
        update(dt, snap);
      }
      const anchor = highlighted && anchors.get(highlighted);
      if (anchor) {
        accent.mesh.position.set(anchor.position.x, anchor.position.y, 0.025);
      }
    },
    width,
  };
};
export type { Target };
