import { chaseCamera } from "./view-config.mjs?v=0.14.0";
import { getKart, kartPhysics } from "./karts.mjs?v=0.14.0";
// TURBO KART — rendering. Three.js scene (terrain, sky, PBR karts, particles, bloom) with a 2D canvas fallback.
import { at, project, angleDiff, clamp, ground, inRange, wrap, ITEMS } from "./core.mjs?v=0.14.0";

export const hex = (n) => "#" + n.toString(16).padStart(6, "0");
// Safari / older Android WebViews may not implement CanvasRenderingContext2D.roundRect.
export function roundedPath(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === "function") return ctx.roundRect(x, y, w, h, r);
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- minimap / thumbnails
export function drawMap(canvas, track, racers = [], me = "", thumbnail = false) {
  const ctx = canvas.getContext("2d"),
    w = canvas.width,
    h = canvas.height,
    ns = track.nodes,
    xs = ns.map((n) => n.x),
    zs = ns.map((n) => n.z),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minZ = Math.min(...zs),
    maxZ = Math.max(...zs),
    s = Math.min((w - 24) / (maxX - minX), (h - 24) / (maxZ - minZ)),
    cx = (minX + maxX) / 2,
    cz = (minZ + maxZ) / 2;
  const pos = (x, z) => [w / 2 - (x - cx) * s, h / 2 - (z - cz) * s];
  ctx.clearRect(0, 0, w, h);
  if (thumbnail) {
    const gr = ctx.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, hex(track.sky));
    gr.addColorStop(1, hex(track.ground));
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  ns.forEach((n, i) => (i ? ctx.lineTo(...pos(n.x, n.z)) : ctx.moveTo(...pos(n.x, n.z))));
  ctx.closePath();
  ctx.strokeStyle = thumbnail ? "#ffffffcc" : "#ffffff55";
  ctx.lineWidth = thumbnail ? 11 : 8;
  ctx.stroke();
  ctx.strokeStyle = thumbnail ? hex(track.road) : "#1d2c40";
  ctx.lineWidth = thumbnail ? 7 : 5;
  ctx.stroke();
  for (const f of track.features || []) {
    if (f.type === "ice") continue;
    const a = at(track, f.s0),
      b = at(track, f.gap ? f.g1 : f.s1);
    ctx.beginPath();
    ctx.moveTo(...pos(a.x, a.z));
    ctx.lineTo(...pos(b.x, b.z));
    ctx.strokeStyle = f.type === "boost" ? "#ffb02e" : "#ff3d5a";
    ctx.lineWidth = thumbnail ? 6 : 5;
    ctx.stroke();
  }
  const p = at(track, 0);
  ctx.fillStyle = "#fff";
  ctx.fillRect(pos(p.x, p.z)[0] - 3, pos(p.x, p.z)[1] - 3, 6, 6);
  const sorted = [...racers].sort((a, b) => (a.id === me) - (b.id === me));
  for (const r of sorted) {
    const [x, y] = pos(r.x, r.z);
    ctx.beginPath();
    ctx.arc(x, y, r.id === me ? 5.5 : 3.6, 0, Math.PI * 2);
    ctx.fillStyle = r.id === me ? "#edff50" : hex(r.color);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#0b1524";
    ctx.stroke();
  }
}

// ---------------------------------------------------------------- 2D fallback
function fallback(host) {
  host.replaceChildren();
  const c = document.createElement("canvas");
  host.append(c);
  const ctx = c.getContext("2d");
  let track;
  return {
    kind: "2D",
    quality: "low",
    setQuality() {},
    build(t) {
      track = t;
    },
    render(s, id, menu) {
      if (!track || !s) return;
      const w = host.clientWidth,
        h = host.clientHeight,
        d = Math.min(devicePixelRatio, 2);
      if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
        c.width = w * d;
        c.height = h * d;
      }
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.fillStyle = hex(track.ground);
      ctx.fillRect(0, 0, w, h);
      const r = s.racers.find((r) => r.id === id) || s.racers[0];
      const scale = menu ? Math.min(w, h) / 380 : Math.min(w, h) / (w < h ? 125 : 116);
      ctx.save();
      ctx.translate(w * 0.5, h * (menu ? 0.5 : 0.65));
      ctx.scale(-scale, scale);
      ctx.rotate(menu ? 0 : -r.heading);
      ctx.translate(-r.x, r.z);
      ctx.lineJoin = "round";
      ctx.beginPath();
      track.nodes.forEach((n, i) => (i ? ctx.lineTo(n.x, -n.z) : ctx.moveTo(n.x, -n.z)));
      ctx.closePath();
      ctx.strokeStyle = "#f1f3e8";
      ctx.lineWidth = track.width + 2;
      ctx.stroke();
      ctx.strokeStyle = hex(track.road);
      ctx.lineWidth = track.width;
      ctx.stroke();
      for (const f of track.features) {
        if (f.type === "ice") continue;
        for (let k = f.s0; k < f.s1; k += 1) {
          const p = at(track, k, f.type === "boost" ? (f.lane || 0) * (track.width / 2) : 0);
          ctx.fillStyle = f.type === "boost" ? "#ffb02e" : "#ff3d5a";
          const sz = f.type === "boost" ? f.span * track.width : track.width;
          ctx.fillRect(p.x - sz / 4, -p.z - sz / 4, sz / 2, sz / 2);
        }
      }
      for (const b of s.boxes) {
        if (b.cd > 0) continue;
        const q = boxLocations[b.id];
        if (!q) continue;
        ctx.fillStyle = "#53dfff";
        ctx.fillRect(q.x - 0.9, -q.z - 0.9, 1.8, 1.8);
      }
      for (const hz of s.hazards) {
        ctx.fillStyle = hz.type === "banana" ? "#ffd93d" : hz.type === "missile" ? "#ff4d5e" : hz.type === "cloud" ? "#333" : "#53dfff";
        ctx.beginPath();
        ctx.arc(hz.x, -hz.z, 1, 0, 7);
        ctx.fill();
      }
      for (const o of s.racers) {
        ctx.save();
        ctx.translate(o.x, -o.z);
        ctx.rotate(o.yaw);
        if (o.boost) {
          ctx.fillStyle = "#ffab33";
          ctx.beginPath();
          ctx.moveTo(-0.5, 1.3);
          ctx.lineTo(0, 3.4);
          ctx.lineTo(0.5, 1.3);
          ctx.fill();
        }
        ctx.fillStyle = hex(o.color);
        ctx.beginPath();
        const shape = getKart(o.kart).shape;
        const wide = ["truck","buggy","beetle"].includes(shape);
        roundedPath(ctx, wide?-1.05:-.85, -1.4, wide?2.1:1.7, 2.8, ["bubble","beetle","roadster"].includes(shape)?.8:shape==="truck"?.08:.35);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    },
  };
}

let boxLocations = [];
export function setBoxLocations(boxes) {
  boxLocations = boxes;
}

export async function createVisual(host, quality = "high") {
  let T;
  try {
    T = await import("three");
  } catch (e) {
    console.warn("three import failed", e);
    return fallback(host);
  }
  let addons = null;
  try {
    const [ec, rp, ub, op] = await Promise.all([
      import("three/addons/postprocessing/EffectComposer.js"),
      import("three/addons/postprocessing/RenderPass.js"),
      import("three/addons/postprocessing/UnrealBloomPass.js"),
      import("three/addons/postprocessing/OutputPass.js"),
    ]);
    addons = { EffectComposer: ec.EffectComposer, RenderPass: rp.RenderPass, UnrealBloomPass: ub.UnrealBloomPass, OutputPass: op.OutputPass };
  } catch (e) {
    console.warn("post-processing unavailable", e);
  }
  try {
    return threeVisual(host, T, addons, quality);
  } catch (e) {
    console.warn(e);
    return fallback(host);
  }
}

// ---------------------------------------------------------------- themes
const URBAN_GROUND = [0x6f9a52, 0x86a95e, 0x9a9e9f, 0xb7bab9];
const THEMES = {
  gangnam: {
    sky: [0x3f86d8, 0xd9ecfb, 0xb9c6cf],
    sun: { dir: [-0.45, 0.7, 0.35], color: 0xfff1db, i: 3.3 },
    hemi: [0xe3f0ff, 0x6c6f73, 0.85],
    fog: [0xcfdde8, 200, 900],
    exposure: 1.0,
    env: 1.0,
    bloom: [0.25, 0.45, 0.9],
    terrain: { type: "urban", amp: 0, base: 0, c: URBAN_GROUND },
    road: { base: "#3b3f46", grain: 0.07, center: "#ffc928", edge: "#f2f2ee", style: "korea", lanes: [0.17, 0.33, 0.67, 0.83] },
    rail: "sidewalk",
    curb: [0x9fa3a6, 0xb9bcbe],
    mountains: 0x7f97a6,
    scenery: "urban",
    urban: "gangnam",
  },
  gangbyeon: {
    sky: [0x2f74cf, 0xbfdcf2, 0x9fb5c2],
    sun: { dir: [0.6, 0.55, 0.2], color: 0xfff0dc, i: 3.4 },
    hemi: [0xe2efff, 0x5d6b6a, 0.85],
    fog: [0xc6d9e6, 240, 1100],
    exposure: 1.0,
    env: 1.0,
    bloom: [0.3, 0.5, 0.86],
    terrain: { type: "urban", amp: 0, base: 0, c: URBAN_GROUND },
    road: { base: "#43464c", grain: 0.07, center: null, edge: "#f2f2ee", style: "highway", lanes: [0.33, 0.67] },
    rail: "barrier",
    curb: [0xa7aaad, 0xa7aaad],
    mountains: 0x6f8aa0,
    water: { level: -3.2, deep: 0x103a4f, shallow: 0x24647a, sky: 0x5d8aa3 },
    scenery: "urban",
    urban: "gangbyeon",
  },
  bongcheon: {
    sky: [0x4a8ee0, 0xe2f1fd, 0xc3d2d8],
    sun: { dir: [0.4, 0.68, -0.5], color: 0xfff3e0, i: 3.2 },
    hemi: [0xe6f2ff, 0x6a7058, 0.85],
    fog: [0xd6e4ee, 180, 820],
    exposure: 1.0,
    env: 0.95,
    bloom: [0.25, 0.45, 0.9],
    terrain: { type: "urban", amp: 18, base: 0, c: URBAN_GROUND },
    road: { base: "#3e4148", grain: 0.08, center: "#ffc928", edge: "#f2f2ee", style: "korea", lanes: [0.25, 0.75] },
    rail: "sidewalk",
    curb: [0x9fa3a6, 0xb9bcbe],
    mountains: 0x5f7f68,
    scenery: "urban",
    urban: "bongcheon",
  },
  dsr: {
    sky: [0x2f7fdc, 0xdcefff, 0xc7d5dc],
    sun: { dir: [-0.3, 0.75, -0.45], color: 0xfff4e2, i: 3.4 },
    hemi: [0xe8f3ff, 0x66705c, 0.85],
    fog: [0xd3e3ee, 220, 950],
    exposure: 1.0,
    env: 1.0,
    bloom: [0.25, 0.45, 0.9],
    terrain: { type: "urban", amp: 4, base: 0, c: URBAN_GROUND },
    road: { base: "#3d4047", grain: 0.07, center: "#ffc928", edge: "#f2f2ee", style: "korea", lanes: [0.25, 0.75] },
    rail: "sidewalk",
    curb: [0x9fa3a6, 0xb9bcbe],
    mountains: 0x86a08e,
    scenery: "urban",
    urban: "dsr",
  },
  village: {
    sky: [0x3d8be0, 0xd3ecff, 0x9fcf8f],
    sun: { dir: [-0.5, 0.72, -0.45], color: 0xfff0d2, i: 3.4 },
    hemi: [0xdcefff, 0x5c7a3c, 0.75],
    fog: [0xcde6f6, 160, 760],
    exposure: 1.0,
    env: 0.8,
    bloom: [0.28, 0.5, 0.88],
    terrain: { type: "hills", amp: 26, base: 0, c: [0x5f9e45, 0x7fb84d, 0x4b7d36, 0x8f8a64] },
    road: { base: "#545c69", grain: 0.1, center: "#ffd35a", edge: "#f4f1e6", style: "asphalt" },
    rail: "fence",
    curb: [0xe8453c, 0xf6f6f6],
    mountains: 0x6f9bb0,
    scenery: "village",
  },
  desert: {
    sky: [0x3a78c9, 0xffd1a0, 0xe0a56a],
    sun: { dir: [0.62, 0.45, -0.4], color: 0xffd7a6, i: 3.6 },
    hemi: [0xffe4c4, 0x9a6a3c, 0.8],
    fog: [0xf3c99b, 170, 820],
    exposure: 1.0,
    env: 0.75,
    bloom: [0.3, 0.5, 0.86],
    terrain: { type: "dunes", amp: 18, base: 0.6, c: [0xd9a868, 0xe8bf82, 0xb7764a, 0x9b5b3a] },
    road: { base: "#9a6c46", grain: 0.14, center: null, edge: "#e9cf9c", style: "dirt" },
    rail: "stone",
    curb: [0xd8463a, 0xf4e6c8],
    mountains: 0xc98e62,
    water: { level: -3.6, deep: 0x1f6f8a, shallow: 0x3cc1c9 },
    canyon: 15,
    scenery: "desert",
  },
  ice: {
    sky: [0x4f86d6, 0xe3f1ff, 0xcfe2f4],
    sun: { dir: [-0.35, 0.55, 0.6], color: 0xfff6ea, i: 3.0 },
    hemi: [0xe8f4ff, 0x8aa6c4, 0.95],
    fog: [0xdbeaf8, 140, 700],
    exposure: 0.95,
    env: 1.0,
    bloom: [0.3, 0.45, 0.9],
    terrain: { type: "hills", amp: 30, base: 0, c: [0xf3f8ff, 0xe1ecf8, 0x9aaabd, 0xc8daf0] },
    road: { base: "#7fa3c2", grain: 0.08, center: "#ffffff", edge: "#e8f7ff", style: "ice" },
    rail: "ice",
    curb: [0x2fb4ff, 0xf4fbff],
    mountains: 0xb9cde3,
    canyon: 16,
    snow: true,
    scenery: "ice",
  },
  city: {
    sky: [0x070a1f, 0x2b2a5a, 0x10131f],
    sun: { dir: [0.3, 0.6, 0.4], color: 0x9fb4ff, i: 0.9 },
    hemi: [0x5a6ab8, 0x241b33, 0.55],
    fog: [0x161638, 140, 760],
    exposure: 1.05,
    env: 0.55,
    bloom: [0.7, 0.5, 0.72],
    stars: true,
    night: true,
    terrain: { type: "flat", c: [0x262a33, 0x2e323c, 0x22252d, 0x30343e] },
    road: { base: "#2f3440", grain: 0.08, center: "#ffcf3d", edge: "#e9edf5", style: "city" },
    rail: "neon",
    curb: [0xff3df2, 0x2fe6ff],
    mountains: 0x1a1d38,
    scenery: "city",
  },
  coast: {
    sky: [0x1f86e0, 0xc9f0ff, 0x8fd7e6],
    sun: { dir: [0.45, 0.68, 0.5], color: 0xfff2d8, i: 3.5 },
    hemi: [0xdaf4ff, 0x7a9a5c, 0.8],
    fog: [0xc4eaf8, 180, 900],
    exposure: 1.0,
    env: 0.85,
    bloom: [0.3, 0.5, 0.86],
    terrain: { type: "island", amp: 14, base: 0, c: [0x5fae4c, 0x7cc35a, 0xe7d39b, 0xc9b07a] },
    road: { base: "#8b6a4a", grain: 0.1, center: null, edge: "#f2e2bf", style: "wood" },
    rail: "rope",
    curb: [0x18b7a8, 0xfff6e3],
    mountains: 0x6aa58f,
    water: { level: -1.3, deep: 0x0b5d8f, shallow: 0x2fd0d0, sea: true },
    canyon: 9,
    scenery: "coast",
  },
};

// ---------------------------------------------------------------- shaders
const PARTICLE_VS = `
attribute float size; attribute vec4 pcolor; varying vec4 vColor; uniform float scale;
void main(){ vColor = pcolor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = clamp(size * scale / max(0.1,-mv.z), 0.0, 512.0); gl_Position = projectionMatrix * mv; }`;
const PARTICLE_FS = `
varying vec4 vColor; uniform float soft;
void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c) * 2.0; if (d > 1.0) discard; float a = mix(1.0 - d, smoothstep(1.0, 0.0, d), soft); a *= a; gl_FragColor = vec4(vColor.rgb, vColor.a * a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`;
const SKY_FS = `
varying vec3 vDir; uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor; uniform float stars; uniform float sunSize;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 col = h > 0.0 ? mix(horizon, top, pow(clamp(h,0.0,1.0), 0.55)) : mix(horizon, bottom, smoothstep(0.0, -0.18, h));
  float sd = max(dot(d, normalize(sunDir)), 0.0);
  col += sunColor * (smoothstep(1.0 - sunSize, 1.0 - sunSize * 0.6, sd) * 6.0 + pow(sd, 10.0) * 0.35 + pow(sd, 90.0) * 0.6);
  if (stars > 0.0 && h > 0.02) { vec3 q = floor(d * 380.0); float s = hash(q); col += vec3(step(0.9975, s) * (0.6 + 0.4 * sin(s * 900.0))) * stars * smoothstep(0.02, 0.25, h); }
  gl_FragColor = vec4(col, 1.0);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
const FRESNEL_VS = `varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); vP = position; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const FRESNEL_FS = `varying vec3 vN; varying vec3 vV; varying vec3 vP; uniform vec3 color; uniform float opacity; uniform float time; uniform float bands;
void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  float b = bands > 0.0 ? 0.5 + 0.5 * sin(vP.y * 9.0 - time * 6.0) : 0.0;
  gl_FragColor = vec4(color * (0.35 + 1.8 * f + b * 0.25), (0.1 + 0.8 * f + b * 0.08) * opacity);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
const FLAME_VS = `varying float vH; varying vec2 vUv; uniform float time; uniform float len;
void main(){ vH = position.y / len + 0.5; vUv = uv; vec3 p = position; float w = 1.0 + 0.18 * sin(time * 40.0 + position.y * 9.0); p.xz *= w; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }`;
const FLAME_FS = `varying float vH; varying vec2 vUv; uniform vec3 core; uniform vec3 outer; uniform float time; uniform float power;
void main(){ float n = 0.5 + 0.5 * sin(vUv.x * 30.0 + time * 35.0) * sin(vH * 14.0 - time * 50.0);
  float t = 1.0 - clamp(vH, 0.0, 1.0); vec3 c = mix(outer, core, smoothstep(0.6, 1.0, t)); float a = smoothstep(0.0, 0.7, t) * (0.65 + 0.35 * n);
  gl_FragColor = vec4(c * (1.2 + 2.4 * t) * power, a * power);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
const WATER_VS = `uniform float time; varying vec3 vW; varying float vH;
float wave(vec2 p){ return sin(p.x*0.09 + time*1.1)*0.35 + sin(p.y*0.07 - time*0.9)*0.3 + sin((p.x+p.y)*0.21 + time*1.7)*0.12; }
void main(){ vec3 p = position; p.y += wave(p.xz); vH = p.y; vec4 w = modelMatrix * vec4(p,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const WATER_FS = `uniform float time; uniform vec3 deep; uniform vec3 shallow; uniform vec3 skyc; uniform vec3 sunDir; uniform vec3 sunColor; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar; varying vec3 vW; varying float vH;
void main(){ vec2 p = vW.xz;
  float dx = cos(p.x*0.09 + time*1.1)*0.09*0.35 + cos((p.x+p.y)*0.21 + time*1.7)*0.21*0.12 + cos(p.x*0.8+p.y*0.3+time*3.0)*0.05;
  float dz = -sin(p.y*0.07 - time*0.9)*0.0 + cos(p.y*0.07 - time*0.9)*0.07*0.3 + cos((p.x+p.y)*0.21 + time*1.7)*0.21*0.12 + cos(p.y*0.9-p.x*0.4-time*2.6)*0.05;
  vec3 n = normalize(vec3(-dx, 1.0, -dz)); vec3 V = normalize(cameraPosition - vW);
  float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
  vec3 col = mix(shallow, deep, clamp(0.35 + vH * 0.4, 0.0, 1.0)); col = mix(col, skyc, fres * 0.75 + 0.06);
  vec3 h = normalize(normalize(sunDir) + V); col += sunColor * pow(max(dot(n, h), 0.0), 260.0) * 3.0;
  float d = length(cameraPosition - vW); col = mix(col, fogColor, smoothstep(fogNear, fogFar, d));
  gl_FragColor = vec4(col, 0.93);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;

// ---------------------------------------------------------------- particles
class Particles {
  constructor(T, cap, additive, soft = 1) {
    this.T = T;
    this.cap = cap;
    this.n = 0;
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 4);
    this.size = new Float32Array(cap);
    this.vel = new Float32Array(cap * 3);
    this.rgb = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    this.max = new Float32Array(cap);
    this.s0 = new Float32Array(cap);
    this.s1 = new Float32Array(cap);
    this.a0 = new Float32Array(cap);
    this.grav = new Float32Array(cap);
    this.drag = new Float32Array(cap);
    const g = new T.BufferGeometry();
    this.pa = new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage);
    this.ca = new T.BufferAttribute(this.col, 4).setUsage(T.DynamicDrawUsage);
    this.sa = new T.BufferAttribute(this.size, 1).setUsage(T.DynamicDrawUsage);
    g.setAttribute("position", this.pa);
    g.setAttribute("pcolor", this.ca);
    g.setAttribute("size", this.sa);
    g.setDrawRange(0, 0);
    this.mat = new T.ShaderMaterial({
      uniforms: { scale: { value: 500 }, soft: { value: soft } },
      vertexShader: PARTICLE_VS,
      fragmentShader: PARTICLE_FS,
      transparent: true,
      depthWrite: false,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
    });
    this.points = new T.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
  }
  add(x, y, z, vx, vy, vz, color, life, s0, s1, a0 = 1, grav = 0, drag = 0) {
    let i = this.n < this.cap ? this.n++ : Math.floor(Math.random() * this.cap);
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.rgb.set([color.r, color.g, color.b], i * 3);
    this.life[i] = this.max[i] = life;
    this.s0[i] = s0;
    this.s1[i] = s1;
    this.a0[i] = a0;
    this.grav[i] = grav;
    this.drag[i] = drag;
  }
  clear() {
    this.n = 0;
    this.points.geometry.setDrawRange(0, 0);
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const j = --this.n;
        if (i !== j) {
          for (const [arr, k] of [[this.pos, 3], [this.vel, 3], [this.rgb, 3]]) arr.copyWithin(i * k, j * k, j * k + k);
          for (const arr of [this.life, this.max, this.s0, this.s1, this.a0, this.grav, this.drag]) arr[i] = arr[j];
        }
        continue;
      }
      const k = i * 3,
        d = Math.exp(-this.drag[i] * dt);
      this.vel[k] *= d;
      this.vel[k + 1] = this.vel[k + 1] * d - this.grav[i] * dt;
      this.vel[k + 2] *= d;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      const t = 1 - this.life[i] / this.max[i];
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      const c = i * 4;
      this.col[c] = this.rgb[k];
      this.col[c + 1] = this.rgb[k + 1];
      this.col[c + 2] = this.rgb[k + 2];
      this.col[c + 3] = this.a0[i] * Math.min(1, (1 - t) * 1.6) * Math.min(1, t * 12 + 0.2);
      i++;
    }
    this.points.geometry.setDrawRange(0, this.n);
    this.pa.needsUpdate = this.ca.needsUpdate = this.sa.needsUpdate = true;
  }
}

