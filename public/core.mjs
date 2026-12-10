import { KARTS, getKart, kartPhysics, kartSize } from "./karts.mjs?v=0.14.0";
// TURBO KART — shared race rules (no Three.js / DOM). Runs in browser (solo) and on the server (online).
// v0.2: 2x wider tracks, elevation, dash panels, jump ramps (+ gaps), KartRider-style item mode, start/instant boost.

export const G = 30; // gravity (units/s^2)
export const KART = { max: 34, boostMax: 50, accel: 17, boostAccel: 32, brake: 30, reverse: -7 };

// points: [x, z, y]. features: t = fraction of lap length.
//  boost: dash panel { lane: center (-1..1 of half width), span: fraction of full width, len }
//  jump:  ramp spanning whole road { len, h, gap? } — gap = missing road after the ramp (fall = respawn)
//  ice:   low-grip zone { t, len }
// ---------------------------------------------------------------- city maps (v0.13)
// Loops through real streets, in their real order and direction, scaled down for racing (1 unit ≈ 3 m).
// corners: [x(east), z(north), y(height)] — city blocks, rounded with short arcs so the streets stay straight.
// cross: positions (0..1 of a lap) of crossing streets · signs: overhead road signs.
function cityLoop(corners, r, step = 55) {
  const n = corners.length,
    C = corners;
  // per corner: incoming / outgoing directions, turn angle and tangent length of the circular fillet
  const info = C.map((P, i) => {
    const A = C[(i - 1 + n) % n],
      B = C[(i + 1) % n];
    const lin = Math.hypot(P[0] - A[0], P[1] - A[1]),
      lout = Math.hypot(B[0] - P[0], B[1] - P[1]);
    const din = [(P[0] - A[0]) / lin, (P[1] - A[1]) / lin],
      dout = [(B[0] - P[0]) / lout, (B[1] - P[1]) / lout];
    const phi = Math.acos(Math.max(-1, Math.min(1, din[0] * dout[0] + din[1] * dout[1]))),
      tanH = Math.tan(phi / 2);
    const tl = Math.min((P[3] ?? r) * tanH, lin * 0.42, lout * 0.42);
    return { P, din, dout, phi, tanH, tl, lout, cr: din[0] * dout[1] - din[1] * dout[0] };
  });
  const out = [];
  for (let i = 0; i < n; i++) {
    const { P, din, phi, tanH, tl, lout, cr } = info[i],
      B = C[(i + 1) % n],
      y = P[2] || 0;
    const R = tanH > 1e-4 ? tl / tanH : 0;
    if (R < 1e-3 || phi < 0.02) out.push([P[0], P[1], y]);
    else {
      // circular arc from the end of the incoming street to the start of the outgoing street
      const p1 = [P[0] - din[0] * tl, P[1] - din[1] * tl];
      const perp = cr > 0 ? [-din[1], din[0]] : [din[1], -din[0]];
      const O = [p1[0] + perp[0] * R, p1[1] + perp[1] * R];
      const v = [p1[0] - O[0], p1[1] - O[1]],
        k = Math.max(3, Math.ceil(phi / 0.18)),
        sg = cr > 0 ? 1 : -1;
      for (let j = 0; j <= k; j++) {
        const a = (sg * phi * j) / k,
          ca = Math.cos(a),
          sa = Math.sin(a);
        out.push([O[0] + v[0] * ca - v[1] * sa, O[1] + v[0] * sa + v[1] * ca, y]);
      }
    }
    // straight street to the next corner: intermediate points keep it straight
    const L = lout - tl - info[(i + 1) % n].tl,
      k = Math.floor(L / step);
    for (let j = 1; j <= k; j++) {
      const u = (tl + (L * j) / (k + 1)) / lout;
      out.push([P[0] + (B[0] - P[0]) * u, P[1] + (B[1] - P[1]) * u, y + ((B[2] || 0) - y) * u]);
    }
  }
  return out;
}
export const MAPS = [
  {
    id: "gangnam",
    sky: 0x9cc8ef, ground: 0x8e9496, road: 0x3b3f46, accent: 0x2f7dff,
    name: "강남대로",
    en: "GANGNAM-DAERO",
    level: "EASY",
    desc: "강남역 → 신논현 → 봉은사로 → 언주로 → 테헤란로",
    width: 30,
    grip: 1,
    points: cityLoop([[0, 0, 0], [-75, 310, 0], [200, 375, 0], [335, 150, 0]], 50),
    cross: [0, 0.13, 0.26, 0.38, 0.5, 0.62, 0.76, 0.88],
    signs: [
      { t: 0.05, text: "강남대로", sub: "↑ 신논현역 · 신사" },
      { t: 0.31, text: "봉은사로", sub: "→ 언주역 · 삼성동" },
      { t: 0.54, text: "언주로", sub: "↓ 역삼 · 도곡" },
      { t: 0.8, text: "테헤란로", sub: "← 역삼역 · 강남역" },
    ],
    features: [
      { type: "boost", t: 0.08, lane: 0, span: 0.4, len: 8 },
      { type: "boost", t: 0.45, lane: -0.35, span: 0.35, len: 8 },
      { type: "boost", t: 0.7, lane: 0.35, span: 0.35, len: 8 },
    ],
  },
  {
    id: "gangbyeon",
    sky: 0xf2c79a, ground: 0x6f9a52, road: 0x43464c, accent: 0x2fb8a0,
    name: "강변북로",
    en: "GANGBYEON EXPRESSWAY",
    level: "HARD",
    desc: "강변북로 → 한남대교 → 올림픽대로 → 반포대교, 한강을 한 바퀴",
    width: 28,
    grip: 1,
    points: cityLoop(
      [[0, 268, 2], [215, 296, 2, 60], [425, 282, 2], [462, 205, 4, 32], [474, 125, 7], [484, 40, 4], [436, -12, 2, 32], [215, -32, 2, 60], [30, -8, 2], [-12, 52, 4, 32], [-22, 130, 7], [-14, 212, 4]],
      42,
      60,
    ),
    river: { c: 128, half: 70, amp: 8, freq: 1 / 160 },
    cross: [],
    signs: [
      { t: 0.04, text: "강변북로", sub: "→ 한남대교 · 구리", green: true },
      { t: 0.3, text: "한남대교", sub: "↓ 강남 · 신사", green: true },
      { t: 0.5, text: "올림픽대로", sub: "← 반포 · 김포공항", green: true },
      { t: 0.8, text: "반포대교", sub: "↑ 용산 · 서울역", green: true },
    ],
    features: [
      { type: "boost", t: 0.12, lane: 0, span: 0.45, len: 8 },
      { type: "boost", t: 0.37, lane: 0, span: 0.45, len: 8 },
      { type: "boost", t: 0.6, lane: -0.35, span: 0.35, len: 8 },
      { type: "boost", t: 0.87, lane: 0, span: 0.45, len: 8 },
    ],
  },
  {
    id: "bongcheon",
    sky: 0xa8d0f2, ground: 0x7d9b5c, road: 0x3e4148, accent: 0xff8a3d,
    name: "봉천동 아파트길",
    en: "BONGCHEON HILLS",
    level: "NORMAL",
    desc: "남부순환로 → 서울대입구역 → 관악로 언덕 → 아파트 단지 골목",
    width: 22,
    grip: 1,
    points: cityLoop([[0, 0, 2], [380, 10, 0], [395, -210, 12], [300, -265, 17, 30], [205, -205, 21, 30], [115, -265, 23, 30], [25, -205, 15, 30], [-25, -100, 7]], 36, 50),
    cross: [0, 0.16, 0.3],
    signs: [
      { t: 0.06, text: "남부순환로", sub: "→ 서울대입구역 · 사당" },
      { t: 0.33, text: "관악로", sub: "↓ 서울대 · 봉천동" },
      { t: 0.62, text: "봉천로", sub: "← 아파트 단지" },
    ],
    features: [
      { type: "boost", t: 0.1, lane: 0, span: 0.45, len: 8 },
      { type: "boost", t: 0.4, lane: 0, span: 0.45, len: 8 },
      { type: "boost", t: 0.82, lane: 0, span: 0.45, len: 8 },
    ],
  },
  {
    id: "dsr",
    sky: 0x9fd0f5, ground: 0x7a9a68, road: 0x3d4047, accent: 0x1f5fb0,
    name: "삼성 DSR타워",
    en: "DSR TOWER",
    level: "NORMAL",
    desc: "삼성전자로 · 캠퍼스 순환도로 · DSR타워",
    width: 24,
    grip: 1,
    points: cityLoop([[0, 0, 0], [430, 0, 0], [470, 70, 0, 30], [450, 260, 0], [230, 330, 0, 70], [20, 270, 0], [-30, 80, 0, 30]], 40),
    cross: [0, 0.27],
    tower: [235, 205],
    signs: [
      { t: 0.08, text: "삼성전자로", sub: "→ 동탄 · 기흥" },
      { t: 0.45, text: "DSR타워", sub: "← 정문 · 연구동" },
      { t: 0.75, text: "캠퍼스 순환도로", sub: "↓ 주차장" },
    ],
    features: [
      { type: "boost", t: 0.1, lane: 0, span: 0.45, len: 8 },
      { type: "boost", t: 0.38, lane: 0.3, span: 0.35, len: 8 },
      { type: "boost", t: 0.66, lane: 0, span: 0.45, len: 8 },
      { type: "boost", t: 0.9, lane: -0.3, span: 0.35, len: 8 },
    ],
  },
];

