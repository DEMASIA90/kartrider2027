import * as T from "./vendor/three.module.min.js";
import { base, lift, bearing, props, pads, jumps, moving, sat } from "./course.mjs?v=1.0.0";
import { ITEMS } from "./core.mjs?v=1.0.0";
export const hex = (n) => "#" + Number(n).toString(16).padStart(6, "0");
export const roundedPath = (c, ...v) => c.roundRect(...v);
let locations = [];
export function setBoxLocations(a) {
  locations = a;
}
export function drawMap(canvas, Tk, rs, id) {
  const c = canvas.getContext("2d");
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.save();
  c.scale(canvas.width / 240, canvas.height / 180);
  const p = (s) => [25 + 190 * sat(s / 1800), 92 + 26 * Math.sin(s * 0.007)];
  c.lineCap = "round";
  c.beginPath();
  for (let i = 0; i <= 1800; i += 10) c.lineTo(...p(i));
  c.lineWidth = 15;
  c.strokeStyle = "#092642bb";
  c.stroke();
  c.lineWidth = 6;
  c.strokeStyle = "#afffff";
  c.stroke();
  for (const r of [...rs].sort((a, b) => (a.id === id) - (b.id === id))) {
    c.beginPath();
    c.arc(...p(r.progress), r.id === id ? 13 : 7, 0, 7);
    c.fillStyle = r.id === id ? "#ffcd44" : hex(r.color);
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 2;
    c.stroke();
  }
  c.restore();
}
const V = (...a) => new T.Vector3(...a),
  pi = Math.PI,
  tau = 2 * pi;
let seed = 19;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
function tex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const m = new T.CanvasTexture(c);
  m.colorSpace = T.SRGBColorSpace;
  m.wrapS = m.wrapT = T.RepeatWrapping;
  m.anisotropy = 4;
  return m;
}
const path = [V()];
for (let s = 1; s <= 2000; s++)
  path.push(
    path
      .at(-1)
      .clone()
      .add(V(Math.sin(bearing(s)), 0, Math.cos(bearing(s)))),
  );
function pos(s, x = 0, y = 0) {
  let i = Math.max(0, Math.min(1999, Math.floor(s))),
    a = bearing(s);
  return path[i]
    .clone()
    .lerp(path[i + 1], s - i)
    .add(V(x * Math.cos(a), base(s) + y, -x * Math.sin(a)));
}
const cube = new T.BoxGeometry(),
  sphere = new T.SphereGeometry(1, 28, 18),
  cylinder = new T.CylinderGeometry(1, 1, 1, 40);
const mats = new Map();
function mat(m) {
  if (m.isMaterial) return m;
  if (!mats.has(m)) mats.set(m, new T.MeshStandardMaterial({ color: m, roughness: 0.59 }));
  return mats.get(m);
}
const gloss = (color, metalness = 0, roughness = 0.21, map = null) => new T.MeshStandardMaterial({ color, metalness, roughness, map });
const flat = (color, map = null, opacity = 1) =>
  new T.MeshBasicMaterial({ color, map, transparent: opacity < 1, opacity, depthWrite: opacity === 1, side: T.DoubleSide });
function put(g, o, x = 0, y = 0, z = 0) {
  o.position.set(x, y, z);
  g.add(o);
  return o;
}
function mesh(g, geo, m, x, y, z, w = 1, h = 1, d = 1) {
  const o = put(g, new T.Mesh(geo, mat(m)), x, y, z);
  o.scale.set(w, h, d);
  return o;
}
const ball = (g, m, x, y, z, w, h = w, d = w) => mesh(g, sphere, m, x, y, z, w, h, d);
const cyl = (g, m, x, y, z, r, h) => mesh(g, cylinder, m, x, y, z, r, h, r);
function box(g, m, x, y, z, w, h, d, r = 0) {
  if (!r) return mesh(g, cube, m, x, y, z, w, h, d);
  r = Math.min(r, w / 2, h / 2, d / 2);
  const geo = new T.BoxGeometry(w, h, d, 8, 8, 8),
    p = geo.attributes.position,
    n = geo.attributes.normal;
  const lim = V(w / 2 - r, h / 2 - r, d / 2 - r);
  for (let i = 0; i < p.count; i++) {
    const v = V().fromBufferAttribute(p, i),
      q = v.clone().clamp(lim.clone().negate(), lim),
      a = v.sub(q).normalize();
    q.addScaledVector(a, r);
    p.setXYZ(i, ...q);
    n.setXYZ(i, ...a);
  }
  return mesh(g, geo, m, x, y, z);
}
function pipe(g, m, r, ...points) {
  return mesh(g, new T.TubeGeometry(new T.CatmullRomCurve3(points.map((a) => V(...a))), 32, r, 14, false), m, 0, 0, 0);
}
function hoop(g, m, x, y, z, r, t) {
  return mesh(g, new T.TorusGeometry(r, t, 12, 64), m, x, y, z);
}
function label(g, text, x, y, z, w, h, bg = "#163767", fg = "white") {
  const map = tex(512, 160, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, 512, 160);
    c.fillStyle = fg;
    c.textAlign = "center";
    c.font = "italic 1000 105px Arial";
    c.fillText(text, 256, 119, 470);
  });
  const o = mesh(g, new T.PlaneGeometry(w, h), flat(0xffffff, map), x, y, z);
  o.rotation.y = pi;
  return o;
}
const shade = tex(128, 128, (c) => {
  let a = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  a.addColorStop(0, "#151324cf");
  a.addColorStop(0.56, "#25162969");
  a.addColorStop(1, "#21102a00");
  c.fillStyle = a;
  c.fillRect(0, 0, 128, 128);
});
const shadowMat = flat(0xffffff, shade, 0.8);
function shadow(g, x, z, w, d, y = 0.033) {
  let o = mesh(g, new T.PlaneGeometry(w, d), shadowMat, x, y, z);
  o.rotation.x = -pi / 2;
  return o;
}
const steel = gloss(0xe0e5ed, 0.94, 0.16),
  china = gloss(0xf7f9ff, 0.09, 0.16),
  copper = gloss(0xe68b56, 0.81, 0.24),
  dark = 0x142238,
  white = 0xffffff,
  amber = flat(0xffdd55),
  ice = flat(0x70ffff);