// skid marks: ring buffer of quads with per-vertex alpha
class Skids {
  constructor(T, cap = 2400) {
    this.cap = cap;
    this.head = 0;
    this.count = 0;
    this.pos = new Float32Array(cap * 12);
    this.col = new Float32Array(cap * 16);
    this.age = new Float32Array(cap).fill(99);
    const idx = new Uint32Array(cap * 6);
    for (let i = 0; i < cap; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    const g = new T.BufferGeometry();
    this.pa = new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage);
    this.ca = new T.BufferAttribute(this.col, 4).setUsage(T.DynamicDrawUsage);
    g.setAttribute("position", this.pa);
    g.setAttribute("color", this.ca);
    g.setIndex(new T.BufferAttribute(idx, 1));
    this.mesh = new T.Mesh(
      g,
      new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }
  add(ax, ay, az, bx, by, bz, w, rgb) {
    const dx = bx - ax,
      dz = bz - az,
      l = Math.hypot(dx, dz) || 1,
      px = (-dz / l) * w,
      pz = (dx / l) * w;
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    this.pos.set([ax + px, ay, az + pz, ax - px, ay, az - pz, bx + px, by, bz + pz, bx - px, by, bz - pz], i * 12);
    for (let v = 0; v < 4; v++) this.col.set([rgb[0], rgb[1], rgb[2], 0.5], i * 16 + v * 4);
    this.age[i] = 0;
    this.pa.needsUpdate = true;
  }
  update(dt) {
    for (let i = 0; i < this.cap; i++) {
      if (this.age[i] > 8) continue;
      this.age[i] += dt;
      const a = this.age[i] > 8 ? 0 : 0.5 * Math.min(1, (8 - this.age[i]) / 3);
      for (let v = 0; v < 4; v++) this.col[i * 16 + v * 4 + 3] = a;
    }
    this.ca.needsUpdate = true;
  }
  clear() {
    this.age.fill(99);
    this.col.fill(0);
    this.ca.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- noise
function makeNoise(seed) {
  const hash = (x, z) => {
    let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const v = (x, z) => {
    const xi = Math.floor(x),
      zi = Math.floor(z),
      xf = x - xi,
      zf = z - zi,
      u = xf * xf * (3 - 2 * xf),
      w = zf * zf * (3 - 2 * zf);
    const a = hash(xi, zi),
      b = hash(xi + 1, zi),
      c = hash(xi, zi + 1),
      d = hash(xi + 1, zi + 1);
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  };
  return (x, z, oct = 4) => {
    let s = 0,
      amp = 0.5,
      f = 1,
      norm = 0;
    for (let i = 0; i < oct; i++) {
      s += v(x * f, z * f) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return s / norm;
  };
}

// ================================================================= THREE VISUAL
function threeVisual(host, T, addons, initialQuality) {
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance", stencil: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.outputColorSpace = T.SRGBColorSpace;
  host.replaceChildren(renderer.domElement);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const camera = new T.PerspectiveCamera(70, 1, 0.25, 2200);
  let quality = initialQuality,
    composer = null,
    bloom = null,
    scene,
    theme,
    track,
    cars = new Map(),
    boxes = [],
    hazards = new Map(),
    rings = [],
    animators = [],
    disposables = [],
    lastEvent = -1,
    clock = 0,
    last = performance.now(),
    first = true,
    shake = 0,
    fovKick = 0,
    rng = 1,
    previewTime = 0,
    sun,
    startLights = [],
    padMats = [],
    snow = null,
    waterMats = [];
  const camPos = new T.Vector3(),
    camLook = new T.Vector3();
  const rand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };
  const color = (h) => new T.Color(h);
  const std = (c, metal = 0, rough = 0.7, extra = {}) => new T.MeshStandardMaterial({ color: c, metalness: metal, roughness: rough, ...extra });
  const glow = (c, p = 2) => {
    const m = new T.MeshBasicMaterial({ color: c, toneMapped: false });
    m.color.multiplyScalar(p);
    return m;
  };
  const track_ = (o) => (disposables.push(o), o);

  // shared geometry
  const sphere = new T.SphereGeometry(1, 24, 16),
    lowSphere = new T.IcosahedronGeometry(1, 1),
    box = new T.BoxGeometry(1, 1, 1),
    cyl = new T.CylinderGeometry(1, 1, 1, 18),
    cone = new T.ConeGeometry(1, 1, 16),
    shared = new Set([sphere, lowSphere, box, cyl, cone]);

  // particle systems (persist across builds)
  const fx = new Particles(T, 5000, true, 1),
    smoke = new Particles(T, 3000, false, 1),
    skids = new Skids(T);

  // ---------------- canvas textures
  function canvasTex(w, h, draw, opts = {}) {
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const c = cv.getContext("2d");
    draw(c, w, h);
    const t = new T.CanvasTexture(cv);
    t.colorSpace = opts.linear ? T.NoColorSpace : T.SRGBColorSpace;
    t.anisotropy = maxAniso;
    if (opts.repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }
  const blobTex = canvasTex(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, "rgba(0,0,0,0.55)");
    g.addColorStop(0.6, "rgba(0,0,0,0.25)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const cloudTex = canvasTex(256, 128, (c) => {
    for (let i = 0; i < 26; i++) {
      const x = 40 + Math.random() * 176,
        y = 50 + Math.random() * 40,
        r = 18 + Math.random() * 34;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(255,255,255,0.9)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, 7);
      c.fill();
    }
  });
  const nameCache = new Map();
  function nameTexture(str) {
    if (nameCache.has(str)) return nameCache.get(str);
    const t = canvasTex(512, 128, (c) => {
      c.font = "800 64px 'Noto Sans KR', 'Apple SD Gothic Neo', Arial, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.shadowColor = "rgba(0,0,0,0.85)";
      c.shadowBlur = 10;
      c.shadowOffsetY = 2;
      c.lineWidth = 7;
      c.strokeStyle = "rgba(10,18,30,0.55)";
      c.strokeText(str, 256, 66, 490);
      c.shadowBlur = 0;
      c.fillStyle = "#ffffff";
      c.fillText(str, 256, 66, 490);
    });
    nameCache.set(str, t);
    return t;
  }
  function textTex(str, fg, bg, w = 512, h = 128, font = "900 76px 'Barlow Condensed', Arial") {
    return canvasTex(w, h, (c) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      c.font = font;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = fg;
      c.fillText(str, w / 2, h / 2 + 4, w - 20);
    });
  }
  const chevronTex = (a, b) =>
    canvasTex(
      128,
      128,
      (c) => {
        c.fillStyle = b;
        c.fillRect(0, 0, 128, 128);
        c.fillStyle = a;
        c.beginPath();
        c.moveTo(20, 10);
        c.lineTo(72, 64);
        c.lineTo(20, 118);
        c.lineTo(48, 118);
        c.lineTo(100, 64);
        c.lineTo(48, 10);
        c.fill();
      },
      { repeat: true },
    );
  const padTex = canvasTex(
    256,
    256,
    (c) => {
      const g = c.createLinearGradient(0, 0, 256, 0);
      g.addColorStop(0, "#ff4d00");
      g.addColorStop(0.5, "#ffb000");
      g.addColorStop(1, "#ff4d00");
      c.fillStyle = "#1b1306";
      c.fillRect(0, 0, 256, 256);
      c.fillStyle = g;
      for (let k = 0; k < 2; k++) {
        const y = k * 128;
        c.beginPath();
        c.moveTo(10, y + 118);
        c.lineTo(128, y + 30);
        c.lineTo(246, y + 118);
        c.lineTo(246, y + 78);
        c.lineTo(128, y - 10);
        c.lineTo(10, y + 78);
        c.fill();
      }
    },
    { repeat: true },
  );
  const rampTex = canvasTex(
    256,
    256,
    (c) => {
      c.fillStyle = "#ffcc1a";
      c.fillRect(0, 0, 256, 256);
      c.fillStyle = "#1c1c22";
      for (let i = -4; i < 8; i++) {
        c.beginPath();
        c.moveTo(i * 64, 256);
        c.lineTo(i * 64 + 32, 256);
        c.lineTo(i * 64 + 32 + 256, 0);
        c.lineTo(i * 64 + 256, 0);
        c.fill();
      }
      c.fillStyle = "rgba(255,255,255,0.85)";
      c.beginPath();
      c.moveTo(128, 40);
      c.lineTo(200, 130);
      c.lineTo(160, 130);
      c.lineTo(160, 210);
      c.lineTo(96, 210);
      c.lineTo(96, 130);
      c.lineTo(56, 130);
      c.fill();
    },
    { repeat: true },
  );
  const detailTex = canvasTex(
    256,
    256,
    (c) => {
      const img = c.createImageData(256, 256);
      for (let i = 0; i < 256 * 256; i++) {
        const v = 215 + Math.random() * 40;
        img.data.set([v, v, v, 255], i * 4);
      }
      c.putImageData(img, 0, 0);
      c.globalAlpha = 0.25;
      for (let i = 0; i < 160; i++) {
        c.fillStyle = Math.random() < 0.5 ? "#000" : "#fff";
        c.beginPath();
        c.arc(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 5, 0, 7);
        c.fill();
      }
    },
    { repeat: true },
  );

  function roadTexture(th) {
    const r = th.road;
    return canvasTex(
      512,
      1024,
      (c, w, h) => {
        c.fillStyle = r.base;
        c.fillRect(0, 0, w, h);
        const img = c.getImageData(0, 0, w, h);
        for (let i = 0; i < w * h; i++) {
          const n = (Math.random() - 0.5) * 255 * r.grain;
          img.data[i * 4] += n;
          img.data[i * 4 + 1] += n;
          img.data[i * 4 + 2] += n;
        }
        c.putImageData(img, 0, 0);
        if (r.style === "wood") {
          for (let y = 0; y < h; y += 32) {
            c.fillStyle = `rgba(${60 + Math.random() * 40},${40 + Math.random() * 25},20,0.35)`;
            c.fillRect(0, y, w, 30);
            c.fillStyle = "rgba(30,18,8,0.7)";
            c.fillRect(0, y + 30, w, 2);
            for (let k = 0; k < 6; k++) {
              c.fillStyle = "rgba(255,230,190,0.07)";
              c.fillRect(Math.random() * w, y + Math.random() * 28, 40 + Math.random() * 120, 1.5);
            }
            c.fillStyle = "rgba(20,12,6,0.8)";
            for (const x of [40, w - 40]) c.fillRect(x, y + 13, 5, 5);
          }
        } else if (r.style === "dirt") {
          c.globalAlpha = 0.25;
          for (let i = 0; i < 2500; i++) {
            c.fillStyle = Math.random() < 0.5 ? "#5a3a20" : "#e6c08a";
            c.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 4, 2 + Math.random() * 4);
          }
          c.globalAlpha = 0.18;
          c.fillStyle = "#3d2614";
          for (const x of [0.3, 0.38, 0.62, 0.7]) c.fillRect(x * w, 0, 18, h);
          c.globalAlpha = 1;
        } else {
          // tire wear
          c.globalAlpha = 0.12;
          c.fillStyle = "#000";
          for (const x of [0.22, 0.28, 0.5, 0.72, 0.78]) c.fillRect(x * w - 14, 0, 28, h);
          c.globalAlpha = 1;
          if (r.style === "ice") {
            c.globalAlpha = 0.35;
            c.strokeStyle = "#ffffff";
            for (let i = 0; i < 60; i++) {
              c.lineWidth = 0.5 + Math.random() * 1.5;
              c.beginPath();
              let x = Math.random() * w,
                y = Math.random() * h;
              c.moveTo(x, y);
              for (let k = 0; k < 4; k++) c.lineTo((x += (Math.random() - 0.5) * 80), (y += (Math.random() - 0.5) * 80));
              c.stroke();
            }
            c.globalAlpha = 1;
          }
        }
        if (r.style === "highway") {
          c.fillStyle = r.edge;
          for (const x of r.lanes || []) for (let y = 0; y < h; y += 256) c.fillRect(x * w - 4, y, 8, 140);
        }
        // edge lines
        c.fillStyle = r.edge;
        c.fillRect(0.025 * w, 0, 0.018 * w, h);
        c.fillRect(0.957 * w, 0, 0.018 * w, h);
        if (r.center) {
          c.fillStyle = r.center;
          if (r.style === "korea") {
            // 중앙선 (double yellow) + white dashed lane lines
            c.fillRect(0.489 * w, 0, 0.009 * w, h);
            c.fillRect(0.503 * w, 0, 0.009 * w, h);
            c.fillStyle = r.edge;
            for (const x of r.lanes || []) for (let y = 0; y < h; y += 256) c.fillRect(x * w - 4, y, 8, 120);
          } else if (r.style === "city") {
            c.fillRect(0.493 * w, 0, 0.006 * w, h);
            c.fillRect(0.503 * w, 0, 0.006 * w, h);
            c.fillStyle = r.edge;
            for (const x of [0.25, 0.75]) for (let y = 0; y < h; y += 256) c.fillRect(x * w - 3, y, 6, 130);
          } else {
            for (let y = 0; y < h; y += 256) c.fillRect(0.497 * w - 4, y + 40, 8, 150);
          }
        }
      },
      { repeat: true },
    );
  }

  // ---------------- karts
  function kartGeometries() {
    const s = new T.Shape();
    const pts = [
      [-1.42, 0.32], [1.3, 0.32], [1.62, 0.44], [1.55, 0.58], [1.2, 0.66], [0.55, 0.74], [0.32, 0.66], [-0.55, 0.64],
      [-0.72, 0.9], [-1.3, 0.94], [-1.5, 0.74],
    ];
    s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i],
        q = pts[(i + 1) % pts.length];
      s.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    }
    s.closePath();
    const body = new T.ExtrudeGeometry(s, { depth: 1.15, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.14, bevelSegments: 5, curveSegments: 10 });
    body.translate(0, 0, -0.575);
    body.rotateY(-Math.PI / 2);
    body.computeVertexNormals();
    const pod = new T.CapsuleGeometry(0.2, 1.3, 6, 12);
    pod.rotateX(Math.PI / 2);
    const prof = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI;
      prof.push(new T.Vector2(0.3 + Math.sin(a) * 0.17, -Math.cos(a) * 0.21));
    }
    const tire = new T.LatheGeometry(prof, 28);
    tire.rotateZ(Math.PI / 2);
    const rim = new T.CylinderGeometry(0.27, 0.27, 0.36, 20);
    rim.rotateZ(Math.PI / 2);
    const hub = new T.CylinderGeometry(0.1, 0.13, 0.42, 10);
    hub.rotateZ(Math.PI / 2);
    const torso = new T.CapsuleGeometry(0.34, 0.32, 6, 14);
    const helmet = new T.SphereGeometry(0.6, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
    const visor = new T.SphereGeometry(0.61, 24, 14, Math.PI * 0.14, Math.PI * 0.72, Math.PI * 0.32, Math.PI * 0.26);
    const wing = new T.BoxGeometry(1.7, 0.08, 0.42);
    const flame = new T.ConeGeometry(0.2, 1.3, 14, 4, true);
    const ring = new T.TorusGeometry(0.27, 0.045, 10, 28);
    for (const g of [body, pod, tire, rim, hub, torso, helmet, visor, wing, flame, ring]) shared.add(g);
    return { body, pod, tire, rim, hub, torso, helmet, visor, wing, flame, ring };
  }
  const KG = kartGeometries();
  const tireMat = std(0x16191e, 0, 0.92),
    darkMat = std(0x1c2633, 0.3, 0.55),
    chromeMat = std(0xd9e4ea, 1, 0.22),
    skinMat = std(0xffd2b0, 0, 0.6),
    visorMat = new T.MeshPhysicalMaterial({ color: 0x0d1a2c, metalness: 0.4, roughness: 0.05, clearcoat: 1 }),
    headMat = glow(0xfff4cc, 3),
    blobMat = new T.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const flameMat = (core, outer) =>
    new T.ShaderMaterial({
      uniforms: { time: { value: 0 }, core: { value: color(core) }, outer: { value: color(outer) }, power: { value: 1 }, len: { value: 1.3 } },
      vertexShader: FLAME_VS,
      fragmentShader: FLAME_FS,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      toneMapped: false,
    });
  const bubbleMat = (c, bands = 0) =>
    new T.ShaderMaterial({
      uniforms: { color: { value: color(c) }, opacity: { value: 1 }, time: { value: 0 }, bands: { value: bands } },
      vertexShader: FRESNEL_VS,
      fragmentShader: FRESNEL_FS,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });

  function mesh(g, m, parent, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, shadow = true) {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    o.castShadow = shadow;
    o.receiveShadow = shadow;
    parent.add(o);
    return o;
  }

  // ---------------------------------------------------------------- cars (v0.12)
  // Original road-car designs by body type. Side profile [z, y] (z forward), wheels cut out of the body.
  //  L/W: length/width · wr: wheel radius · axles: [rear z, front z] · clear: underbody height
  //  top: body silhouette from rear-bottom over the beltline to front-bottom
  //  glass: [rear-bottom, rear-top, front-top, front-bottom] greenhouse (null = open top)
  const CARS = {
    suv: { L: 4.45, W: 1.95, wr: 0.5, axles: [-1.38, 1.42], clear: 0.34,
      top: [[-2.2, 0.5], [-2.23, 0.98], [-2.14, 1.16], [1.32, 1.16], [2.02, 1.02], [2.2, 0.82], [2.23, 0.5]],
      glass: [[-2.06, 1.16], [-1.86, 1.62], [0.42, 1.68], [1.3, 1.17]], lightY: 0.98, tailY: 1.04 },
    roadster: { L: 4.05, W: 1.82, wr: 0.44, axles: [-1.22, 1.27], clear: 0.2,
      top: [[-2.0, 0.4], [-2.03, 0.8], [-1.86, 0.92], [-0.6, 0.94], [0.32, 0.9], [1.62, 0.78], [1.98, 0.6], [2.03, 0.4]],
      glass: null, lightY: 0.7, tailY: 0.82 },
    truck: { L: 4.75, W: 1.76, wr: 0.42, axles: [-1.4, 1.56], clear: 0.36,
      top: [[0.86, 0.46], [0.86, 1.3], [2.3, 1.3], [2.36, 1.0], [2.38, 0.46]],
      glass: [[1.0, 1.3], [1.04, 1.9], [2.08, 1.93], [2.32, 1.3]], lightY: 0.86, tailY: 0.8, rear: -2.37 },
    hatch: { L: 4.0, W: 1.8, wr: 0.44, axles: [-1.26, 1.3], clear: 0.28,
      top: [[-1.96, 0.42], [-2.0, 0.96], [-1.9, 1.06], [1.24, 1.06], [1.84, 0.92], [1.99, 0.72], [2.02, 0.42]],
      glass: [[-1.88, 1.06], [-1.74, 1.52], [0.34, 1.57], [1.2, 1.07]], lightY: 0.9, tailY: 1.0 },
    van: { L: 5.05, W: 1.92, wr: 0.46, axles: [-1.62, 1.58], clear: 0.3,
      top: [[-2.48, 0.44], [-2.52, 1.18], [-2.44, 1.22], [1.72, 1.22], [2.34, 1.02], [2.5, 0.76], [2.53, 0.44]],
      glass: [[-2.44, 1.22], [-2.4, 1.9], [1.36, 1.95], [1.96, 1.23]], lightY: 1.02, tailY: 1.05 },
    offroad: { L: 4.62, W: 1.96, wr: 0.53, axles: [-1.42, 1.46], clear: 0.44,
      top: [[-2.26, 0.58], [-2.3, 1.26], [1.5, 1.26], [2.26, 1.2], [2.31, 0.58]],
      glass: [[-2.16, 1.26], [-2.14, 1.94], [1.06, 1.96], [1.22, 1.27]], lightY: 1.0, tailY: 1.0 },
    wedge: { L: 4.62, W: 2.06, wr: 0.46, axles: [-1.42, 1.46], clear: 0.16,
      top: [[-2.28, 0.4], [-2.31, 0.88], [-1.02, 0.98], [1.28, 0.82], [2.16, 0.56], [2.33, 0.38]],
      glass: [[-1.02, 0.98], [-0.42, 1.19], [0.26, 1.2], [1.28, 0.82]], lightY: 0.58, tailY: 0.8 },
    midship: { L: 4.52, W: 2.0, wr: 0.46, axles: [-1.36, 1.42], clear: 0.18,
      top: [[-2.22, 0.44], [-2.26, 0.82], [-2.02, 0.95], [-0.96, 1.02], [1.14, 0.88], [1.8, 0.72], [2.2, 0.55], [2.26, 0.4]],
      glass: [[-0.96, 1.02], [-0.5, 1.23], [0.18, 1.25], [1.12, 0.89]], lightY: 0.66, tailY: 0.84 },
    gt: { L: 4.72, W: 1.96, wr: 0.47, axles: [-1.46, 1.56], clear: 0.2,
      top: [[-2.32, 0.42], [-2.36, 0.85], [-2.18, 0.96], [-1.9, 0.97], [0.7, 0.98], [1.06, 0.95], [2.12, 0.78], [2.36, 0.55], [2.38, 0.4]],
      glass: [[-1.9, 0.97], [-0.95, 1.29], [-0.04, 1.31], [0.7, 0.98]], lightY: 0.72, tailY: 0.86 },
  };
  const carGeo = new Map();
  function profileGeo(top, clear, wheels, depth) {
    const sh = new T.Shape();
    sh.moveTo(top[0][0], clear);
    for (const [z, y] of top) sh.lineTo(z, y);
    sh.lineTo(top.at(-1)[0], clear);
    for (const [wz, cy, r] of [...wheels].sort((a, b) => b[0] - a[0])) {
      if (wz + r > top.at(-1)[0] || wz - r < top[0][0]) continue;
      sh.lineTo(wz + r, clear);
      sh.absarc(wz, cy, r, 0, Math.PI, false);
      sh.lineTo(wz - r, clear);
    }
    sh.lineTo(top[0][0], clear);
    const bev = 0.07;
    const g = new T.ExtrudeGeometry(sh, { depth: Math.max(0.1, depth - 2 * bev), bevelEnabled: true, bevelThickness: bev, bevelSize: 0.05, bevelSegments: 3, curveSegments: 14 });
    g.translate(0, 0, -(depth - 2 * bev) / 2);
    g.rotateY(-Math.PI / 2);
    g.computeVertexNormals();
    shared.add(g);
    return g;
  }
  function polyGeo(pts, depth, bev = 0.04) {
    const sh = new T.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (const [z, y] of pts.slice(1)) sh.lineTo(z, y);
    sh.closePath();
    const g = new T.ExtrudeGeometry(sh, { depth: Math.max(0.05, depth - 2 * bev), bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 2 });
    g.translate(0, 0, -(depth - 2 * bev) / 2);
    g.rotateY(-Math.PI / 2);
    g.computeVertexNormals();
    shared.add(g);
    return g;
  }
  function carGeometries(shape) {
    if (carGeo.has(shape)) return carGeo.get(shape);
    const c = CARS[shape] || CARS.suv;
    const wheels = c.axles.map((z) => [z, c.wr, c.wr + 0.07]);
    const out = { body: profileGeo(c.top, c.clear, wheels, c.W) };
    if (c.glass) {
      const [a, b, f, d] = c.glass;
      out.glass = polyGeo(c.glass, c.W - 0.16, 0.03);
      // roof panel over the glass (paint), slightly overhanging
      const t = 0.07;
      out.roof = polyGeo([[b[0] - 0.04, b[1] - 0.02], [f[0] + 0.04, f[1] - 0.02], [f[0] + 0.02, f[1] + t], [b[0] - 0.02, b[1] + t]], c.W - 0.1, 0.03);
    }
    carGeo.set(shape, out);
    return out;
  }
  const glassMat = new T.MeshPhysicalMaterial({ color: 0x14202c, metalness: 0.3, roughness: 0.06, clearcoat: 1, transparent: true, opacity: 0.92 });
  const trimMat = std(0x0e1116, 0.2, 0.7);
  const seatMat = std(0x3a2a22, 0.05, 0.8);

  // crash damage: push the body shell in around a few random spots (each car gets its own copy of the shape)
  function dentCar(o, level) {
    const m = o.shell;
    if (!o.ownGeo) {
      m.geometry = m.geometry.clone();
      disposables.push(m.geometry);
      o.ownGeo = true;
    }
    const pos = m.geometry.attributes.position,
      n = pos.count;
    for (let k = 0; k < 2; k++) {
      // dents happen on the outside: front corners and sides most often
      const i0 = Math.floor(Math.random() * n);
      const cx0 = pos.getX(i0),
        cy0 = pos.getY(i0),
        cz0 = pos.getZ(i0);
      const R = 0.55 + Math.random() * 0.35,
        depth = 0.1 + level * 0.025;
      for (let i = 0; i < n; i++) {
        const x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        const d = Math.hypot(x - cx0, y - cy0, z - cz0);
        if (d > R) continue;
        const f = (1 - d / R) ** 2 * depth;
        // inwards: towards the car's centre line at the same length position
        const ix = -x,
          iy = (o.height * 0.45 - y) * 0.5,
          il = Math.hypot(ix, iy) || 1;
        pos.setXYZ(i, x + (ix / il) * f, y + (iy / il) * f, z + (Math.random() - 0.5) * f * 0.3);
      }
    }
    pos.needsUpdate = true;
    m.geometry.computeVertexNormals();
    // paint loses its shine as the car gets battered
    o.paint.roughness = Math.min(0.75, 0.26 + level * 0.09);
    o.paint.clearcoat = Math.max(0.15, 1 - level * 0.18);
    o.paint.color.multiplyScalar(0.94);
  }
  function makeCar(r) {
    const g = new T.Group();
    scene.add(g);
    const model = getKart(r.kart);
    const paint = new T.MeshPhysicalMaterial({ color: r.kart ? model.color : r.color, metalness: 0.45, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.06 });
    const white = std(model.accent, 0.3, 0.35);
    const tail = glow(0xff2a3a, 1.6);
    const root = new T.Group(); // pitch/roll/flip
    g.add(root);
    const body = new T.Group(); // bounce
    root.add(body);
    const shape = CARS[model.shape] ? model.shape : "suv";
    const c = CARS[shape];
    const G = carGeometries(shape);
    const B = (m, x, y, z, w, h, l) => mesh(box, m, body, x, y, z, w, h, l);
    const E = (m, x, y, z, w, h, l) => mesh(sphere, m, body, x, y, z, w, h, l);
    const Cy = (m, x, y, z, w, h, l) => mesh(cyl, m, body, x, y, z, w, h, l);
    const rear = c.rear ?? c.top[0][0],
      front = c.top.at(-1)[0],
      hw = c.W / 2;
    // body shell, glass, roof
    const shell = mesh(G.body, paint, body);
    if (G.glass) mesh(G.glass, glassMat, body);
    if (G.roof) mesh(G.roof, paint, body);
    // underbody + bumpers
    B(trimMat, 0, c.clear + 0.05, (rear + front) / 2, c.W - 0.25, 0.1, c.L - 0.5);
    B(trimMat, 0, c.clear + 0.1, front - 0.02, c.W - 0.1, 0.16, 0.12);
    B(trimMat, 0, c.clear + 0.1, rear + 0.02, c.W - 0.1, 0.16, 0.12);
    // body surface z at a given height (front / rear), so lamps sit flush on sloped noses
    const surf = (y, dir) => {
      const pts = dir > 0 ? c.top.slice().reverse() : c.top;
      for (let i = 0; i < pts.length - 1; i++) {
        const [z0, y0] = pts[i], [z1, y1] = pts[i + 1];
        if ((y - y0) * (y - y1) <= 0 && y0 !== y1) return z0 + ((y - y0) / (y1 - y0)) * (z1 - z0);
      }
      return dir > 0 ? front : rear;
    };
    const fz = surf(c.lightY, 1) + 0.035,
      rz = c.rear ?? surf(c.tailY, -1) - 0.035;
    // lights: head (front corners), tail (rear strip, brightens when braking)
    for (const side of [-1, 1]) {
      if (shape === "offroad") Cy(headMat, side * (hw - 0.34), c.lightY, fz, 0.15, 0.06, 0.15).rotation.x = Math.PI / 2;
      else {
        const sporty = ["wedge", "midship", "gt", "roadster"].includes(shape);
        B(headMat, side * (hw - 0.34), c.lightY, fz, sporty ? 0.46 : 0.42, sporty ? 0.07 : 0.11, 0.05);
      }
      const tl = B(tail, side * (hw - 0.3), c.tailY, rz, 0.44, 0.08, 0.05);
      tl.userData.tail = true;
    }
    if (["wedge", "midship", "gt", "suv"].includes(shape)) B(tail, 0, c.tailY, rz, c.W - 1.1, 0.03, 0.04); // light bar
    // grille, plate
    const grille = { suv: [1.0, 0.36], van: [1.0, 0.3], offroad: [1.1, 0.34], truck: [0.9, 0.2], hatch: [0.8, 0.22], gt: [0.85, 0.24] }[shape];
    if (grille) B(trimMat, 0, c.lightY - 0.18, surf(c.lightY - 0.18, 1) + 0.03, grille[0], grille[1], 0.05);
    else B(trimMat, 0, c.clear + 0.22, surf(c.clear + 0.22, 1) + 0.03, c.W * 0.55, 0.12, 0.05); // low intake (sports cars)
    B(white, 0, c.clear + 0.3, (c.rear ?? surf(c.clear + 0.3, -1)) - 0.03, 0.5, 0.12, 0.02);
    // mirrors
    if (c.glass) {
      const [, , , fb] = c.glass;
      for (const side of [-1, 1]) B(paint, side * (hw + 0.08), fb[1] + 0.12, fb[0] - 0.2, 0.18, 0.1, 0.14);
    }
    // body-type details
    if (shape === "roadster") {
      B(trimMat, 0, 0.93, -0.16, c.W - 0.42, 0.05, 1.0); // cockpit opening
      for (const side of [-1, 1]) {
        B(seatMat, side * 0.4, 1.05, -0.38, 0.5, 0.26, 0.45);
        B(seatMat, side * 0.4, 1.28, -0.62, 0.42, 0.42, 0.12).rotation.x = -0.15;
        Cy(chromeMat, side * 0.4, 1.32, -0.82, 0.07, 0.5, 0.07);
      }
      mesh(polyGeo([[0.3, 0.9], [0.06, 1.24], [0.12, 1.26], [0.4, 0.92]], c.W - 0.28, 0.02), glassMat, body);
      mesh(cyl, trimMat, body, 0, 1.0, 0.15, 0.26, 0.04, 0.26).rotation.x = -1.1; // steering wheel
    } else if (shape === "truck") {
      B(trimMat, 0, 0.62, -0.3, 0.9, 0.22, 3.9); // chassis rail
      B(trimMat, 0, 0.86, -0.75, c.W, 0.08, 3.2); // bed floor
      for (const side of [-1, 1]) B(white, side * (hw - 0.03), 1.08, -0.75, 0.06, 0.46, 3.2);
      B(white, 0, 1.08, -2.33, c.W, 0.46, 0.06); // tailgate
      B(white, 0, 1.08, 0.83, c.W, 0.46, 0.06); // headboard
      B(white, 0, 1.55, 0.83, c.W - 0.3, 0.08, 0.05);
      B(paint, 0, 1.05, 2.36, c.W - 0.3, 0.12, 0.04); // front panel trim
    } else if (shape === "hatch") {
      B(paint, 0, 1.6, -1.72, c.W - 0.5, 0.06, 0.34).rotation.x = 0.15; // roof spoiler
      for (const side of [-1, 1]) Cy(chromeMat, side * 0.45, 0.42, rear - 0.05, 0.09, 0.2, 0.09).rotation.x = Math.PI / 2;
    } else if (shape === "van") {
      for (const side of [-1, 1]) {
        B(trimMat, side * (hw + 0.005), 0.75, -0.2, 0.02, 0.9, 0.025); // sliding door line
        B(trimMat, side * (hw + 0.005), 1.0, 0.45, 0.02, 0.05, 0.3); // door handle
      }
      for (const side of [-1, 1]) B(trimMat, side * 0.6, 2.0, -0.4, 0.06, 0.05, 3.2); // roof rails
    } else if (shape === "offroad") {
      for (const side of [-1, 1]) {
        for (const z of c.axles) B(trimMat, side * (hw + 0.06), c.wr + 0.55, z, 0.16, 0.12, c.wr * 2 + 0.4); // fender flares
        B(trimMat, side * (hw + 0.05), c.clear + 0.05, 0.02, 0.22, 0.06, 1.6); // side step
        B(trimMat, side * 0.72, 2.03, -0.5, 0.07, 0.07, 2.9); // roof rails
      }
      const spare = mesh(KG.tire, tireMat, body, 0, 1.05, rear - 0.18, c.wr * 2.05, c.wr * 2.05, c.wr * 2.05); // spare wheel on the back door
      spare.rotation.y = Math.PI / 2;
      B(trimMat, 0, 1.0, front + 0.02, 1.3, 0.05, 0.05);
    } else if (shape === "wedge") {
      for (const side of [-1, 1]) {
        B(trimMat, side * (hw - 0.02), 0.62, -1.05, 0.06, 0.34, 0.85).rotation.y = side * 0.1; // side intakes
        B(trimMat, side * 0.6, 1.0, -1.65, 0.5, 0.04, 0.5); // engine-cover louvres
      }
      B(trimMat, 0, 1.16, -2.08, c.W - 0.25, 0.05, 0.42); // rear wing
      for (const side of [-1, 1]) B(trimMat, side * 0.7, 1.02, -2.05, 0.05, 0.22, 0.16);
      Cy(chromeMat, 0, 0.42, rear - 0.05, 0.16, 0.2, 0.16).rotation.x = Math.PI / 2;
    } else if (shape === "midship") {
      for (const side of [-1, 1]) {
        B(trimMat, side * (hw - 0.01), 0.68, -0.85, 0.04, 0.24, 0.6); // side scoops
        Cy(chromeMat, side * 0.32, 0.36, rear - 0.04, 0.1, 0.18, 0.1).rotation.x = Math.PI / 2;
      }
      B(trimMat, 0, 0.3, rear + 0.1, c.W - 0.5, 0.12, 0.3); // diffuser
      B(paint, 0, 0.98, -2.12, c.W - 0.6, 0.04, 0.18); // lip spoiler
    } else if (shape === "gt") {
      B(paint, 0, 0.99, -2.24, c.W - 0.5, 0.04, 0.16); // ducktail
      for (const side of [-1, 1]) Cy(chromeMat, side * 0.42, 0.36, rear - 0.04, 0.1, 0.18, 0.1).rotation.x = Math.PI / 2;
      B(trimMat, 0, 0.99, 1.2, 0.5, 0.02, 0.6); // bonnet vent
    } else if (shape === "suv") {
      for (const side of [-1, 1]) B(trimMat, side * 0.68, 1.77, -0.7, 0.06, 0.06, 2.2); // roof rails
      B(chromeMat, 0, c.clear + 0.12, front + 0.03, 1.1, 0.05, 0.04); // skid plate
      for (const side of [-1, 1]) Cy(chromeMat, side * 0.55, 0.42, rear - 0.04, 0.1, 0.18, 0.1).rotation.x = Math.PI / 2;
    }
    // wheels (inside the arches)
    const wheels = [];
    const sc = c.wr / 0.48;
    for (const side of [-1, 1])
      for (const z of c.axles) {
        const pivot = new T.Group();
        pivot.position.set(side * (hw - 0.09), c.wr, z); // tyres reach the body sides (visible from behind, like a real car)
        body.add(pivot);
        const spin = new T.Group();
        pivot.add(spin);
        mesh(KG.tire, tireMat, spin, 0, 0, 0, 1.18, sc, sc);
        mesh(KG.rim, chromeMat, spin, 0, 0, 0, 1.12, sc, sc);
        mesh(KG.hub, darkMat, spin, 0, 0, 0, 1, sc * 0.8, sc * 0.8);
        for (let k = 0; k < 5; k++) mesh(box, darkMat, spin, side * 0.22, 0, 0, 0.04, 0.5 * sc, 0.06, false).rotation.x = (k * Math.PI) / 5;
        wheels.push({ pivot, spin, front: z > 0, side, z, r: c.wr });
      }
    // boost flames
    const flames = [];
    const height = Math.max(...c.top.map((p) => p[1]), ...(c.glass || []).map((p) => p[1] + 0.07));
    for (const side of [-1, 1]) {
      const m = flameMat(0xfff3c0, 0xff5a12);
      const f = mesh(KG.flame, m, body, side * 0.36, 0.42, rear - 0.6, 1, 1, 1, false);
      f.rotation.x = -Math.PI / 2;
      f.renderOrder = 7;
      flames.push(f);
    }
    const bub = [c.W * 1.2, Math.max(1.85, height * 1.25), c.L * 0.66];
    const shield = mesh(sphere, bubbleMat(0x52ffc3, 1), g, 0, height * 0.55, 0, ...bub, false);
    shield.renderOrder = 8;
    const trap = mesh(sphere, bubbleMat(0x4ad3ff, 0), g, 0, height * 0.6, 0, bub[0] * 1.08, bub[1] * 1.1, bub[2] * 1.02, false);
    trap.renderOrder = 8;
    const blob = new T.Mesh(new T.PlaneGeometry(c.W * 1.65, c.L * 1.15), blobMat);
    blob.rotation.x = -Math.PI / 2;
    blob.renderOrder = 1;
    scene.add(blob);
    disposables.push(blob.geometry);
    const label = new T.Sprite(new T.SpriteMaterial({ map: nameTexture(r.name), transparent: true, depthWrite: false, opacity: 0.6 }));
    label.scale.set(3.4, 0.85, 1);
    label.renderOrder = 20;
    scene.add(label);
    disposables.push(paint, white, tail, shield.material, trap.material, label.material, ...flames.map((f) => f.material));
    return {
      g, root, body, wheels, flames, shield, trap, blob, label, tail, name: r.name,
      rearZ: rear, labelY: height + 1.25, bub, shell, paint, frontZ: front, height, dent: 0, smokeT: 0,
      vy: 0, bounce: 0, bounceV: 0, pitch: 0, roll: 0, prevYaw: r.yaw, steerVis: 0, flame: 0, lastSkid: [null, null],
      spinAngle: 0, flip: 0, hitKind: "", sparkT: 0, splashed: false, y: r.y, lastY: r.y, ib: 0,
    };
  }

  function kartThumbnails(entries) {
    const oldScene = scene, oldExposure = renderer.toneMappingExposure, oldSize = renderer.getSize(new T.Vector2()), oldPR = renderer.getPixelRatio();
    const oldShadow = renderer.shadowMap.enabled;
    try {
      renderer.setPixelRatio(1); renderer.setSize(320,180,false); renderer.shadowMap.enabled=false; renderer.toneMappingExposure=1.25;
      const cam = new T.PerspectiveCamera(36,320/180,.1,50);
      cam.position.set(4.7,2.5,5.9); cam.lookAt(0,.72,-.15);
      for(const [model, canvas] of entries) {
        const start = disposables.length;
        scene = new T.Scene(); scene.background = new T.Color(0x142438);
        scene.add(new T.HemisphereLight(0xe2f5ff,0x58606f,2.6));
        const light = new T.DirectionalLight(0xfff4df,3.0); light.position.set(4,7,4); scene.add(light);
        const rim = new T.DirectionalLight(0x7cc8ff,1.5); rim.position.set(-5,2,-4); scene.add(rim);
        const car = makeCar({kart:model.id,color:model.color,name:model.name,y:0,yaw:0});
        car.shield.visible=car.trap.visible=car.blob.visible=car.label.visible=false;
        car.flames.forEach(f=>f.visible=false);
        renderer.render(scene,cam);
        canvas.getContext('2d').drawImage(renderer.domElement,0,0,canvas.width,canvas.height);
        for(const d of disposables.splice(start)) d.dispose?.();
      }
    } finally {
      scene=oldScene; renderer.toneMappingExposure=oldExposure; renderer.shadowMap.enabled=oldShadow; renderer.setPixelRatio(oldPR); renderer.setSize(oldSize.x,oldSize.y,false); lastSize='';
    }
  }

  // ---------------- track geometry helpers
  function strip(ranges, l0, l1, yOff, mat, vScale = 24, uFlip = false) {
    const pos = [],
      uv = [],
      ind = [];
    for (const [a, b] of ranges) {
      const n = Math.max(2, Math.ceil((b - a) / 2));
      const base = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const s = a + ((b - a) * i) / n,
          c = at(track, s);
        for (const [k, l] of [[0, l0], [1, l1]]) {
          const p = at(track, s, typeof l === "function" ? l(s) : l);
          pos.push(p.x, c.y + (typeof yOff === "function" ? yOff(s, k) : yOff), p.z);
          uv.push(uFlip ? 1 - k : k, s / vScale);
        }
        if (i < n) {
          const q = base + i * 2;
          ind.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
        }
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(ind);
    geo.computeVertexNormals();
    // ensure normals point up
    const nr = geo.attributes.normal;
    if (nr.count && nr.getY(0) < 0) {
      geo.setIndex(ind.map((_, i) => ind[i - (i % 3) + [0, 2, 1][i % 3]]));
      geo.computeVertexNormals();
    }
    const o = new T.Mesh(geo, mat);
    o.receiveShadow = true;
    scene.add(o);
    disposables.push(geo);
    return o;
  }
  // drivable ranges (exclude gaps)
  function openRanges(from = 0, to = null, margin = 0) {
    to = to ?? track.length;
    const cuts = track.features.filter((f) => f.gap).map((f) => [f.g0 - margin, f.g1 + margin]).sort((a, b) => a[0] - b[0]);
    const out = [];
    let s = from;
    for (const [a, b] of cuts) {
      if (a > s) out.push([s, Math.min(a, to)]);
      s = Math.max(s, b);
    }
    if (s < to) out.push([s, to]);
    return out;
  }
  const inGap = (s, m = 0) => track.features.some((f) => f.gap && inRange(track, s, f.g0 - m, f.g1 + m));

  function instanced(geo, mat, list, { shadow = true, colors = null } = {}) {
    if (!list.length) return null;
    const im = new T.InstancedMesh(geo, mat, list.length),
      d = new T.Object3D();
    list.forEach((a, i) => {
      d.position.set(a[0], a[1], a[2]);
      d.rotation.set(a[7] || 0, a[6] || 0, a[8] || 0);
      d.scale.set(a[3], a[4], a[5]);
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
      if (colors) im.setColorAt(i, colors[i]);
    });
    im.castShadow = shadow;
    im.receiveShadow = true;
    scene.add(im);
    disposables.push(mat);
    if (!shared.has(geo)) disposables.push(geo);
    return im;
  }
  function mergeGeos(list) {
    // list of {geo, matrix, color?} → one non-indexed geometry with vertex colors
    let count = 0;
    const parts = list.map(({ geo, matrix, color: c }) => {
      const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(matrix);
      count += g.attributes.position.count;
      return { g, c };
    });
    const pos = new Float32Array(count * 3),
      nor = new Float32Array(count * 3),
      uv = new Float32Array(count * 2),
      col = new Float32Array(count * 3);
    let o = 0;
    for (const { g, c } of parts) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      const cc = c || new T.Color(1, 1, 1);
      for (let i = 0; i < n; i++) col.set([cc.r, cc.g, cc.b], (o + i) * 3);
      o += n;
      g.dispose();
    }
    const out = new T.BufferGeometry();
    out.setAttribute("position", new T.BufferAttribute(pos, 3));
    out.setAttribute("normal", new T.BufferAttribute(nor, 3));
    out.setAttribute("uv", new T.BufferAttribute(uv, 2));
    out.setAttribute("color", new T.BufferAttribute(col, 3));
    return out;
  }
  const M4 = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) =>
    new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));

  // ---------------------------------------------------------------- BUILD
  function disposeScene() {
    if (!scene) return;
    for (const d of disposables) d.dispose?.();
    scene.traverse((o) => {
      if (o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
    });
    disposables = [];
    scene.environment?.dispose?.();
  }

  function build(t) {
    disposeScene();
    track = t;
    theme = THEMES[t.id] || THEMES.village;
    scene = new T.Scene();
    rng = [...t.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
    const noise = makeNoise(rng & 0xffff);
    cars = new Map();
    hazards = new Map();
    rings = [];
    animators = [];
    boxes = [];
    padMats = [];
    startLights = [];
    waterMats = [];
    snow = null;
    lastEvent = -1;
    first = true;
    previewTime = 0;
    fx.clear();
    smoke.clear();
    skids.clear();
    scene.add(fx.points, smoke.points, skids.mesh);
    const W = t.width,
      W2 = W / 2;
    renderer.toneMappingExposure = theme.exposure;

    // ---- sky + environment
    const sunDir = new T.Vector3(...theme.sun.dir).normalize();
    const skyMat = new T.ShaderMaterial({
      uniforms: {
        top: { value: color(theme.sky[0]) },
        horizon: { value: color(theme.sky[1]) },
        bottom: { value: color(theme.sky[2]) },
        sunDir: { value: sunDir },
        sunColor: { value: color(theme.night ? 0xc9d6ff : theme.sun.color) },
        stars: { value: theme.stars ? 1 : 0 },
        sunSize: { value: theme.night ? 0.0009 : 0.0016 },
      },
      vertexShader: SKY_VS,
      fragmentShader: SKY_FS,
      side: T.BackSide,
      depthWrite: false,
    });
    const skyGeo = new T.SphereGeometry(1, 48, 24);
    const sky = new T.Mesh(skyGeo, skyMat);
    sky.scale.setScalar(1800);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    disposables.push(skyMat, skyGeo);
    {
      const envScene = new T.Scene();
      const envSky = new T.Mesh(skyGeo, skyMat);
      envSky.scale.setScalar(100);
      envScene.add(envSky);
      const pm = new T.PMREMGenerator(renderer);
      const env = pm.fromScene(envScene, 0.04, 0.1, 300).texture;
      pm.dispose();
      scene.environment = env;
      scene.environmentIntensity = theme.env;
    }
    scene.add(sky);
    scene.fog = new T.Fog(theme.fog[0], theme.fog[1], theme.fog[2]);
    scene.add(new T.HemisphereLight(theme.hemi[0], theme.hemi[1], theme.hemi[2]));
    sun = new T.DirectionalLight(theme.sun.color, theme.sun.i);
    sun.castShadow = quality !== "low";
    const sm = quality === "high" ? 2048 : 1024;
    sun.shadow.mapSize.set(sm, sm);
    const sc = 46;
    Object.assign(sun.shadow.camera, { left: -sc, right: sc, top: sc, bottom: -sc, near: 1, far: 260 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.userData.dir = sunDir.clone();
    scene.add(sun, sun.target);
    if (theme.night) {
      const amb = new T.AmbientLight(0x5b5fb0, 0.35);
      scene.add(amb);
    }
    if (bloom) {
      bloom.strength = theme.bloom[0];
      bloom.radius = theme.bloom[1];
      bloom.threshold = theme.bloom[2];
    }

    // ---- terrain
    const xs = t.nodes.map((n) => n.x),
      zs = t.nodes.map((n) => n.z);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
      cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const canyons = theme.canyon
      ? t.features
          .filter((f) => f.gap)
          .map((f) => {
            const m = at(t, (f.g0 + f.g1) / 2);
            return { x: m.x, z: m.z, tx: m.tx, tz: m.tz, half: (f.g1 - f.g0) / 2, bottom: m.y - theme.canyon, f };
          })
      : [];
    const tt = theme.terrain;
    function heightInfo(x, z) {
      const p = project(t, x, z);
      const d = p.dist,
        n = noise(x * 0.011, z * 0.011),
        n2 = noise(x * 0.05 + 40, z * 0.05 - 17, 2);
      let far;
      if (tt.type === "flat") return { h: -0.05, p, n, d };
      if (tt.type === "urban") {
        // city ground sits at street level and rises/falls with the nearest road; gentle hills far away
        far = p.y - 0.4 + (tt.amp ? (n - 0.35) * tt.amp * smoothstep(40, 260, d) : 0);
        let h = d < W2 + 9 ? p.y - 0.4 : lerp(p.y - 0.4, far, smoothstep(W2 + 9, W2 + 60, d));
        if (t.river) {
          const r = t.river,
            zc = r.c + r.amp * Math.sin(x * r.freq),
            dz = Math.abs(z - zc);
          const b = 1 - smoothstep(r.half - 22, r.half + 4, dz); // 1 = middle of the river
          if (b > 0) h = lerp(h, theme.water.level - 6, b); // bridges keep the road above the water
        }
        return { h, p, n, d };
      }
      if (tt.type === "island") {
        const land = 0.6 + n * tt.amp * smoothstep(20, 120, d) + n2 * 1.2;
        far = lerp(land, -9, smoothstep(70, 150, d + (n - 0.5) * 70));
      } else if (tt.type === "dunes") {
        far = tt.base + (Math.sin(x * 0.035 + n * 5) * 0.5 + 0.5) * tt.amp * 0.5 * smoothstep(20, 140, d) + n * tt.amp * smoothstep(40, 220, d) + n2;
      } else {
        far = tt.base + (n - 0.32) * tt.amp * (0.35 + 0.65 * smoothstep(25, 200, d)) + n2 * 1.5;
      }
      const k = smoothstep(W2 + 2.5, W2 + 42, d);
      let h = lerp(p.y - 0.5, far, k);
      if (d < W2 + 2) h = Math.min(h, p.y - 0.5);
      for (const c of canyons) {
        const dx = x - c.x,
          dz = z - c.z,
          along = Math.abs(dx * c.tx + dz * c.tz),
          lat = Math.abs(dx * c.tz - dz * c.tx);
        let b = (1 - smoothstep(c.half - 1, c.half + 11 + n * 8, along)) * (1 - smoothstep(90, 150, lat));
        if (b > 0 && d < W2 + 4 && !inGap(p.s, 1)) b = 0;
        if (b > 0) h = lerp(h, c.bottom + n * 3, b);
      }
      return { h, p, n, d };
    }
    {
      const size = 1300,
        seg = quality === "low" ? 150 : 230;
      const geo = new T.PlaneGeometry(size, size, seg, seg);
      geo.rotateX(-Math.PI / 2);
      geo.translate(cx, 0, cz);
      const pa = geo.attributes.position,
        info = [];
      for (let i = 0; i < pa.count; i++) {
        const hi = heightInfo(pa.getX(i), pa.getZ(i));
        pa.setY(i, hi.h);
        info.push(hi);
      }
      geo.computeVertexNormals();
      const na = geo.attributes.normal,
        cols = new Float32Array(pa.count * 3),
        C = tt.c.map(color),
        tmp = new T.Color();
      for (let i = 0; i < pa.count; i++) {
        const { h, n, d, p } = info[i],
          slope = 1 - na.getY(i);
        tmp.copy(C[0]).lerp(C[1], clamp(n * 1.6 - 0.3, 0, 1));
        if (tt.type === "island") {
          const wl = theme.water.level;
          if (h < wl + 2.2) tmp.copy(C[2]).lerp(C[3], smoothstep(wl + 0.5, wl - 2, h));
          else tmp.lerp(C[2], smoothstep(wl + 3.5, wl + 2.2, h));
        }
        if (tt.type === "dunes") tmp.lerp(C[2], smoothstep(10, 24, h) * 0.6).lerp(C[3], clamp(Math.sin(h * 1.4) * 0.5 + 0.5, 0, 1) * smoothstep(0.25, 0.6, slope));
        else if (tt.type !== "flat" && tt.type !== "urban") tmp.lerp(C[2], smoothstep(0.28, 0.55, slope));
        if (tt.type === "hills" && t.id === "ice") tmp.lerp(color(0x7d93ad), smoothstep(0.35, 0.6, slope));
        // shoulder band along the road
        if (d < W2 + 5 && tt.type !== "flat" && tt.type !== "urban") tmp.lerp(C[3], (1 - smoothstep(W2 + 1, W2 + 5, d)) * 0.7);
        if (tt.type === "flat" && d < W2 + 7) tmp.set(0x3d4250);
        if (tt.type === "urban") {
          // sidewalk next to the road, then plazas / lawns
          tmp.copy(C[0]).lerp(C[1], clamp(n * 1.4 - 0.2, 0, 1));
          if (n > 0.52) tmp.lerp(C[2], 0.8);
          if (d < W2 + 7.5) tmp.copy(C[3]);
          if (t.river && h < theme.water.level + 1.5) tmp.set(0x8f8466); // river bank
        }
        if (h < p.y - 6) tmp.multiplyScalar(0.75);
        const v = 0.92 + n2Shade(i) * 0.1;
        cols.set([tmp.r * v, tmp.g * v, tmp.b * v], i * 3);
      }
      function n2Shade(i) {
        return Math.sin(i * 12.9898) * 0.5;
      }
      geo.setAttribute("color", new T.BufferAttribute(cols, 3));
      const dt2 = detailTex.clone();
      dt2.needsUpdate = true;
      dt2.repeat.set(size / 9, size / 9);
      const mat = std(0xffffff, 0, tt.type === "flat" ? 0.85 : t.id === "ice" ? 0.6 : 0.95, { vertexColors: true, map: dt2 });
      const m = new T.Mesh(geo, mat);
      m.receiveShadow = true;
      scene.add(m);
      disposables.push(geo, mat, dt2);
    }
    const H = (x, z) => heightInfo(x, z);

    // ---- water
    if (theme.water) {
      const w = theme.water;
      const mat = new T.ShaderMaterial({
        uniforms: {
          time: { value: 0 },
          deep: { value: color(w.deep) },
          shallow: { value: color(w.shallow) },
          skyc: { value: color(w.sky ?? theme.sky[1]) },
          sunDir: { value: sunDir },
          sunColor: { value: color(theme.sun.color) },
          fogColor: { value: color(theme.fog[0]) },
          fogNear: { value: theme.fog[1] },
          fogFar: { value: theme.fog[2] },
        },
        vertexShader: WATER_VS,
        fragmentShader: WATER_FS,
        transparent: true,
        depthWrite: false,
      });
      const geo = new T.PlaneGeometry(w.sea ? 2600 : 1300, w.sea ? 2600 : 1300, 120, 120);
      geo.rotateX(-Math.PI / 2);
      const m = new T.Mesh(geo, mat);
      m.position.set(cx, w.level, cz);
      m.renderOrder = 3;
      scene.add(m);
      waterMats.push(mat);
      disposables.push(geo, mat);
    }

    // ---- road
    const roadTex = roadTexture(theme);
    roadTex.repeat.set(1, 1);
    const roadMat = std(0xffffff, theme.road.style === "ice" ? 0.1 : 0, theme.road.style === "ice" ? 0.32 : theme.road.style === "wood" ? 0.8 : 0.88, {
      map: roadTex,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    disposables.push(roadTex, roadMat);
    const ranges = openRanges();
    strip(ranges, -W2, W2, 0.02, roadMat, 24);
    // road skirts (sides) and bridge decks
    const skirtMat = std(t.flat ? 0x5a6070 : theme.terrain.c[3], 0, 0.9, { side: T.DoubleSide });
    disposables.push(skirtMat);
    const skirtDepth = t.flat ? (s) => -Math.min(1.6, at(t, s).y + 0.05) : () => -1.4;
    strip(ranges, -W2, -W2, (s, k) => (k ? skirtDepth(s) : 0.02), skirtMat);
    strip(ranges, W2, W2, (s, k) => (k ? skirtDepth(s) : 0.02), skirtMat);
    if (t.flat) {
      // underside of elevated deck + pillars
      const under = std(0x4a5060, 0.1, 0.85, { side: T.DoubleSide });
      disposables.push(under);
      strip(ranges, -W2, W2, (s) => (at(t, s).y > 0.4 ? -1.6 : -0.3), under);
      const pillars = [];
      for (let s = 0; s < t.length; s += 15) {
        const p = at(t, s);
        if (p.y > 2 && !inGap(s, 3)) for (const l of [-W2 * 0.55, W2 * 0.55]) {
          const q = at(t, s, l);
          pillars.push([q.x, (p.y - 1.6) / 2, q.z, 2.2, p.y - 1.6, 2.2, Math.atan2(p.tx, p.tz)]);
        }
      }
      instanced(box, std(0x7b8394, 0.1, 0.8), pillars);
    }
    // gap cliffs
    for (const f of t.features)
      if (f.gap)
        for (const s of [f.g0, f.g1]) {
          const p = at(t, s),
            depth = t.flat ? 1.6 : 14;
          const pts = [at(t, s, -W2 - 2), at(t, s, W2 + 2)];
          const geo = new T.BufferGeometry();
          geo.setAttribute("position", new T.Float32BufferAttribute([pts[0].x, p.y + 0.02, pts[0].z, pts[1].x, p.y + 0.02, pts[1].z, pts[0].x, p.y - depth, pts[0].z, pts[1].x, p.y - depth, pts[1].z], 3));
          geo.setIndex([0, 2, 1, 1, 2, 3]);
          geo.computeVertexNormals();
          const m = new T.Mesh(geo, t.flat ? skirtMat : std(theme.terrain.c[2], 0, 0.95, { side: T.DoubleSide }));
          m.receiveShadow = true;
          scene.add(m);
          disposables.push(geo, m.material);
          // warning stripes at the lip
          strip([[s === f.g0 ? s - 1.2 : s, s === f.g0 ? s : s + 1.2]], -W2, W2, 0.035, track_(new T.MeshStandardMaterial({ map: rampTex, roughness: 0.6 })));
        }

    // ---- start line
    {
      const startTex = canvasTex(
        512,
        64,
        (c) => {
          for (let i = 0; i < 32; i++)
            for (let j = 0; j < 4; j++) {
              c.fillStyle = (i + j) % 2 ? "#15171c" : "#ffffff";
              c.fillRect(i * 16, j * 16, 16, 16);
            }
        },
        {},
      );
      const m = std(0xffffff, 0, 0.6, { map: startTex, polygonOffset: true, polygonOffsetFactor: -2 });
      disposables.push(startTex, m);
      startTex.wrapS = startTex.wrapT = T.RepeatWrapping;
      strip([[-1.2, 1.2]], -W2, W2, 0.03, m, 2.4);
    }

    // ---- curbs and barriers
    const curbA = [],
      curbB = [],
      rails = [],
      posts = [],
      railColors = [],
      neon = [],
      neonColors = [];
    const step = 2.4;
    for (let s = 0; s < t.length; s += step) {
      if (inGap(s, 1.5)) continue;
      const p = at(t, s),
        a = Math.atan2(p.tx, p.tz),
        k = Math.floor(s / step);
      for (const side of [-1, 1]) {
        const q = at(t, s, side * (W2 - 0.45));
        (k % 2 ? curbA : curbB).push([q.x, p.y + 0.07, q.z, 0.9, 0.14, step, a]);
        const rr = at(t, s, side * (W2 + 0.45));
        if (theme.rail === "fence") {
          if (k % 2 === 0) posts.push([rr.x, p.y + 0.65, rr.z, 0.22, 1.3, 0.22, a]);
          rails.push([rr.x, p.y + 0.95, rr.z, 0.12, 0.16, step + 0.05, a], [rr.x, p.y + 0.5, rr.z, 0.12, 0.16, step + 0.05, a]);
        } else if (theme.rail === "stone") {
          const hgt = 0.9 + rand() * 0.5;
          rails.push([rr.x, p.y + hgt / 2 - 0.1, rr.z, 0.95 + rand() * 0.3, hgt, step * (0.85 + rand() * 0.2), a + (rand() - 0.5) * 0.15]);
          railColors.push(color(0xc9905a).lerp(color(0x9a5d36), rand()));
        } else if (theme.rail === "ice") {
          rails.push([rr.x, p.y + 0.5, rr.z, 0.9, 1.0 + (k % 3) * 0.12, step * 0.95, a]);
        } else if (theme.rail === "neon") {
          rails.push([rr.x, p.y + 0.55, rr.z, 0.7, 1.1, step + 0.02, a]);
          neon.push([rr.x, p.y + 1.14, rr.z, 0.16, 0.1, step + 0.02, a]);
          neonColors.push(color(side < 0 ? 0xff3df2 : 0x2fe6ff));
        } else if (theme.rail === "sidewalk") {
          // raised sidewalk slab + low pedestrian guard rail every other block
          const sw = at(t, s, side * (W2 + 3.6));
          rails.push([sw.x, p.y - 0.05, sw.z, 6.4, 0.34, step + 0.05, a]);
          if (k % 14 < 9) {
            const gr = at(t, s, side * (W2 + 0.75));
            neon.push([gr.x, p.y + 0.72, gr.z, 0.07, 0.07, step + 0.05, a]);
            if (k % 2 === 0) posts.push([gr.x, p.y + 0.42, gr.z, 0.08, 0.7, 0.08, a]);
          }
        } else if (theme.rail === "barrier") {
          // concrete median-style barrier (jersey wall)
          rails.push([rr.x, p.y + 0.45, rr.z, 0.62, 0.9, step + 0.05, a]);
          rails.push([rr.x, p.y + 0.1, rr.z, 0.95, 0.2, step + 0.05, a]);
        } else if (theme.rail === "rope") {
          if (k % 2 === 0) posts.push([rr.x, p.y + 0.6, rr.z, 0.2, 1.3, 0.2, a]);
          rails.push([rr.x, p.y + 0.95, rr.z, 0.08, 0.08, step + 0.1, a]);
          if (k % 6 === 0) posts.push([rr.x, p.y + 0.95, rr.z, 0.001, 0.001, 0.001, a]);
        }
      }
    }
    instanced(box, std(theme.curb[0], 0, 0.6), curbA);
    instanced(box, std(theme.curb[1], 0, 0.6), curbB);
    if (theme.rail === "fence") {
      instanced(box, std(0x8a5a34, 0, 0.85), posts);
      instanced(box, std(0xb07a48, 0, 0.8), rails);
    } else if (theme.rail === "stone") instanced(lowSphere, std(0xffffff, 0, 0.95, { flatShading: true }), rails, { colors: railColors });
    else if (theme.rail === "ice")
      instanced(box, new T.MeshPhysicalMaterial({ color: 0xbfe9ff, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.78, clearcoat: 1, emissive: 0x174a6a, emissiveIntensity: 0.4 }), rails);
    else if (theme.rail === "neon") {
      instanced(box, std(0xb7bdc9, 0, 0.75), rails);
      const nm = new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      instanced(box, nm, neon, { shadow: false, colors: neonColors.map((c) => c.multiplyScalar(3)) });
    } else if (theme.rail === "sidewalk") {
      instanced(box, std(0xc4c3bd, 0, 0.92), rails, { shadow: false });
      instanced(box, std(0xd8dde2, 0.6, 0.4), neon, { shadow: false });
      instanced(box, std(0xd8dde2, 0.6, 0.4), posts, { shadow: false });
    } else if (theme.rail === "barrier") {
      instanced(box, std(0xb4b6b3, 0, 0.9), rails);
    } else if (theme.rail === "rope") {
      instanced(cyl, std(0x8b6a44, 0, 0.9), posts);
      instanced(box, std(0xd8c49a, 0, 0.9), rails, { shadow: false });
    }

    // ---- dash panels
    for (const f of t.features)
      if (f.type === "boost") {
        const c = (f.lane || 0) * W2,
          half = (f.span * W) / 2;
        const tex = padTex.clone();
        tex.needsUpdate = true;
        tex.repeat.set(1, 1.5);
        const m = new T.MeshBasicMaterial({ map: tex, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 });
        m.color.setScalar(1.6);
        padMats.push(m);
        disposables.push(tex, m);
        strip([[f.s0, f.s1]], c - half, c + half, 0.04, m, f.len);
        // glow frame
        const fm = glow(0xffd24a, 2.2);
        disposables.push(fm);
        strip([[f.s0, f.s1]], c - half - 0.25, c - half, 0.045, fm);
        strip([[f.s0, f.s1]], c + half, c + half + 0.25, 0.045, fm);
      }

    // ---- jump ramps
    for (const f of t.features)
      if (f.type === "jump") {
        const steps = 10,
          top = [],
          sides = [],
          uv = [],
          ind = [],
          sInd = [];
        for (let i = 0; i <= steps; i++) {
          const s = f.s0 + (f.len * i) / steps,
            p = at(t, s),
            hgt = (f.h * i) / steps;
          for (const l of [-W2 - 0.3, W2 + 0.3]) {
            const q = at(t, s, l);
            top.push(q.x, p.y + hgt + 0.05, q.z);
            uv.push(l < 0 ? 0 : W / 8, (i / steps) * (f.len / 8));
          }
          if (i < steps) {
            const k = i * 2;
            ind.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
          }
          for (const l of [-W2 - 0.3, W2 + 0.3]) {
            const q = at(t, s, l);
            sides.push(q.x, p.y + hgt + 0.05, q.z, q.x, p.y - 0.4, q.z);
          }
        }
        const g1 = new T.BufferGeometry();
        g1.setAttribute("position", new T.Float32BufferAttribute(top, 3));
        g1.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
        g1.setIndex(ind);
        g1.computeVertexNormals();
        if (g1.attributes.normal.getY(0) < 0) {
          g1.setIndex(ind.map((_, i) => ind[i - (i % 3) + [0, 2, 1][i % 3]]));
          g1.computeVertexNormals();
        }
        const rm = std(0xffffff, 0.1, 0.55, { map: rampTex });
        const mTop = new T.Mesh(g1, rm);
        mTop.castShadow = mTop.receiveShadow = true;
        scene.add(mTop);
        // sides + lip
        const sp = [];
        for (let i = 0; i < steps; i++)
          for (const side of [0, 1]) {
            const a = (i * 2 + side) * 6,
              b = ((i + 1) * 2 + side) * 6;
            sp.push(...sides.slice(a, a + 6), ...sides.slice(b, b + 3), ...sides.slice(b, b + 6), ...sides.slice(a + 3, a + 6));
          }
        const la = steps * 2 * 6,
          lb = (steps * 2 + 1) * 6;
        const lipDepth = f.gap ? 4 : 0;
        const L = sides.slice(la, la + 3),
          R = sides.slice(lb, lb + 3),
          Lb = sides.slice(la + 3, la + 6),
          Rb = sides.slice(lb + 3, lb + 6);
        Lb[1] -= lipDepth;
        Rb[1] -= lipDepth;
        sp.push(...L, ...Lb, ...R, ...R, ...Lb, ...Rb);
        const g2 = new T.BufferGeometry();
        g2.setAttribute("position", new T.Float32BufferAttribute(sp, 3));
        g2.computeVertexNormals();
        const sideMat = std(0x2a2d36, 0.4, 0.5, { side: T.DoubleSide });
        const mS = new T.Mesh(g2, sideMat);
        mS.castShadow = true;
        scene.add(mS);
        disposables.push(g1, g2, rm, sideMat);
        // arch sign over ramp entry
        const p = at(t, f.s0 - 6),
          a = Math.atan2(p.tx, p.tz),
          gate = new T.Group();
        gate.position.set(p.x, p.y, p.z);
        gate.rotation.y = a;
        scene.add(gate);
        for (const side of [-1, 1]) {
          mesh(cyl, darkMat, gate, side * (W2 + 1), 3.6, 0, 0.25, 7.2, 0.25);
          mesh(sphere, glow(0xff4a3a, 3), gate, side * (W2 + 1), 7.3, 0, 0.35, 0.35, 0.35, false);
        }
        const signTex = textTex(f.gap ? "JUMP!  ▲  점프" : "JUMP  ▲", "#1b1b22", "#ffcc1a", 1024, 128);
        const sm2 = new T.MeshBasicMaterial({ map: signTex, side: T.DoubleSide });
        sm2.color.setScalar(1.3);
        disposables.push(signTex, sm2);
        mesh(new T.PlaneGeometry(W + 2, 1.6), sm2, gate, 0, 6.4, 0, 1, 1, 1, false).rotation.y = Math.PI;
      }

    // ---- chevron signs on sharp corners, banners on straights
    const chev = chevronTex("#ffffff", t.id === "city" ? "#ff2fd5" : "#e53935");
    const chevMat = new T.MeshBasicMaterial({ map: chev, side: T.DoubleSide });
    chevMat.color.setScalar(t.id === "city" ? 2.2 : 1.1);
    disposables.push(chev, chevMat);
    const chevGeo = new T.PlaneGeometry(2.6, 1.3);
    disposables.push(chevGeo);
    for (let s = 0; s < t.length; s += 9) {
      if (inGap(s, 6)) continue;
      const a = at(t, s - 10),
        b = at(t, s + 10),
        turn = angleDiff(Math.atan2(b.tx, b.tz), Math.atan2(a.tx, a.tz));
      if (Math.abs(turn) < 0.42) continue;
      const side = turn > 0 ? 1 : -1;
      const q = at(t, s, -side * (W2 + 2.2)),
        p = at(t, s);
      const o = new T.Mesh(chevGeo, chevMat);
      o.position.set(q.x, p.y + 1.4, q.z);
      o.rotation.y = Math.atan2(p.tx, p.tz) + Math.PI;
      o.scale.x = -side;
      scene.add(o);
    }

    // ---- start gate with countdown lights
    {
      const p = at(t, 0),
        gate = new T.Group();
      gate.position.set(p.x, p.y, p.z);
      gate.rotation.y = Math.atan2(p.tx, p.tz);
      scene.add(gate);
      const accentMat = std(t.accent, 0.3, 0.4);
      disposables.push(accentMat);
      for (const side of [-1, 1]) {
        mesh(box, darkMat, gate, side * (W2 + 1.6), 4.2, 0, 1.2, 8.4, 1.4);
        mesh(box, accentMat, gate, side * (W2 + 1.6), 3.6, 0, 1.26, 5.2, 1.46);
      }
      mesh(box, darkMat, gate, 0, 8.6, 0, W + 4.6, 2.2, 1.6);
      const bt = textTex("KARTRIDER  ·  START / FINISH", "#edff50", "#152238", 1024, 128);
      const bm = new T.MeshBasicMaterial({ map: bt });
      bm.color.setScalar(1.4);
      disposables.push(bt, bm);
      for (const z of [-0.82, 0.82]) {
        const pl = mesh(new T.PlaneGeometry(W + 3, 1.5), bm, gate, 0, 8.9, z, 1, 1, 1, false);
        pl.rotation.y = z < 0 ? Math.PI : 0;
      }
      for (let i = 0; i < 5; i++) {
        const m = new T.MeshBasicMaterial({ color: 0x220000, toneMapped: false });
        disposables.push(m);
        mesh(box, darkMat, gate, (i - 2) * 1.6, 7.35, 0.6, 1.2, 1.2, 0.4, false);
        const b = mesh(sphere, m, gate, (i - 2) * 1.6, 7.35, 0.85, 0.45, 0.45, 0.2, false);
        startLights.push(b);
      }
    }

    // ---- item boxes
    {
      const qTex = canvasTex(256, 256, (c) => {
        const g = c.createLinearGradient(0, 0, 256, 256);
        g.addColorStop(0, "#7af6ff");
        g.addColorStop(0.5, "#5a8bff");
        g.addColorStop(1, "#d36bff");
        c.fillStyle = g;
        c.fillRect(0, 0, 256, 256);
        c.strokeStyle = "rgba(255,255,255,0.95)";
        c.lineWidth = 14;
        c.strokeRect(10, 10, 236, 236);
        c.font = "900 170px Arial";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillStyle = "#ffffff";
        c.shadowColor = "rgba(0,0,40,0.5)";
        c.shadowBlur = 12;
        c.fillText("?", 128, 140);
      });
      const bm = new T.MeshPhysicalMaterial({ map: qTex, transparent: true, opacity: 0.88, roughness: 0.15, metalness: 0, clearcoat: 1, emissive: 0x3a7cff, emissiveIntensity: 0.55, emissiveMap: qTex });
      const halo = glow(0x8fe9ff, 1.6);
      halo.transparent = true;
      halo.opacity = 0.5;
      disposables.push(qTex, bm, halo);
      const rg = new T.TorusGeometry(1.15, 0.05, 8, 40);
      disposables.push(rg);
      const bg = new T.BoxGeometry(1.55, 1.55, 1.55, 1, 1, 1);
      disposables.push(bg);
      for (const q of boxLocations) {
        const g = new T.Group();
        g.position.set(q.x, (q.y || 0) + 1.45, q.z);
        scene.add(g);
        const m = mesh(bg, bm, g, 0, 0, 0);
        m.rotation.set(0.35, 0, 0.35);
        const ring = mesh(rg, halo, g, 0, -1.3, 0, 1, 1, 1, false);
        ring.rotation.x = Math.PI / 2;
        boxes.push({ g, m, ring, shown: 1 });
      }
    }

    // ---- far mountains ring
    {
      const mats = std(theme.mountains, 0, 1, { flatShading: true, fog: true });
      const geo = new T.ConeGeometry(1, 1, 7, 3);
      const pa = geo.attributes.position;
      for (let i = 0; i < pa.count; i++) if (pa.getY(i) < 0.49) pa.setXYZ(i, pa.getX(i) * (0.85 + Math.random() * 0.3), pa.getY(i) + (Math.random() - 0.5) * 0.08, pa.getZ(i) * (0.85 + Math.random() * 0.3));
      geo.computeVertexNormals();
      const list = [];
      const ring = t.id === "city" ? 0 : 46;
      for (let i = 0; i < ring; i++) {
        const a = (i / ring) * Math.PI * 2 + rand() * 0.1,
          r = 620 + rand() * 180,
          k = 60 + rand() * 110;
        list.push([cx + Math.cos(a) * r, k * 0.42 - 12, cz + Math.sin(a) * r, k * (1.2 + rand()), k, k * (1.2 + rand()), rand() * 6]);
      }
      instanced(geo, mats, list, { shadow: false });
      if (t.id === "ice" || t.id === "village") {
        const capGeo = new T.ConeGeometry(1, 1, 7, 1);
        instanced(capGeo, std(0xf6fbff, 0, 0.9, { flatShading: true }), list.map((m) => [m[0], m[1] + m[4] * 0.33, m[2], m[3] * 0.34, m[4] * 0.34, m[5] * 0.34, m[6]]), { shadow: false });
      }
    }
    // ---- clouds
    if (!theme.night)
      for (let i = 0; i < 26; i++) {
        const m = new T.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
        disposables.push(m);
        const s = new T.Sprite(m);
        const a = rand() * Math.PI * 2,
          r = 220 + rand() * 520;
        s.position.set(cx + Math.cos(a) * r, 110 + rand() * 120, cz + Math.sin(a) * r);
        const k = 110 + rand() * 160;
        s.scale.set(k, k * 0.42, 1);
        s.renderOrder = -5;
        scene.add(s);
        animators.push((dt) => (s.position.x += dt * 2.5));
      }

    // ---- scenery
    const place = (n, minD, maxD, fn, opts = {}) => {
      let made = 0;
      for (let i = 0; i < n * 6 && made < n; i++) {
        const x = cx + (rand() - 0.5) * (opts.spread || 760),
          z = cz + (rand() - 0.5) * (opts.spread || 760);
        const hi = H(x, z);
        if (hi.d < minD || hi.d > maxD) continue;
        if (theme.water && hi.h < theme.water.level + (opts.wet ? -0.3 : 0.6)) continue;
        if (opts.notCanyon && hi.h < hi.p.y - 3) continue;
        if (fn(x, hi.h, z, hi) !== false) made++;
      }
    };
    SCENERY[theme.scenery]?.({ T, t, W2, place, rand, instanced, mesh, std, glow, color, scene, sphere, lowSphere, box, cyl, cone, animators, H, mergeGeos, M4, textTex, canvasTex, disposables, cx, cz, theme, at });

    // ---- snow particles
    if (theme.snow) {
      const n = 2200,
        pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * 120, Math.random() * 60, (Math.random() - 0.5) * 120], i * 3);
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.BufferAttribute(pos, 3));
      const m = new T.PointsMaterial({ color: 0xffffff, size: 0.35, transparent: true, opacity: 0.85, depthWrite: false });
      snow = new T.Points(g, m);
      snow.frustumCulled = false;
      scene.add(snow);
      disposables.push(g, m);
    }
  }

  // ---------------------------------------------------------------- effects
  const tmpC = new T.Color();
  function burst(x, y, z, hexc, n, speed, life, size, opts = {}) {
    const c = tmpC.set(hexc);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        u = opts.up ?? 0.6,
        v = speed * (0.4 + Math.random() * 0.6);
      (opts.smoke ? smoke : fx).add(
        x + (Math.random() - 0.5) * (opts.jitter || 0.5),
        y + (Math.random() - 0.5) * (opts.jitter || 0.5),
        z + (Math.random() - 0.5) * (opts.jitter || 0.5),
        Math.cos(a) * v,
        (Math.random() * u + (opts.lift || 0)) * speed,
        Math.sin(a) * v,
        opts.vary ? tmpC.setHSL(Math.random(), 0.9, 0.6) : c,
        life * (0.6 + Math.random() * 0.6),
        size,
        opts.size1 ?? size * 0.3,
        opts.alpha ?? 1,
        opts.grav ?? 9,
        opts.drag ?? 1.5,
      );
    }
  }
  function ring(x, y, z, hexc, maxR = 8, life = 0.5, flat = true) {
    const g = new T.RingGeometry(0.8, 1, 48);
    const m = new T.MeshBasicMaterial({ color: hexc, transparent: true, opacity: 0.9, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, toneMapped: false });
    m.color.multiplyScalar(2);
    const o = new T.Mesh(g, m);
    o.position.set(x, y + 0.2, z);
    if (flat) o.rotation.x = -Math.PI / 2;
    scene.add(o);
    rings.push({ o, life, max: life, maxR });
  }
  function explosion(x, y, z, big = true) {
    burst(x, y + 1, z, 0xffd36a, big ? 60 : 30, 14, 0.45, 1.1, { up: 1, grav: 2, drag: 3, size1: 0.2 });
    burst(x, y + 1, z, 0xff5a1f, big ? 50 : 24, 10, 0.7, 1.6, { up: 1, grav: -1, drag: 3, size1: 2.4, alpha: 0.8 });
    burst(x, y + 1, z, 0x3b3b44, big ? 40 : 18, 5, 1.6, 1.6, { smoke: true, up: 1.2, grav: -2, drag: 1.5, size1: 4.5, alpha: 0.55 });
    ring(x, y, z, 0xffa040, big ? 11 : 6, 0.45);
  }
  function splash(x, y, z, big = true) {
    burst(x, y + 1, z, 0x7fe6ff, big ? 70 : 35, 12, 0.8, 0.55, { up: 1.4, grav: 22, drag: 0.5, size1: 0.3 });
    burst(x, y + 0.6, z, 0xe8fbff, big ? 30 : 14, 6, 0.9, 1.4, { smoke: true, up: 0.8, grav: 2, drag: 2, size1: 3.2, alpha: 0.7 });
    ring(x, y, z, 0x55d8ff, big ? 9 : 5, 0.55);
  }
  function sparks(x, y, z, hexc = 0xffd166, n = 14, sp = 9) {
    burst(x, y, z, hexc, n, sp, 0.35, 0.28, { up: 0.9, grav: 18, drag: 1, size1: 0.1 });
  }

  function onEvent(e, s, meId) {
    const r = s.racers.find((x) => x.id === e.player);
    const o = r && cars.get(r.id);
    const near = (x, z) => o && cars.get(meId) && Math.hypot(cars.get(meId).g.position.x - x, cars.get(meId).g.position.z - z) < 25;
    switch (e.type) {
      case "pickup":
        if (e.box !== undefined) {
          burst(e.x, (e.y || 0) + 1.5, e.z, 0, 26, 8, 0.6, 0.45, { vary: true, up: 1, grav: 6, size1: 0.15 });
          ring(e.x, (e.y || 0) + 0.3, e.z, 0x7af6ff, 4, 0.35);
        } else if (o) burst(o.g.position.x, o.g.position.y + 1, o.g.position.z, 0x47c9ff, 24, 6, 0.5, 0.4, { up: 1 });
        break;
      case "boxbreak":
        burst(e.x, (e.y || 0) + 1.5, e.z, 0x9fe8ff, 14, 6, 0.5, 0.35, {});
        break;
      case "hit":
        if (e.kind === "spin") sparks(e.x, e.y + 0.8, e.z, 0xffe14a, 20, 8);
        else if (e.kind === "launch") explosion(e.x, e.y, e.z, true);
        else if (e.kind === "trap") splash(e.x, e.y, e.z, false);
        else if (e.kind === "shrink") burst(e.x, e.y + 2, e.z, 0xfff27a, 40, 9, 0.5, 0.35, { up: 1, grav: 0, drag: 4 });
        else if (e.kind === "ink") burst(e.x, e.y + 1.5, e.z, 0x1a1a22, 30, 5, 1.2, 1.4, { smoke: true, up: 1, grav: 0, size1: 3, alpha: 0.85 });
        if (o) o.hitKind = e.kind;
        if (e.player === meId) shake = Math.max(shake, e.kind === "launch" ? 1.1 : 0.6);
        break;
      case "block":
        burst(e.x, e.y + 1.2, e.z, 0x6effc8, 40, 10, 0.5, 0.35, { up: 1, grav: 4 });
        ring(e.x, e.y + 1, e.z, 0x6effc8, 5, 0.35, false);
        break;
      case "boom":
        explosion(e.x, e.y, e.z, !e.small);
        if (near(e.x, e.z)) shake = Math.max(shake, 0.5);
        break;
      case "burst":
        splash(e.x, e.y, e.z, !e.small);
        if (near(e.x, e.z)) shake = Math.max(shake, 0.3);
        break;
      case "pad":
        if (o) {
          burst(e.x, e.y + 0.4, e.z, 0xffb02e, 26, 10, 0.35, 0.35, { up: 0.5, grav: 6, jitter: 1.5 });
          if (e.player === meId) fovKick = 1;
        }
        break;
      case "jump":
        burst(e.x, e.y + 0.4, e.z, 0xd9c7a8, 18, 5, 0.8, 1, { smoke: true, up: 0.6, grav: 1, size1: 2.5, alpha: 0.5, jitter: 2 });
        break;
      case "land":
        burst(e.x, e.y + 0.3, e.z, theme.snow ? 0xffffff : 0xcab697, 26, 7, 0.9, 1.1, { smoke: true, up: 0.3, grav: 1, size1: 3, alpha: 0.55, jitter: 1.5 });
        if (o) o.bounceV = -Math.min(5, e.power * 0.35);
        if (e.player === meId) shake = Math.max(shake, Math.min(0.6, e.power * 0.03));
        break;
      case "fall":
        if (o) o.splashed = false;
        break;
      case "respawn":
        burst(e.x, e.y + 1, e.z, 0x8ff7ff, 40, 4, 0.8, 0.4, { up: 2, grav: -3, drag: 1, jitter: 2 });
        ring(e.x, e.y, e.z, 0x8ff7ff, 5, 0.5);
        break;
      case "wall":
        sparks(e.x, e.y + 0.5, e.z, 0xffd166, Math.round(6 + e.power * 16), 8);
        if (e.player === meId) shake = Math.max(shake, e.power * 0.35);
        break;
      case "bump":
        sparks(e.x, e.y, e.z, 0xfff0a0, 14, 7);
        break;
      case "instant":
      case "startboost":
        if (o) {
          o.ib = 0.5;
          const p = o.g.position;
          burst(p.x - Math.sin(o.g.rotation.y) * 2, p.y + 0.6, p.z - Math.cos(o.g.rotation.y) * 2, 0x5fd8ff, 24, 6, 0.4, 0.5, { up: 0.4, grav: 0 });
          if (e.player === meId) fovKick = 0.8;
        }
        break;
      case "escape":
        if (r) splash(r.x, r.y, r.z, false);
        break;
      case "use":
        if (e.item === "boost" && e.player === meId) fovKick = 1.2;
        if (e.item === "lightning")
          for (const x of s.racers)
            if (x.progress > (r?.progress ?? 0)) {
              const c = cars.get(x.id);
              if (c) burst(c.g.position.x, c.g.position.y + 6, c.g.position.z, 0xfff6a0, 30, 2, 0.35, 0.6, { up: -6, grav: 0, drag: 0, jitter: 0.4 });
            }
        break;
      case "finish":
        if (e.player === meId) {
          const p = at(track, 0);
          burst(p.x, p.y + 8, p.z, 0, 160, 14, 2.2, 0.5, { vary: true, up: 1.4, grav: 8, drag: 0.8, jitter: 10, size1: 0.4 });
        }
        break;
    }
  }

  // ---------------------------------------------------------------- hazards
  function makeHazard(h) {
    const o = new T.Group();
    scene.add(o);
    if (h.type === "banana") {
      const g = new T.TorusGeometry(0.55, 0.2, 10, 20, Math.PI * 1.1);
      disposables.push(g);
      const m = mesh(g, std(0xffd93d, 0, 0.45), o, 0, 0.32, 0);
      m.rotation.set(0, 0, Math.PI * 0.95);
      mesh(sphere, std(0x5a3b1c, 0, 0.8), o, -0.52, 0.12, 0, 0.1, 0.1, 0.1);
      o.userData.spin = 1;
    } else if (h.type === "missile") {
      const body = new T.Group();
      o.add(body);
      const r = mesh(cyl, std(0xff3b4d, 0.4, 0.35), body, 0, 0, 0, 0.24, 1.5, 0.24);
      r.rotation.x = Math.PI / 2;
      const n = mesh(cone, std(0xf4f6ff, 0.6, 0.3), body, 0, 0, 0.98, 0.24, 0.5, 0.24);
      n.rotation.x = Math.PI / 2;
      for (let k = 0; k < 4; k++) {
        const f = mesh(box, std(0x2a2f3a, 0.3, 0.5), body, 0, 0, -0.6, 0.03, 0.5, 0.35);
        f.rotation.z = (k * Math.PI) / 2;
        f.position.set(Math.sin((k * Math.PI) / 2) * 0.25, Math.cos((k * Math.PI) / 2) * 0.25, -0.6);
      }
      const fl = mesh(KG.flame, flameMat(0xfff3c0, 0xff6a1a), body, 0, 0, -1.4, 0.9, 0.8, 0.9, false);
      fl.rotation.x = -Math.PI / 2;
      disposables.push(fl.material);
      o.userData.flame = fl;
      o.userData.trail = 0xffa040;
    } else if (h.type === "waterfly") {
      mesh(sphere, new T.MeshPhysicalMaterial({ color: 0x45c9ff, roughness: 0.05, transparent: true, opacity: 0.85, clearcoat: 1, emissive: 0x0a5a8a, emissiveIntensity: 0.6 }), o, 0, 0, 0, 0.5, 0.45, 0.55);
      for (const s of [-1, 1]) {
        const w = mesh(new T.PlaneGeometry(0.9, 0.45), new T.MeshBasicMaterial({ color: 0xdffaff, transparent: true, opacity: 0.6, side: T.DoubleSide }), o, s * 0.55, 0.3, 0, 1, 1, 1, false);
        w.userData.wing = s;
      }
      o.userData.trail = 0x7fe6ff;
    } else if (h.type === "waterbomb") {
      mesh(sphere, new T.MeshPhysicalMaterial({ color: 0x2aa8ff, roughness: 0.05, transparent: true, opacity: 0.9, clearcoat: 1, emissive: 0x0b3d7a, emissiveIntensity: 0.5 }), o, 0, 0, 0, 0.85, 0.85, 0.85);
      mesh(sphere, std(0xffffff, 0, 0.4), o, 0, 0.85, 0, 0.18, 0.12, 0.18);
      // landing marker
      const mk = new T.Mesh(new T.RingGeometry(6.8, 7.5, 48), new T.MeshBasicMaterial({ color: 0x55d8ff, transparent: true, opacity: 0.6, depthWrite: false, side: T.DoubleSide, toneMapped: false }));
      mk.rotation.x = -Math.PI / 2;
      mk.position.set(h.x, h.y + 0.15, h.z);
      scene.add(mk);
      o.userData.marker = mk;
    } else if (h.type === "cloud") {
      const m = new T.MeshStandardMaterial({ color: 0x23252d, roughness: 1, transparent: true, opacity: 0.88 });
      for (let i = 0; i < 9; i++) mesh(sphere, m, o, (Math.random() - 0.5) * 4, 1.5 + Math.random() * 1.6, (Math.random() - 0.5) * 3, 1.2 + Math.random(), 1 + Math.random() * 0.6, 1.2 + Math.random(), false);
      o.userData.cloud = 1;
    } else if (h.type === "splash") {
      o.visible = false;
    }
    return o;
  }

  // ---------------------------------------------------------------- frame
  let renderScale = 1; // lowered automatically when the frame rate drops
  function setRenderScale(k) {
    renderScale = clamp(k, 0.5, 1);
    setQuality(quality);
  }
  function setQuality(q) {
    quality = q;
    const pr = (q === "high" ? Math.min(devicePixelRatio, 2) : q === "medium" ? Math.min(devicePixelRatio, 1.25) : 1) * renderScale;
    renderer.setPixelRatio(pr);
    if (sun) {
      sun.castShadow = q !== "low";
      const sm = q === "high" ? 2048 : 1024;
      if (sun.shadow.mapSize.x !== sm) {
        sun.shadow.mapSize.set(sm, sm);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
    }
    composer?.dispose?.();
    composer = null;
    bloom = null;
    if (q !== "low" && addons) {
      const size = renderer.getDrawingBufferSize(new T.Vector2());
      const rt = new T.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: T.HalfFloatType, samples: q === "high" ? 4 : 2 });
      composer = new addons.EffectComposer(renderer, rt);
      composer.addPass(new addons.RenderPass(scene || new T.Scene(), camera));
      bloom = new addons.UnrealBloomPass(new T.Vector2(size.x / 2, size.y / 2), 0.3, 0.5, 0.86);
      composer.addPass(bloom);
      composer.addPass(new addons.OutputPass());
      if (theme) {
        bloom.strength = theme.bloom[0];
        bloom.radius = theme.bloom[1];
        bloom.threshold = theme.bloom[2];
      }
    }
    lastSize = "";
  }
  let lastSize = "";
  setQuality(quality);

  function render(s, id, menu) {
    if (!scene || !s) return;
    const now = performance.now(),
      dt = clamp((now - last) / 1000, 0.001, 0.1);
    last = now;
    clock += dt;
    const w = host.clientWidth,
      h = host.clientHeight;
    const key = `${w}x${h}x${renderer.getPixelRatio()}`;
    if (key !== lastSize) {
      lastSize = key;
      renderer.setSize(w, h, false);
      composer?.setSize(w, h);
      composer?.setPixelRatio?.(renderer.getPixelRatio());
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }
    if (composer) composer.passes[0].scene = scene;
    const me = s.racers.find((r) => r.id === id) || s.racers[0];
    // prime events (don't replay history on join)
    if (lastEvent < 0) lastEvent = s.events?.length ? s.events.at(-1).id : 0;
    for (const e of s.events || [])
      if (e.id > lastEvent) {
        lastEvent = e.id;
        // my own movement effects were already shown from my device (owner-authoritative online play)
        if (e.relay && e.player === id) continue;
        onEvent(e, s, id);
      }
    // effects produced on this device for my own kart (shown instantly, no network wait)
    for (const e of s.localEvents || []) onEvent(e, s, id);

    // ---- karts
    for (const r of s.racers) {
      let o = cars.get(r.id);
      if (!o) {
        o = makeCar(r);
        cars.set(r.id, o);
        o.g.position.set(r.x, r.y, r.z);
        o.g.rotation.y = r.yaw;
      }
      const k = Math.min(1, dt * 18);
      o.g.position.x += (r.x - o.g.position.x) * k;
      o.g.position.z += (r.z - o.g.position.z) * k;
      o.g.position.y += (r.y - o.g.position.y) * Math.min(1, dt * 22);
      const yawStep = angleDiff(r.yaw, o.g.rotation.y) * k;
      o.g.rotation.y += yawStep;
      const yawRate = yawStep / dt;
      o.steerVis += (clamp(yawRate * 0.35, -0.5, 0.5) - o.steerVis) * Math.min(1, dt * 10);
      // ground slope pitch
      const gr = ground(track, r.s);
      const ahead = ground(track, r.s + 2);
      const slope = Math.atan2(ahead.y - gr.y, 2);
      const targetPitch = r.air ? clamp(-(r.y - o.lastY) / dt * 0.02, -0.35, 0.35) : -slope;
      o.lastY = r.y;
      o.pitch += (targetPitch - o.pitch) * Math.min(1, dt * 8);
      const driftAng = angleDiff(r.yaw, r.heading);
      o.roll += ((r.drift ? -driftAng * 0.35 : -o.steerVis * 0.25) - o.roll) * Math.min(1, dt * 8);
      // suspension spring
      o.bounceV += (-o.bounce * 140 - o.bounceV * 12) * dt;
      o.bounce += o.bounceV * dt;
      o.body.position.y = clamp(o.bounce, -0.25, 0.25) + (r.trap > 0 ? 0.6 + Math.sin(clock * 3) * 0.15 : 0);
      // spin / flip
      if (r.spin > 0) {
        const dur = (o.hitKind === "launch" ? 1.55 : 1.15) / kartPhysics(r.kart).recovery;
        const prog = 1 - r.spin / dur;
        if (o.hitKind === "launch") {
          o.flip = prog * Math.PI * 2;
          o.spinAngle = prog * Math.PI * 2;
        } else o.spinAngle = (1 - (1 - prog) ** 2) * Math.PI * 4;
      } else {
        o.flip *= 0.8;
        o.spinAngle = 0;
      }
      // damage: dents every 20 points, smoke from the bonnet above 25, slight lean when badly damaged
      const dmg = r.damage || 0;
      const level = Math.floor(dmg / 20);
      while (o.dent < level) dentCar(o, ++o.dent);
      const lean = dmg > 60 ? ((dmg - 60) / 39) * 0.045 : 0;
      o.root.rotation.set(o.pitch + o.flip, o.spinAngle, o.roll + lean, "YXZ");
      if (dmg > 25 && o.g.visible) {
        o.smokeT += dt * (3 + ((dmg - 25) / 74) * 13);
        while (o.smokeT > 1) {
          o.smokeT -= 1;
          const yaw = o.g.rotation.y,
            fz = o.frontZ - 0.7;
          const sx = o.g.position.x + Math.sin(yaw) * fz,
            sz = o.g.position.z + Math.cos(yaw) * fz;
          const dark = dmg > 70;
          const k = (dmg - 25) / 74,
            carry = 0.3,
            own = r.id === id ? 0.6 : 1; // the plume keeps some of the car's speed, so it streams back over the roof
          smoke.add(sx + (Math.random() - 0.5) * 0.7, o.g.position.y + o.height * 0.85, sz + (Math.random() - 0.5) * 0.7, Math.sin(yaw) * r.speed * carry + (Math.random() - 0.5) * 0.8, 1.8 + Math.random() * 1.2, Math.cos(yaw) * r.speed * carry + (Math.random() - 0.5) * 0.8, tmpC.set(dark ? 0x26262a : 0xa4a4a8), 0.9 + Math.random() * 0.6, 0.7 + k * 0.4, (dark ? 2.9 : 2.3) + k * 0.6, ((dark ? 0.62 : 0.42) + k * 0.08) * own, -0.5, 1.6);
          if (dmg > 88 && Math.random() < 0.25) sparks(sx, o.g.position.y + o.height * 0.6, sz, 0xffb347, 3, 4);
        }
      }
      // never let another kart sit inside the camera
      o.g.visible = menu || r.id === id || o.g.position.distanceTo(camera.position) > 3.6;
      const sc = r.shrink > 0 ? 0.55 : 1;
      o.g.scale.setScalar(o.g.scale.x + (sc - o.g.scale.x) * Math.min(1, dt * 8));
      for (const wh of o.wheels) {
        wh.spin.rotation.x += (r.speed * dt) / wh.r;
        wh.pivot.rotation.y = wh.front ? clamp(o.steerVis * 1.2 + (r.drift ? -driftAng * 1.2 : 0), -0.5, 0.5) : 0;
      }
      // flames
      const want = r.boost > 0 ? 1 : 0;
      o.flame += (want - o.flame) * Math.min(1, dt * 12);
      o.ib = Math.max(0, o.ib - dt);
      const blue = r.boostKind === "instant" || r.boostKind === "start" || o.ib > 0;
      for (const f of o.flames) {
        f.visible = o.flame > 0.03;
        f.material.uniforms.time.value = clock + f.id;
        f.material.uniforms.power.value = o.flame;
        f.material.uniforms.core.value.set(blue ? 0xe8fbff : 0xfff3c0);
        f.material.uniforms.outer.value.set(blue ? 0x2a8cff : r.boostKind === "pad" ? 0xff8a00 : 0xff4a12);
        const L = 1 + o.flame * (0.6 + Math.sin(clock * 40 + f.id) * 0.15);
        f.scale.set(1, L, 1);
        f.position.z = o.rearZ - 0.05 - 0.65 * L;
      }
      o.tail.color.set(0xff2a3a).multiplyScalar(r.speed < 4 || (r.drift && r.speed > 10) ? 3 : 1.4);
      // bubbles
      o.shield.visible = r.shield > 0;
      if (o.shield.visible) {
        o.shield.material.uniforms.time.value = clock;
        o.shield.material.uniforms.opacity.value = r.shield < 1.2 ? 0.5 + 0.5 * Math.sin(clock * 25) : 1;
      }
      o.trap.visible = r.trap > 0;
      if (o.trap.visible) {
        const wob = 1 + Math.sin(clock * 6) * 0.04;
        o.trap.scale.set(o.bub[0] * 1.08 * wob, (o.bub[1] * 1.1) / wob, o.bub[2] * 1.02 * wob);
        o.trap.position.y = 1.2 + o.body.position.y;
      }
      // blob shadow
      const gy = gr.gap ? -999 : gr.y;
      o.blob.visible = !gr.gap && r.fall <= 0;
      o.blob.position.set(o.g.position.x, gy + 0.06, o.g.position.z);
      o.blob.rotation.z = o.g.rotation.y;
      const hAbove = Math.max(0, o.g.position.y - gy);
      o.blob.material.opacity = 1;
      o.blob.scale.setScalar(sc * (1 + hAbove * 0.08));
      // name tag (frameless, translucent)
      o.label.visible = !menu && r.id !== id;
      if (o.label.visible) {
        o.label.position.set(o.g.position.x, o.g.position.y + o.labelY * sc + o.body.position.y, o.g.position.z);
        const dist = camera.position.distanceTo(o.label.position);
        o.label.material.opacity = 0.58 * smoothstep(4, 9, dist) * (1 - smoothstep(70, 110, dist));
        const ls = clamp(dist / 22, 0.75, 2.2);
        o.label.scale.set(3.4 * ls, 0.85 * ls, 1);
      }
      // ---- drift / speed particles
      const yaw = o.g.rotation.y,
        fwdX = Math.sin(yaw),
        fwdZ = Math.cos(yaw),
        rx = Math.cos(yaw),
        rz = -Math.sin(yaw),
        P = o.g.position;
      const isMe = r.id === id;
      const grounded = !r.air && r.fall <= 0;
      if (r.drift && grounded && Math.abs(r.speed) > 9) {
        for (let wi = 0; wi < 2; wi++) {
          const side = wi ? 1 : -1;
          const x = P.x - fwdX * 1.05 + rx * side * 0.98,
            z = P.z - fwdZ * 1.05 + rz * side * 0.98;
          const prev = o.lastSkid[wi];
          if (prev && Math.hypot(prev[0] - x, prev[2] - z) > 0.4) {
            skids.add(prev[0], prev[1], prev[2], x, gr.y + 0.05, z, 0.2, theme.snow ? [0.55, 0.65, 0.78] : [0.05, 0.05, 0.06]);
            o.lastSkid[wi] = [x, gr.y + 0.05, z];
          } else if (!prev) o.lastSkid[wi] = [x, gr.y + 0.05, z];
          if (Math.random() < (isMe ? 0.9 : 0.4)) {
            const cHex = r.charge > 0.98 ? 0x6ff2ff : 0xffc24a;
            fx.add(x, gr.y + 0.25, z, (Math.random() - 0.5) * 3 - fwdX * 2, 1.5 + Math.random() * 3, (Math.random() - 0.5) * 3 - fwdZ * 2, tmpC.set(cHex), 0.25 + Math.random() * 0.2, 0.2, 0.05, 1, 14, 1);
          }
          if (Math.random() < (isMe ? 0.5 : 0.2))
            smoke.add(x, gr.y + 0.4, z, -fwdX * 2 + (Math.random() - 0.5), 0.8 + Math.random(), -fwdZ * 2 + (Math.random() - 0.5), tmpC.set(theme.snow ? 0xffffff : t_smoke()), 0.9 + Math.random() * 0.5, 0.8, 3.2, 0.32, -0.5, 1.2);
        }
      } else o.lastSkid = [null, null];
      if (o.flame > 0.3 && Math.random() < 0.8) {
        for (const side of [-1, 1]) {
          const x = P.x - fwdX * 2.4 + rx * side * 0.34,
            z = P.z - fwdZ * 2.4 + rz * side * 0.34;
          fx.add(x, P.y + 0.56, z, -fwdX * 6 + (Math.random() - 0.5) * 2, Math.random() * 1.5, -fwdZ * 6 + (Math.random() - 0.5) * 2, tmpC.set(blue ? 0x58c8ff : 0xff7a20), 0.22, 0.55, 0.1, 0.9, -2, 2);
        }
      }
      if (grounded && Math.abs(r.speed) > 20 && theme.terrain.type !== "flat" && Math.random() < 0.15 && isMe) {
        const x = P.x - fwdX * 1.4,
          z = P.z - fwdZ * 1.4;
        smoke.add(x, gr.y + 0.3, z, -fwdX * 2, 0.5, -fwdZ * 2, tmpC.set(theme.snow ? 0xffffff : t_smoke()), 0.6, 0.5, 2, 0.18, 0, 1);
      }
      if (r.trap > 0 && Math.random() < 0.3) fx.add(P.x + (Math.random() - 0.5) * 3, P.y + Math.random() * 2.5, P.z + (Math.random() - 0.5) * 3, 0, 1.5, 0, tmpC.set(0x9fefff), 0.6, 0.2, 0.05, 0.9, -1, 0);
      if (r.shrink > 0 && Math.random() < 0.3) fx.add(P.x + (Math.random() - 0.5) * 2, P.y + 1 + Math.random(), P.z + (Math.random() - 0.5) * 2, 0, 2, 0, tmpC.set(0xfff27a), 0.3, 0.3, 0.05, 1, 0, 0);
      if (r.magnet > 0) {
        const tg = s.racers.find((x) => x.id === r.magnetTarget);
        if (tg)
          for (let k = 0; k < 4; k++) {
            const u = Math.random();
            fx.add(lerp(P.x, tg.x, u), lerp(P.y + 1, tg.y + 1, u) + Math.sin(u * 9 + clock * 10) * 0.3, lerp(P.z, tg.z, u), 0, 0, 0, tmpC.set(0xff5f7a), 0.15, 0.4, 0.1, 1, 0, 0);
          }
      }
      // fall into water
      if (r.fall > 0 && theme.water && !o.splashed && P.y < theme.water.level + 0.5) {
        o.splashed = true;
        splash(P.x, theme.water.level, P.z, true);
      }
    }
    for (const [k, o] of cars)
      if (!s.racers.some((r) => r.id === k)) {
        scene.remove(o.g, o.blob, o.label);
        cars.delete(k);
      }

    // ---- item boxes
    s.boxes.forEach((b) => {
      const o = boxes[b.id];
      if (!o) return;
      const target = b.cd <= 0 ? 1 : 0;
      o.shown += (target - o.shown) * Math.min(1, dt * (target ? 6 : 20));
      o.g.visible = o.shown > 0.02;
      o.g.scale.setScalar(o.shown);
      o.m.rotation.y = clock * 1.4 + b.id;
      o.m.position.y = Math.sin(clock * 2.6 + b.id) * 0.22;
      o.ring.scale.setScalar(1 + Math.sin(clock * 4 + b.id) * 0.08);
    });

    // ---- hazards
    for (const h of s.hazards) {
      let o = hazards.get(h.id);
      if (!o) {
        o = makeHazard(h);
        hazards.set(h.id, o);
      }
      if (h.type === "waterbomb") {
        const f = clamp(h.age / (h.dur || 1), 0, 1);
        o.position.set(lerp(h.fromX, h.x, f), lerp(h.fromY ?? h.y, h.y + 0.9, f) + Math.sin(f * Math.PI) * 11, lerp(h.fromZ, h.z, f));
        o.rotation.x += dt * 6;
        if (o.userData.marker) o.userData.marker.material.opacity = 0.3 + 0.4 * Math.abs(Math.sin(clock * 10));
      } else if (h.type === "missile" || h.type === "waterfly") {
        o.position.x += (h.x - o.position.x) * Math.min(1, dt * 25);
        o.position.y += (h.y - o.position.y) * Math.min(1, dt * 25);
        o.position.z += (h.z - o.position.z) * Math.min(1, dt * 25);
        o.rotation.y = h.dir;
        if (o.userData.flame) {
          o.userData.flame.material.uniforms.time.value = clock;
          smoke.add(o.position.x, o.position.y, o.position.z, (Math.random() - 0.5), 0.5, (Math.random() - 0.5), tmpC.set(0xd9d9e0), 0.8, 0.5, 2.2, 0.5, -0.5, 1);
        }
        o.children.forEach((c) => c.userData.wing && (c.rotation.y = c.userData.wing * (0.3 + Math.sin(clock * 50) * 0.6)));
        if (o.userData.trail) fx.add(o.position.x, o.position.y, o.position.z, 0, 0, 0, tmpC.set(o.userData.trail), 0.25, 0.5, 0.1, 0.9, 0, 0);
      } else {
        o.position.set(h.x, h.y, h.z);
        if (o.userData.spin) o.rotation.y += dt * 1.5;
        if (o.userData.cloud) o.rotation.y += dt * 0.3;
      }
    }
    for (const [k, o] of hazards)
      if (!s.hazards.some((h) => h.id === k)) {
        scene.remove(o);
        const mk = o.userData.marker;
        if (mk) scene.remove(mk);
        for (const x of [o, mk]) x?.traverse((n) => {
          if (n.geometry && !shared.has(n.geometry)) n.geometry.dispose();
          if (n.material && n.material !== darkMat) n.material.dispose();
        });
        hazards.delete(k);
      }

    // ---- rings & particles
    rings = rings.filter((r) => {
      r.life -= dt;
      const t = 1 - r.life / r.max;
      r.o.scale.setScalar(0.5 + t * r.maxR);
      r.o.material.opacity = 0.9 * (1 - t);
      if (r.life <= 0) {
        scene.remove(r.o);
        r.o.geometry.dispose();
        r.o.material.dispose();
        return false;
      }
      return true;
    });
    fx.update(dt);
    smoke.update(dt);
    skids.update(dt);
    for (const a of animators) a(dt, clock);
    for (const m of padMats) m.map.offset.y -= dt * 1.6;
    for (const m of waterMats) m.uniforms.time.value = clock;
    // start lights
    if (startLights.length) {
      const t = s.time;
      startLights.forEach((b, i) => {
        const on = t < 0 ? t > -3.2 + (i + 1) * 0.6 : t < 2.5;
        b.material.color.set(!on ? 0x1a0505 : t < 0 ? 0xff0000 : 0x00ff40);
        if (on) b.material.color.multiplyScalar(3);
      });
    }

    // ---- camera
    const o = cars.get(me.id),
      p = o.g.position;
    const dest = new T.Vector3(),
      look = new T.Vector3();
    const chase = chaseCamera(w / Math.max(1, h), me.boost > 0);
    if (menu) {
      previewTime += dt;
      const a = me.heading + 2.4 + Math.sin(previewTime * 0.22) * 0.5;
      dest.set(p.x + Math.sin(a) * 8.5, p.y + 3.4, p.z + Math.cos(a) * 8.5);
      look.set(p.x, p.y + 1.1, p.z);
    } else {
      const ang = me.heading + (me.drift ? angleDiff(me.yaw, me.heading) * 0.35 : 0);
      const dist = chase.distance;
      const camY = Math.max(p.y, me.fall > 0 ? p.y : ground(track, me.s).y);
      dest.set(p.x - Math.sin(ang) * dist, camY + chase.height, p.z - Math.cos(ang) * dist);
      look.set(p.x + Math.sin(ang) * 7, p.y + 1.3, p.z + Math.cos(ang) * 7);
      if (me.fall > 0) look.set(p.x, p.y, p.z);
    }
    if (first) {
      camPos.copy(dest);
      camLook.copy(look);
      first = false;
    } else {
      const kx = 1 - Math.exp(-dt * (menu ? 3 : 9)),
        ky = 1 - Math.exp(-dt * 5);
      camPos.x += (dest.x - camPos.x) * kx;
      camPos.z += (dest.z - camPos.z) * kx;
      camPos.y += (dest.y - camPos.y) * ky;
      camLook.lerp(look, 1 - Math.exp(-dt * 12));
    }
    shake = Math.max(0, shake - dt * 2.2);
    fovKick = Math.max(0, fovKick - dt * 1.6);
    camera.position.copy(camPos);
    if (shake > 0) camera.position.add(new T.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.7, (Math.random() - 0.5) * shake));
    camera.lookAt(camLook);
    if (!menu) camera.rotateZ(-o.roll * 0.12);
    if (globalThis.tkCam) {
      // debug: free camera  (window.tkCam = { pos: [x, y, z], look: [x, y, z] })
      camera.position.set(...globalThis.tkCam.pos);
      camera.lookAt(...globalThis.tkCam.look);
    }
    const fov = menu ? 55 : chase.fov + fovKick * 6 + clamp(me.speed / 34, 0, 1.5) * 3;
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
    }
    // sun follows the player for crisp shadows
    const sd = sun.userData.dir;
    sun.position.set(p.x + sd.x * 120, p.y + sd.y * 120, p.z + sd.z * 120);
    sun.target.position.set(p.x + Math.sin(me.heading) * 18, p.y, p.z + Math.cos(me.heading) * 18);
    if (snow) {
      snow.position.set(camPos.x, camPos.y - 20, camPos.z);
      const pa = snow.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        let y = pa.getY(i) - dt * 6;
        if (y < 0) y += 60;
        pa.setY(i, y);
        pa.setX(i, pa.getX(i) + Math.sin(clock + i) * dt * 0.8);
      }
      pa.needsUpdate = true;
    }
    const scale = (h * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    fx.mat.uniforms.scale.value = smoke.mat.uniforms.scale.value = scale;
    if (composer) composer.render(dt);
    else renderer.render(scene, camera);
  }
  function t_smoke() {
    return theme.terrain.type === "dunes" ? 0xe0c08a : theme.terrain.type === "island" ? 0xf0e2bf : 0xd8d8d8;
  }
  return {
    kind: "3D",
    get quality() {
      return quality;
    },
    build,
    render,
    setQuality,
    setRenderScale,
    get renderScale() {
      return renderScale;
    },
    kartThumbnails,
  };
}

