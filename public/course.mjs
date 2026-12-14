// Longitudinal distance and lateral offset in a moving track frame.
export const end = 1800;
export const zones = [
  [0, "세면대"],
  [92, "변기 다이빙"],
  [135, "소용돌이"],
  [208, "수중 하수관"],
  [440, "벽 속 배관"],
  [670, "스틸 터널"],
  [880, "싱크대"],
  [943, "고양이 주방"],
  [1170, "거실"],
  [1480, "장난감 방"],
];
export const zone = (s) => zones.filter(([a]) => a <= s).at(-1)?.[1] || zones[0][1];
export const jumps = [
  [90, 130, 9],
  [450, 493, 9],
  [505, 548, 11],
  [560, 603, 9],
  [650, 676, 5],
  [884, 941, 12],
  [1150, 1195, 8],
  [1380, 1414, 7],
  [1600, 1640, 9],
];
export const pads = [
  [30, 4],
  [235, -4],
  [315, 5],
  [390, -3],
  [617, 4],
  [707, 4],
  [778, -5],
  [840, 1],
  [955, -4],
  [1082, 4],
  [1220, 4],
  [1300, -4],
  [1450, 2],
  [1510, -5],
  [1560, 5],
  [1670, -4],
  [1750, 3],
];
// Keep the centre line clear. Only the milk and the reaching paw can slow a rider.
export const props = [
  [1023, -8, 2, "milk"],
  [1047, 3, 3, "cookie"],
  [1069, -9, 2, "paw"],
];
export const moving = (k, x, t) => (k === "paw" ? x + 1.9 * Math.sin(3 * t) : x);
export const sat = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => sat(x) ** 2 * (3 - 2 * sat(x));
export function base(s) {
  return (
    -12 * ease((s - 90) / 40) -
    45 * ease((s - 130) / 74) +
    20 * ease((s - 300) / 130) +
    37 * ease((s - 680) / 150) -
    24 * ease((s - 1150) / 45)
  );
}
export function lift(s, ramps = jumps) {
  for (const [a, b, h] of ramps) {
    if (s >= a - 11 && s <= a) return 2 * ((s - a + 11) / 11) ** 2;
    if (s > a && s < b) {
      const u = (s - a) / (b - a);
      return (1 - u) * (2 + 4 * h * u);
    }
  }
  return 0;
}
export function bearing(s) {
  let a = 0;
  for (const [start, len, v] of [
    [210, 210, 0.72],
    [690, 130, 0.48],
    [1190, 270, 1.06],
    [1470, 310, 1.2],
  ])
    if (s > start && s < start + len) {
      let t = (s - start) / len;
      a = v * Math.sin(2 * Math.PI * t) * Math.sin(Math.PI * t) ** 0.5;
    }
  return a;
}

const snowJumps = [
  [68, 110, 8],
  [171, 220, 8],
  [309, 355, 11],
  [681, 733, 13],
  [792, 844, 10],
  [914, 965, 8],
  [1000, 1044, 7],
  [1212, 1255, 7],
  [1490, 1542, 10],
  [1830, 1870, 6],
  [2050, 2110, 12],
  [2320, 2365, 8],
];
const snowZones = [
  [0, "눈 덮인 지붕"],
  [172, "창문 돌파"],
  [208, "민트 키친"],
  [309, "변기 다이빙"],
  [358, "벽돌 배수관"],
  [580, "눈꽃 광장"],
  [681, "옥상 질주"],
  [920, "겨울 성당"],
  [1045, "스노우 마켓"],
  [1200, "이스트 리버"],
  [1280, "브루클린 브리지"],
  [1610, "맨해튼"],
  [1930, "센트럴 파크"],
  [2210, "브로드웨이"],
  [2370, "타임스 스퀘어"],
];
function winterHeight(s) {
  let h = 0;
  for (let [a, b, d] of [
    [68, 110, -8],
    [110, 173, -6],
    [171, 220, -5],
    [309, 355, -14],
    [358, 417, -30],
    [475, 580, 30],
    [681, 733, 18],
    [792, 844, 4],
    [914, 965, -22],
    [1212, 1255, 9],
    [1280, 1490, 8],
    [1490, 1620, -17],
    [1950, 2070, 7],
    [2070, 2190, -7],
  ])
    h += d * ease((s - a) / (b - a));
  return h;
}
function winterTurn(s) {
  for (const [a, b, v] of [
    [365, 565, 0.48],
    [585, 675, 0.3],
    [735, 911, 0.4],
    [1260, 1350, 0.18],
    [1620, 1910, 1.26],
    [1930, 2205, 1.12],
    [2210, 2370, 0.56],
  ]) {
    if (s > a && s < b) {
      let t = (s - a) / (b - a);
      return v * Math.sin(2 * Math.PI * t) * Math.sin(Math.PI * t);
    }
  }
  return 0;
}
const winter = {
  end: 2520,
  zone: (s) => snowZones.filter(([a]) => s >= a).at(-1)?.[1] || snowZones[0][1],
  base: winterHeight,
  bearing: winterTurn,
  lift: (s) => lift(s, snowJumps),
  jumps: snowJumps,
  dive: 358,
  props: [],
  pads: [
    [28, -3],
    [140, 3],
    [264, -4],
    [417, 2],
    [515, -3],
    [615, 2],
    [755, -3],
    [870, 3],
    [1130, -2],
    [1310, 3],
    [1430, -3],
    [1640, 4],
    [1750, -4],
    [1900, 3],
    [1980, -3],
    [2150, 2],
    [2260, 4],
    [2420, 0],
    [2480, -3],
  ],
  rows: [45, 150, 285, 450, 551, 652, 770, 892, 1080, 1170, 1390, 1580, 1710, 1800, 2010, 2180],
};
const home = {
  end,
  base,
  lift,
  bearing,
  props,
  pads,
  jumps,
  zone,
  dive: 135,
  rows: [69, 217, 303, 382, 634, 722, 832, 995, 1099, 1210, 1280, 1360, 1470, 1530, 1684, 1768],
};
export const course = (id) => (id === "snow" ? winter : home);
