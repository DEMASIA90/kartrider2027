// Single source of truth for garage, host physics and guest prediction.
// Every kart has 30 stat points. 5 = original v0.6 baseline.
const make = (id, name, type, color, accent, shape, stats, desc) => Object.freeze({id, name, type, color, accent, shape, stats:Object.freeze(stats), desc});
export const KARTS = Object.freeze([
  make('standard','스프린트','밸런스',0x27a8ff,0xe9f7ff,'classic',[5,5,5,5,5,5],'모든 상황에 안정적인 기본형'),
  make('viper','바이퍼','스피드',0xff364f,0xffd365,'formula',[9,4,4,4,4,5],'낮은 차체와 긴 노즈, 직선 구간에 강함'),
  make('spark','스파크','가속',0xffbf26,0x272e3d,'buggy',[4,9,5,3,5,4],'가벼운 버기, 정지 후 빠른 재가속'),
  make('titan','타이탄','중량',0x596f55,0xe6bb72,'truck',[5,3,3,9,6,4],'장갑 트럭, 몸싸움과 충격에 강함'),
  make('nova','노바','부스터',0x8559ff,0x65f8ff,'rocket',[6,4,9,3,4,4],'로켓형 듀얼 엔진, 빠른 드리프트 충전'),
  make('bubble','버블','회복',0xff78b9,0xfff2b1,'bubble',[3,6,4,4,9,4],'둥근 캡슐형, 아이템 방해에서 빠른 탈출'),
  make('gecko','게코','조향',0x57db6b,0x172d24,'rally',[4,5,6,3,3,9],'랠리형, 연속 코너와 드리프트에 유리'),
  make('phantom','팬텀','스피드·충전',0x303a55,0x49f6ee,'stealth',[8,3,7,4,3,5],'쐐기형 미래 카트, 고속과 충전의 조합'),
  make('beetle','비틀','중량·회복',0xe98036,0xffe7bd,'beetle',[3,6,3,8,7,3],'클래식 둥근 펜더, 난전에서 유리'),
  make('comet','코멧','가속·조향',0x38d5c9,0xf8f9fb,'roadster',[5,7,4,3,4,7],'오픈 로드스터, 빠른 출발과 민첩한 코너링'),
]);
export const STAT_LABELS = ['최고속도','재가속','부스터 충전','무게','피격 회복','조향'];
export const getKart = id => KARTS.find(k=>k.id===id) || KARTS[0];
export const safeKart = id => getKart(id).id;
const profiles = new Map(KARTS.map(k=>{
  const [s,a,b,m,r,h]=k.stats;
  return [k.id,Object.freeze({speed:1+(s-5)*.009, accel:1+(a-5)*.075, charge:1+(b-5)*.11, mass:1+(m-5)*.12, recovery:1+(r-5)*.10, handling:1+(h-5)*.035})];
}));
export const kartPhysics = id => profiles.get(id) || profiles.get('standard');