export const ITEMS = {
  boost: { name: "부스터", icon: "🔥", color: "#ff8a2a", tip: "즉시 가속" },
  missile: { name: "미사일", icon: "🚀", color: "#ff4d5e", tip: "앞 카트 추적 · 공중으로 날림" },
  waterbomb: { name: "물폭탄", icon: "💧", color: "#3fc8ff", tip: "전방 트랙에 투척 · 물방울에 가둠" },
  waterfly: { name: "물파리", icon: "🦟", color: "#6be3ff", tip: "바로 앞 카트를 물방울에 가둠" },
  banana: { name: "바나나", icon: "🍌", color: "#ffd93d", tip: "뒤에 설치 · 밟으면 스핀" },
  magnet: { name: "자석", icon: "🧲", color: "#ff5f7a", tip: "앞 카트에게 끌려감" },
  lightning: { name: "번개", icon: "⚡", color: "#ffe14a", tip: "앞의 모든 카트 축소·감속" },
  cloud: { name: "먹구름", icon: "☁️", color: "#9aa7c7", tip: "뒤에 설치 · 시야 가림" },
  shield: { name: "실드", icon: "🛡️", color: "#73f5bc", tip: "공격 1회 방어" },
};

export const COLORS = [0x2fb8ff, 0xff4a5a, 0xffc634, 0x8a6bff, 0x3ddc84, 0xff74c4, 0xff8a3a, 0x7fe9f4];
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const wrap = (x, n) => ((x % n) + n) % n;
export const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const smooth = (t) => t * t * (3 - 2 * t);

