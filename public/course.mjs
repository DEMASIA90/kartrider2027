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
export const props = [
  [54, -4, 3, "soap"],
  [278, 3, 3, "eddy"],
  [360, -3, 3, "eddy"],
  [745, 3, 3, "eddy"],
  [807, -4, 3, "eddy"],
  [981, 4, 4, "flour"],
  [1023, -2, 6, "milk"],
  [1047, 4, 3, "cookie"],
  [1069, -5, 3, "paw"],
  [1113, 4, 3, "box"],
  [1134, -4, 3, "jar"],
  [1255, 4, 4, "yarn"],
  [1340, -3, 5, "rug"],
  [1430, 4, 3, "yarn"],
  [1499, 4, 3, "block"],
  [1543, -4, 3, "block"],
  [1580, 3, 3, "yarn"],
  [1654, 4, 3, "block"],
  [1700, -3, 3, "yarn"],
  [1724, 4, 3, "block"],
];
export const moving = (k, x, t) => (k === "paw" ? -6 + 5 * Math.sin(t * 3) : k === "yarn" ? 6 * Math.sin(t * 2 + x) : x);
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
export function lift(s) {
  for (const [a, b, h] of jumps) {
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
