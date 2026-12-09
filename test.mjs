import assert from "node:assert/strict";
import { MAPS, createRace, step, setInput, makeTrack, project, ground, at, snapshot } from "./public/core.mjs";
import { encodeSnap, decodeSnap } from "./public/p2p.mjs";
import { NetSync } from "./public/netsync.mjs";

// 1) every map: 8 AI karts complete 2 laps; jumps / pads / items actually happen
for (const m of MAPS) {
  const r = createRace(m.id, [], 8, 2, "normal", 123);
  const seen = {};
  let lastSeq = 0;
  for (let i = 0; i < 60 * 300 && r.phase !== "results"; i++) {
    step(r, 1 / 60);
    for (const e of r.events) if (e.id > lastSeq) ((lastSeq = e.id), (seen[e.type] = (seen[e.type] || 0) + 1));
  }
  const times = r.racers.map((x) => (x.finish === null ? "DNF" : x.finish.toFixed(1)));
  console.log(m.id.padEnd(8), "len", r.track.length.toFixed(0), "winner", r.winner, "times", times.join(" "));
  console.log("         events", JSON.stringify(seen));
  assert.ok(r.winner, `${m.id}: AI must finish`);
  assert.ok(r.racers.every((x) => x.items.length <= 2));
  assert.equal(r.racers.find((x) => x.id === r.winner).rank, 1);
  assert.equal(r.phase, "results");
  assert.ok(seen.pad > 0, `${m.id}: dash panels used`);
  assert.ok(seen.jump > 0, `${m.id}: jumps happen`);
  assert.ok(seen.use > 0, `${m.id}: items used`);
  assert.ok(r.racers.filter((x) => x.finish !== null).length >= 6, `${m.id}: most AI finish`);
}

// 2) 30 Hz server tick also works
{
  const r = createRace("city", [], 4, 1, "hard", 7);
  for (let i = 0; i < 30 * 200 && r.phase !== "results"; i++) step(r, 1 / 30);
  assert.ok(r.winner, "30Hz city finish");
  console.log("30Hz tick: PASS");
}

// 3) items: key 1 → slot 1, key 2 → slot 2
const g = createRace("village", [{ id: "human", name: "Test" }], 2, 1, "normal", 42),
  p = g.racers[0];
g.time = 0;
g.phase = "racing";
p.items = ["boost", "shield"];
setInput(g, "human", { gas: 1, use2: 1 });
step(g, 1 / 60);
assert.ok(p.shield > 0 && p.boost === 0, "key 2 uses slot 2");
assert.deepEqual(p.items, ["boost"]);
for (let i = 0; i < 30; i++) step(g, 1 / 60);
assert.equal(p.items.length, 1, "counter does not re-fire");
setInput(g, "human", { gas: 1, use: 1, use2: 1 });
step(g, 1 / 60);
assert.ok(p.boost > 0 && p.items.length === 0, "key 1 uses slot 1");
p.items = ["banana", "missile"];
setInput(g, "human", { use: 2, use2: 1 });
step(g, 1 / 60);
assert.deepEqual(p.items, ["missile"]);
assert.ok(g.hazards.some((h) => h.type === "banana"), "banana spawned");
setInput(g, "human", { use: 3, use2: 1 });
step(g, 1 / 60);
assert.ok(g.hazards.some((h) => h.type === "missile"), "missile spawned");
p.items = ["waterbomb"];
setInput(g, "human", { use: 3, use2: 2 });
step(g, 1 / 60);
assert.deepEqual(p.items, ["waterbomb"], "empty slot 2 → nothing used");
assert.ok(g.events.some((e) => e.type === "noitem" && e.slot === 1), "noitem event for slot 2");
console.log("Item keys 1/2, boost, shield, missile, banana: PASS");