export function makeTrack(id) {
  const map = MAPS.find((x) => x.id === id) || MAPS[0],
    p = map.points,
    nodes = [];
  let length = 0;
  const controlS = [];
  // centripetal Catmull-Rom (no cusps / self-loops), ~2.5 units per node
  for (let i = 0; i < p.length; i++) {
    const P0 = p[wrap(i - 1, p.length)],
      P1 = p[i],
      P2 = p[(i + 1) % p.length],
      P3 = p[(i + 2) % p.length];
    const k = (A, B) => Math.max(1e-4, Math.hypot(B[0] - A[0], B[1] - A[1]) ** 0.5);
    const t0 = 0,
      t1 = t0 + k(P0, P1),
      t2 = t1 + k(P1, P2),
      t3 = t2 + k(P2, P3);
    const segLen = Math.hypot(P2[0] - P1[0], P2[1] - P1[1]);
    const SEG = Math.max(10, Math.round(segLen / 2.5));
    controlS.push(length);
    for (let j = 0; j < SEG; j++) {
      const u = j / SEG,
        t = t1 + (t2 - t1) * u;
      const v = (c) => {
        const A1 = ((t1 - t) / (t1 - t0)) * P0[c] + ((t - t0) / (t1 - t0)) * P1[c];
        const A2 = ((t2 - t) / (t2 - t1)) * P1[c] + ((t - t1) / (t2 - t1)) * P2[c];
        const A3 = ((t3 - t) / (t3 - t2)) * P2[c] + ((t - t2) / (t3 - t2)) * P3[c];
        const B1 = ((t2 - t) / (t2 - t0)) * A1 + ((t - t0) / (t2 - t0)) * A2;
        const B2 = ((t3 - t) / (t3 - t1)) * A2 + ((t - t1) / (t3 - t1)) * A3;
        return ((t2 - t) / (t2 - t1)) * B1 + ((t - t1) / (t2 - t1)) * B2;
      };
      const x = v(0),
        z = v(1);
      // elevation uses smooth (non-overshooting) interpolation between control heights
      const y = (P1[2] || 0) + ((P2[2] || 0) - (P1[2] || 0)) * smooth(u);
      if (nodes.length) length += Math.hypot(x - nodes.at(-1).x, z - nodes.at(-1).z);
      nodes.push({ x, z, y, s: length });
    }
  }
  length += Math.hypot(nodes[0].x - nodes.at(-1).x, nodes[0].z - nodes.at(-1).z);
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[wrap(i - 1, nodes.length)],
      b = nodes[(i + 1) % nodes.length],
      l = Math.hypot(b.x - a.x, b.z - a.z);
    nodes[i].tx = (b.x - a.x) / l;
    nodes[i].tz = (b.z - a.z) / l;
  }
  const features = (map.features || []).map((f, i) => {
    const s0 = f.t * length;
    return { ...f, id: i, s0, s1: s0 + f.len, g0: s0 + f.len, g1: s0 + f.len + (f.gap || 0) };
  });
  // grid for fast projection
  const cell = 24,
    grid = new Map();
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i],
      key = `${Math.floor(n.x / cell)},${Math.floor(n.z / cell)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  }
  return { ...map, nodes, length, features, grid, cell, controlS };
}

function locate(track, s) {
  s = wrap(s, track.length);
  const ns = track.nodes;
  let lo = 0,
    hi = ns.length;
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1;
    if (ns[m].s <= s) lo = m;
    else hi = m;
  }
  const a = ns[lo],
    b = ns[(lo + 1) % ns.length],
    t = (s - a.s) / ((lo === ns.length - 1 ? track.length : b.s) - a.s);
  return { a, b, t, s };
}

export function at(track, s, lane = 0) {
  const { a, b, t, s: ws } = locate(track, s);
  let tx = a.tx + (b.tx - a.tx) * t,
    tz = a.tz + (b.tz - a.tz) * t;
  const n = Math.hypot(tx, tz);
  tx /= n;
  tz /= n;
  return { x: a.x + (b.x - a.x) * t + tz * lane, z: a.z + (b.z - a.z) * t - tx * lane, y: a.y + (b.y - a.y) * t, tx, tz, s: ws };
}

/** in-range test for wrapped track distance s within [s0, s1) */
export function inRange(track, s, s0, s1) {
  const d = wrap(s - s0, track.length);
  return d < s1 - s0;
}

/** surface under a point: { y, gap, ramp (0..1 along ramp), feature } */
export function ground(track, s, lane = 0) {
  const base = at(track, s).y;
  for (const f of track.features) {
    if (f.type === "jump") {
      if (inRange(track, s, f.s0, f.s1)) {
        const k = wrap(s - f.s0, track.length) / f.len;
        return { y: base + f.h * k, gap: false, ramp: k, feature: f };
      }
      if (f.gap && inRange(track, s, f.g0, f.g1)) return { y: base, gap: true, ramp: 0, feature: f };
    }
  }
  return { y: base, gap: false, ramp: 0, feature: null };
}

export function project(track, x, z) {
  let best = Infinity,
    out;
  const ns = track.nodes;
  const test = (i) => {
    const a = ns[i],
      b = ns[(i + 1) % ns.length],
      dx = b.x - a.x,
      dz = b.z - a.z,
      t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1),
      px = a.x + t * dx,
      pz = a.z + t * dz,
      dd = (x - px) ** 2 + (z - pz) ** 2;
    if (dd < best) {
      best = dd;
      const l = Math.hypot(dx, dz);
      out = {
        x: px,
        z: pz,
        y: a.y + (b.y - a.y) * t,
        tx: dx / l,
        tz: dz / l,
        s: wrap(a.s + t * l, track.length),
        lane: ((x - px) * dz - (z - pz) * dx) / l,
        dist: Math.sqrt(dd),
        i,
      };
    }
  };
  // grid search (2 rings) then fallback to full scan
  if (track.grid) {
    const cx = Math.floor(x / track.cell),
      cz = Math.floor(z / track.cell);
    for (let ring = 1; ring <= 3 && best === Infinity; ring++)
      for (let ix = cx - ring; ix <= cx + ring; ix++)
        for (let iz = cz - ring; iz <= cz + ring; iz++) {
          const list = track.grid.get(`${ix},${iz}`);
          if (list) for (const i of list) (test(i), test(wrap(i - 1, ns.length)));
        }
    if (best !== Infinity && Math.sqrt(best) < track.cell * 1.5) return out;
    best = Infinity;
  }
  for (let i = 0; i < ns.length; i++) test(i);
  return out;
}

const empty = () => ({ gas: 0, brake: 0, steer: 0, drift: false, use: 0, use2: 0, swap: 0, reset: 0, ib: 0 });
const BOT_NAMES = ["", "NEO", "MOMO", "BOLT", "LUNA", "JELLY", "KAI", "ROXY"];

export function createRace(mapId, humans = [{ id: "local", name: "PLAYER" }], count = 8, laps = 3, difficulty = "normal", seed = Date.now()) {
  const track = makeTrack(mapId);
  count = clamp(Math.max(count, humans.length), 1, 8);
  laps = clamp(laps, 1, 5);
  let rand = seed >>> 0 || 1;
  const random = () => {
    rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0;
    return rand / 4294967296;
  };
  const W = track.width;
  const racers = Array.from({ length: count }, (_, i) => {
    const h = humans[i],
      row = Math.floor(i / 4),
      col = i % 4,
      s = -7 - row * 9 - (col % 2) * 2.5,
      lane = (col - 1.5) * W * 0.22 + (row % 2 ? W * 0.11 : 0),
      p = at(track, s, lane),
      a = Math.atan2(p.tx, p.tz);
    const model = h ? getKart(h.kart) : KARTS[(i + (seed >>> 0) % KARTS.length) % KARTS.length];
    return {
      kart: model.id,
      id: h?.id || `bot${i}`,
      name: h?.name || BOT_NAMES[i] || `BOT ${i + 1}`,
      ai: !h,
      remote: !!h?.remote, // online guest: this kart is driven on its owner's device (owner-authoritative)
      color: model.color,
      x: p.x,
      z: p.z,
      y: p.y,
      vy: 0,
      air: false,
      yaw: a,
      heading: a,
      s: p.s,
      progress: s,
      speed: 0,
      items: [],
      boost: 0,
      boostKind: "",
      shield: 0,
      stun: 0,
      spin: 0,
      trap: 0,
      shrink: 0,
      ink: 0,
      magnet: 0,
      magnetTarget: null,
      inv: 0,
      fall: 0,
      drift: false,
      driftTime: 0,
      charge: 0,
      instant: 0,
      ibWindow: 0,
      finish: null,
      rank: i + 1,
      lap: 1,
      wrong: false,
      wrongT: 0,
      padCd: 0,
      onRamp: false,
      gasPrev: 0,
      steerPrev: 0,
      startDone: false,
      input: empty(),
      last: { use: 0, use2: 0, swap: 0, reset: 0, ib: 0 },
      aiClock: 0.5 + random() * 2,
      holdT: 0,
      skill: (difficulty === "easy" ? 0.84 : difficulty === "hard" ? 1.02 : 0.93) + random() * 0.07,
      lane: lane,
      laneTarget: lane,
      laneClock: 2 + random() * 3,
      wallCd: 0,
      kx: 0,
      kz: 0,
      damage: 0, // 0..99 — walls and crashes; at 99 top speed is 100 km/h
    };
  });
  // item box rows (5 across), avoiding ramps / gaps / pads
  const boxes = [];
  const rows = Math.max(5, Math.floor(track.length / 150));
  for (let row = 0; row < rows; row++) {
    let s = track.length * (0.09 + (0.84 * row) / Math.max(1, rows - 1));
    for (let guard = 0; guard < 20; guard++) {
      const clash =
        inRange(track, s, track.length - 45, track.length + 30) ||
        track.features.some((f) => f.type !== "ice" && inRange(track, s, f.s0 - 14, (f.gap ? f.g1 : f.s1) + 10));
      if (!clash) break;
      s += 8;
    }
    for (let j = -2; j <= 2; j++) {
      const p = at(track, s, j * W * 0.17);
      boxes.push({ id: boxes.length, x: p.x, z: p.z, y: p.y, cd: 0 });
    }
  }
  return {
    track,
    racers,
    boxes,
    hazards: [],
    events: [],
    time: -3.2,
    laps,
    phase: "countdown",
    winner: null,
    finishDeadline: null,
    random,
    seq: 0,
    seed,
  };
}

export function setInput(race, id, data) {
  const r = race.racers.find((x) => x.id === id && !x.ai);
  if (!r || !data) return;
  const n = (x, a, b) => (typeof x === "number" && Number.isFinite(x) ? clamp(x, a, b) : 0);
  r.input = {
    gas: n(data.gas, 0, 1),
    brake: n(data.brake, 0, 1),
    steer: n(data.steer, -1, 1),
    drift: !!data.drift,
    use: n(data.use, 0, 1e9),
    use2: n(data.use2, 0, 1e9),
    swap: n(data.swap, 0, 1e9),
    reset: n(data.reset, 0, 1e9),
    ib: n(data.ib, 0, 1e9), // 순간부스터 button presses (phone)
  };
}

function emit(g, type, r, extra = {}) {
  g.events.push({ id: ++g.seq, type, player: r?.id, t: g.time, ...extra });
  if (g.events.length > 140) g.events.shift();
}

const alive = (r) => r.finish === null && r.fall <= 0;
/** is kart r within rad of (x,z)? Remote karts can move several units between network packets,
 *  so for them the whole path since the last step is checked (no tunnelling through bananas / boxes). */
function near(r, x, z, rad) {
  if (!r.remote || r.px === undefined) return Math.hypot(r.x - x, r.z - z) < rad;
  const dx = r.x - r.px,
    dz = r.z - r.pz,
    L = dx * dx + dz * dz,
    t = L > 0 ? clamp(((x - r.px) * dx + (z - r.pz) * dz) / L, 0, 1) : 0;
  return Math.hypot(r.px + dx * t - x, r.pz + dz * t - z) < rad;
}

function hit(g, r, type, src) {
  if (!alive(r) || r.inv > 0) return false;
  if (r.shield > 0) {
    r.shield = 0;
    r.inv = 0.5;
    emit(g, "block", r, { x: r.x, y: r.y, z: r.z, by: src?.id });
    sendFx(g, r, { k: "block" }, ["shield", "inv"]);
    return false;
  }
  hitEffect(r, type);
  emit(g, "hit", r, { kind: type, x: r.x, y: r.y, z: r.z, by: src?.id });
  sendFx(g, r, { k: "hit", type }, ["inv", "boost", "magnet", "stun", "spin", "trap", "shrink", "ink", "damage"]);
  return true;
}
function hitEffect(r, type) {
  addDamage(r, 2); // items barely dent the car
  const recovery = kartPhysics(r.kart).recovery;
  r.inv = 0.9;
  r.boost = 0;
  r.magnet = 0;
  r.drift = false;
  if (type === "spin") {
    r.stun = Math.max(r.stun, 1.15 / recovery);
    r.spin = 1.15 / recovery;
    r.speed *= 0.35;
  } else if (type === "launch") {
    r.stun = Math.max(r.stun, 1.55 / recovery);
    r.spin = 1.55 / recovery;
    r.speed *= 0.25;
    r.air = true;
    r.vy = 10.5 / Math.sqrt(recovery);
  } else if (type === "trap") {
    r.trap = 1.9 / recovery;
    r.stun = 0;
  } else if (type === "shrink") {
    r.shrink = 3.4 / recovery;
    r.speed *= 0.55;
  } else if (type === "ink") {
    r.ink = 3.6 / recovery;
  }
}

// ------------------------------------------------------------------ owner-authoritative karts (online)
// A guest's kart is simulated on the guest's own device. The host:
//   · receives its state ~30×/s and follows it smoothly (dead reckoning between packets),
//   · keeps the world: item boxes, inventory, hazards, AI, laps, finish and ranking,
//   · sends effects (hits, shield blocks, item self-effects) to the owner, who applies them.
export const STATE_NUM = ["x", "z", "y", "vy", "yaw", "heading", "s", "progress", "speed", "boost", "shield", "stun", "spin", "trap", "shrink", "ink", "magnet", "charge", "instant", "fall", "inv", "damage"];
const KINEMATIC = new Set(["x", "z", "y", "vy", "yaw", "heading", "s", "progress", "speed"]);
const r3 = (v) => Math.round(v * 1000) / 1000;
/** compact state of an owned kart (sent by its owner) */
export function stateOf(r) {
  return [...STATE_NUM.map((k) => r3(r[k] || 0)), (r.air ? 1 : 0) | (r.drift ? 2 : 0) | (r.wrong ? 4 : 0), r.boostKind || "", r.magnetTarget || ""];
}
/** host: a state packet arrived for a remote kart. lag = estimated one-way delay in seconds */
export function remoteState(g, id, a, lag = 0.05) {
  const r = g.racers.find((x) => x.id === id && x.remote);
  if (!r || !Array.isArray(a) || a.length < STATE_NUM.length + 3) return;
  const st = {};
  for (let i = 0; i < STATE_NUM.length; i++) {
    const v = a[i];
    if (typeof v !== "number" || !Number.isFinite(v)) return;
    st[STATE_NUM[i]] = v;
  }
  const f = a[STATE_NUM.length];
  st.air = !!(f & 1);
  st.drift = !!(f & 2);
  st.wrong = !!(f & 4);
  st.boostKind = String(a[STATE_NUM.length + 1] || "").slice(0, 10);
  st.magnetTarget = a[STATE_NUM.length + 2] ? String(a[STATE_NUM.length + 2]).slice(0, 40) : null;
  r.net = { st, lag: clamp(+lag || 0, 0, 0.3), fresh: true };
}
/** owner: apply an effect the host decided (no event here — the host's event arrives for sounds/toasts) */
export function applyFx(g, r, fx) {
  if (!fx || !r) return;
  if (fx.k === "hit") hitEffect(r, fx.type);
  else if (fx.k === "block") {
    r.shield = 0;
    r.inv = 0.5;
  } else if (fx.k === "boost") {
    r.boost = Math.max(r.boost, +fx.v || 0);
    if (fx.kind === "start" || fx.kind === "item" || !r.boostKind || r.boostKind === "instant") r.boostKind = fx.kind || "item";
  } else if (fx.k === "shield") r.shield = +fx.v || 0;
  else if (fx.k === "magnet") {
    r.magnet = +fx.v || 0;
    r.magnetTarget = fx.target || null;
  }
}
function sendFx(g, r, fx, keys) {
  if (!r.remote) return;
  (g.fxOut ||= []).push({ to: r.id, ...fx });
  // ignore the owner's (older) values for these fields until the effect has reached the owner
  const active = g.time < (r.holdUntil || 0);
  r.holdKeys = new Set([...(active ? r.holdKeys : []), ...keys]);
  r.holdUntil = g.time + 0.3 + 2 * (r.net?.lag ?? 0.08);
}
/** host: the owner's drift gauge filled → a booster item (inventory lives on the host) */
export function grantGauge(g, id) {
  const r = g.racers.find((x) => x.id === id && x.remote);
  if (!r || r.finish !== null || r.items.length >= 2) return;
  r.items.push("boost");
  emit(g, "pickup", r, { item: "boost", gauge: true });
}
/** host: movement events that happened on the owner's device (jump, pad, wall…) → everyone else */
const RELAY = new Set(["jump", "land", "pad", "wall", "instant", "respawn", "reset", "fall", "escape", "bump"]);
export function relayEvents(g, id, list) {
  const r = g.racers.find((x) => x.id === id && x.remote);
  if (!r || !Array.isArray(list)) return;
  for (const e of list.slice(0, 12)) {
    if (!e || !RELAY.has(e.type)) continue;
    const extra = {};
    for (const k of ["x", "y", "z", "power", "speed"]) if (typeof e[k] === "number" && Number.isFinite(e[k])) extra[k] = e[k];
    emit(g, e.type, r, { ...extra, relay: 1 });
  }
}
function remoteStep(g, r, dt) {
  const T = g.track;
  r.px = r.x;
  r.pz = r.z;
  for (const k of ["boost", "shield", "stun", "spin", "shrink", "ink", "magnet", "inv", "instant", "trap"]) r[k] = Math.max(0, r[k] - dt);
  if (r.boost === 0) r.boostKind = "";
  // item commands (inventory is the host's)
  const i = r.input;
  for (const k of ["use", "use2", "swap"])
    if (i[k] !== r.last[k]) {
      r.last[k] = i[k];
      if (k === "swap") {
        if (r.items.length === 2) {
          r.items.reverse();
          emit(g, "swap", r);
        }
      } else if (!useItem(g, r, k === "use" ? 0 : 1)) emit(g, "noitem", r, { slot: k === "use" ? 0 : 1 });
    }
  r.last.reset = i.reset;
  // follow the owner's state
  const n = r.net;
  if (n?.fresh) {
    n.fresh = false;
    const hold = g.time < (r.holdUntil || 0) ? r.holdKeys : null;
    const st = n.st;
    for (const k of STATE_NUM) if (!KINEMATIC.has(k) && !hold?.has(k)) r[k] = st[k];
    for (const k of ["drift", "wrong", "boostKind", "magnetTarget"]) if (!hold?.has(k)) r[k] = st[k];
    // dead-reckoning model: the owner's kart, advanced to "now"
    const d = { x: st.x, z: st.z, y: st.y, vy: st.vy, yaw: st.yaw, heading: st.heading, progress: st.progress, speed: st.speed, air: st.air };
    advance(T, d, n.lag, st.trap > 0 || st.fall > 0);
    const far = Math.hypot(d.x - r.x, d.z - r.z) > 8 || Math.abs(d.y - r.y) > 6;
    r.dr = d;
    if (far || !r.netStarted) {
      const teleport = !r.netStarted || Math.hypot(d.x - r.x, d.z - r.z) > 25; // respawn / reset: not a path
      r.netStarted = true;
      Object.assign(r, { x: d.x, z: d.z, y: d.y, vy: d.vy, yaw: d.yaw, heading: d.heading, progress: d.progress, speed: d.speed, air: d.air });
      if (teleport) {
        r.px = r.x;
        r.pz = r.z;
      }
    }
  }
  const d = r.dr;
  if (d) {
    advance(T, d, dt, r.trap > 0 || r.fall > 0);
    const k = Math.min(1, dt * 14);
    r.x += (d.x - r.x) * k;
    r.z += (d.z - r.z) * k;
    r.y += (d.y - r.y) * k;
    r.yaw += angleDiff(d.yaw, r.yaw) * k;
    r.heading += angleDiff(d.heading, r.heading) * k;
    r.progress += (d.progress - r.progress) * k;
    r.speed = d.speed;
    r.vy = d.vy;
    r.air = d.air;
  }
  r.s = project(T, r.x, r.z).s;
  if (r.fall > 0) return;
  lapAndBoxes(g, r);
}
/** move a kart model forward in time (straight line + gravity) */
function advance(T, d, dt, frozen) {
  if (dt <= 0) return;
  if (!frozen) {
    d.x += Math.sin(d.heading) * d.speed * dt;
    d.z += Math.cos(d.heading) * d.speed * dt;
    d.progress += d.speed * dt;
  }
  if (d.air) {
    d.vy -= G * dt;
    d.y += d.vy * dt;
    const gr = ground(T, project(T, d.x, d.z).s);
    if (!gr.gap && d.y <= gr.y) {
      d.y = gr.y;
      d.vy = 0;
      d.air = false;
    }
  }
}
/** laps, item boxes and finish line — shared by local and remote karts */
function lapAndBoxes(g, r) {
  const T = g.track;
  const lap = clamp(Math.floor(Math.max(0, r.progress) / T.length) + 1, 1, g.laps);
  if (lap > r.lap) {
    r.lap = lap;
    emit(g, "lap", r, { lap, final: lap === g.laps });
  }
  for (const b of g.boxes)
    if (b.cd === 0 && Math.abs(r.y - b.y) < 3.5 && near(r, b.x, b.z, 2.4)) {
      b.cd = 3;
      if (r.items.length >= 2) {
        emit(g, "boxbreak", r, { box: b.id, x: b.x, y: b.y, z: b.z });
        continue;
      }
      const it = rollItem(g, r);
      r.items.push(it);
      emit(g, "pickup", r, { item: it, box: b.id, x: b.x, y: b.y, z: b.z });
    }
  if (r.progress >= T.length * g.laps) {
    r.finish = g.time;
    r.boost = 0;
    emit(g, "finish", r);
    if (!g.winner) {
      g.winner = r.id;
      g.finishDeadline = g.time + 25;
    }
  }
}

function ahead(g, r, range = 1e9) {
  return g.racers
    .filter((o) => o.id !== r.id && alive(o) && o.progress > r.progress && o.progress - r.progress < range)
    .sort((a, b) => a.progress - b.progress);
}
function behind(g, r, range) {
  return g.racers.filter((o) => o.id !== r.id && alive(o) && o.progress < r.progress && r.progress - o.progress < range);
}

// slot: 0 = 1번 아이템, 1 = 2번 아이템
function useItem(g, r, slot = 0) {
  const it = r.items[slot];
  if (!it) return false;
  r.items.splice(slot, 1);
  const back = (d) => ({ x: r.x - Math.sin(r.heading) * d, z: r.z - Math.cos(r.heading) * d });
  emit(g, "use", r, { item: it, slot, x: r.x, y: r.y, z: r.z });
  if (it === "boost") {
    r.boost = Math.max(r.boost, 2.6);
    r.boostKind = "item";
    sendFx(g, r, { k: "boost", v: 2.6, kind: "item" }, ["boost", "boostKind"]);
  } else if (it === "shield") {
    r.shield = 6.5;
    sendFx(g, r, { k: "shield", v: 6.5 }, ["shield"]);
  }
  else if (it === "banana" || it === "cloud") {
    const p = back(it === "cloud" ? 5 : 3.2),
      gy = ground(g.track, project(g.track, p.x, p.z).s).y;
    g.hazards.push({ id: ++g.seq, type: it, owner: r.id, x: p.x, z: p.z, y: gy, ttl: it === "cloud" ? 14 : 30, age: 0 });
  } else if (it === "waterbomb") {
    const p = at(g.track, r.s + 52, 0);
    g.hazards.push({ id: ++g.seq, type: "waterbomb", owner: r.id, fromX: r.x, fromY: r.y + 1, fromZ: r.z, x: p.x, y: p.y, z: p.z, ttl: 1.05, dur: 1.05, age: 0 });
  } else if (it === "missile" || it === "waterfly") {
    const list = ahead(g, r, it === "missile" ? 150 : 1e9);
    const target = it === "waterfly" ? list[0] : list[0];
    const p = project(g.track, r.x, r.z);
    g.hazards.push({
      id: ++g.seq,
      type: it,
      owner: r.id,
      x: r.x + Math.sin(r.heading) * 2,
      z: r.z + Math.cos(r.heading) * 2,
      y: r.y + 1,
      dir: r.heading,
      speed: it === "missile" ? 80 : 64,
      s: p.s + 2,
      lane: p.lane,
      target: target ? target.id : null,
      ttl: it === "missile" ? 4.5 : 7,
      age: 0,
    });
  } else if (it === "magnet") {
    const t = ahead(g, r, 130)[0];
    if (t) {
      r.magnet = 2.8;
      r.magnetTarget = t.id;
      sendFx(g, r, { k: "magnet", v: 2.8, target: t.id }, ["magnet", "magnetTarget"]);
    } else {
      r.boost = Math.max(r.boost, 1.2);
      r.boostKind = "item";
      sendFx(g, r, { k: "boost", v: 1.2, kind: "item" }, ["boost", "boostKind"]);
    }
  } else if (it === "lightning") {
    for (const o of ahead(g, r)) hit(g, o, "shrink", r);
    emit(g, "lightning", r, {});
  }
  return true;
}

function respawn(g, r, s) {
  const p = at(g.track, s);
  const delta = wrap(p.s - r.s + g.track.length / 2, g.track.length) - g.track.length / 2;
  r.progress += delta;
  r.x = p.x;
  r.z = p.z;
  r.y = ground(g.track, p.s).y;
  r.vy = 0;
  r.air = false;
  r.yaw = r.heading = Math.atan2(p.tx, p.tz);
  r.s = p.s;
  r.fall = 0;
  r.drift = false;
  r.onRamp = false;
  emit(g, "respawn", r, { x: r.x, y: r.y, z: r.z });
}

function resetKart(g, r) {
  let s = r.s;
  for (const f of g.track.features) if (f.type === "jump" && f.gap && inRange(g.track, s, f.s0 - 6, f.g1)) s = f.g1 + 4;
  respawn(g, r, s);
  r.speed = 0;
  r.stun = 0.35;
  emit(g, "reset", r);
}

function bot(g, r, dt) {
  const T = g.track;
  // lane planning: drift around, aim for upcoming dash panels
  r.laneClock -= dt;
  if (r.laneClock <= 0) {
    r.laneClock = 2 + g.random() * 4;
    r.laneTarget = (g.random() - 0.5) * T.width * 0.5;
  }
  for (const f of T.features)
    if (f.type === "boost") {
      const d = wrap(f.s0 - r.s, T.length);
      if (d > 4 && d < 55 && r.skill > 0.88) r.laneTarget = laneOf(T, f);
    }
  r.lane += clamp(r.laneTarget - r.lane, -dt * 6, dt * 6);
  const look = clamp(9 + r.speed * 0.45, 10, 26),
    p = at(T, r.s + look, r.lane),
    want = Math.atan2(p.x - r.x, p.z - r.z),
    err = angleDiff(want, r.yaw),
    future = at(T, r.s + 28);
  const turn = Math.abs(angleDiff(Math.atan2(future.tx, future.tz), r.yaw));
  // items
  r.aiClock -= dt;
  if (r.items.length) r.holdT += dt;
  if (r.items.length && r.aiClock <= 0 && r.air === false && r.trap <= 0) {
    r.aiClock = 0.35 + g.random() * 0.5;
    const it = r.items[0];
    const front = ahead(g, r, 140);
    const rear = behind(g, r, 30);
    let use = false;
    if (it === "boost") use = turn < 0.45;
    else if (it === "missile") use = front.length > 0 && front[0].progress - r.progress < 130;
    else if (it === "waterfly" || it === "lightning") use = front.length > 0;
    else if (it === "magnet") use = front.length > 0 && front[0].progress - r.progress > 12;
    else if (it === "waterbomb") use = front.some((o) => o.progress - r.progress > 25 && o.progress - r.progress < 80);
    else if (it === "banana" || it === "cloud") use = rear.length > 0;
    else if (it === "shield") use = r.holdT > 3 + g.random() * 5;
    if (r.holdT > 11) use = true;
    if (use && g.random() < 0.85) {
      useItem(g, r);
      r.holdT = 0;
    }
  }
  const noise = r.ink > 0 ? Math.sin(g.time * 5 + r.skill * 40) * 0.5 : 0;
  return {
    gas: 1,
    brake: turn > 1.15 && r.speed > 24 ? 0.45 : 0,
    steer: clamp(err * 2.6 + noise, -1, 1),
    drift: turn > 0.5 && Math.abs(err) > 0.14 && r.speed > 18,
  };
}
function laneOf(T, f) {
  return (f.lane || 0) * (T.width / 2);
}

// ---- damage: 0..99. Top speed falls linearly to 100 km/h at 99 (speed × 6.4 = km/h)
export const DAMAGE_MAX = 99;
const DAMAGED_TOP = 100 / 6.4; // 100 km/h in game units
export const damageFactor = (d) => 1 - (clamp(d || 0, 0, DAMAGE_MAX) / DAMAGE_MAX) * (1 - DAMAGED_TOP / KART.max);
function addDamage(r, v) {
  if (v > 0) r.damage = Math.min(DAMAGE_MAX, (r.damage || 0) + v);
}
/** world velocity of a car (forward speed + knock-back slide) */
function velocity(r) {
  return { x: Math.sin(r.heading) * r.speed + (r.kx || 0), z: Math.cos(r.heading) * r.speed + (r.kz || 0) };
}
/** apply a velocity change from a collision: forward part → speed, sideways part → knock-back, plus a little spin */
function knock(r, dvx, dvz, ax, az) {
  const fx = Math.sin(r.heading),
    fz = Math.cos(r.heading);
  const along = dvx * fx + dvz * fz;
  r.speed = clamp(r.speed + along, KART.reverse, KART.boostMax);
  r.kx = (r.kx || 0) + (dvx - along * fx) * 1.15;
  r.kz = (r.kz || 0) + (dvz - along * fz) * 1.15;
  // torque: contact ahead of / behind the centre turns the car
  const arm = ax * fx + az * fz;
  const spin = clamp(((arm * (dvx * fz - dvz * fx)) / 4.5) * 0.06, -0.3, 0.3);
  r.yaw += spin;
  r.heading += spin * 0.7;
}
/** separating-axis test of two car boxes. Returns contact normal (from o to r) and depth, or null */
function carContact(r, o) {
  const [wr, lr] = kartSize(r.kart),
    [wo, lo] = kartSize(o.kart);
  const dx = r.x - o.x,
    dz = r.z - o.z;
  if (dx * dx + dz * dz > ((lr + lo) / 2) ** 2 + 1) return null;
  const A = [
    [Math.sin(r.heading), Math.cos(r.heading)],
    [Math.cos(r.heading), -Math.sin(r.heading)],
    [Math.sin(o.heading), Math.cos(o.heading)],
    [Math.cos(o.heading), -Math.sin(o.heading)],
  ];
  // half extents: [along own forward, along own right]
  const ext = (fwd, rgt, hl, hw, ax) => Math.abs(ax[0] * fwd[0] + ax[1] * fwd[1]) * hl + Math.abs(ax[0] * rgt[0] + ax[1] * rgt[1]) * hw;
  let best = null;
  for (const ax of A) {
    const sep = dx * ax[0] + dz * ax[1];
    const overlap = ext(A[0], A[1], lr / 2, wr / 2, ax) + ext(A[2], A[3], lo / 2, wo / 2, ax) - Math.abs(sep);
    if (overlap <= 0) return null;
    if (!best || overlap < best.depth) best = { depth: overlap, nx: sep < 0 ? -ax[0] : ax[0], nz: sep < 0 ? -ax[1] : ax[1] };
  }
  return best;
}
export function step(g, dt) {
  if (g.phase === "results") return;
  g.time += dt;
  const T = g.track,
    W = T.width;
  // ---- countdown: only edge tracking (start boost) ----
  if (g.time < 0) {
    for (const r of g.racers) {
      if (r.ai) continue;
      const i = r.input;
      for (const k of ["use", "use2", "swap", "reset"]) r.last[k] = i[k];
      if (i.gas && !r.gasPrev && g.time > -0.32 && !r.startDone) r.startPending = true;
      if (i.gas && !r.gasPrev && g.time <= -0.32) r.startDone = true; // too early → no start boost
      r.gasPrev = i.gas;
    }
    return;
  }
  if (g.phase === "countdown") {
    g.phase = "racing";
    for (const r of g.racers) {
      if (r.ai && g.random() < (r.skill - 0.75) * 2.2) r.startPending = true;
      if (r.startPending && !r.startDone) {
        r.boost = 1.6;
        r.boostKind = "start";
        emit(g, "startboost", r);
        sendFx(g, r, { k: "boost", v: 1.6, kind: "start" }, ["boost", "boostKind"]);
      }
      r.startDone = true;
    }
  }
  for (const b of g.boxes) b.cd = Math.max(0, b.cd - dt);
  const lead = Math.max(...g.racers.map((r) => (r.finish === null ? r.progress : -1e9)));
  for (const r of g.racers) {
    if (r.ghost) continue; // another player's kart shown on an owner's device: moved by the network, not here
    if (r.finish !== null) {
      r.speed = Math.max(0, r.speed - dt * 14);
      r.x += Math.sin(r.heading) * r.speed * dt;
      r.z += Math.cos(r.heading) * r.speed * dt;
      continue;
    }
    if (r.remote) {
      remoteStep(g, r, dt);
      continue;
    }
    for (const k of ["boost", "shield", "stun", "spin", "shrink", "ink", "magnet", "inv", "padCd", "wallCd", "instant", "ibWindow"])
      r[k] = Math.max(0, r[k] - dt);
    if (r.boost === 0) r.boostKind = "";
    // ---- falling into a gap ----
    if (r.fall > 0) {
      r.fall -= dt;
      r.vy -= G * dt;
      r.y += r.vy * dt;
      r.speed *= Math.exp(-dt * 1.5);
      r.x += Math.sin(r.heading) * r.speed * dt;
      r.z += Math.cos(r.heading) * r.speed * dt;
      if (r.fall <= 0) {
        const f = r.fallFeature;
        respawn(g, r, f ? f.g1 + 5 : r.s + 10);
        r.speed = 12;
        r.stun = 0.25;
      }
      continue;
    }
    const spec = kartPhysics(r.kart);
    const i = r.ai ? bot(g, r, dt) : r.input;
    if (!r.ai) {
      for (const k of ["use", "use2", "swap", "reset"])
        if (i[k] !== r.last[k]) {
          r.last[k] = i[k];
          if (k === "use" || k === "use2") {
            const slot = k === "use" ? 0 : 1;
            if (!useItem(g, r, slot)) emit(g, "noitem", r, { slot });
          }
          if (k === "swap" && r.items.length === 2) {
            r.items.reverse();
            emit(g, "swap", r);
          }
          if (k === "reset") resetKart(g, r);
        }
    }
    // trapped in water bubble — mash left/right to escape faster
    if (r.trap > 0) {
      const sgn = Math.sign(i.steer);
      if (sgn && sgn !== Math.sign(r.steerPrev)) r.trap -= r.ai ? 0.05 : 0.12;
      r.trap -= dt;
      if (r.trap <= 0) {
        r.trap = 0;
        r.inv = 0.6;
        emit(g, "escape", r, { x: r.x, y: r.y, z: r.z });
      }
    }
    r.steerPrev = i.steer;
    const locked = r.stun > 0 || r.trap > 0;
    const gasEdge = i.gas && !r.gasPrev;
    // 순간부스터: PC = press ↑ again after a drift, phone = BOOST button. Never automatic.
    const ibPress = (i.ib || 0) !== (r.last.ib || 0);
    r.last.ib = i.ib || 0;
    r.gasPrev = i.gas;
    // ---- drift / gauge / instant boost ----
    const wantDrift = !!i.drift && Math.abs(i.steer) > 0.12 && r.speed > 10 && !locked && !r.air;
    if (r.drift && !wantDrift) {
      if (r.driftTime > 0.35) r.ibWindow = 0.5; // 순간부스터 timing window opens
      r.driftTime = 0;
      if (r.ai && r.ibWindow > 0 && g.random() < (r.skill - 0.8) * 2.5) r.pendingIB = true;
    }
    if ((gasEdge || ibPress || r.pendingIB) && r.ibWindow > 0 && !locked) {
      r.ibWindow = 0;
      r.pendingIB = false;
      r.instant = 0.75;
      r.boost = Math.max(r.boost, 0.75);
      if (!r.boostKind || r.boostKind === "instant") r.boostKind = "instant";
      emit(g, "instant", r);
    }
    if (!r.ibWindow) r.pendingIB = false;
    r.drift = wantDrift;
    if (wantDrift) {
      r.driftTime += dt;
      r.charge = clamp(r.charge + dt * 0.26 * spec.charge * Math.abs(i.steer) * clamp(r.speed / KART.max, 0, 1.2), 0, 1);
    }
    // full drift gauge → booster item right away (or as soon as an item slot frees up), gauge back to empty
    if (r.charge >= 1 && r.items.length < 2) {
      r.items.push("boost");
      r.charge = 0;
      emit(g, "pickup", r, { item: "boost", gauge: true });
    }
    // ---- longitudinal ----
    const behindLead = clamp((lead - r.progress) / 360, 0, 1);
    const catchup = 1 + behindLead * 0.08;
    const shrinkK = r.shrink > 0 ? 0.62 : 1;
    const skill = r.ai ? r.skill : 1;
    let max = (r.boost > 0 ? KART.boostMax : KART.max * catchup) * shrinkK * skill * spec.speed * damageFactor(r.damage);
    if (r.magnet > 0) max = Math.max(max, 47 * skill);
    const gas = locked ? 0 : i.gas,
      brake = r.stun > 0 ? 0.6 : locked ? 0 : i.brake;
    if (r.trap > 0) r.speed *= Math.exp(-dt * 7);
    else if (r.air) r.speed -= dt * (0.6 + r.speed * 0.01);
    else if (!gas && !brake) {
      const drag = dt * (2 + Math.abs(r.speed) * 0.08);
      r.speed = Math.sign(r.speed) * Math.max(0, Math.abs(r.speed) - drag);
    } else {
      const acc = gas * (r.boost > 0 || r.magnet > 0 ? KART.boostAccel * spec.accel : KART.accel * spec.accel * (1 - (r.speed / max) * 0.55)) - brake * KART.brake - (r.drift ? 1.6 : 0) - 0.8;
      r.speed = clamp(r.speed + dt * acc, KART.reverse, Math.max(max, r.speed - dt * 22));
      if (r.speed > max) r.speed = Math.max(max, r.speed - dt * 22);
    }
    if (r.stun > 0 || r.trap > 0) r.speed = Math.max(0, r.speed);
    // ---- steering ----
    const steer = locked ? 0 : i.steer * (r.speed < 0 ? -1 : 1);
    const turnRate = (r.drift ? 2.45 : 1.85) * clamp(Math.abs(r.speed) / 9, 0, 1) * (r.air ? 0.35 : 1) * spec.handling;
    r.yaw += steer * turnRate * dt;
    // surface grip (map + ice zones)
    let grip = T.grip;
    for (const f of T.features) if (f.type === "ice" && inRange(T, r.s, f.s0, f.s1)) grip *= 0.65;
    const follow = r.air ? 0.4 : r.drift ? 2.6 * (0.6 + grip * 0.4) : 11 * grip * grip;
    r.heading += angleDiff(r.yaw, r.heading) * Math.min(1, follow * dt);
    // magnet pull
    if (r.magnet > 0) {
      const t = g.racers.find((o) => o.id === r.magnetTarget && alive(o));
      if (!t || t.progress < r.progress) r.magnet = 0;
      else {
        const dir = Math.atan2(t.x - r.x, t.z - r.z);
        r.heading += angleDiff(dir, r.heading) * Math.min(1, dt * 3);
        r.yaw += angleDiff(dir, r.yaw) * Math.min(1, dt * 3);
        if (Math.hypot(t.x - r.x, t.z - r.z) < 4.5) {
          r.magnet = 0;
          r.boost = Math.max(r.boost, 0.6);
          r.boostKind = "item";
        }
      }
    }
    r.x += Math.sin(r.heading) * r.speed * dt;
    r.z += Math.cos(r.heading) * r.speed * dt;
    // knock-back from car collisions (sideways slide), fades out quickly
    if (r.kx || r.kz) {
      r.x += r.kx * dt;
      r.z += r.kz * dt;
      const f = Math.exp(-dt * 4.5);
      r.kx *= f;
      r.kz *= f;
      if (Math.abs(r.kx) + Math.abs(r.kz) < 0.05) r.kx = r.kz = 0;
    }
    // ---- walls ----
    let p = project(T, r.x, r.z);
    const edge = W / 2 - 0.9;
    if (p.dist > edge) {
      const sign = Math.sign(p.lane) || 1;
      r.x = p.x + p.tz * edge * sign;
      r.z = p.z - p.tx * edge * sign;
      const tang = Math.atan2(p.tx, p.tz) + (Math.abs(angleDiff(r.heading, Math.atan2(p.tx, p.tz))) > Math.PI / 2 ? Math.PI : 0);
      const impact = Math.abs(Math.sin(angleDiff(r.heading, tang)));
      if (r.wallCd === 0 && impact > 0.12) {
        // a straight hit at full speed ≈ +19 damage, a light scrape ≈ +1; heavier cars are sturdier
        addDamage(r, (impact ** 1.5 * Math.abs(r.speed) * 0.55) / Math.sqrt(spec.mass));
        r.speed *= 1 - clamp(impact * 0.7 / Math.sqrt(spec.mass), 0.05, 0.6);
        r.wallCd = 0.35;
        emit(g, "wall", r, { x: r.x, y: r.y, z: r.z, power: impact });
      }
      r.heading += angleDiff(tang, r.heading) * Math.min(1, dt * 6);
      r.yaw += angleDiff(tang, r.yaw) * Math.min(1, dt * 3);
      p = project(T, r.x, r.z);
    }
    // ---- progress & lap ----
    const delta = wrap(p.s - r.s + T.length / 2, T.length) - T.length / 2;
    if (Math.abs(delta) < Math.max(10, Math.abs(r.speed) * dt * 4)) r.progress += delta;
    r.s = p.s;
    // wrong way
    const tangent = Math.atan2(p.tx, p.tz);
    r.wrongT = Math.abs(angleDiff(r.heading, tangent)) > 1.95 && r.speed > 2 ? r.wrongT + dt : Math.max(0, r.wrongT - dt * 2);
    r.wrong = r.wrongT > 0.7;
    // ---- vertical: ramps, gaps, air ----
    const gr = ground(T, r.s, p.lane);
    if (r.air) {
      r.vy -= G * dt;
      r.y += r.vy * dt;
      if (gr.gap) {
        if (r.y < gr.y - 3.5) {
          r.fall = 1.15;
          r.fallFeature = gr.feature;
          r.drift = false;
          emit(g, "fall", r, { x: r.x, y: r.y, z: r.z });
        }
      } else if (r.y <= gr.y) {
        const impact = -r.vy;
        r.y = gr.y;
        r.vy = 0;
        r.air = false;
        if (impact > 6) emit(g, "land", r, { x: r.x, y: r.y, z: r.z, power: impact });
      }
    } else {
      if (r.onRamp && (!gr.feature || gr.gap) && r.speed > 2) {
        // launch at the ramp lip
        r.air = true;
        r.vy = 4.5 + r.speed * 0.25;
        emit(g, "jump", r, { x: r.x, y: r.y, z: r.z, speed: r.speed });
      } else if (gr.gap) {
        r.air = true; // drove off an edge
        r.vy = 0;
      } else {
        const prev = r.y;
        r.y = gr.y;
        r.vy = (r.y - prev) / Math.max(dt, 1e-3);
      }
      r.onRamp = !!gr.feature && gr.feature.type === "jump" && !gr.gap;
    }
    if (r.air) r.onRamp = false;
    // ---- dash panels ----
    if (!r.air && r.padCd === 0)
      for (const f of T.features)
        if (f.type === "boost" && inRange(T, r.s, f.s0, f.s1)) {
          const c = laneOf(T, f),
            half = (f.span * W) / 2;
          if (Math.abs(p.lane - c) < half + 0.6) {
            r.boost = Math.max(r.boost, 1.35);
            if (!r.boostKind || r.boostKind === "instant") r.boostKind = "pad";
            r.speed = Math.max(r.speed, KART.max);
            r.padCd = 0.6;
            emit(g, "pad", r, { x: r.x, y: r.y, z: r.z });
          }
        }
    // ---- laps, item boxes, finish ----
    lapAndBoxes(g, r);
  }
  // ---- car-to-car collisions: oriented boxes the size of each car body ----
  // Impulse along the contact normal (restitution 0.35): forward part changes speed, sideways part becomes a
  // knock-back slide, off-centre hits add a little spin. Head-on hits cancel speed → a car can block another.
  for (let a = 0; a < g.racers.length; a++)
    for (let b = a + 1; b < g.racers.length; b++) {
      const r = g.racers[a],
        o = g.racers[b];
      const fixedR = r.remote || r.ghost,
        fixedO = o.remote || o.ghost;
      if ((fixedR && fixedO) || !alive(r) || !alive(o) || Math.abs(r.y - o.y) > 1.6) continue;
      const c = carContact(r, o);
      if (!c) continue;
      const mr = kartPhysics(r.kart).mass,
        mo = kartPhysics(o.kart).mass;
      const iR = fixedR ? 0 : 1 / mr,
        iO = fixedO ? 0 : 1 / mo;
      // separate (a fixed car is moved by its owner's device)
      const sR = iR / (iR + iO),
        sO = iO / (iR + iO);
      r.x += c.nx * c.depth * sR;
      r.z += c.nz * c.depth * sR;
      o.x -= c.nx * c.depth * sO;
      o.z -= c.nz * c.depth * sO;
      // relative velocity along the normal (n points from o to r)
      const vr = velocity(r),
        vo = velocity(o);
      const vrel = (vr.x - vo.x) * c.nx + (vr.z - vo.z) * c.nz;
      if (vrel >= 0) continue;
      const j = (-(1 + 0.35) * vrel) / (1 / mr + 1 / mo);
      // only hard crashes dent the car (closing speed over ~77 km/h); walls do most of the damage
      const crash = Math.max(0, -vrel - 14) * 0.2;
      if (!fixedR) addDamage(r, (crash * 2 * mo) / (mr + mo));
      if (!fixedO) addDamage(o, (crash * 2 * mr) / (mr + mo));
      if (!fixedR) knock(r, (j / mr) * c.nx, (j / mr) * c.nz, o.x - r.x, o.z - r.z);
      if (!fixedO) knock(o, (-j / mo) * c.nx, (-j / mo) * c.nz, r.x - o.x, r.z - o.z);
      const power = -vrel;
      if (power > 3) {
        const who = fixedR ? o : r;
        if (who.wallCd === 0 || who.wallCd === undefined) {
          who.wallCd = 0.3;
          emit(g, "bump", who, { x: (r.x + o.x) / 2, y: (r.y + o.y) / 2 + 0.5, z: (r.z + o.z) / 2, power: Math.min(1, power / 30) });
        }
      }
    }
  // ---- hazards ----
  for (const h of g.hazards) {
    h.ttl -= dt;
    h.age += dt;
    if (h.type === "banana" && h.age > 0.35) {
      const r = g.racers.find((r) => alive(r) && !r.air && (r.id !== h.owner || h.age > 1.2) && Math.abs(r.y - h.y) < 2 && near(r, h.x, h.z, 1.9));
      if (r) {
        hit(g, r, "spin", { id: h.owner });
        h.ttl = 0;
      }
    } else if (h.type === "cloud" && h.age > 0.4) {
      const r = g.racers.find((r) => alive(r) && r.id !== h.owner && near(r, h.x, h.z, 5.5));
      if (r) {
        hit(g, r, "ink", { id: h.owner });
        emit(g, "cloudhit", r, { x: h.x, y: h.y, z: h.z });
        h.ttl = 0;
      }
    } else if (h.type === "waterbomb") {
      if (h.ttl <= 0) {
        emit(g, "burst", null, { x: h.x, y: h.y, z: h.z, owner: h.owner });
        for (const r of g.racers) if (alive(r) && r.id !== h.owner && Math.hypot(r.x - h.x, r.z - h.z) < 7.5) hit(g, r, "trap", { id: h.owner });
        g.hazards.push({ id: ++g.seq, type: "splash", owner: h.owner, x: h.x, y: h.y, z: h.z, ttl: 0.55, age: 0 });
      }
    } else if (h.type === "splash") {
      for (const r of g.racers) if (alive(r) && r.id !== h.owner && r.trap <= 0 && Math.hypot(r.x - h.x, r.z - h.z) < 7.5) hit(g, r, "trap", { id: h.owner });
    } else if (h.type === "missile" || h.type === "waterfly") {
      const target = g.racers.find((r) => r.id === h.target && alive(r));
      if (target) {
        const ty = target.y + (h.type === "waterfly" ? 1.4 : 0.8),
          dx = target.x - h.x,
          dz = target.z - h.z,
          d = Math.hypot(dx, dz);
        const want = Math.atan2(dx, dz);
        const turn = h.age < 0.25 ? 2 : 9;
        h.dir += clamp(angleDiff(want, h.dir), -turn * dt, turn * dt);
        if (d < 14) h.dir = want;
        const sp = Math.max(h.speed, target.speed + 22);
        h.x += Math.sin(h.dir) * sp * dt;
        h.z += Math.cos(h.dir) * sp * dt;
        h.y += (ty - h.y) * Math.min(1, dt * 6);
        if (d < 2.3) {
          hit(g, target, h.type === "missile" ? "launch" : "trap", { id: h.owner });
          emit(g, h.type === "missile" ? "boom" : "burst", null, { x: target.x, y: target.y, z: target.z, small: h.type === "waterfly" });
          h.ttl = 0;
        }
      } else {
        h.s += h.speed * dt;
        const p = at(g.track, h.s, h.lane);
        h.dir = Math.atan2(p.x - h.x, p.z - h.z);
        h.x = p.x;
        h.z = p.z;
        h.y += (ground(g.track, h.s).y + 1 - h.y) * Math.min(1, dt * 5);
        const r = g.racers.find((r) => r.id !== h.owner && alive(r) && near(r, h.x, h.z, 2.4));
        if (r) {
          hit(g, r, h.type === "missile" ? "launch" : "trap", { id: h.owner });
          emit(g, h.type === "missile" ? "boom" : "burst", null, { x: r.x, y: r.y, z: r.z, small: true });
          h.ttl = 0;
        } else if (h.ttl <= 0) emit(g, h.type === "missile" ? "boom" : "burst", null, { x: h.x, y: h.y, z: h.z, small: true });
      }
    }
  }
  g.hazards = g.hazards.filter((h) => h.ttl > 0);
  // ---- ranking ----
  const sorted = [...g.racers].sort((a, b) =>
    a.finish !== null && b.finish !== null ? a.finish - b.finish : a.finish !== null ? -1 : b.finish !== null ? 1 : b.progress - a.progress,
  );
  sorted.forEach((r, i) => (r.rank = i + 1));
  if (g.racers.every((r) => r.finish !== null) || (g.finishDeadline !== null && g.time >= g.finishDeadline) || g.time > 600) g.phase = "results";
}

// rank-based item table (KartRider style: leaders get defensive items, trailing karts get attack/speed items)
function rollItem(g, r) {
  const n = g.racers.length,
    pos = n > 1 ? (r.rank - 1) / (n - 1) : 0.5;
  let table;
  if (r.rank === 1) table = { banana: 4, shield: 3, cloud: 2, waterbomb: 2, boost: 1 };
  else if (pos < 0.5) table = { boost: 2, waterbomb: 3, missile: 3, banana: 2, shield: 1, waterfly: 1, magnet: 1, cloud: 1 };
  else table = { boost: 3, missile: 3, magnet: 2, waterfly: 2, waterbomb: 1, lightning: pos > 0.8 ? 1 : 0.4 };
  const total = Object.values(table).reduce((a, b) => a + b, 0);
  let x = g.random() * total;
  for (const [k, w] of Object.entries(table)) {
    x -= w;
    if (x <= 0) return k;
  }
  return "boost";
}

export function snapshot(g) {
  return {
    map: g.track.id,
    time: g.time,
    laps: g.laps,
    phase: g.phase,
    winner: g.winner,
    finishDeadline: g.finishDeadline,
    boxes: g.boxes.map(({ id, cd }) => ({ id, cd })),
    hazards: g.hazards,
    events: g.events,
    racers: g.racers.map(
      ({ input, last, aiClock, holdT, skill, lane, laneTarget, laneClock, wallCd, gasPrev, steerPrev, startDone, startPending, pendingIB, fallFeature, wrongT, onRamp, net, dr, netStarted, holdUntil, holdKeys, px, pz, ...r }) => r,
    ),
  };
}
