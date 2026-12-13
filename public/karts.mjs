// Single source of truth for garage, host physics and guest prediction.
// Board profiles keep existing network IDs and the 30-point stat budget.
// stats: [최고속도, 재가속, 부스터 충전, 무게, 피격 회복, 조향]
// size: [width, length] of the body — also the collision box
const make = (id, name, type, color, accent, shape, stats, desc) =>
  Object.freeze({ id, name, type, color, accent, shape, stats: Object.freeze(stats), desc, size: Object.freeze([2.86, 3.5]) });
export const KARTS = Object.freeze([
  make("crest", "블루 웨이브", "밸런스 보드", 0x2385ff, 0xd9e2ea, "suv", [5, 5, 5, 6, 5, 4], "밸런스 특화 원반 보드"),
  make("zephyr", "라군", "부스터 보드", 0x10c9dd, 0xf4f7f9, "roadster", [5, 5, 9, 2, 4, 5], "부스터 특화 원반 보드"),
  make("hauler", "베리", "중량 보드", 0xf94c87, 0xcfd5db, "truck", [4, 4, 4, 9, 6, 3], "중량 특화 원반 보드"),
  make("pico", "라임", "가속·조향 보드", 0x9ad937, 0x1d2630, "hatch", [4, 8, 4, 3, 4, 7], "가속·조향 특화 원반 보드"),
  make("shuttle", "구름", "회복·중량 보드", 0xedefff, 0x5d6b78, "van", [4, 5, 4, 7, 7, 3], "회복·중량 특화 원반 보드"),
  make("boulder", "포도", "중량·회복 보드", 0x9652f7, 0xb8c0c6, "offroad", [5, 4, 3, 8, 7, 3], "중량·회복 특화 원반 보드"),
  make("striker", "망고", "최고속도 보드", 0xffb600, 0x15181c, "wedge", [9, 5, 5, 3, 3, 5], "최고속도 특화 원반 보드"),
  make("furia", "체리", "스피드·조향 보드", 0xff342d, 0x15181c, "midship", [8, 5, 4, 3, 3, 7], "스피드·조향 특화 원반 보드"),
  make("monarch", "민트", "스피드·충전 보드", 0x16d7a0, 0xc9d1cf, "gt", [7, 4, 7, 4, 4, 4], "스피드·충전 특화 원반 보드"),
]);
export const STAT_LABELS = ["최고속도", "재가속", "부스터 충전", "무게", "피격 회복", "조향"];
export const getKart = (id) => KARTS.find((k) => k.id === id) || KARTS[0];
export const safeKart = (id) => getKart(id).id;
const profiles = new Map(
  KARTS.map((k) => {
    const [s, a, b, m, r, h] = k.stats;
    return [
      k.id,
      Object.freeze({
        speed: 1 + (s - 5) * 0.009,
        accel: 1 + (a - 5) * 0.075,
        charge: 1 + (b - 5) * 0.11,
        mass: 1 + (m - 5) * 0.12,
        recovery: 1 + (r - 5) * 0.1,
        handling: 1 + (h - 5) * 0.035,
      }),
    ];
  }),
);
export const kartPhysics = (id) => profiles.get(id) || profiles.get("crest");
export const kartSize = (id) => getKart(id).size;
