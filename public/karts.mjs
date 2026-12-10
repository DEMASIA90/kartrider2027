// Single source of truth for garage, host physics and guest prediction.
// v0.12: nine road cars (original designs by body type, no drivers). Every car has 30 stat points; 5 = baseline.
// stats: [최고속도, 재가속, 부스터 충전, 무게, 피격 회복, 조향]
// size: [width, length] of the body — also the collision box
const SIZE = {suv:[1.95,4.45], roadster:[1.82,4.05], truck:[1.76,4.75], hatch:[1.8,4.0], van:[1.92,5.05], offroad:[1.96,4.62], wedge:[2.06,4.62], midship:[2.0,4.52], gt:[1.96,4.72]};
const make = (id, name, type, color, accent, shape, stats, desc) => Object.freeze({id, name, type, color, accent, shape, stats:Object.freeze(stats), desc, size:Object.freeze(SIZE[shape])});
export const KARTS = Object.freeze([
  make('crest','크레스트','프리미엄 SUV · 밸런스',0x2f4b63,0xd9e2ea,'suv',[5,5,5,6,5,4],'넉넉한 차체의 고급 SUV. 어떤 맵에서도 무난한 기본형'),
  make('zephyr','제피르','로드스터 · 부스터',0x20bcd4,0xf4f7f9,'roadster',[5,5,9,2,4,5],'뚜껑 없는 2인승 로드스터. 드리프트 게이지가 가장 빨리 찬다'),
  make('hauler','헤일러','1톤 트럭 · 중량',0x2d62b8,0xcfd5db,'truck',[4,4,4,9,6,3],'짐칸 달린 1톤 트럭. 몸싸움과 충격에 강함'),
  make('pico','피코','핫해치 · 가속·조향',0x7bd23f,0x1d2630,'hatch',[4,8,4,3,4,7],'작고 가벼운 해치백. 출발과 코너 탈출이 빠름'),
  make('shuttle','셔틀','승합 밴 · 회복·중량',0xe3e8ee,0x5d6b78,'van',[4,5,4,7,7,3],'11인승 승합 밴. 아이템에 맞아도 빨리 회복'),
  make('boulder','볼더','오프로더 · 중량·회복',0x2b2f33,0xb8c0c6,'offroad',[5,4,3,8,7,3],'각진 정통 오프로더. 밀리지 않는 묵직한 차체'),
  make('striker','스트라이커','슈퍼카 · 최고속도',0xffc21a,0x15181c,'wedge',[9,5,5,3,3,5],'낮고 날카로운 쐐기형 슈퍼카. 직선 최고속도 1위'),
  make('furia','푸리아','미드십 스포츠카 · 스피드·조향',0xd41f2b,0x15181c,'midship',[8,5,4,3,3,7],'곡선형 미드십 스포츠카. 고속 코너에 강함'),
  make('monarch','모나크','그랜드 투어러 · 스피드·충전',0x1f4d3a,0xc9d1cf,'gt',[7,4,7,4,4,4],'긴 보닛의 그랜드 투어러. 속도와 게이지 충전의 균형'),
]);
export const STAT_LABELS = ['최고속도','재가속','부스터 충전','무게','피격 회복','조향'];
export const getKart = id => KARTS.find(k=>k.id===id) || KARTS[0];
export const safeKart = id => getKart(id).id;
const profiles = new Map(KARTS.map(k=>{
  const [s,a,b,m,r,h]=k.stats;
  return [k.id,Object.freeze({speed:1+(s-5)*.009, accel:1+(a-5)*.075, charge:1+(b-5)*.11, mass:1+(m-5)*.12, recovery:1+(r-5)*.10, handling:1+(h-5)*.035})];
}));
export const kartPhysics = id => profiles.get(id) || profiles.get('crest');
export const kartSize = id => getKart(id).size;