function board(g, col) {
  const a = put(g, new T.Group()),
    coat = gloss(0x111e35, 0.15, 0.39),
    blue = gloss(col, 0.24);
  ball(a, blue, 0, 0.19, 0, 1.49, 0.22, 1.82);
  ball(a, 0xcdf9ff, 0, 0.22, 0, 1.46, 0.14, 1.79);
  ball(a, blue, 0, 0.28, 0, 1.43, 0.15, 1.75);
  const b = put(a, new T.Group(), 0, 0.33, 0);
  ball(b, coat, 0, 1, 0, 0.87, 1.06, 0.81);
  ball(b, china, 0, 0.93, 0.35, 0.74, 0.89, 0.57);
  ball(b, coat, 0, 1.79, 0.06, 0.91, 0.86, 0.84);
  for (let j of [-1, 1]) {
    ball(b, china, j * 0.286, 1.81, 0.64, 0.41, 0.51, 0.32);
    ball(b, dark, j * 0.336, 1.89, 0.93, 0.122, 0.16, 0.091);
    ball(b, white, j * 0.317, 1.96, 1.003, 0.041);
    ball(b, 0xff9782, j * 0.494, 1.64, 0.897, 0.127, 0.061, 0.036);
    ball(b, 0xff9b17, j * 0.42, 0.19, 0.59, 0.32, 0.16, 0.52);
    ball(b, coat, j * 0.97, 1.11, 0, 0.67, 0.203, 0.31).rotation.z = -j * 0.37;
  }
  ball(b, 0xffa617, 0, 1.57, 0.99, 0.25, 0.13, 0.224);
  hoop(b, blue, 0, 1.32, 0, 0.795, 0.126).rotation.x = pi / 2;
  box(b, blue, 0.38, 1.18, -0.92, 0.36, 0.15, 0.88, 0.07).rotation.x = -0.28;
  return a;
}
function finishTextures() {
  const wood = tex(512, 512, (c) => {
    c.fillStyle = "#cb8856";
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 3500; i++) {
      let y = rnd() * 512;
      c.strokeStyle = rnd() < 0.5 ? "#69290a19" : "#ffdfac25";
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(190, y + rnd() * 12, 320, y - rnd() * 11, 512, y);
      c.stroke();
    }
    for (let j = 0; j < 4; j++) {
      c.fillStyle = "#532e2466";
      c.fillRect(0, 128 * j, 512, 2);
      c.fillRect(j * 141, 128 * j, 2, 128);
    }
  });
  wood.rotation = pi / 2;
  wood.repeat.set(2, 5);
  const tile = tex(512, 512, (c) => {
    c.fillStyle = "#8496a5";
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        let x = i * 128,
          y = j * 128,
          a = c.createLinearGradient(x, y, x + 90, y + 128);
        a.addColorStop(0, "#fff");
        a.addColorStop(1, "#c5d4de");
        c.fillStyle = a;
        c.beginPath();
        c.roundRect(x + 1, y + 1, 126, 126, 5);
        c.fill();
      }
  });
  tile.repeat.set(6, 2);
  const grain = tex(256, 256, (c) => {
    for (let i = 0; i < 256; i++)
      for (let j = 0; j < 256; j++) {
        c.fillStyle = "hsl(0,0%," + (55 + rnd() * 45) + "%)";
        c.fillRect(i, j, 1, 1);
      }
  });
  grain.repeat.set(3, 5);
  return {
    wood: gloss(0xffffff, 0.02, 0.37, wood),
    tile: gloss(0xc6deff, 0.07, 0.25, tile),
    fabric: gloss(0xff9990, 0, 0.96, grain),
    linen: gloss(0x50b2b7, 0, 0.9, grain),
  };
}
function studio(world, renderer) {
  const env = tex(512, 256, (c, w, h) => {
    c.scale(0.5, 0.5);
    w *= 2;
    h *= 2;
    const a = c.createLinearGradient(0, 0, 0, h);
    ["#b2d6ff", "#ebf1f9", "#324258", "#e2c3a5", "#38445a"].forEach((v, i) => a.addColorStop(i / 4, v));
    c.fillStyle = a;
    c.fillRect(0, 0, w, h);
    for (let x of [20, 360, 720, 850]) {
      c.fillStyle = "#101a29";
      c.fillRect(x - 10, 84, 115, 230);
      c.fillStyle = "white";
      for (let i = 0; i < 3; i++) c.fillRect(x + i * 32, 95, 28, 160);
    }
  });
  env.mapping = T.EquirectangularReflectionMapping;
  world.environment = env;
}
export async function createVisual(host, quality) {
  const R = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }),
    world = new T.Scene(),
    cam = new T.PerspectiveCamera(60, 1, 0.12, 265);
  host.appendChild(R.domElement);
  studio(world, R);
  const hemi = put(world, new T.HemisphereLight(0xeaf7ff, 0xffd4c1, 1.13)),
    sun = put(world, new T.DirectionalLight(0xfff1d6, 1.8), 50, 90, -38);
  const light = put(world, new T.PointLight(0xffb676, 150, 42, 1.55));
  world.fog = new T.Fog(0xf9f3ec, 70, 222);
  world.background = new T.Color();
  const { wood, tile, fabric, linen } = finishTextures();
  const sets = [],
    motions = [];
  function group(s, x = 0, y = 0, range = 0) {
    const g = new T.Group();
    g.position.copy(pos(s, x, y));
    g.rotation.y = bearing(s);
    sets.push({ g, s, range });
    world.add(g);
    return g;
  }
  function strip(a, b, w, m, x = 0, h = 0) {
    let g = group(a, 0, 0, b - a);
    g.position.set(0, 0, 0);
    g.rotation.y = 0;
    let xyz = [],
      uv = [],
      idx = [],
      n = Math.ceil((b - a) / 2);
    for (let i = 0; i <= n; i++) {
      let s = a + ((b - a) * i) / n;
      for (let j of [-1, 1]) {
        xyz.push(...pos(s, x + (j * w) / 2, typeof h === "function" ? h(s) : h));
        uv.push(j * 0.5 + 0.5, i / n);
      }
      let k = 2 * i;
      if (i) idx.push(k - 2, k, k - 1, k - 1, k, k + 1);
    }
    let geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return mesh(g, geo, m, 0, 0, 0);
  }
  function tap(g, x, z, r) {
    pipe(g, steel, r, [x, 0, z], [x, 14, z], [x - 1, 18, z], [x - 6, 20, z], [x - 12, 19, z], [x - 14, 14, z]);
    box(g, steel, x, 0.6, z, 5, 1.5, 19, 0.65);
    for (let d of [-6, 6]) {
      cyl(g, steel, x, 2.3, z + d, 1.88, 4);
      box(g, steel, x, 4.6, z + d, 5, 1, 1.9, 0.4);
      cyl(g, d < 0 ? 0x019dff : 0xff5533, x, 5.12, z + d, 0.64, 0.2);
    }
    cyl(g, steel, x - 14, 14, z, r * 1.23, 1.5);
  }
  function basin(g, m, x, z, rx, rz, depth) {
    let geo = new T.SphereGeometry(1, 64, 24, 0, tau, pi / 2, pi / 2);
    const inside = m.clone();
    inside.side = T.BackSide;
    if (m === steel) {
      inside.color.set(0x838d99);
      inside.roughness = 0.32;
      inside.metalness = 0.69;
    }
    if (m === steel) {
      const p = geo.attributes.position,
        curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.46);
      for (let i = 0; i < p.count; i++) p.setXYZ(i, curve(p.getX(i)), curve(p.getY(i)), curve(p.getZ(i)));
      geo.computeVertexNormals();
      const rim = [];
      for (let i = 0; i <= 64; i++) rim.push([x + rx * curve(Math.cos((i * pi) / 32)), 0, z + rz * curve(Math.sin((i * pi) / 32))]);
      pipe(g, m, 0.68, ...rim);
    }
    mesh(g, geo, inside, x, 0, z, rx, depth, rz);
    const ring = hoop(g, m, x, 0, z, rx, 0.7);
    ring.rotation.x = pi / 2;
    ring.scale.y = rz / rx;
    ring.visible = m !== steel;
    cyl(g, steel, x, -depth + 0.2, z, 2.6, 0.5);
    cyl(g, dark, x, -depth + 0.48, z, 2, 0.1);
  }
  const bath = group(0, 0, 0, 158);
  box(bath, tile, 49, 10, 46, 2, 106, 252);
  box(bath, tile, -56, 10, 46, 2, 106, 252);
  box(bath, tile, 0, 3, 169, 160, 115, 2);
  box(bath, tile, 0, -48, 73, 175, 1, 180);
  box(bath, steel, 47, 27, 17, 2, 51, 95, 1);
  box(bath, gloss(0xb4cce0, 0.72, 0.09), 45.9, 27, 17, 0.5, 47, 91);
  box(bath, china, -6, -2, 20, 34, 4, 140, 1.2);
  box(bath, china, 29, -2, -11, 36, 4, 78, 1);
  box(bath, china, 29, -2, 76, 36, 4, 28, 1);
  for (let x of [13.5, 43.5]) box(bath, china, x, -2, 45, 5, 4, 35, 0.9);
  basin(bath, china, 28, 45, 13, 18, 8);
  tap(bath, 42, 45, 1.6);
  function roll(g, x, y, z) {
    cyl(g, 0xfff8ec, x, y, z, 6, 13);
    cyl(g, 0x775741, x, y + 6.52, z, 2.4, 0.1);
    cyl(g, dark, x, y + 6.6, z, 1.9, 0.1);
  }
  roll(bath, 17, 6.5, 74);
  shadow(bath, 17, 74, 19, 20);
  for (let z of [23, 66]) {
    let g = put(bath, new T.Group(), -16, 0, z);
    shadow(g, 0, 0, 16, 16);
    cyl(g, china, 0, 6, 0, 5, 12);
    cyl(g, 0x747584, 0, 12.02, 0, 4.4, 0.08);
    for (let j of [-1, 1]) {
      const a = put(g, new T.Group(), j * 1.4, 11, 0);
      a.rotation.z = -0.18 * j;
      box(a, j > 0 ? 0xf55230 : 0x27c2bf, 0, 7, 0, 1.7, 17, 1.3, 0.55);
      box(a, white, 0, 4, -0.6, 1, 5, 0.45, 0.2);
      for (let i = 0; i < 8; i++) box(a, china, 0, 11 + i * 0.55, -1, 1.5, 0.48, 1.5, 0.18);
    }
  }
  const wc = put(bath, new T.Group(), 0, -8, 133);
  box(wc, china, 0, 8, 28, 43, 34, 11, 3);
  box(wc, china, 0, 26, 28, 46, 4, 13, 1.8);
  box(wc, steel, 22, 18, 26, 5, 2, 2, 0.8);
  cyl(wc, china, 0, -25, 0, 11, 28);
  basin(wc, china, 0, 0, 22, 24, 20);
  const seat = hoop(wc, china, 0, 0, 0, 20, 3.6);
  seat.rotation.x = pi / 2;
  seat.scale.set(1, 1.16, 0.66);
  const holder = put(wc, new T.Group(), -31, 11, 26);
  holder.rotation.z = pi / 2;
  roll(holder, 0, 0, 0);
  box(wc, steel, -31, 11, 33, 15, 12, 2, 0.7);
  for (let j of [-1, 1]) box(wc, steel, -31 + 7 * j, 11, 29, 1, 1, 11);
  shadow(bath, -6, 54, 11, 7);
  shadow(bath, 42, 45, 18, 40);

  const water = tex(512, 512, (c) => {
    let a = c.createRadialGradient(256, 256, 0, 256, 256, 256);
    a.addColorStop(0, "#022450");
    a.addColorStop(0.19, "#07508e");
    a.addColorStop(0.48, "#299edc");
    a.addColorStop(0.88, "#7adfff");
    a.addColorStop(1, "#296da4");
    c.fillStyle = a;
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 24; i++) {
      c.beginPath();
      for (let j = 0; j < 245; j++) {
        let k = (i * tau) / 24 + j * 0.009;
        c.lineTo(256 + j * Math.sin(k), 256 + j * Math.cos(k));
      }
      c.strokeStyle = "#d6ffff55";
      c.lineWidth = 2;
      c.stroke();
    }
    for (let i = 0; i < 800; i++) {
      c.strokeStyle = "rgba(195,255,255," + rnd() * 0.36 + ")";
      let a = rnd() * tau;
      c.beginPath();
      c.arc(256, 256, 10 + rnd() * 246, a, a + rnd() * 0.65);
      c.stroke();
    }
  });
  const pool = mesh(wc, new T.CircleGeometry(18, 80), gloss(0xffffff, 0.18, 0.16, water), 0, -4, 0);
  pool.rotation.x = -pi / 2;
  motions.push((t) => (pool.rotation.z = t * 1.8));
  // Animated cylindrical water, then a dry reflective outlet.
  const tunnelMats = [];
  function tunnel(a, b, wet) {
    const g = group(a, 0, 0, b - a);
    g.position.set(0, 0, 0);
    const xyz = [],
      uv = [],
      idx = [],
      n = b - a;
    for (let i = 0; i <= n; i++) {
      let s = a + i,
        r = wet ? 15 + 10 * (1 - sat(i / 55)) : 15;
      for (let j = 0; j <= 64; j++) {
        let u = j / 64,
          A = tau * u;
        xyz.push(...pos(s, r * Math.sin(A), 11 - r * Math.cos(A) + 4 * Math.pow(Math.max(0, Math.cos(A)), 5)));
        uv.push(u, i / 38);
        let k = i * 65 + j;
        if (i && j) idx.push(k - 66, k - 1, k, k, k - 65, k - 66);
      }
    }
    let geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { time: { value: 0 }, wet: { value: +wet } },
      vertexShader: `varying vec2 v; varying float d; void main(){v=uv;vec4 p=modelViewMatrix*vec4(position,1.);d=-p.z;gl_Position=projectionMatrix*p;}`,
      fragmentShader: `
 varying vec2 v;varying float d;uniform float wet,time;
 void main(){
 float t=time;float a=v.x*6.283185;float z=v.y;
 float q=a+wet*(1.8*z-t*1.7+.18*sin(4.*z+a+t));
 float w=sin(q*6.+sin(z*3.-t)+.6*sin(q*11.+z*4.));
 float rip=sin(35.*q+4.*w+z*2.)*.5+.5;
 float glow=pow(.5+.5*cos(q*3.+.4*sin(z*2.)),5.);
 float caustic=pow(.5+.5*w,12.)*rip+pow(rip,11.)*.32;
 vec3 sea=mix(vec3(.018,.22,.42),vec3(.08,.74,.98),.42+.27*w+.31*glow)+caustic*vec3(.24,.35,.32);
 float h=a+.15*sin(z*3.+sin(a*3.));
 float glint=pow(.5+.5*cos(h*5.),12.);
 vec3 metal=vec3(.18,.215,.26)+vec3(.37,.37,.38)*glint+vec3(.38,.22,.07)*pow(.5+.5*cos(z*3.14+a*2.),5.)+.09*cos(h*2.);
 vec3 c=mix(metal,sea,wet);gl_FragColor=vec4(c*(1.-.72*smoothstep(22.,135.,d)),1.);
 }`,
    });
    tunnelMats.push(m);
    mesh(g, geo, m, 0, 0, 0);
    for (let s = a; s <= b; s += wet ? 38 : 30) {
      const j = group(s);
      if (s > 192) {
        hoop(j, wet ? 0x267ba2 : steel, 0, 11, 0, 14.95, 0.37);
        hoop(j, wet ? ice : amber, 0, 11, 0.5, 14.7, 0.085);
      }
    }
    for (let side of [-1, 1]) strip(a, b, 0.19, wet ? ice : amber, 10 * side, 0.06);
  }
  tunnel(114, 440, true);
  tunnel(670, 880, false);
  const wall = group(440, 0, 0, 230);
  box(wall, wood, 0, -42, 115, 60, 2, 230);
  box(wall, wood, 0, 30, 115, 60, 2, 230);
  for (let j of [-1, 1]) {
    box(wall, fabric, 21 * j, -6, 115, 4, 70, 232);
    for (let i = 0; i < 15; i++) {
      let z = 8 + 15 * i;
      box(wall, wood, j * 17, -6, z, 3, 72, 2);
      box(wall, wood, 0, 27, z, 38, 3, 3);
      let o = mesh(wall, new T.IcosahedronGeometry(1, 2), fabric, j * 19, -5, z + 7, 3, 37, 8);
      let p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + 0.22 * rnd());
      if (i % 2 === 0) {
        ball(wall, flat(0xffefcc), 15 * j, 6, z, 1.05);
        let glow = mesh(wall, new T.PlaneGeometry(18, 18), flat(0xffc389, shade, 0.5), 15 * j, 6, z - 0.3);
        glow.material.blending = T.AdditiveBlending;
      }
    }
    for (let k = 0; k < 3; k++)
      pipe(
        wall,
        k === 1 ? 0xc32118 : 0x17192b,
        0.23,
        ...Array.from({ length: 25 }, (_, i) => [j * (13 - k + 2 * rnd()), 21 + 3 * Math.sin(i + k), i * 10]),
      );
  }
  for (let z of [6, 59, 114]) {
    cyl(wall, copper, 0, -19, z, 9.4, 38);
    for (let h of [-28, -9, -2]) cyl(wall, copper, 0, h, z, 10, 1.45);
    pipe(wall, copper, 3, [0, -22, z], [0, -34, z], [15, -35, z]);
  }
  for (let i = -2; i <= 2; i++) box(wall, wood, i * 5, -1.6, 190, 4.94, 3, 60, 0.2);
  hoop(wall, steel, 0, 11, 230, 15, 1);
  hoop(wall, copper, 0, 11, 229, 16, 0.5);
  const kitchen = group(880, 0, 0, 290);
  box(kitchen, wood, 0, -3, 164.5, 44, 6, 211, 1);
  for (let z of [17, 44]) {
    basin(kitchen, steel, 0, z, 15, 13, 6);
    for (let j of [-1, 1]) box(kitchen, steel, 18 * j, -1, z, 7, 2, 28, 0.7);
    box(kitchen, steel, 0, -0.45, z + 13, 42, 1, 2, 0.5);
  }
  tap(kitchen, 18, 30, 1.54);
  box(kitchen, tile, 30, 0, 144, 2, 116, 330);
  box(kitchen, wood, 17, 47, 144, 23, 15, 320);
  for (let z of [90, 166, 242]) {
    box(kitchen, flat(0xfff9dc), 28, 26, z, 2, 44, 55);
    for (let k of [-1, 0, 1]) box(kitchen, china, 26, 26, z + k * 27, 4, 46, 1.6);
    box(kitchen, china, 26, 26, z, 4, 2, 56);
    for (let k of [-1, 1]) box(kitchen, flat(0xffefb7, null, 0.4), 0, 0.055, z + 12 * k, 44, 0.01, 21).rotation.y = 0.18;
  }
  box(kitchen, 0xe2cdb9, -95, 0, 135, 2, 157, 375);
  box(kitchen, wood, -37, -24.65, 140, 160, 1, 370);
  for (let y of [0, 45]) {
    box(kitchen, steel, -46, y, 265, 37, 44, 39, 3);
    box(kitchen, steel, -33, y, 244, 1.6, 30, 2, 0.7);
  }
  for (let j of [-1, 1]) {
    let x = 15 * j;
    shadow(kitchen, x, 88, 16, 15);
    cyl(kitchen, china, x, 6, 88, 3.2, 12);
    ball(kitchen, steel, x, 12, 88, 3.25, 2, 3.25);
    for (let i = 0; i < 6; i++) ball(kitchen, dark, x + Math.cos(i) * 1.7, 13.6, 88 + Math.sin(i) * 1.7, 0.22);
    for (let i = 0; i < 3; i++) {
      let z = 203 + 16 * i,
        m = [0xad2832, 0x713992, 0xf8aa30][i];
      let g = put(kitchen, new T.Group(), x, 0, z);
      g.rotation.y = 0.29 * j;
      box(g, m, 0, 10, 0, 10, 20, 6, 0.33);
      label(g, ["POPS", "OATS", "SUN"][i], 0, 15, -3.04, 9, 4, hex(m));
      ball(g, 0xffdb92, 0, 7, -3.05, 4, 4, 0.2);
      for (let k = 0; k < 8; k++) ball(g, 0x763626, Math.sin(k * 7) * 2, 6 + rnd() * 3, -3.28, 0.45);
      shadow(g, 0, 0, 18, 13);
    }
  }
  // Tabby kitten at the counter.
  const cat = put(kitchen, new T.Group(), -25, 11, 185),
    fur = 0xb1815d,
    stripe = 0x593728;
  ball(cat, fur, 0, -18, 0, 14, 22, 12);
  ball(cat, fur, 0, 0, 0, 14, 13, 11);
  for (let j of [-1, 1]) {
    const ear = mesh(cat, new T.ConeGeometry(6, 14, 24), fur, 9 * j, 11, 0);
    ear.rotation.z = -0.38 * j;
    mesh(cat, new T.ConeGeometry(4, 10, 24), 0xe59889, 9 * j, 11, -3).rotation.z = -0.38 * j;
    ball(cat, 0xffe4c4, 3 * j, -4, -8.9, 5, 4, 3);
    ball(cat, stripe, j * 5, 2, -9.55, 3.7, 4, 0.95);
    ball(cat, 0xbabc62, j * 5, 2, -10, 3.29, 3.51, 1);
    ball(cat, 0x1d1618, j * 5, 2, -10.58, 2.1, 3.11, 1);
    ball(cat, white, j * 5 + 0.84, 3.3, -11.46, 0.73);
    for (let i = 0; i < 3; i++) {
      ball(cat, stripe, 12 * j, -i * 2.1, -5.3, 3, 0.61, 0.78).rotation.z = 0.22 * j;
      pipe(cat, 0xfff5d8, 0.06, [j * 4, -4 - i, -11.5], [j * 10, -3 - 2 * i, -12], [j * 17, -2 - 3 * i, -10]);
    }
  }
  for (let i = -1; i <= 1; i++) ball(cat, stripe, 3 * i, 9, -7.5, 0.92, 3.5, 1).rotation.x = 0.6;
  ball(cat, 0xe98279, 0, -3, -12, 1.65, 1, 0.7);
  motions.push((t) => {
    cat.rotation.y = -0.5 + 0.19 * Math.sin(t * 1.2);
    cat.rotation.z = 0.12 * Math.sin(t * 2);
  });
  for (let [s, x, w, k] of props) {
    let g = group(s, x);
    shadow(g, 0, 0, w * 3, w * 2.7);
    if (k === "paw" || k === "yarn") motions.push((t) => g.position.copy(pos(s, moving(k, x, t))));
    if (k === "paw") {
      ball(g, fur, -10, 2, 0, 12, 3, 3);
      for (let i = -1; i <= 1; i++) ball(g, 0xffe2be, 0, 1.6, 2 * i, 3, 1.7, 1.6);
    }
    if (k === "soap") box(g, gloss(0xf38dbc), 0, 1, 0, 7, 2, 4, 0.94).rotation.y = 0.45;
    if (k === "flour" || k === "milk") {
      for (let i = 0; i < 15; i++)
        ball(g, china, Math.sin(i) * rnd() * w, 0.11, Math.cos(i) * rnd() * w, w * 0.69, k === "milk" ? 0.13 : rnd() * 2.7, w * 0.69);
      for (let i = 0; i < 40; i++) ball(g, white, (rnd() - 0.5) * 16, 0.12, (rnd() - 0.5) * 20, 0.16);
    }
    if (k === "cookie") {
      ball(g, 0xe4a056, 0, 0.78, 0, 3.9, 1.09, 3.8);
      for (let i = 0; i < 12; i++) ball(g, 0x572918, Math.sin(i) * 2, 1.69, Math.cos(i) * 2, 0.39);
    }
    if (k === "jar") {
      cyl(g, gloss(0x713426), 0, 5, 0, 4, 10);
      cyl(g, china, 0, 10, 0, 4.1, 1);
      label(g, "COCO", 0, 5, -4, 7, 3, "#fff7db", "#ca3322");
    }
    if (k === "box" || k === "block") {
      box(g, s % 2 ? 0xf96a51 : 0x339ccd, 0, 3, 0, 6, 6, 6, 0.55);
      label(g, k === "box" ? "POP" : String.fromCharCode(65 + (s % 26)), 0, 3, -3.04, 4.7, 4.7, "#ffda72", "#a53628");
    }
    if (k === "rug") box(g, fabric, 0, 0.18, 0, 13, 0.36, 17);
    if (k === "yarn") {
      ball(g, fabric, 0, 3, 0, 3.2);
      for (let i = -5; i <= 5; i++) hoop(g, 0xd44d65, 0, 3, i * 0.44, Math.sqrt(10.3 - (i * 0.44) ** 2), 0.14).rotation.z = 0.7;
    }
    if (k === "eddy") {
      for (let i = 0; i < 5; i++) hoop(g, ice, 0, 1 + i * 0.56, 0, 3 - i * 0.43, 0.08).rotation.x = pi / 2;
      motions.push((t) => (g.rotation.z = 0.6 * Math.sin(5 * t)));
    }
  }
  // Hardwood, cushions, books and toy railway.
  for (let s = 1195; s < 1845; s += 65) {
    strip(s, s + 65, 64, wood);
    for (let j of [-1, 1]) {
      strip(s, s + 65, 0.42, j < 0 ? amber : ice, j * 10, 0.05);
      for (let i = 0; i < 5; i++) {
        let a = s + i * 13,
          g = group(a, 11 * j);
        box(g, j < 0 ? 0xffbd42 : 0x21b9cd, 0, 0.53, 0, 1.5, 1.06, 12.85, 0.4);
        box(g, white, 0, 1.1, 0, 1, 0.14, 3);
      }
      let g = group(s + 28, j * 27);
      box(g, s < 1480 ? 0xffdfb4 : 0x94dce2, 8 * j, 23, 0, 3, 55, 83);
      if (s < 1480 && j === 1) {
        box(g, linen, 0, 6, 0, 19, 12, 50, 3);
        box(g, linen, 7, 16, 0, 7, 22, 50, 3);
        for (let z of [-16, 0, 16]) {
          box(g, linen, -2, 13, z, 15, 4, 15, 1.7);
          box(g, z ? fabric : 0xffbc53, 2, 20, z, 6, 11, 12, 2.5).rotation.z = 0.4;
        }
      } else if (s < 1480) {
        box(g, wood, 0, 18, 0, 14, 3, 40, 1);
        for (let z of [-16, 16]) box(g, wood, 4, 9, z, 3, 18, 3);
        for (let k = 0; k < 6; k++)
          box(g, [0xd74b37, 0x184267, 0xffcd81][k % 3], 1, 20 + k * 1.6, 0, 13, 1.55, 17, 0.4).rotation.y = rnd() * 0.5;
        cyl(g, 0xf9c885, 0, 28, 13, 1, 18);
        mesh(g, new T.CylinderGeometry(4, 7, 9, 28), flat(0xffebad), 0, 39, 13);
      } else {
        for (let i = 0; i < 6; i++) {
          let y = i < 3 ? 5 : i < 5 ? 15 : 25,
            z = [-11, 0, 11, -5, 6, 0][i];
          box(g, [0xff5859, 0xffc247, 0x367de1, 0x31baa3][(s + i) % 4], 0, y, z, 10, 10, 10, 1);
          label(g, "ABC123"[i], 0, y, z - 5.01, 7, 7, "#fff5cd", "#214177");
        }
        for (let z of [-24, 24]) {
          ball(g, 0xe69945, 0, 9, z, 9);
          for (let j of [-1, 1]) {
            ball(g, 0xbe652d, 5 * j, 16, z, 3);
            ball(g, dark, 3 * j, 10, z - 8.3, 0.85);
          }
          ball(g, 0xffdc9b, 0, 6, z - 8, 3.5, 3, 2);
          ball(g, dark, 0, 7, z - 10, 1);
        }
      }
    }
  }
  for (let s of [1210, 1300, 1420, 1500, 1570, 1665, 1740]) {
    const g = group(s);
    for (let j of [-1, 1]) box(g, 0xfa5649, 13 * j, 8, 0, 2, 16, 3, 0.7);
    box(g, 0xffbd31, 0, 17, 0, 30, 4, 3, 1);
    label(g, bearing(s + 35) > bearing(s) ? "<<<" : ">>>", 0, 17, -1.53, 12, 3.6, "#ffbd31", "#38263a");
  }
  const flag = group(1800);
  for (let j of [-1, 1]) box(flag, 0x153456, j * 12, 9, 0, 2, 18, 3);
  label(flag, "FINISH", 0, 17, 0, 28, 8);
  for (let i = 0; i < 16; i++)
    for (let k = 0; k < 3; k++) box(flag, (i + k) % 2 ? white : dark, (i - 7.5) * 1.3, 0.08, k * 1.3, 1.3, 0.13, 1.3);
  box(flag, 0xffce80, 0, 28, 52, 104, 60, 4);
  label(flag, "HOME!", 0, 12, 49, 44, 12, "#ffce80", "#d44030");
  const arrows = tex(256, 256, (c) => {
    c.translate(0, 256);
    c.scale(1, -1);
    c.fillStyle = "#ffa42b";
    c.fillRect(0, 0, 256, 256);
    for (let i of [0, 1, 2]) {
      let y = i * 76 + 9;
      c.fillStyle = i === 2 ? "#fffbb4" : "#aa5317";
      c.beginPath();
      c.moveTo(27, y);
      c.lineTo(128, y + 30);
      c.lineTo(229, y);
      c.lineTo(229, y + 31);
      c.lineTo(128, y + 61);
      c.lineTo(27, y + 31);
      c.fill();
    }
  });
  const ap = flat(white, arrows);
  for (let [s, x] of pads) strip(s, s + 8, 6.2, ap, x, 0.14);
  for (let [a] of jumps) {
    strip(a - 11, a, 19, ap, 0, (s) => lift(s) + 0.17);
    for (let j of [-1, 1]) strip(a - 11, a, 1, amber, j * 9.5, (s) => lift(s) + 0.23);
  }
  const racers = new Map(),
    boxes = [],
    hazards = [],
    bubbles = [];
  const itemMat = gloss(0x16bedf, 0.43, 0.2);
  for (let i = 0; i < 80; i++) {
    let g = put(world, new T.Group());
    box(g, itemMat, 0, 0, 0, 2.35, 2.35, 2.35, 0.4);
    label(g, "?", 0, 0, -1.19, 1.7, 1.9, "#0bb7dc");
    boxes.push(g);
  }
  const bubbleMat = gloss(0x98faff, 0.35, 0.1);
  bubbleMat.transparent = true;
  bubbleMat.opacity = 0.45;
  bubbleMat.depthWrite = false;
  for (let i = 0; i < 100; i++) bubbles.push(ball(world, bubbleMat, 0, 0, 0, 0.08 + 0.28 * rnd()));
  for (let i = 0; i < 22; i++) {
    let g = put(world, new T.Group());
    ball(g, 0xff9c1b, 0, 0, 0, 1.1);
    hoop(g, amber, 0, 0, 0, 1.35, 0.13);
    hazards.push(g);
  }
  // Soft directional shadows for indoor props and riders.
  world.add(sun.target);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 50, bottom: -50, near: 1, far: 188 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.075;
  sun.shadow.bias = -0.00035;
  R.shadowMap.type = T.PCFShadowMap;
  function cast(o) {
    if (o.isMesh && o.material.isMeshStandardMaterial && !o.material.transparent) {
      o.castShadow = o.geometry.type !== "BufferGeometry" && o.material !== tile;
      o.receiveShadow = true;
    }
  }
  world.traverse(cast);
  const sparks = [];
  for (let i = 0; i < 38; i++) sparks.push(ball(world, amber, 0, 0, 0, 0.12));
  const portal = put(world, new T.Group());
  for (let i = 0; i < 36; i++) {
    let o = box(portal, i % 2 ? amber : ice, 0, 0, 0, 0.035, 0.035, 4);
    o.userData.i = i;
  }
  let scale = 1,
    lastW,
    lastH;
  function resize() {
    const w = host.clientWidth || innerWidth,
      h = host.clientHeight || innerHeight;
    if (w === lastW && h === lastH) return;
    lastW = w;
    lastH = h;
    cam.aspect = w / h;
    R.setPixelRatio(Math.min(devicePixelRatio, quality === "high" ? 2 : quality === "medium" ? 1.45 : 1) * scale);
    R.setSize(w, h, false);
  }
  function render(game, id, menu) {
    resize();
    const portrait = cam.aspect < 0.8;
    const me = game.racers.find((r) => r.id === id) || game.racers[0];
    if (!me) return;
    let s = menu ? 8 : me.z,
      x = menu ? 0 : me.x,
      t = menu ? performance.now() / 1000 : game.time;
    const wet = s >= 135 && s < 440,
      pit = s >= 440 && s < 670,
      inside = s >= 670 && s < 880;
    for (let a of sets) a.g.visible = a.s < s + 205 && a.s + a.range > s - 36;
    bath.visible = s < 135;
    wc.visible = s < 135;
    for (let a of sets) if (a.s === 114) a.g.visible = wet;
    wall.visible = s > 310 && s < 710;
    kitchen.visible = s > 730 && s < 1200;
    for (let f of motions) f(t);
    tunnelMats.forEach((m) => (m.uniforms.time.value = t));
    const fog = world.fog;
    fog.color.set(wet ? 0x1d8fc1 : pit ? 0x241725 : inside ? 0x776651 : s < 135 ? 0xc5d8ea : 0xffedce);
    world.background.copy(fog.color);
    fog.near = wet ? 30 : pit ? 32 : 66;
    fog.far = wet ? 106 : pit ? 123 : 205;
    hemi.intensity = pit ? 0.26 : wet ? 0.87 : 1.08;
    sun.intensity = pit ? 0.23 : wet ? 0.6 : 1.42;
    world.environmentIntensity = pit ? 0.27 : wet ? 0.48 : 0.63;
    R.shadowMap.enabled = quality !== "low" && !wet && !inside && !pit;
    sun.target.position.copy(pos(s + 23));
    sun.position.copy(sun.target.position).add(V(63, 70, -27));
    const burst = [...(game.events || []), ...(game.localEvents || [])]
      .reverse()
      .find(
        (e) =>
          e.player === me.id && t - e.t < 0.56 && ["jump", "land", "wall", "hit", "pad", "finish", "pickup", "dive"].includes(e.type),
      );
    sparks.forEach((o, i) => {
      o.visible = !!burst && !menu;
      if (!o.visible) return;
      let u = sat((t - burst.t) / 0.56),
        a = i * 2.4,
        r = u * ((i % 7) + 2);
      o.position.copy(pos(burst.z ?? s, (burst.x ?? x) + r * Math.sin(a), 0.4 + u * (1 - u) * ((i % 13) + 5) + lift(burst.z ?? s)));
      o.position.z += r * Math.cos(a);
      o.material =
        burst.type === "dive" || burst.type === "land"
          ? ice
          : burst.type === "finish"
            ? mat([0xff4758, 0xffcc23, 0x00ddff][i % 3])
            : amber;
      o.scale.setScalar((1 - u) * 0.24);
    });
    light.position.copy(pos(s + 6, Math.sin(t * 2) * 7, 8));
    light.color.set(wet ? 0x28faff : pit ? 0xff995d : 0xffefd6);
    light.intensity = pit ? 490 : wet ? 270 : 60;
    for (let a of racers.values()) a.g.visible = false;
    for (let r of game.racers) {
      if (menu && r !== me) continue;
      if (!menu && (Math.abs(r.z - s) > 150 || r.z < s - 6)) continue;
      let key = r.id + "-" + r.color;
      if (!racers.has(key)) {
        let g = put(world, new T.Group()),
          a = board(g, r.color),
          sh = shadow(g, 0, 0, 5, 5),
          shield = ball(g, bubbleMat, 0, 1.3, 0, 2.3),
          trails = [];
        for (let j of [-1, 1]) trails.push(ball(g, ice, j * 0.82, 0.33, -2, 0.15, 0.11, 2));
        a.traverse(cast);
        racers.set(key, { g, a, sh, shield, trails });
      }
      let { g, a, sh, shield, trails } = racers.get(key),
        z = menu ? s : r.z;
      g.visible = true;
      g.position.copy(pos(z, menu ? 0 : r.x));
      g.rotation.y = bearing(z) + (menu ? pi - 0.54 + 0.18 * Math.sin(t) : r.yaw + (r.spin || 0) * tau * 2);
      g.scale.setScalar(menu ? (portrait ? 1.04 : 2.12) : r.shrink > 0 ? 0.61 : 1);
      const jump = jumps.find(([a, b]) => z > a && z < b),
        h = menu ? 0.12 : r.y - base(z);
      a.position.y = h + 0.06 + 0.07 * Math.sin(6 * t);
      a.rotation.z = menu ? 0.06 * Math.sin(t * 2) : -0.52 * r.yaw;
      a.rotation.x = jump ? -tau * sat((z - jump[0]) / (jump[1] - jump[0])) : -(base(z + 1) - base(z)) * 0.54;
      a.rotation.order = "YXZ";
      a.rotation.y = jump ? 1.12 * Math.sin((tau * (z - jump[0])) / (jump[1] - jump[0])) : 0;
      if (jump) a.position.y += 1.6 * Math.sin((pi * (z - jump[0])) / (jump[1] - jump[0]));
      sh.visible = !jump;
      sh.position.y = 0.045 + (jump ? 0 : lift(z));
      shield.visible = r.shield > 0 || r.trap > 0 || r.inv > 0;
      shield.position.y = 1.3 + h;
      for (let o of trails) {
        o.visible = r.boost > 0 || r.drift;
        o.position.y = h + 0.38;
        o.scale.z = 2 + Math.sin(t * 28) * 0.6;
      }
    }
    for (let [i, g] of boxes.entries()) {
      let b = locations[i];
      g.visible = !!b && !menu && game.boxes[i]?.cd === 0 && b.z > s - 10 && b.z < s + 119;
      if (g.visible) {
        g.position.copy(pos(b.z, b.x, 1.57 + 0.24 * Math.sin(t * 4 + i)));
        g.rotation.y = bearing(b.z) + 0.32 * Math.sin(3 * t);
        g.rotation.z = 0.12 * Math.sin(i + t * 3);
      }
    }
    hazards.forEach((g, i) => {
      let h = game.hazards[i];
      g.visible = !!h && Number.isFinite(h.z) && Math.abs(h.z - s) < 120;
      if (g.visible) {
        let u = h.type === "waterbomb" ? sat(h.age / h.dur) : 1;
        let p = pos(h.z, h.x, h.y - base(h.z) + 0.75);
        if (u < 1) {
          p.lerp(pos(h.fromZ, h.fromX, h.fromY - base(h.fromZ)), 1 - u);
          p.y += u * (1 - u) * 29;
        }
        g.position.copy(p);
        g.scale.setScalar(h.type === "splash" ? 4 : h.type === "cloud" ? 2.5 : 1);
        g.children[0].material = mat(ITEMS[h.type]?.color || 0xff743a);
      }
    });
    bubbles.forEach((o, i) => {
      o.visible = wet || Math.abs(s - 135) < 6 || Math.abs(s - 885) < 6;
      if (o.visible) o.position.copy(pos(s - 7 + ((i * 13) % 60), Math.sin(i * 41) * 12, ((i * 13.3 + t * 5) % 22) - 2));
    });
    portal.visible = me.boost > 0 && !menu;
    portal.position.copy(pos(s, x, 3));
    portal.rotation.y = bearing(s);
    portal.children.forEach((o, i) =>
      o.position.set(Math.cos(i * 16) * 9, Math.sin(i * 16) * 7, ((i * 7 - ((t * 70) % 33) + 33) % 33) - 6),
    );
    cam.fov = (portrait ? 74 : 58) + (me.boost > 0 ? 7 : 0);
    if (menu) {
      cam.position.copy(pos(s - (portrait ? 11 : 13), portrait ? 0 : 4, portrait ? 6 : 5.2));
      cam.lookAt(pos(s, portrait ? 0 : cam.aspect < 1.5 ? 5.6 : 4.55, portrait ? -5.45 : 2.9));
    } else {
      let back = portrait ? 16 : 13,
        high = portrait ? 8 : 6.7;
      if (s > 68 && s < 137) high += 6 * Math.sin((pi * (s - 68)) / 69);
      if (s > 882 && s < 945) high += 6 * Math.sin((pi * (s - 882)) / 63);
      let h = lift(s);
      cam.position.copy(pos(s - back, x * 0.76, high + h * 0.68));
      cam.lookAt(pos(s + 7, x * 0.78, 1.2 + h * 0.69));
      cam.rotateZ(0.034 * Math.sin(s * 0.09) * (wet ? 2 : 0) - me.yaw * 0.052);
    }
    cam.updateProjectionMatrix();
    R.render(world, cam);
  }
  return {
    kind: "3D",
    build() {
      for (let a of racers.values()) {
        world.remove(a.g);
        a.g.traverse((o) => {
          if (o.geometry && ![cube, sphere, cylinder].includes(o.geometry)) o.geometry.dispose();
        });
        a.a.children[0].material.dispose();
      }
      racers.clear();
    },
    render,
    setQuality(v) {
      quality = v;
      lastW = 0;
    },
    get renderScale() {
      return scale;
    },
    setRenderScale(v) {
      scale = Math.max(0.6, Math.min(1, v));
      lastW = 0;
    },
  };
}