// 4) start boost: pressing gas right at GO
{
  const s = createRace("village", [{ id: "h", name: "H" }], 1, 1, "normal", 1);
  for (let i = 0; i < 60 * 3.1; i++) step(s, 1 / 60); // t ≈ -0.1
  setInput(s, "h", { gas: 1 });
  for (let i = 0; i < 12; i++) step(s, 1 / 60);
  assert.ok(s.racers[0].boost > 0 && s.racers[0].boostKind === "start", "start boost");
  console.log("Start boost: PASS");
}

// 5) gap: slow kart falls and respawns past the gap
{
  const s = createRace("desert", [{ id: "h", name: "H" }], 1, 1, "normal", 1);
  s.time = 0;
  s.phase = "racing";
  const r = s.racers[0];
  const f = s.track.features.find((f) => f.gap);
  const p0 = at(s.track, f.s0 - 2);
  Object.assign(r, { x: p0.x, z: p0.z, y: p0.y, s: p0.s, progress: p0.s, heading: Math.atan2(p0.tx, p0.tz), yaw: Math.atan2(p0.tx, p0.tz), speed: 9 });
  const types = new Set();
  let seq = s.seq;
  for (let i = 0; i < 60 * 7; i++) {
    setInput(s, "h", { gas: 0 });
    step(s, 1 / 60);
    for (const e of s.events) if (e.id > seq) ((seq = e.id), types.add(e.type));
  }
  assert.ok(types.has("jump") && types.has("fall") && types.has("respawn"), "slow kart falls: " + [...types]);
  assert.ok(r.progress > f.g1 - 1, "respawned after the gap");
  // fast kart clears it
  Object.assign(r, { x: p0.x, z: p0.z, y: p0.y, s: p0.s, progress: p0.s, heading: Math.atan2(p0.tx, p0.tz), yaw: Math.atan2(p0.tx, p0.tz), speed: 34, air: false, vy: 0 });
  types.clear();
  for (let i = 0; i < 60 * 3; i++) {
    setInput(s, "h", { gas: 1 });
    step(s, 1 / 60);
    for (const e of s.events) if (e.id > seq) ((seq = e.id), types.add(e.type));
  }
  assert.ok(types.has("jump") && types.has("land") && !types.has("fall"), "fast kart clears gap: " + [...types]);
  console.log("Jump / gap / respawn: PASS");
}

// 6) P2P compact snapshot round-trip
{
  const r = createRace("coast", [{ id: "h", name: "H" }, { id: "g", name: "G" }], 8, 1, "normal", 3);
  for (let i = 0; i < 60 * 20; i++) step(r, 1 / 60);
  const full = snapshot(r);
  const wire = JSON.stringify(encodeSnap(full));
  const back = decodeSnap(JSON.parse(wire), { ...full, events: [] });
  for (const [a, b] of full.racers.map((x, i) => [x, back.racers[i]])) {
    assert.equal(a.id, b.id);
    assert.ok(Math.abs(a.x - b.x) < 0.01 && Math.abs(a.progress - b.progress) < 0.01);
    assert.deepEqual(a.items, b.items);
    assert.equal(a.rank, b.rank);
    assert.equal(a.finish, b.finish);
  }
  assert.ok(wire.length < 2500, "snapshot is compact: " + wire.length);
  console.log(`P2P snapshot encode/decode: PASS (${wire.length} bytes vs full ${JSON.stringify(full).length})`);
}

