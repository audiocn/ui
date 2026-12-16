import { CanvasTexture, SRGBColorSpace } from "three";

import { taper } from "./controls";

// World units on the faceplate. Positive Y runs toward the back of the desk.
export const pitch = 1.22;
export const height = 8.3;
export const low = -2.79;
export const travel = 3.32;
export const bay = (width: number) => width / 2 - 2.04;
export const stripX = (width: number, index: number) =>
  -width / 2 + 0.93 + index * pitch;
export const dialY = 2.45;
export const switchY = 1.39;

export const print = (
  width: number,
  h: number,
  paint: ((ctx: CanvasRenderingContext2D) => void) | null,
  density = 150
) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(h * density);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Missing texture context");
  }
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(canvas.width / width, canvas.height / h);
  paint?.(ctx);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

const white = "#e3e3dc";
const steel = "#a8b6bd";
const orange = "#ff7938";
export const lettering = (
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color = white,
  font = "monospace"
) => {
  ctx.font = `bold ${size * 100}px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.save();
  ctx.scale(0.01, 0.01);
  ctx.fillText(text, x * 100, -y * 100);
  ctx.restore();
};
const rect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) => {
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 2, -y - h / 2, w, h);
};
const arc = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number
) => {
  for (let i = -10; i <= 10; i += 1) {
    const a = i * Math.PI * 0.075;
    const long = i % 5 === 0;
    ctx.save();
    ctx.translate(x, -y);
    ctx.rotate(a);
    rect(
      ctx,
      0,
      r,
      long ? 0.03 : 0.018,
      long ? 0.09 : 0.05,
      i === 0 ? orange : white
    );
    ctx.restore();
  }
};
const scale = (ctx: CanvasRenderingContext2D, x: number) => {
  rect(ctx, x, low + travel / 2, 0.112, travel + 0.78, "#69737a");
  rect(ctx, x, low + travel / 2 + 0.011, 0.112, travel + 0.77, "#080a0d");
  rect(ctx, x + 0.44, low + travel / 2, 0.203, travel + 0.14, "#090d0e");
  for (const db of [6, 4, 2, 0, -5, -10, -15, -20, -30, -40, -60]) {
    const y = low + travel * taper.toPosition(db);
    rect(ctx, x - 0.185, y, 0.16, 0.017, db === 0 ? orange : steel);
    rect(ctx, x + 0.19, y, 0.16, 0.017, db === 0 ? orange : steel);
    lettering(
      ctx,
      db === -60 ? "∞" : String(db),
      x - 0.406,
      y,
      0.137,
      db === 0 ? orange : white
    );
  }
};
const grain = (ctx: CanvasRenderingContext2D) => {
  // Tile the finish instead of reading back every pixel of the plate.
  const tile = document.createElement("canvas");
  tile.width = 128;
  tile.height = 128;
  const paint = tile.getContext("2d");
  if (!paint) {
    return;
  }
  const image = paint.createImageData(128, 128);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = Math.random() * 255;
    image.data[i] = n;
    image.data[i + 1] = n;
    image.data[i + 2] = n;
    image.data[i + 3] = 12;
  }
  paint.putImageData(image, 0, 0);
  const pattern = ctx.createPattern(tile, "repeat");
  if (pattern) {
    ctx.resetTransform();
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
};
export const panel = (width: number, titles: string[]) =>
  print(
    width,
    height,
    (ctx) => {
      const center = bay(width);
      rect(ctx, 0, 0, width, height, "#323a43");
      rect(ctx, center, 0, 3.54, 8.25, "#252b33");
      for (const [index, title] of titles.entries()) {
        const x = stripX(width, index);
        rect(ctx, x + pitch / 2, 0, 0.022, 8.24, "#10141a");
        rect(ctx, x + pitch / 2 + 0.019, 0, 0.017, 8.24, "#55606a");
        rect(ctx, x, 3.56, 1.04, 0.46, "#171d23");
        lettering(
          ctx,
          title.toUpperCase(),
          x,
          3.56,
          0.212,
          white,
          "sans-serif"
        );
        arc(ctx, x, dialY, 0.44);
        lettering(ctx, "L", x - 0.38, 2.035, 0.13, steel);
        lettering(ctx, "R", x + 0.38, 2.035, 0.13, steel);
        scale(ctx, x - 0.025);
        rect(ctx, x, -3.62, 0.94, 0.33, "#c6c6b9");
        lettering(
          ctx,
          String(index + 1).padStart(2, "0"),
          x,
          -3.62,
          0.23,
          "#181b20"
        );
      }
      rect(ctx, center - 0.57, 1.36, 2.08, 0.019, "#64707a");
      lettering(ctx, "STEREO   /   OUTPUT", center - 0.57, 1.64, 0.134, steel);
      const x = center - 0.71;
      arc(ctx, x, 0.29, 0.69);
      lettering(ctx, "INTENSITY", x, -0.65, 0.174);
      lettering(ctx, "0", x - 0.59, -0.3, 0.155, steel);
      lettering(ctx, "10", x + 0.59, -0.3, 0.155, steel);
      rect(ctx, center + 0.31, -1.23, 0.019, 4.9, "#56616e");
      scale(ctx, center + 1.04);
      lettering(ctx, "MASTER", center + 1.04, -3.62, 0.208, orange);
      lettering(ctx, "POSITION", x, -2.74, 0.146, steel);
      rect(ctx, x, -3.12, 1.78, 0.18, "#090c0e");
      for (let i = 0; i <= 24; i += 1) {
        rect(
          ctx,
          x - 0.82 + (i * 1.64) / 24,
          -3.36,
          0.017,
          i % 4 === 0 ? 0.14 : 0.06,
          steel
        );
      }
      lettering(ctx, "01", x - 0.82, -3.62, 0.14);
      lettering(ctx, "24", x + 0.82, -3.62, 0.14);
      for (const side of [-1, 1]) {
        for (const y of [-3.9, 0, 3.9]) {
          const sx = side * (width / 2 - 0.155);
          ctx.beginPath();
          ctx.arc(sx, y, 0.084, 0, Math.PI * 2);
          ctx.fillStyle = "#0b1016";
          ctx.fill();
          ctx.beginPath();
          ctx.arc(sx, y, 0.065, 0, Math.PI * 2);
          ctx.fillStyle = "#82878a";
          ctx.fill();
          rect(ctx, sx, -y, 0.089, 0.02, "#111");
        }
      }
      grain(ctx);
    },
    120
  );

export const vuFace = () =>
  print(
    1.54,
    1.16,
    (ctx) => {
      const wash = ctx.createRadialGradient(0, 0.35, 0.08, 0, 0.22, 1.02);
      wash.addColorStop(0, "#fff4bf");
      wash.addColorStop(0.76, "#ffc467");
      wash.addColorStop(1, "#90501b");
      ctx.fillStyle = wash;
      ctx.fillRect(-1, -1, 2, 2);
      for (let i = 0; i <= 30; i += 1) {
        const angle = (i - 15) * 0.042;
        const ink = i >= 23 ? "#bd3317" : "#332116";
        ctx.save();
        ctx.translate(0, 0.49);
        ctx.rotate(angle);
        rect(ctx, 0, 0.786, 0.038, 0.038, ink);
        rect(ctx, 0, 0.854, 0.01, i % 5 === 0 ? 0.115 : 0.05, ink);
        if (i % 5 === 0) {
          lettering(
            ctx,
            ["−30", "20", "10", "7", "3", "0", "+3"][i / 5],
            0,
            0.98,
            0.097,
            ink
          );
        }
        ctx.restore();
      }
      lettering(ctx, "VU", 0, 0.026, 0.172, "#362213", "sans-serif");
      lettering(ctx, "dB", 0, -0.157, 0.082, "#523920");
    },
    250
  );

export const walnut = () =>
  print(0.34, height, (ctx) => {
    rect(ctx, 0, 0, 0.34, height, "#86482e");
    for (let i = 0; i < 320; i += 1) {
      const x = Math.random() * 0.4 - 0.2;
      ctx.beginPath();
      ctx.moveTo(x, -4.2);
      ctx.bezierCurveTo(x + 0.09, -1, x - 0.12, 1, x + 0.03, 4.2);
      ctx.strokeStyle = i % 2 ? "#36150350" : "#e4985c38";
      ctx.lineWidth = 0.004;
      ctx.stroke();
    }
  });

// A small studio panorama for reflections. White strips break up the metal
// edges and the warm and cool banks face opposite sides of the desk.
export const softboxes = () =>
  print(
    2,
    1,
    (ctx) => {
      rect(ctx, 0, 0, 2, 1, "#30303a");
      rect(ctx, 0, -0.25, 2, 0.5, "#141521");
      rect(ctx, 0, 0.39, 2, 0.22, "#9597a0");
      rect(ctx, 0.24, 0.09, 0.14, 0.36, "#daeaff");
      rect(ctx, 0.79, 0.14, 0.25, 0.26, "#ffe7c0");
      rect(ctx, 0.5, 0.27, 0.48, 0.036, "#fff");
      rect(ctx, -0.54, 0.09, 0.52, 0.18, "#cde3ff");
      for (const x of [-0.9, -0.14, 0.36, 0.58, 0.95]) {
        rect(ctx, x, 0.02, 0.026, 0.38, "#fff");
      }
    },
    256
  );