// ================================================================= SCENERY
const SCENERY = {
  // ---------------------------------------------------------------- real-city maps (v0.13)
  urban(c) {
    const { T, t, rand, instanced, std, glow, color, mesh, scene, box, cyl, lowSphere, W2, cx, cz, at, mergeGeos, M4, canvasTex, disposables, theme, H, animators } = c;
    const kind = theme.urban,
      L = t.length;
    const wrapS = (v) => (((v % L) + L) % L);
    const crossS = (t.cross || []).map((f) => f * L);
    const sd = (a, b) => Math.abs(wrapS(a - b + L / 2) - L / 2);
    const nearCross = (s, m) => crossS.some((cs) => sd(s, cs) < m);
    const river = t.river;
    const riverZ = (x) => river.c + river.amp * Math.sin(x * river.freq);
    const inRiver = (x, z, m = 0) => !!river && Math.abs(z - riverZ(x)) < river.half + m;
    // ---- facade textures (daytime)
    const tex = (w, h, draw) => canvasTex(w, h, draw, { repeat: true });
    const roof = (g, col) => {
      g.fillStyle = col;
      g.fillRect(0, 0, 12, 12);
    };
    const glassTex = tex(256, 512, (g) => {
      const gr = g.createLinearGradient(0, 0, 256, 512);
      gr.addColorStop(0, "#9cc3e0");
      gr.addColorStop(0.5, "#4f7896");
      gr.addColorStop(1, "#7ea7c4");
      g.fillStyle = gr;
      g.fillRect(0, 0, 256, 512);
      for (let y = 0; y < 512; y += 34) {
        g.fillStyle = "rgba(20,30,40,.55)";
        g.fillRect(0, y, 256, 4);
      }
      for (let x = 0; x < 256; x += 32) {
        g.fillStyle = "rgba(220,235,245,.45)";
        g.fillRect(x, 0, 3, 512);
      }
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.12})`;
        g.fillRect(Math.floor(Math.random() * 8) * 32 + 3, Math.floor(Math.random() * 15) * 34 + 4, 29, 30);
      }
      roof(g, "#5d656d");
    });
    const aptTex = tex(256, 512, (g) => {
      g.fillStyle = "#ece8df";
      g.fillRect(0, 0, 256, 512);
      for (let y = 0; y < 512; y += 32) {
        g.fillStyle = "#38536b";
        for (let x = 6; x < 256; x += 42) g.fillRect(x, y + 9, 34, 15);
        g.fillStyle = "#c9c3b6";
        g.fillRect(0, y + 25, 256, 3);
        g.fillStyle = "rgba(255,255,255,.7)";
        for (let x = 6; x < 256; x += 42) g.fillRect(x + 16, y + 9, 2, 15);
      }
      roof(g, "#8e8a82");
    });
    const villaTex = tex(256, 256, (g) => {
      g.fillStyle = "#9a5a44";
      g.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 6) {
        g.fillStyle = "rgba(60,30,20,.25)";
        g.fillRect(0, y, 256, 1);
      }
      for (let y = 0; y < 256; y += 64)
        for (let x = 14; x < 256; x += 64) {
          g.fillStyle = "#e9e4da";
          g.fillRect(x - 3, y + 16, 40, 30);
          g.fillStyle = "#2f4458";
          g.fillRect(x, y + 19, 34, 24);
        }
      roof(g, "#5b4a42");
    });
    const fabTex = tex(256, 256, (g) => {
      g.fillStyle = "#e7ebee";
      g.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 16) {
        g.fillStyle = "rgba(120,130,140,.25)";
        g.fillRect(0, y, 256, 1);
      }
      g.fillStyle = "#1f5fb0";
      g.fillRect(0, 20, 256, 14);
      roof(g, "#9aa2a8");
    });
    const shopTex = tex(512, 256, (g) => {
      g.fillStyle = "#d9d3c7";
      g.fillRect(0, 0, 512, 256);
      const names = ["편의점", "카페", "약국", "분식", "치킨", "부동산", "안경", "베이커리", "꽃집", "세탁"];
      const cols = ["#d9363e", "#2b6cb0", "#2f9e5b", "#f0a020", "#7b4bb8", "#1e8a8a"];
      for (let row = 0; row < 2; row++)
        for (let i = 0; i < 4; i++) {
          const x = i * 128,
            y = row * 128;
          g.fillStyle = "#3b4c5c";
          g.fillRect(x + 8, y + 52, 112, 66);
          g.fillStyle = cols[(i + row * 3) % cols.length];
          g.fillRect(x + 4, y + 14, 120, 32);
          g.fillStyle = "#fff";
          g.font = "800 22px 'Noto Sans KR', sans-serif";
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText(names[(i + row * 4) % names.length], x + 64, y + 31);
        }
      roof(g, "#7d776d");
    });
    disposables.push(glassTex, aptTex, villaTex, fabTex, shopTex);
    const kinds = {
      glass: { tex: glassTex, u: 30, v: 60, mat: () => std(0xffffff, 0.55, 0.18, { vertexColors: true, map: glassTex }) },
      apt: { tex: aptTex, u: 24, v: 48, mat: () => std(0xffffff, 0, 0.8, { vertexColors: true, map: aptTex }) },
      villa: { tex: villaTex, u: 16, v: 16, mat: () => std(0xffffff, 0, 0.9, { vertexColors: true, map: villaTex }) },
      fab: { tex: fabTex, u: 40, v: 24, mat: () => std(0xffffff, 0.1, 0.6, { vertexColors: true, map: fabTex }) },
      shop: { tex: shopTex, u: 32, v: 8, mat: () => std(0xffffff, 0, 0.85, { vertexColors: true, map: shopTex }) },
    };
    const lists = { glass: [], apt: [], villa: [], fab: [], shop: [] };
    const foot = []; // occupied footprints [x, z, radius]
    function free(x, z, rad) {
      for (const f of foot) if (Math.hypot(f[0] - x, f[1] - z) < (f[2] + rad) * 0.82) return false;
      return true;
    }
    function clearOfRoad(x, z, w, d, a, gapRoad) {
      const ca = Math.cos(a),
        sa = Math.sin(a);
      for (const [u, v] of [[0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, 0.5], [0, -0.5], [0.5, 0], [-0.5, 0]]) {
        // local: u across (x), v along (z)
        const lx = u * d,
          lz = v * w;
        const px = x + lx * ca + lz * sa,
          pz = z - lx * sa + lz * ca;
        if (H(px, pz).d < W2 + gapRoad) return false;
        if (inRiver(px, pz, 12)) return false;
      }
      return true;
    }
    /** add a box building: d = depth (across), w = width (along road), a = facing angle */
    function building(type, x, z, w, d, h, a, tint, extra = 0) {
      const k = kinds[type];
      const g = new T.BoxGeometry(d, h, w);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const face = Math.floor(i / 4);
        if (face === 2 || face === 3) uv.setXY(i, 0.01, 0.99);
        else uv.setXY(i, uv.getX(i) * ((face < 2 ? w : d) / k.u), uv.getY(i) * (h / k.v));
      }
      const gy = H(x, z).h - 1.2;
      lists[type].push({ geo: g, matrix: M4(x, gy + h / 2, z, a), color: tint });
      foot.push([x, z, Math.max(w, d) / 2 + extra]);
      return gy;
    }
    // ---- buildings lining the streets
    function alongRoad(spacing, pick) {
      for (let s = 3; s < L; s += spacing * (0.75 + rand() * 0.5))
        for (const side of [-1, 1]) {
          if (nearCross(s, 24)) continue;
          const b = pick(s, side);
          if (!b) continue;
          const off = side * (W2 + 8 + (b.set || 0) + b.d / 2);
          const p = at(t, s, off);
          const a = Math.atan2(p.tx, p.tz);
          if (!clearOfRoad(p.x, p.z, b.w, b.d, a, 7.5) || !free(p.x, p.z, Math.max(b.w, b.d) / 2)) continue;
          const gy = building(b.type, p.x, p.z, b.w, b.d, b.h, a, b.tint);
          b.after?.(p, a, gy, side);
        }
    }
    const tintOf = (base, spread = 0.12) => color(base).offsetHSL((rand() - 0.5) * 0.02, (rand() - 0.5) * spread, (rand() - 0.5) * spread);
    // ---- background blocks (skyline) on a grid
    function fill(step, minD, pick) {
      for (let gx = -620; gx <= 620; gx += step)
        for (let gz = -620; gz <= 620; gz += step) {
          const x = cx + gx + (rand() - 0.5) * step * 0.35,
            z = cz + gz + (rand() - 0.5) * step * 0.35;
          const hi = H(x, z);
          if (hi.d < W2 + minD || inRiver(x, z, 20)) continue;
          const b = pick(x, z, hi);
          if (!b || !free(x, z, Math.max(b.w, b.d) / 2)) continue;
          if (!clearOfRoad(x, z, b.w, b.d, b.a ?? 0, minD * 0.6)) continue;
          building(b.type, x, z, b.w, b.d, b.h, b.a ?? 0, b.tint);
        }
    }
    // angle for a plane on the road side of something at lateral side `side`, facing the road
    const faceRoad = (p, side) => Math.atan2(-side * p.tz, side * p.tx);
    function label(text, x, y, z, a, w = 9, hgt = 3.2, bg = "rgba(0,0,0,0)", fg = "#3a3a3a") {
      const tx = canvasTex(256, 96, (g) => {
        g.fillStyle = bg;
        g.fillRect(0, 0, 256, 96);
        g.fillStyle = fg;
        g.font = "800 58px 'Noto Sans KR', sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(text, 128, 50, 240);
      });
      const m = new T.MeshBasicMaterial({ map: tx, transparent: true, side: T.DoubleSide });
      disposables.push(tx, m);
      const pl = mesh(new T.PlaneGeometry(w, hgt), m, scene, x, y, z, 1, 1, 1, false);
      pl.rotation.y = a;
      disposables.push(pl.geometry);
      return pl;
    }

    if (kind === "gangnam") {
      alongRoad(24, (s, side) =>
        rand() < 0.18
          ? { type: "shop", w: 18 + rand() * 8, d: 14, h: 8 + rand() * 4, tint: tintOf(0xffffff, 0.05) }
          : { type: "glass", w: 18 + rand() * 12, d: 18 + rand() * 10, h: 42 + rand() * 80, tint: tintOf([0xd8e4ee, 0xc9d6e0, 0xe6e9ea, 0xbfd0dc][Math.floor(rand() * 4)]) },
      );
      fill(40, 40, () => ({ type: rand() < 0.8 ? "glass" : "apt", w: 20 + rand() * 14, d: 20 + rand() * 12, h: 30 + rand() * 90, tint: tintOf(0xd2dde6) }));
      // big outdoor screens near the 강남역 crossing
      for (const [f, side] of [[0.02, 1], [0.97, -1], [0.25, 1]]) {
        const s = f * L,
          p = at(t, s, side * (W2 + 9)),
          a = Math.atan2(p.tx, p.tz);
        const scr = canvasTex(256, 256, (g) => {
          for (let i = 0; i < 6; i++) {
            const gr = g.createLinearGradient(0, i * 43, 256, i * 43 + 43);
            gr.addColorStop(0, ["#ff3d6e", "#2fd0ff", "#ffd23d", "#7a5cff", "#3dff9a", "#ff8a2a"][i]);
            gr.addColorStop(1, ["#7a1bff", "#2a6bff", "#ff6a00", "#ff3dd8", "#00b3a1", "#ffd000"][i]);
            g.fillStyle = gr;
            g.fillRect(0, i * 43, 256, 43);
          }
          g.fillStyle = "#fff";
          g.font = "900 40px 'Barlow Condensed', Arial";
          g.textAlign = "center";
          g.fillText("KART RIDER", 128, 140);
        });
        scr.wrapS = scr.wrapT = T.RepeatWrapping;
        const m = new T.MeshBasicMaterial({ map: scr, toneMapped: false });
        m.color.setScalar(1.4);
        disposables.push(scr, m);
        const pl = mesh(new T.PlaneGeometry(14, 9), m, scene, p.x, H(p.x, p.z).h + 18, p.z, 1, 1, 1, false);
        pl.rotation.y = faceRoad(p, side);
        disposables.push(pl.geometry);
        animators.push((dt) => (scr.offset.y = (scr.offset.y + dt * 0.12) % 1));
      }
    } else if (kind === "bongcheon") {
      let dong = 101;
      alongRoad(30, (s, side) => {
        const busy = s < L * 0.32; // 남부순환로: shops and offices
        if (busy) return rand() < 0.6 ? { type: "shop", w: 20 + rand() * 6, d: 14, h: 9 + rand() * 6, tint: tintOf(0xffffff, 0.05) } : { type: "glass", w: 18, d: 16, h: 20 + rand() * 25, tint: tintOf(0xdde5ea) };
        if (rand() < 0.45) return { type: "villa", w: 13 + rand() * 4, d: 12, h: 11 + rand() * 4, set: 2, tint: tintOf(0xffffff, 0.08) };
        return {
          type: "apt",
          w: 40 + rand() * 10,
          d: 12,
          h: 38 + rand() * 22,
          set: 6,
          tint: tintOf(0xfbf8f0, 0.04),
          after: (p, a, gy, side) => {
            // building number on the wall facing the road (lateral unit = (tz, -tx))
            label(`${dong++}동`, p.x - side * 6.4 * p.tz, gy + 30, p.z + side * 6.4 * p.tx, faceRoad(p, side), 9, 3.2);
          },
        };
      });
      // apartment complex rows on the hill
      fill(30, 34, (x, z, hi) => (rand() < 0.75 ? { type: "apt", w: 44, d: 12, h: 36 + rand() * 30, a: 0.15, tint: tintOf(0xf6f2e8, 0.04) } : { type: "villa", w: 14, d: 12, h: 12, tint: tintOf(0xffffff, 0.08) }));
    } else if (kind === "gangbyeon") {
      // land side: tall riverside apartments · river side: park
      alongRoad(30, (s, side) => {
        const p = at(t, s, side * (W2 + 40));
        if (inRiver(p.x, p.z, 30)) return null;
        return { type: "apt", w: 30 + rand() * 12, d: 14, h: 50 + rand() * 40, set: 22, tint: tintOf(0xf3efe6, 0.05) };
      });
      fill(44, 70, (x, z) => (inRiver(x, z, 75) ? null : { type: rand() < 0.65 ? "apt" : "glass", w: 30 + rand() * 12, d: 16 + rand() * 6, h: 40 + rand() * 70, a: 0.1, tint: tintOf(0xeae6de, 0.05) }));
      // bridge decks and piers where the road crosses the river
      const deck = [],
        piers = [];
      for (let s = 0; s < L; s += 4) {
        const p = at(t, s);
        if (!inRiver(p.x, p.z, 8)) continue;
        const a = Math.atan2(p.tx, p.tz);
        deck.push([p.x, p.y - 1.05, p.z, t.width + 1.4, 1.6, 4.3, a]);
        if (Math.round(s) % 28 < 4)
          for (const side of [-1, 1]) {
            const q = at(t, s, side * W2 * 0.55);
            const bottom = theme.water.level - 7,
              top = p.y - 1.8;
            piers.push([q.x, (top + bottom) / 2, q.z, 1.3, top - bottom, 1.3, 0]);
          }
      }
      instanced(box, std(0xa9aca8, 0, 0.85), deck);
      instanced(cyl, std(0xb3b5b0, 0, 0.85), piers);
      // other Han River bridges in the distance
      for (const bx of [cx - 330, cx + 330]) {
        const zc = riverZ(bx),
          len = river.half * 2 + 90;
        mesh(box, std(0xb0b3b0, 0, 0.8), scene, bx, 5, zc, 16, 1.8, len);
        for (let k = -2; k <= 2; k++) mesh(cyl, std(0xb0b3b0, 0, 0.8), scene, bx, -3, zc + (k * len) / 5, 1.6, 15, 1.6);
      }
      // riverside park trees on the river side
      const trunks = [],
        crowns = [],
        cc = [];
      for (let s = 0; s < L; s += 9)
        for (const side of [-1, 1]) {
          const q = at(t, s, side * (W2 + 10 + rand() * 14));
          if (!inRiver(q.x, q.z, 40) || inRiver(q.x, q.z, -2) || H(q.x, q.z).d < W2 + 6) continue;
          const y = H(q.x, q.z).h;
          trunks.push([q.x, y + 1.4, q.z, 0.25, 2.8, 0.25, 0]);
          crowns.push([q.x, y + 4, q.z, 2.4, 2.6, 2.4, rand() * 6]);
          cc.push(color(0x4f8f3a).offsetHSL(0, 0, (rand() - 0.5) * 0.12));
        }
      instanced(cyl, std(0x6b4a32, 0, 0.9), trunks);
      instanced(lowSphere, std(0xffffff, 0, 0.9, { flatShading: true }), crowns, { colors: cc });
    } else if (kind === "dsr") {
      // DSR tower: tall glass research tower
      const [tx, tz] = t.tower;
      const gy = building("glass", tx, tz, 52, 34, 150, 0.08, color(0xcfdde8), 10);
      mesh(box, std(0x2b3440, 0.5, 0.35), scene, tx, gy + 154, tz, 30, 8, 46).rotation.y = 0.08;
      // name on all four sides near the top
      for (const [nx, nz, half] of [[Math.cos(0.08), -Math.sin(0.08), 17.3], [-Math.cos(0.08), Math.sin(0.08), 17.3], [Math.sin(0.08), Math.cos(0.08), 26.3], [-Math.sin(0.08), -Math.cos(0.08), 26.3]])
        label("DSR", tx + nx * half, gy + 140, tz + nz * half, Math.atan2(nx, nz), 18, 6, "rgba(0,0,0,0)", "#e8f2ff");
      // fabs and labs around the campus
      alongRoad(52, (s, side) => (rand() < 0.55 ? { type: "fab", w: 70 + rand() * 50, d: 40 + rand() * 20, h: 18 + rand() * 10, set: 14, tint: tintOf(0xffffff, 0.03) } : { type: "glass", w: 30, d: 22, h: 24 + rand() * 20, set: 10, tint: tintOf(0xdbe6ee) }));
      fill(70, 50, () => (rand() < 0.6 ? { type: "fab", w: 90 + rand() * 40, d: 50 + rand() * 20, h: 20 + rand() * 12, tint: tintOf(0xffffff, 0.03) } : null));
      // parking lot lines
      const lines = [];
      for (const f of [0.15, 0.6]) {
        const s = f * L;
        for (let k = 0; k < 14; k++) {
          const q = at(t, s + k * 3.2, -(W2 + 18));
          const a = Math.atan2(q.tx, q.tz);
          lines.push([q.x, H(q.x, q.z).h + 0.45, q.z, 6, 0.04, 0.18, a]);
        }
      }
      instanced(box, std(0xffffff, 0, 0.6), lines, { shadow: false });
      // gatehouse + barrier at the start
      const g0 = at(t, 6, -(W2 + 4));
      mesh(box, std(0xe8ecef, 0, 0.6), scene, g0.x, g0.y + 1.6, g0.z, 3.6, 3.2, 3.6);
    }

    // ---- street trees (sidewalks), except on the expressway
    if (kind !== "gangbyeon") {
      const trunks = [],
        crowns = [],
        cc = [];
      for (let s = 0; s < L; s += 12)
        for (const side of [-1, 1]) {
          if (nearCross(s, 16)) continue;
          const q = at(t, s, side * (W2 + 5.4));
          if (H(q.x, q.z).d < W2 + 4) continue;
          const y = at(t, s).y;
          trunks.push([q.x, y + 1.6, q.z, 0.22, 3.2, 0.22, 0]);
          crowns.push([q.x, y + 4.4, q.z, 1.9, 2.4, 1.9, rand() * 6]);
          cc.push(color(kind === "dsr" ? 0x4c8a3c : 0x5d9a3e).offsetHSL(0, 0, (rand() - 0.5) * 0.12));
        }
      instanced(cyl, std(0x5b4231, 0, 0.9), trunks);
      instanced(lowSphere, std(0xffffff, 0, 0.9, { flatShading: true }), crowns, { colors: cc });
    }
    // ---- merged buildings
    for (const [type, list] of Object.entries(lists)) {
      if (!list.length) continue;
      const geo = mergeGeos(list);
      list.forEach((l) => l.geo.dispose());
      const m = kinds[type].mat();
      const bm = new T.Mesh(geo, m);
      bm.castShadow = true;
      bm.receiveShadow = true;
      scene.add(bm);
      disposables.push(geo, m);
    }
    // ---- street lamps
    const poles = [],
      arms = [],
      heads = [];
    for (let s = 0; s < L; s += kind === "gangbyeon" ? 34 : 30)
      for (const side of [-1, 1]) {
        if (nearCross(s, 10)) continue;
        const p = at(t, s, side * (W2 + 1.3)),
          base = at(t, s),
          a = Math.atan2(p.tx, p.tz);
        poles.push([p.x, base.y + 4.5, p.z, 0.14, 9, 0.14, 0]);
        const q = at(t, s, side * (W2 - 1.0));
        arms.push([q.x, base.y + 8.9, q.z, 4.6, 0.12, 0.12, a]);
        const h2 = at(t, s, side * (W2 - 3.1));
        heads.push([h2.x, base.y + 8.75, h2.z, 0.5, 0.16, 1.1, a]);
      }
    instanced(cyl, std(0x8c949c, 0.6, 0.4), poles);
    instanced(box, std(0x8c949c, 0.6, 0.4), arms, { shadow: false });
    instanced(box, glow(0xfff6dc, 1.4), heads, { shadow: false });
    // ---- crossing streets: side-street stubs, crosswalks, traffic lights
    const zebra = [],
      stubs = [],
      tl = [],
      tlArm = [],
      tlBox = [],
      tlLamp = [];
    for (const cs of crossS) {
      const p = at(t, cs),
        a = Math.atan2(p.tx, p.tz);
      for (const side of [-1, 1]) {
        const q = at(t, cs, side * (W2 + 30));
        if (H(q.x, q.z).d > W2 + 8) stubs.push([q.x, p.y - 0.06, q.z, 58, 0.1, 18, a]);
      }
      for (const ds of [-15, 15]) {
        const s = cs + ds;
        for (let lane = -W2 + 1.2; lane < W2 - 0.8; lane += 1.4) {
          const z = at(t, s, lane);
          zebra.push([z.x, z.y + 0.06, z.z, 0.65, 0.03, 3.2, Math.atan2(z.tx, z.tz)]);
        }
      }
      // signal for each direction: pole on the right, arm over the road
      for (const [ds, side] of [[-20, 1], [20, -1]]) {
        const s = cs + ds,
          q = at(t, s, side * (W2 + 1.6)),
          base = at(t, s),
          aa = Math.atan2(q.tx, q.tz);
        tl.push([q.x, base.y + 4.3, q.z, 0.17, 8.6, 0.17, 0]);
        const m = at(t, s, side * (W2 * 0.45));
        tlArm.push([m.x, base.y + 8.5, m.z, W2 * 1.1, 0.18, 0.18, aa]);
        const b = at(t, s, side * 2);
        tlBox.push([b.x, base.y + 8.05, b.z, 2.2, 0.6, 0.45, aa]);
        const g2 = at(t, s, side * 2 - side * 0.75);
        tlLamp.push([g2.x, base.y + 8.05, g2.z, 0.36, 0.36, 0.52, aa]);
      }
    }
    instanced(box, std(0x3b3f46, 0, 0.9), stubs, { shadow: false });
    instanced(box, std(0xf2f2ee, 0, 0.6), zebra, { shadow: false });
    instanced(cyl, std(0xa0a6ab, 0.5, 0.4), tl);
    instanced(box, std(0xa0a6ab, 0.5, 0.4), tlArm, { shadow: false });
    instanced(box, std(0x1a1d22, 0.2, 0.6), tlBox, { shadow: false });
    instanced(box, glow(0x3dff7a, 2.2), tlLamp, { shadow: false });
    // ---- overhead road signs (real street names)
    for (const sg of t.signs || []) {
      const s = sg.t * L,
        p = at(t, s),
        a = Math.atan2(p.tx, p.tz);
      const bg = sg.green ? "#1f7a4a" : "#1d4fa6";
      const tx = canvasTex(512, 200, (g) => {
        g.fillStyle = bg;
        g.fillRect(0, 0, 512, 200);
        g.strokeStyle = "#fff";
        g.lineWidth = 6;
        g.strokeRect(8, 8, 496, 184);
        g.fillStyle = "#fff";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.font = "800 72px 'Noto Sans KR', sans-serif";
        g.fillText(sg.text, 256, 76, 470);
        g.font = "700 40px 'Noto Sans KR', sans-serif";
        g.fillText(sg.sub, 256, 152, 470);
      });
      const m = new T.MeshBasicMaterial({ map: tx, side: T.DoubleSide });
      m.color.setScalar(0.92);
      disposables.push(tx, m);
      const bw = Math.min(16, t.width * 0.55);
      const c0 = at(t, s, W2 * 0.35);
      const pl = mesh(new T.PlaneGeometry(bw, bw * 0.39), m, scene, c0.x, p.y + 8.4, c0.z, 1, 1, 1, false);
      pl.rotation.y = a + Math.PI; // faces the drivers coming towards it
      disposables.push(pl.geometry);
      for (const side of [-1, 1]) {
        const q = at(t, s, side * (W2 + 1.4));
        mesh(cyl, std(0x9aa1a7, 0.5, 0.4), scene, q.x, p.y + 4.6, q.z, 0.26, 9.2, 0.26);
      }
      mesh(box, std(0x9aa1a7, 0.5, 0.4), scene, p.x, p.y + 9.1, p.z, t.width + 3, 0.35, 0.35).rotation.y = a;
    }
  },

  village(c) {
    const { T, place, rand, instanced, std, color, mesh, scene, sphere, lowSphere, box, cyl, cone, animators, W2, H, cx, cz } = c;
    const trunks = [],
      crowns = [],
      crownCol = [],
      pines = [],
      walls = [],
      wallCol = [],
      roofs = [],
      roofCol = [],
      doors = [],
      wins = [],
      flowers = [],
      flowerCol = [],
      bushes = [];
    place(420, W2 + 7, 330, (x, y, z, hi) => {
      const k = 0.8 + rand() * 0.9;
      if (rand() < 0.62) {
        trunks.push([x, y + 1.4 * k, z, 0.32 * k, 2.8 * k, 0.32 * k, 0]);
        for (let j = 0; j < 3; j++) {
          crowns.push([x + (rand() - 0.5) * 1.6 * k, y + (3.4 + rand() * 1.4) * k, z + (rand() - 0.5) * 1.6 * k, (1.5 + rand() * 0.6) * k, (1.4 + rand() * 0.5) * k, (1.5 + rand() * 0.6) * k, rand() * 6]);
          crownCol.push(color(0x3f8a3a).lerp(color(0x8cc24a), rand()));
        }
      } else {
        trunks.push([x, y + 0.8 * k, z, 0.25 * k, 1.6 * k, 0.25 * k, 0]);
        pines.push([x, y + 3.2 * k, z, 1.6 * k, 4 * k, 1.6 * k, 0], [x, y + 5 * k, z, 1.15 * k, 3 * k, 1.15 * k, 0]);
      }
    });
    place(46, W2 + 14, 200, (x, y, z, hi) => {
      const k = 1 + rand() * 0.5,
        a = Math.atan2(hi.p.x - x, hi.p.z - z);
      walls.push([x, y + 1.9 * k, z, 4.4 * k, 3.8 * k, 5 * k, a]);
      wallCol.push(color([0xfff2d6, 0xf7e1c0, 0xe9f1ff, 0xffe4e0][Math.floor(rand() * 4)]));
      roofs.push([x, y + 4.7 * k, z, 3.3 * k, 1.9 * k, 3.9 * k, a + Math.PI / 4]);
      roofCol.push(color([0xd8543e, 0x3e6fd8, 0xe28a2e, 0x6d4bc2][Math.floor(rand() * 4)]));
      doors.push([x + Math.sin(a) * 2.52 * k, y + 0.9 * k, z + Math.cos(a) * 2.52 * k, 1 * k, 1.8 * k, 0.1, a]);
      for (const s of [-1, 1]) wins.push([x + Math.sin(a) * 2.52 * k + Math.cos(a) * s * 1.4 * k, y + 2.2 * k, z + Math.cos(a) * 2.52 * k - Math.sin(a) * s * 1.4 * k, 0.8 * k, 0.8 * k, 0.1, a]);
    });
    place(300, W2 + 2.5, W2 + 9, (x, y, z) => {
      const k = 0.25 + rand() * 0.2;
      flowers.push([x, y + k, z, k, k, k, 0]);
      flowerCol.push(color([0xff5d8f, 0xffd23f, 0xffffff, 0xb26bff, 0xff7a3d][Math.floor(rand() * 5)]));
    });
    place(120, W2 + 3, 60, (x, y, z) => {
      const k = 0.8 + rand() * 0.8;
      bushes.push([x, y + 0.5 * k, z, 1.3 * k, 0.9 * k, 1.3 * k, rand() * 6]);
    });
    instanced(cyl, std(0x6b4a2e, 0, 0.9), trunks);
    instanced(lowSphere, std(0xffffff, 0, 0.85), crowns, { colors: crownCol });
    instanced(cone, std(0x2f6b3d, 0, 0.85), pines);
    instanced(box, std(0xffffff, 0, 0.8), walls, { colors: wallCol });
    instanced(new T.ConeGeometry(1, 1, 4), std(0xffffff, 0, 0.6), roofs, { colors: roofCol });
    instanced(box, std(0x6a4426, 0, 0.8), doors);
    instanced(box, std(0x8fd3ff, 0.3, 0.15, { emissive: 0x2a5a7a, emissiveIntensity: 0.3 }), wins);
    instanced(lowSphere, std(0xffffff, 0, 0.6), flowers, { colors: flowerCol, shadow: false });
    instanced(lowSphere, std(0x4f9a3f, 0, 0.9), bushes);
    // windmills
    for (let i = 0; i < 3; i++)
      place(1, W2 + 30, 160, (x, y, z) => {
        const g = new T.Group();
        g.position.set(x, y, z);
        scene.add(g);
        mesh(new T.CylinderGeometry(1.6, 2.6, 12, 10), std(0xf3ead8, 0, 0.8), g, 0, 6, 0);
        mesh(new T.ConeGeometry(2.1, 2.6, 10), std(0xb5483a, 0, 0.6), g, 0, 13.2, 0);
        const hub = new T.Group();
        hub.position.set(0, 11.5, 2.2);
        g.add(hub);
        for (let b = 0; b < 4; b++) {
          const bl = mesh(box, std(0xfaf6ee, 0, 0.7), hub, 0, 0, 0, 0.9, 9, 0.12);
          bl.geometry = box;
          bl.position.set(Math.sin((b * Math.PI) / 2) * 4.5, Math.cos((b * Math.PI) / 2) * 4.5, 0);
          bl.rotation.z = (-b * Math.PI) / 2;
        }
        g.rotation.y = rand() * 6;
        animators.push((dt) => (hub.rotation.z += dt * 0.8));
      });
    // hot air balloons
    for (let i = 0; i < 4; i++) {
      const g = new T.Group();
      g.position.set(cx + (rand() - 0.5) * 500, 45 + rand() * 40, cz + (rand() - 0.5) * 500);
      scene.add(g);
      const col = [0xff4d6d, 0xffc93c, 0x4dd8ff, 0x8a6bff][i];
      mesh(sphere, std(col, 0, 0.5), g, 0, 0, 0, 6, 7, 6);
      mesh(cyl, std(0x8a5a34, 0, 0.9), g, 0, -9.5, 0, 1.2, 1.4, 1.2);
      const base = g.position.y;
      animators.push((dt, t) => {
        g.position.y = base + Math.sin(t * 0.3 + i) * 3;
        g.position.x += dt * 1.2;
      });
    }
  },

  desert(c) {
    const { T, t, place, rand, instanced, std, color, mesh, scene, lowSphere, box, cyl, cone, W2, cx, cz, at, glow } = c;
    const rocks = [],
      rockCol = [],
      cacti = [],
      arms = [],
      mesas = [],
      palms = [],
      fronds = [];
    place(160, W2 + 6, 320, (x, y, z) => {
      const k = 0.6 + rand() * 2.4;
      rocks.push([x, y + k * 0.4, z, k * (1 + rand()), k * (0.7 + rand() * 0.6), k * (1 + rand()), rand() * 6, rand() * 0.4]);
      rockCol.push(color(0xc77a48).lerp(color(0x8c4f2e), rand()));
    });
    place(150, W2 + 5, 200, (x, y, z) => {
      const k = 0.8 + rand() * 0.8;
      cacti.push([x, y + 2.2 * k, z, 0.42 * k, 1.5 * k, 0.42 * k, 0]);
      const s = rand() < 0.5 ? 1 : -1;
      arms.push([x + s * 0.75 * k, y + 2.2 * k, z, 0.3 * k, 0.4 * k, 0.3 * k, 0, 0, Math.PI / 2]);
      arms.push([x + s * 1.35 * k, y + 3.0 * k, z, 0.3 * k, 0.5 * k, 0.3 * k, 0]);
    }, { notCanyon: true });
    place(28, 70, 480, (x, y, z) => {
      const k = 14 + rand() * 26;
      mesas.push([x, y + k * 0.45, z, k * (1.4 + rand()), k, k * (1.4 + rand()), rand() * 6]);
    });
    // canyon palms near river
    place(40, W2 + 6, 120, (x, y, z, hi) => {
      if (hi.h > hi.p.y - 4) return false;
      const k = 0.9 + rand() * 0.5;
      palms.push([x, y + 3.5 * k, z, 0.3 * k, 7 * k, 0.3 * k, 0, (rand() - 0.5) * 0.3]);
      for (let f = 0; f < 6; f++) fronds.push([x, y + 7 * k, z, 0.6 * k, 0.15 * k, 3.2 * k, (f / 6) * Math.PI * 2, 0.35]);
    }, { wet: true });
    instanced(new T.DodecahedronGeometry(1, 0), std(0xffffff, 0, 0.95, { flatShading: true }), rocks, { colors: rockCol });
    instanced(new T.CapsuleGeometry(1, 1, 4, 10), std(0x3e8b4b, 0, 0.75), cacti);
    instanced(new T.CapsuleGeometry(1, 1, 4, 8), std(0x3e8b4b, 0, 0.75), arms);
    const mesaGeo = new T.CylinderGeometry(0.8, 1, 1, 9, 4);
    const mc = new Float32Array(mesaGeo.attributes.position.count * 3);
    for (let i = 0; i < mesaGeo.attributes.position.count; i++) {
      const y = mesaGeo.attributes.position.getY(i);
      const cc = color(0xd08a52).lerp(color(0x9a4f2c), 0.5 + 0.5 * Math.sin(y * 18));
      mc.set([cc.r, cc.g, cc.b], i * 3);
    }
    mesaGeo.setAttribute("color", new T.BufferAttribute(mc, 3));
    instanced(mesaGeo, std(0xffffff, 0, 0.95, { vertexColors: true, flatShading: true }), mesas);
    instanced(cyl, std(0x8a6a44, 0, 0.9), palms);
    instanced(lowSphere, std(0x4f9a3f, 0, 0.8), fronds.map((f) => [f[0] + Math.sin(f[6]) * 1.6, f[1] - 0.4, f[2] + Math.cos(f[6]) * 1.6, f[3], f[4], f[5], f[6], f[7]]));
    // pyramids far away
    for (let i = 0; i < 3; i++) {
      const a = 0.6 + i * 0.5,
        r = 420 + i * 60,
        k = 70 + i * 25;
      mesh(new T.ConeGeometry(1, 1, 4), std(0xe2b47a, 0, 0.9, { flatShading: true }), scene, cx + Math.cos(a) * r, k * 0.5 - 4, cz + Math.sin(a) * r, k, k, k).rotation.y = Math.PI / 4;
    }
    // rock arch over the start straight
    {
      const p = at(t, t.length * 0.14),
        g = new T.Group();
      g.position.set(p.x, p.y, p.z);
      g.rotation.y = Math.atan2(p.tx, p.tz) + Math.PI / 2;
      scene.add(g);
      const arch = new T.TorusGeometry(W2 + 4, 2.4, 10, 28, Math.PI);
      const m = mesh(arch, std(0xb8693c, 0, 0.95, { flatShading: true }), g, 0, -1, 0);
      m.castShadow = true;
      for (const s of [-1, 1]) mesh(lowSphere, std(0xa65a33, 0, 0.95, { flatShading: true }), g, s * (W2 + 4), 0, 0, 4, 3, 4);
    }
  },

  ice(c) {
    const { T, t, place, rand, instanced, std, color, mesh, scene, sphere, lowSphere, box, cyl, cone, W2, at } = c;
    const trunks = [],
      pines = [],
      caps = [],
      crystals = [],
      snowmen = [],
      igloos = [],
      houses = [],
      roofs = [];
    place(380, W2 + 6, 320, (x, y, z) => {
      const k = 0.8 + rand() * 1.0;
      trunks.push([x, y + 0.7 * k, z, 0.25 * k, 1.4 * k, 0.25 * k, 0]);
      for (let j = 0; j < 3; j++) {
        const yy = y + (2.2 + j * 1.6) * k,
          rr = (2 - j * 0.5) * k;
        pines.push([x, yy, z, rr, 2.6 * k, rr, rand() * 6]);
        caps.push([x, yy + 0.7 * k, z, rr * 0.7, 1.3 * k, rr * 0.7, rand() * 6]);
      }
    });
    place(70, W2 + 3, W2 + 26, (x, y, z) => {
      const k = 0.7 + rand() * 1.6;
      crystals.push([x, y + k, z, 0.6 * k, 1.8 * k, 0.6 * k, rand() * 6, (rand() - 0.5) * 0.5, (rand() - 0.5) * 0.5]);
    });
    place(18, W2 + 6, 60, (x, y, z) => {
      snowmen.push([x, y + 1, z, 1.1, 1.1, 1.1, 0], [x, y + 2.5, z, 0.75, 0.75, 0.75, 0], [x, y + 3.6, z, 0.5, 0.5, 0.5, 0]);
    });
    place(14, W2 + 12, 120, (x, y, z) => {
      igloos.push([x, y, z, 4, 3, 4, rand() * 6]);
    });
    // harbor warehouses near start
    for (let i = 0; i < 6; i++) {
      const p = at(t, -40 + i * 26, (i % 2 ? 1 : -1) * (W2 + 18 + rand() * 10));
      houses.push([p.x, p.y + 3, p.z, 10, 6, 14, Math.atan2(p.tx, p.tz)]);
      roofs.push([p.x, p.y + 6.9, p.z, 7.3, 2, 10.2, Math.atan2(p.tx, p.tz) + Math.PI / 4]);
    }
    instanced(cyl, std(0x5d4330, 0, 0.9), trunks);
    instanced(cone, std(0x2e5f58, 0, 0.85), pines);
    instanced(cone, std(0xf5fbff, 0, 0.7), caps);
    instanced(new T.OctahedronGeometry(1, 0), new T.MeshPhysicalMaterial({ color: 0x9fe6ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.8, emissive: 0x2a9fd8, emissiveIntensity: 0.9, clearcoat: 1 }), crystals);
    instanced(sphere, std(0xfafdff, 0, 0.75), snowmen);
    instanced(new T.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), std(0xeef6ff, 0, 0.6), igloos);
    instanced(box, std(0x5c7fa8, 0.2, 0.7), houses);
    instanced(new T.ConeGeometry(1, 1, 4), std(0xf3fbff, 0, 0.7), roofs);
    // cranes
    for (let i = 0; i < 2; i++) {
      const p = at(t, 30 + i * 60, (i ? 1 : -1) * (W2 + 34)),
        g = new T.Group();
      g.position.set(p.x, p.y, p.z);
      scene.add(g);
      mesh(box, std(0xffb020, 0.4, 0.5), g, 0, 12, 0, 1.4, 24, 1.4);
      const arm = mesh(box, std(0xffb020, 0.4, 0.5), g, 6, 23, 0, 18, 1, 1);
      g.rotation.y = rand() * 6;
    }
  },

  city(c) {
    const { T, t, place, rand, instanced, std, color, mesh, scene, box, cyl, sphere, W2, cx, cz, at, mergeGeos, M4, textTex, canvasTex, disposables, glow, animators } = c;
    // window texture
    const winTex = canvasTex(
      256,
      512,
      (g) => {
        g.fillStyle = "#0b0e18";
        g.fillRect(0, 0, 256, 512);
        for (let y = 8; y < 512; y += 16)
          for (let x = 8; x < 256; x += 16) {
            const lit = Math.random() < 0.3;
            g.fillStyle = lit ? ["#ffd98a", "#9fd3ff", "#ffe9c7", "#ff9ad8"][Math.floor(Math.random() * 4)] : "#141a2a";
            g.fillRect(x, y, 9, 10);
          }
        g.fillStyle = "#05070d";
        g.fillRect(0, 0, 8, 8);
      },
      { repeat: true },
    );
    const list = [];
    for (let gx = -600; gx <= 600; gx += 34)
      for (let gz = -600; gz <= 600; gz += 34) {
        const x = cx + gx + (rand() - 0.5) * 8,
          z = cz + gz + (rand() - 0.5) * 8;
        const hi = c.H(x, z);
        if (hi.d < W2 + 16) continue;
        const w = 14 + rand() * 12,
          d = 14 + rand() * 12,
          h = (hi.d < 80 ? 14 + rand() * 30 : 25 + rand() * 90) * (rand() < 0.1 ? 1.6 : 1);
        const g = new T.BoxGeometry(w, h, d);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) {
          const face = Math.floor(i / 4);
          if (face === 2 || face === 3) uv.setXY(i, 0.005, 0.005);
          else uv.setXY(i, uv.getX(i) * ((face < 2 ? d : w) / 40), uv.getY(i) * (h / 80));
        }
        list.push({ geo: g, matrix: M4(x, h / 2, z), color: color(0x8f98b8).lerp(color(0x5a6382), rand()) });
      }
    const merged = mergeGeos(list);
    list.forEach((l) => l.geo.dispose());
    const bm = std(0xffffff, 0.3, 0.55, { vertexColors: true, map: winTex, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.85 });
    const bmesh = new T.Mesh(merged, bm);
    bmesh.castShadow = true;
    bmesh.receiveShadow = true;
    scene.add(bmesh);
    disposables.push(merged, bm, winTex);
    // street lamps
    const poles = [],
      bulbs = [];
    for (let s = 0; s < t.length; s += 26)
      for (const side of [-1, 1]) {
        const p = at(t, s, side * (W2 + 2.2)),
          base = at(t, s);
        poles.push([p.x, base.y + 3.5, p.z, 0.16, 7, 0.16, 0]);
        const q = at(t, s, side * (W2 + 0.6));
        bulbs.push([q.x, base.y + 6.9, q.z, 0.55, 0.22, 0.9, Math.atan2(p.tx, p.tz)]);
      }
    instanced(cyl, std(0x3a4150, 0.6, 0.4), poles);
    instanced(box, glow(0xffe1a8, 4), bulbs, { shadow: false });
    // neon signs
    const words = ["KART", "RIDER", "부스터", "NEON", "DRIFT", "24H", "카트", "GO!"];
    const neonCols = ["#ff3df2", "#2fe6ff", "#ffe14a", "#7dff6a"];
    for (let i = 0; i < 14; i++) {
      const s = (t.length * i) / 14 + 20,
        side = i % 2 ? 1 : -1,
        p = at(t, s, side * (W2 + 10)),
        base = at(t, s);
      const tex = textTex(words[i % words.length], neonCols[i % 4], "rgba(0,0,0,0)", 512, 160, "900 120px 'Barlow Condensed', Arial");
      const m = new T.MeshBasicMaterial({ map: tex, transparent: true, side: T.DoubleSide, toneMapped: false });
      m.color.setScalar(3);
      disposables.push(tex, m);
      const pl = mesh(new T.PlaneGeometry(14, 4.4), m, scene, p.x, base.y + 11, p.z, 1, 1, 1, false);
      pl.rotation.y = Math.atan2(p.tx, p.tz) + (side < 0 ? Math.PI / 2 : -Math.PI / 2);
      mesh(box, std(0x20232c, 0.5, 0.5), scene, p.x, base.y + 4.5, p.z, 0.5, 9, 0.5);
    }
    // moon
    const moon = new T.Mesh(new T.SphereGeometry(30, 24, 16), glow(0xeef2ff, 1.6));
    moon.position.set(cx + 500, 380, cz + 360);
    scene.add(moon);
    // search lights
    for (let i = 0; i < 3; i++) {
      const g = new T.Mesh(new T.CylinderGeometry(0.5, 10, 300, 16, 1, true), new T.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.07, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }));
      g.position.set(cx + (rand() - 0.5) * 700, 150, cz + (rand() - 0.5) * 700);
      scene.add(g);
      disposables.push(g.material);
      const ph = rand() * 6;
      animators.push((dt, tt) => {
        g.rotation.z = Math.sin(tt * 0.4 + ph) * 0.4;
        g.rotation.x = Math.cos(tt * 0.3 + ph) * 0.3;
      });
    }
  },

  coast(c) {
    const { T, t, place, rand, instanced, std, color, mesh, scene, sphere, lowSphere, box, cyl, cone, W2, cx, cz, at, theme, glow, animators } = c;
    const trunks = [],
      leaves = [],
      leafCol = [],
      rocks = [],
      umbs = [],
      umbCol = [],
      poles = [];
    place(260, W2 + 5, 200, (x, y, z) => {
      const k = 0.8 + rand() * 0.6,
        lean = (rand() - 0.5) * 0.5,
        dir = rand() * 6;
      for (let j = 0; j < 4; j++) trunks.push([x + Math.sin(dir) * lean * j * 1.6 * k, y + (1 + j * 2) * k, z + Math.cos(dir) * lean * j * 1.6 * k, (0.34 - j * 0.04) * k, 2.1 * k, (0.34 - j * 0.04) * k, dir, lean * 0.5]);
      const tx = x + Math.sin(dir) * lean * 6.4 * k,
        tz = z + Math.cos(dir) * lean * 6.4 * k;
      for (let f = 0; f < 7; f++) {
        const a = (f / 7) * Math.PI * 2 + rand() * 0.3;
        leaves.push([tx + Math.sin(a) * 1.8 * k, y + 7.6 * k, tz + Math.cos(a) * 1.8 * k, 0.7 * k, 0.12 * k, 2.4 * k, a, 0.38]);
        leafCol.push(color(0x2f8a3c).lerp(color(0x7cc35a), rand()));
      }
    });
    place(90, W2 + 6, 260, (x, y, z) => {
      const k = 1 + rand() * 3;
      rocks.push([x, y + k * 0.3, z, k * 1.4, k, k * 1.2, rand() * 6]);
    }, { wet: true });
    place(40, W2 + 5, 120, (x, y, z, hi) => {
      if (hi.h > theme.water.level + 3) return false;
      umbs.push([x, y + 2.6, z, 2.2, 0.8, 2.2, rand() * 6]);
      umbCol.push(color([0xff4d6d, 0xffc93c, 0x4dd8ff, 0xffffff][Math.floor(rand() * 4)]));
      poles.push([x, y + 1.3, z, 0.06, 2.6, 0.06, 0]);
    });
    instanced(cyl, std(0x8f6b46, 0, 0.9), trunks);
    instanced(lowSphere, std(0xffffff, 0, 0.75, { side: T.DoubleSide }), leaves, { colors: leafCol });
    instanced(new T.DodecahedronGeometry(1, 0), std(0x8a8478, 0, 0.95, { flatShading: true }), rocks);
    instanced(cone, std(0xffffff, 0, 0.6), umbs, { colors: umbCol });
    instanced(cyl, std(0xeeeeee, 0.4, 0.5), poles);
    // lighthouse
    place(1, W2 + 40, 120, (x, y, z) => {
      const g = new T.Group();
      g.position.set(x, y, z);
      scene.add(g);
      for (let i = 0; i < 6; i++) mesh(new T.CylinderGeometry(2.4 - i * 0.18, 2.6 - i * 0.18, 3.4, 18), std(i % 2 ? 0xd8393a : 0xffffff, 0, 0.6), g, 0, 1.7 + i * 3.4, 0);
      mesh(sphere, glow(0xfff2b0, 4), g, 0, 22, 0, 1.4, 1.4, 1.4, false);
      mesh(new T.ConeGeometry(2.2, 2.4, 18), std(0x222833, 0.5, 0.4), g, 0, 24, 0);
      const beam = new T.Mesh(new T.CylinderGeometry(0.4, 7, 90, 16, 1, true), new T.MeshBasicMaterial({ color: 0xfff6c8, transparent: true, opacity: 0.12, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }));
      beam.rotation.z = Math.PI / 2;
      beam.position.x = 45;
      const pivot = new T.Group();
      pivot.position.y = 22;
      pivot.add(beam);
      g.add(pivot);
      animators.push((dt) => (pivot.rotation.y += dt * 0.6));
    });
    // pirate ship in the sea
    {
      const a = 2.3,
        g = new T.Group();
      g.position.set(cx + Math.cos(a) * 260, theme.water.level, cz + Math.sin(a) * 260);
      scene.add(g);
      mesh(box, std(0x6b4226, 0, 0.8), g, 0, 1.5, 0, 9, 4, 26);
      mesh(box, std(0x4a2c18, 0, 0.8), g, 0, 4.2, -9, 9, 2, 8);
      for (const z of [-4, 6]) {
        mesh(cyl, std(0x4a2c18, 0, 0.8), g, 0, 12, z, 0.4, 20, 0.4);
        const sail = mesh(new T.PlaneGeometry(10, 8, 6, 4), std(0xf2eee2, 0, 0.9, { side: T.DoubleSide }), g, 0, 14, z + 0.6);
        sail.geometry.attributes.position.array.forEach((v, i, arr) => {
          if (i % 3 === 2) arr[i] = Math.sin((arr[i - 2] / 10) * Math.PI + 1.57) * 1.2;
        });
      }
      animators.push((dt, tt) => {
        g.rotation.z = Math.sin(tt * 0.7) * 0.04;
        g.position.y = theme.water.level + Math.sin(tt * 0.9) * 0.3;
      });
    }
  },
};