// 7) guest smoothing under 60 ms latency, ±20 ms jitter, 10 % packet loss
{
  let clock = 0,
    rnd = 7;
  const R = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  const race = createRace("village", [{ id: "h", name: "H" }, { id: "g", name: "G" }], 6, 2, "normal", 9);
  race.time = 0;
  race.phase = "racing";
  const base = { ...snapshot(race), events: [] };
  const sync = new NetSync(base, "g", { now: () => clock, rtt: () => 0.12 });
  const pk = [],
    ins = [];
  const gin = (t) => ({ gas: 1, steer: Math.sin(t * 0.7) > 0.6 ? 0.6 : 0, drift: false, use: 0, use2: 0, reset: 0 });
  let acc = 0,
    prev,
    prevD,
    jerk = [],
    err = [];
  for (let f = 0; f < 60 * 12; f++) {
    clock += 1000 / 60;
    ins.push({ at: clock + 60, i: gin(clock / 1000) });
    while (ins.length && ins[0].at <= clock) setInput(race, "g", ins.shift().i);
    step(race, 1 / 60);
    if ((acc += 1 / 60) >= 0.05) {
      acc = 0;
      if (R() > 0.1) pk.push({ at: clock + 60 + R() * 40, m: JSON.parse(JSON.stringify(encodeSnap(snapshot(race)))) });
    }
    pk.sort((a, b) => a.at - b.at);
    while (pk.length && pk[0].at <= clock) sync.push(decodeSnap(pk.shift().m, base));
    const out = sync.frame(gin(clock / 1000), 1 / 60);
    if (f < 120) continue;
    const o = out.racers.find((r) => r.id === "bot2");
    const d = prev ? Math.hypot(o.x - prev.x, o.z - prev.z) : 0;
    if (prevD !== undefined) jerk.push(Math.abs(d - prevD));
    prev = { x: o.x, z: o.z };
    prevD = d;
    const me = out.racers.find((r) => r.id === "g"),
      truth = race.racers.find((r) => r.id === "g");
    err.push(Math.hypot(me.x - truth.x, me.z - truth.z));
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(avg(jerk) < 0.05, "other karts move smoothly: " + avg(jerk));
  assert.ok(avg(err) < 3, "own kart prediction stays close to host: " + avg(err));
  console.log(`Guest netcode smoothing: PASS (jerk ${avg(jerk).toFixed(3)}, own-kart error ${avg(err).toFixed(2)} units)`);
}

// v0.7: catalog, actual physics and network model identity.
const {KARTS, kartPhysics, safeKart} = await import('./public/karts.mjs');
assert.equal(KARTS.length,10);
assert.equal(new Set(KARTS.map(k=>k.shape)).size,10);
assert.ok(KARTS.every(k=>k.stats.reduce((a,b)=>a+b,0)===30));
assert.equal(safeKart('invalid'),'standard');
for(const k of KARTS){
 const g=createRace('village',[{id:'h',name:'Test',kart:k.id}],1,1,'normal',1);
 assert.equal(g.racers[0].kart,k.id);
 const snap=snapshot(g);assert.equal(decodeSnap(encodeSnap(snap),snap).racers[0].kart,k.id);
}
function acceleration(id){
 const g=createRace('village',[{id:'h',name:'Test',kart:id}],1,1,'normal',1);g.phase='racing';g.time=0;
 setInput(g,'h',{gas:1});for(let i=0;i<30;i++)step(g,1/60);return g.racers[0].speed;
}
assert.ok(acceleration('spark')>acceleration('titan'));
function charge(id){
 const g=createRace('village',[{id:'h',name:'Test',kart:id}],1,1,'normal',1);g.phase='racing';g.time=0;
 g.racers[0].speed=20;setInput(g,'h',{gas:1,steer:.5,drift:true});step(g,1/60);return g.racers[0].charge;
}
assert.ok(charge('nova')>charge('titan'));
function trap(id){
 const g=createRace('village',[{id:'h',name:'Test',kart:id}],1,1,'normal',1);g.phase='racing';g.time=0;
 const r=g.racers[0];g.hazards.push({id:99,type:'waterbomb',owner:'other',x:r.x,y:r.y,z:r.z,ttl:0,age:1});step(g,1/60);return r.trap;
}
assert.ok(trap('bubble')>0 && trap('bubble')<trap('gecko'));
assert.ok(kartPhysics('titan').mass>kartPhysics('spark').mass);
console.log('v0.7 catalog, model snapshot, acceleration, drift charge, recovery and mass: PASS');
