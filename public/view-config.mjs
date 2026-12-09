// Pure view rules shared by UI, rendering and tests. No physics/network changes.
export function stageOrientation(scene, preferred) {
  return (scene === 'race' || scene === 'results') && preferred === 'landscape' ? 'landscape' : 'portrait';
}
// Inverse of CSS quarter-turn, from client coordinates into the logical stage.
export function localDelta(x, y, turn) {
  if (turn === 1) return {x:y, y:-x};
  if (turn === -1) return {x:-y, y:x};
  return {x,y};
}
export function chaseCamera(aspect, boost) {
  // Gradual widening for narrow stages; cap the pullback to keep the kart readable.
  const narrow = Math.max(0, Math.min(1, (1-aspect)/0.5));
  return {distance:8.0+0.6*narrow+(boost?1.2:0), height:3.5+0.25*narrow+(boost?0.2:0), fov:71+6*narrow+(boost?10:0)};
}
