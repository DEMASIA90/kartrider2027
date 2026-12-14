import assert from "node:assert/strict";
import { MAPS, createRace, step, setInput, makeTrack, project, ground, at, snapshot, angleDiff, remoteState, grantGauge, relayEvents } from "./public/core.mjs";
import { encodeSnap, decodeSnap } from "./public/p2p.mjs";
import { NetSync } from "./public/netsync.mjs";

// 1) every map: 8 AI karts complete one course; jumps / pads / items actually happen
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
  assert.ok(seen.use > 0, `${m.id}: items used`);
  assert.ok(r.racers.filter((x) => x.finish !== null).length >= 6, `${m.id}: most AI finish`);
}

// 2) 30 Hz server tick also works
{
  const r = createRace("home", [], 4, 1, "hard", 7);
  for (let i = 0; i < 30 * 200 && r.phase !== "results"; i++) step(r, 1 / 30);
  assert.ok(r.winner, "30Hz finish");
  console.log("30Hz tick: PASS");
}

// 3) items: key 1 → slot 1, key 2 → slot 2
const g = createRace("home", [{ id: "human", name: "Test" }], 2, 1, "normal", 42),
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
  const s = createRace("home", [{ id: "h", name: "H" }], 1, 1, "normal", 1);
  for (let i = 0; i < 60 * 3.1; i++) step(s, 1 / 60); // t ≈ -0.1
  setInput(s, "h", { gas: 1 });
  for (let i = 0; i < 12; i++) step(s, 1 / 60);
  assert.ok(s.racers[0].boost > 0 && s.racers[0].boostKind === "start", "start boost");
  console.log("Start boost: PASS");
}

// 5) v0.13: city map geometry, drift gauge → booster, 순간부스터 button, car-box collisions
{
  assert.equal(MAPS.length,2)
  const race=createRace('home',[],8,5)
  assert.equal(race.laps,1)
  assert.equal(at(race.track,1800).z,1800)
  assert.equal(at(race.track,-12).z,-12)
  const {jumps,base,lift,bearing}=await import('./public/course.mjs')
  for(let s=0;s<=1800;s++)assert.ok(Math.abs(bearing(s+1)-bearing(s))<1/15)
  for(let [a,b] of jumps){assert.ok(lift((a+b)/2)>4);assert.equal(lift(b),0)}
  // gauge full → booster right away, gauge empty again (even while still drifting)
  const d = createRace("home", [{ id: "h", name: "H" }], 1, 1, "normal", 1);
  d.time = 0;
  d.phase = "racing";
  const r = d.racers[0];
  r.speed = 30;
  r.charge = 0.995;
  for (let i = 0; i < 30; i++) {
    setInput(d, "h", { gas: 1, steer: 1, drift: true });
    step(d, 1 / 60);
  }
  assert.deepEqual(r.items, ["boost"], "booster granted while drifting");
  assert.ok(r.charge < 0.5, "gauge emptied: " + r.charge);
  // two items held: gauge stays full, booster arrives as soon as a slot frees
  r.items = ["banana", "shield"];
  r.charge = 1;
  setInput(d, "h", { gas: 1, use: 1 });
  step(d, 1 / 60);
  assert.ok(r.items.includes("boost") && r.charge === 0, "booster after a slot freed");
  // 순간부스터: only from a button press inside the window (never automatic)
  const ib = createRace("home", [{ id: "h", name: "H" }], 1, 1, "normal", 1);
  ib.time = 0;
  ib.phase = "racing";
  const q = ib.racers[0];
  ib.track.features=[];Object.assign(q,{s:670,z:670,progress:670});
  for (let i = 0; i < 120; i++) (setInput(ib, "h", { gas: 1 }), step(ib, 1 / 60));
  for (let i = 0; i < 50; i++) (setInput(ib, "h", { gas: 1, steer: 1, drift: true }), step(ib, 1 / 60));
  for (let i = 0; i < 40; i++) (setInput(ib, "h", { gas: 1 }), step(ib, 1 / 60));
  assert.ok(!ib.events.some((e) => e.type === "instant"), "no automatic instant boost");
  for (let i = 0; i < 50; i++) (setInput(ib, "h", { gas: 1, steer: 1, drift: true }), step(ib, 1 / 60));
  setInput(ib, "h", { gas: 1, ib: 1 });
  step(ib, 1 / 60);
  assert.ok(q.boostKind === "instant" && ib.events.some((e) => e.type === "instant"), "BOOST button fires 순간부스터");
  // collisions: head-on cars stop each other (blocking); rear-end pushes the front car
  const crash = (vA, vB, flip) => {
    const c = createRace("home", [{ id: "a", name: "A" }, { id: "b", name: "B" }], 2, 3, "normal", 1);
    c.time = 1;
    c.phase = "racing";
    const [A, Bc] = c.racers;
    for (const [k, ds, v, f] of [[A, 0, vA, 0], [Bc, 3.9, vB, flip]]) {
      const p = at(c.track, 10 + ds),
        h = Math.atan2(p.tx, p.tz) + f;
      Object.assign(k, { x: p.x, z: p.z, y: p.y, s: p.s, progress: p.s, heading: h, yaw: h, speed: v });
    }
    for (let i = 0; i < 5; i++) (setInput(c, "a", { gas: 1 }), setInput(c, "b", { gas: 1 }), step(c, 1 / 60));
    return [A.speed, Bc.speed, c.events.some((e) => e.type === "bump")];
  };
  const [ha, hb, hbump] = crash(30, 25, Math.PI);
  assert.ok(hbump && ha < 6 && hb < 6, `head-on block: ${ha.toFixed(1)} / ${hb.toFixed(1)}`);
  const [ra, rb] = crash(40, 12, 0);
  assert.ok(rb > 25 && ra < 34, `rear-end push: ${ra.toFixed(1)} / ${rb.toFixed(1)}`);
  // damage: wall crash dents the car, top speed falls to 100 km/h at 99
  const top = (dmg) => {
    const c = createRace("home", [{ id: "a", name: "A" }], 1, 3, "normal", 1);
    c.time = 1;
    c.phase = "racing";
    c.racers[0].damage = dmg;
    for (let i = 0; i < 60 * 4; i++) (setInput(c, "a", { gas: 1 }), step(c, 1 / 60));
    return c.racers[0].speed * 6.4;
  };
  const t0 = top(0),
    t99 = top(99);
  assert.ok(t0 > 190 && Math.abs(t99 - 100) < 4, `top speed ${t0.toFixed(0)} → ${t99.toFixed(0)} km/h`);
  const w = createRace("home", [{ id: "a", name: "A" }], 1, 3, "normal", 1);
  w.time = 1;
  w.phase = "racing";
  const wr = w.racers[0],
    wp = at(w.track, 15,7),
    wh = Math.atan2(wp.tx, wp.tz) + 1.2;
  Object.assign(wr, { x: wp.x, z: wp.z, s: wp.s, progress: wp.s, heading: wh, yaw: wh, speed: 34 });
  for (let i = 0; i < 40; i++) (setInput(w, "a", { gas: 1 }), step(w, 1 / 60));
  assert.ok(wr.damage > 8, "wall crash damage: " + wr.damage);
  const it = createRace("home", [{ id: "a", name: "A" }, { id: "b", name: "B" }], 2, 3, "normal", 1);
  it.time = 1;
  it.phase = "racing";
  it.racers[1].items = ["lightning"];
  setInput(it, "b", { use: 1 });
  it.racers[1].progress = -50;
  step(it, 1 / 60);
  assert.ok(it.racers[0].damage > 0 && it.racers[0].damage <= 3, "item hit = small damage: " + it.racers[0].damage);
  console.log("Open course, gauge → booster, 순간부스터 button, car-box collisions, damage: PASS");
  {
    // v0.15 points: top 3 only, and only when one or more people raced (AI don't count)
    const acc = await import("./public/account.mjs");
    assert.equal(acc.podiumPoints(1, 1, true), 3, "solo win gives 3 points");
    assert.deepEqual([1, 2, 3, 4].map((r) => acc.podiumPoints(r, 2, true)), [3, 2, 1, 0]);
    assert.equal(acc.podiumPoints(1, 3, false), 0, "time-out gives no points");
    const rec = acc.nextRecord({ points: 5, games: 3, w1: 1, w2: 0, w3: 2 }, "RACER", 3, 1);
    assert.deepEqual([rec.points, rec.games, rec.w1, rec.w2, rec.w3], [6, 4, 1, 0, 3]);
    const none = acc.nextRecord(rec, "RACER", 5, 0);
    assert.deepEqual([none.points, none.games, none.w3], [6, 5, 3]);
    console.log("Account points (top 3, all player counts): PASS");
  }
}

// 6) P2P compact snapshot round-trip
{
  const r = createRace("gangbyeon", [{ id: "h", name: "H" }, { id: "g", name: "G" }], 8, 1, "normal", 3);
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
  const race = createRace("home", [{ id: "h", name: "H" }, { id: "g", name: "G" }], 6, 2, "normal", 9);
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

// 8) v0.11 owner-authoritative karts: the guest drives its own kart, the host follows it and sends effects.
//    60 ms one-way latency ±20 ms jitter, 10 % loss on the unreliable channel (snapshots, states).
{
  let clock = 0,
    rnd = 11;
  const R = () => (rnd = (rnd * 1103515245 + 12345) >>> 0) / 4294967296;
  const race = createRace("home", [{ id: "h", name: "H" }, { id: "g", name: "G", remote: true }], 6, 2, "normal", 21);
  race.time = 0;
  race.phase = "racing";
  const T = race.track;
  const base = { ...snapshot(race), events: [] };
  const hostEvents = [];
  const sync = new NetSync(base, "g", { now: () => clock, rtt: () => 0.12, owner: true, events: hostEvents });
  const toGuest = [],
    toHost = [];
  const lat = () => 60 + R() * 40 - 20;
  const net = (q, m, lossy) => (!lossy || R() > 0.1) && q.push({ at: clock + lat(), m });
  const pilot = (r, extra = {}) => {
    const p = at(T, r.s + 18, 0);
    return { gas: 1, brake: 0, steer: Math.max(-1, Math.min(1, -angleDiff(Math.atan2(p.x - r.x, p.z - r.z), r.yaw) * 2.2)), drift: false, use: 0, use2: 0, swap: 0, reset: 0, ...extra };
  };
  // the pilot's sign convention: positive steer turns left in core (yaw += steer…) → match it
  const steerSign = (() => {
    const g = createRace("home", [{ id: "a", name: "A" }], 1, 1, "normal", 1);
    g.time = 0; g.phase = "racing"; const r = g.racers[0]; r.speed = 20; const y0 = r.yaw;
    setInput(g, "a", { gas: 1, steer: 1 }); step(g, 0.2); return Math.sign(r.yaw - y0);
  })();
  const drive = (r, extra) => { const i = pilot(r, extra); i.steer *= -steerSign; return i; };
  let lastSeq = 0,
    snapAcc = 0,
    stAcc = 0,
    gIn = { use: 0, use2: 0, swap: 0, reset: 0 },
    prev, prevD;
  const jerk = [], err = [];
  let hitAt = null, spunAt = null, boostGiven = null, boostSeen = null, gaugeAt = null, gaugeGot = null, forced = false;
  for (let f = 0; f < 60 * 240 && race.phase !== "results"; f++) {
    clock += 1000 / 60;
    const t = clock / 1000;
    // ---- host
    setInput(race, "h", drive(race.racers.find((r) => r.id === "h")));
    while (toHost.length && toHost[0].at <= clock) {
      const { m } = toHost.shift();
      if (m.t === "st") remoteState(race, "g", m.s, m.l);
      else if (m.t === "in") setInput(race, "g", m.i);
      else if (m.t === "gauge") for (let k = 0; k < m.n; k++) grantGauge(race, "g");
      else if (m.t === "rev") relayEvents(race, "g", m.e);
    }
    // scripted moments
    const hg = race.racers.find((r) => r.id === "g");
    // on the guest's path: the test pilot follows the centre line
    const ahead = at(T, hg.s + 7, 0),
      bx = ahead.x,
      bz = ahead.z;
    const clearOfOthers = race.racers.every((o) => o.id === "g" || Math.hypot(o.x - bx, o.z - bz) > 12);
    const onCentre = Math.abs(project(T, hg.x, hg.z).lane) < 1.5;
    if (t > 8 && hitAt === null && !hg.air && hg.speed > 15 && clearOfOthers && onCentre) {
      race.hazards.push({ id: 9000, type: "banana", owner: "h", x: bx, z: bz, y: ground(T, project(T, bx, bz).s).y, ttl: 30, age: 1 });
      hitAt = t;
    }
    if (t > 16 && boostGiven === null && hg.stun === 0) {
      hg.items = ["boost"];
      gIn.use++;
      net(toHost, { t: "in", i: { ...drive(sync.pred || hg), ...gIn } }, false);
      boostGiven = t;
    }
    step(race, 1 / 60);
    for (const e of race.events) if (e.id > lastSeq) { lastSeq = e.id; net(toGuest, { t: "ev", e }, false); }
    if (race.fxOut?.length) { net(toGuest, { t: "fx", f: race.fxOut.splice(0) }, false); }
    if ((snapAcc += 1 / 60) >= 0.05) { snapAcc = 0; net(toGuest, { t: "s", m: JSON.parse(JSON.stringify(encodeSnap(snapshot(race)))) }, true); }
    // ---- guest
    toGuest.sort((a, b) => a.at - b.at);
    while (toGuest.length && toGuest[0].at <= clock) {
      const { m } = toGuest.shift();
      if (m.t === "s") sync.push(decodeSnap(m.m, base));
      else if (m.t === "ev") hostEvents.push(m.e);
      else if (m.t === "fx") for (const fx of m.f) sync.applyFx(fx);
    }
    const me0 = sync.pred || hg;
    let extra = {};
    if (t > 24 && !forced && sync.pred && !sync.pred.air) { sync.pred.charge = 1; forced = t; gaugeAt = t; }
    if (forced && t - forced < 0.6) extra = { drift: true, steer: 0.8 };
    const gi = { ...drive(me0, extra), ...gIn };
    if (forced && t - forced < 0.6) gi.steer = 0.8;
    const out = sync.frame(gi, 1 / 60);
    if ((stAcc += 1 / 60) >= 1 / 30) { stAcc = 0; const st = sync.state(); if (st) net(toHost, { t: "st", s: st, l: 0.06 }, true); net(toHost, { t: "in", i: gi }, true); }
    const o = sync.takeOutbound();
    if (o.gauge) net(toHost, { t: "gauge", n: o.gauge }, false);
    if (o.ev.length) net(toHost, { t: "rev", e: o.ev }, false);
    toHost.sort((a, b) => a.at - b.at);
    // ---- measurements
    const me = out.racers.find((r) => r.id === "g");
    if (sync.pred && f > 120 && me.finish === null) {
      const d = prev ? Math.hypot(me.x - prev.x, me.z - prev.z) : 0;
      const bumped = sync.pred.kx || sync.pred.kz || sync.pred.wallCd > 0; // real collisions, not network corrections
      if (prevD !== undefined && !me.air && me.fall <= 0 && me.stun <= 0 && !bumped) jerk.push(Math.abs(d - prevD));
      prevD = d;
      err.push(Math.hypot(hg.x - sync.pred.x, hg.z - sync.pred.z));
    }
    prev = { x: me.x, z: me.z };
    if (hitAt !== null && spunAt === null && sync.pred?.spin > 0) spunAt = t;
    if (boostGiven !== null && boostSeen === null && sync.pred?.boostKind === "item" && sync.pred.boost > 1) boostSeen = t;
    if (gaugeAt !== null && gaugeGot === null && hg.items.includes("boost")) gaugeGot = t;
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const g = race.racers.find((r) => r.id === "g");
  const jmax = Math.max(...jerk);
  console.log(`  owner kart jerk avg ${avg(jerk).toFixed(4)} max ${jmax.toFixed(3)} · host copy error avg ${avg(err).toFixed(2)} · banana→spin ${spunAt && (spunAt - hitAt).toFixed(2)}s · item boost ${boostSeen && (boostSeen - boostGiven).toFixed(2)}s · gauge→item ${gaugeGot && (gaugeGot - gaugeAt).toFixed(2)}s · guest finish ${g.finish?.toFixed(1)}`);
  assert.ok(avg(jerk) < 0.02 && jmax < 0.6, "own kart never pulled back: " + avg(jerk) + " / " + jmax);
  assert.ok(avg(err) < 3, "host follows the owner closely: " + avg(err));
  assert.ok(spunAt !== null && spunAt - hitAt < 1.2, "banana hit reached the owner");
  assert.ok(boostSeen !== null && boostSeen - boostGiven < 0.6, "item booster reached the owner");
  assert.ok(gaugeGot !== null && gaugeGot - gaugeAt < 1.5, "drift gauge booster granted by host");
  assert.ok(g.finish !== null, "guest finishes the race");
  assert.ok(hostEvents.some((e) => e.relay && e.player === "g"), "owner's movement events were relayed");
  console.log("Owner-authoritative guest kart: PASS");
}

// v0.7: catalog, actual physics and network model identity.
const {KARTS, kartPhysics, safeKart} = await import('./public/karts.mjs');
assert.equal(KARTS.length,9);
assert.equal(new Set(KARTS.map(k=>k.shape)).size,9);
assert.ok(KARTS.every(k=>k.stats.reduce((a,b)=>a+b,0)===30));
assert.equal(safeKart('invalid'),'crest');
for(const k of KARTS){
 const g=createRace('home',[{id:'h',name:'Test',kart:k.id}],1,1,'normal',1);
 assert.equal(g.racers[0].kart,k.id);
 const snap=snapshot(g);assert.equal(decodeSnap(encodeSnap(snap),snap).racers[0].kart,k.id);
}
function acceleration(id){
 const g=createRace('home',[{id:'h',name:'Test',kart:id}],1,1,'normal',1);g.phase='racing';g.time=0;
 setInput(g,'h',{gas:1});for(let i=0;i<30;i++)step(g,1/60);return g.racers[0].speed;
}
assert.ok(acceleration('pico')>acceleration('hauler'));
function charge(id){
 const g=createRace('home',[{id:'h',name:'Test',kart:id}],1,1,'normal',1);g.phase='racing';g.time=0;
 g.racers[0].speed=20;setInput(g,'h',{gas:1,steer:.5,drift:true});step(g,1/60);return g.racers[0].charge;
}
assert.ok(charge('zephyr')>charge('hauler'));
function trap(id){
 const g=createRace('home',[{id:'h',name:'Test',kart:id}],1,1,'normal',1);g.phase='racing';g.time=0;
 const r=g.racers[0];g.hazards.push({id:99,type:'waterbomb',owner:'other',x:r.x,y:r.y,z:r.z,ttl:0,age:1});step(g,1/60);return r.trap;
}
assert.ok(trap('shuttle')>0 && trap('shuttle')<trap('striker'));
assert.ok(kartPhysics('hauler').mass>kartPhysics('pico').mass);
console.log('v0.7 catalog, model snapshot, acceleration, drift charge, recovery and mass: PASS');

// Course-specific collisions and endpoint.
function enter(z,x){
 const g=createRace("home",[{id:"h"}],1,5,"normal",12)
 g.phase="racing";g.time=1
 const r=g.racers[0]
 Object.assign(r,{x,z:z-.2,s:z-.2,progress:z-.2,y:ground(g.track,z-.2).y,speed:30})
 step(g,1/60)
 return {r,g}
}
assert.ok(enter(1023,-8).r.slipEnd>1023)
assert.ok(!enter(1023,8).r.slipEnd)
assert.ok(enter(1047,4).r.boost>1)
assert.ok(enter(981,4).r.speed>21)
assert.ok(enter(1069,-8).r.stun>0)
assert.ok(enter(1069,6).r.stun===0)
assert.ok(enter(90,0).r.air)
assert.ok(!enter(130,0).r.air)
assert.equal(enter(1800,0).g.phase,'results')
assert.equal(enter(1799,0).g.phase,'racing')
console.log('Milk, cookie, flour, cat paw, jumps, single finish: PASS')

// All player counts use the same persistent standings, including a single player.
// Mock the Firebase REST API so the test never writes to a live account.
{
 const {createAccount,podiumPoints}=await import('./public/account.mjs')
 const api=createAccount({config:{apiKey:'mock',authDomain:'unit.invalid'},dbURL:'https://unit.invalid'})
 api.state.user={uid:'p1',getIdToken:async()=>'test'}
 const savedFetch=globalThis.fetch
 let row=null
 try{
  globalThis.fetch=async(url,init={})=>{
   assert.ok(url.startsWith('https://unit.invalid/users'))
   if(init.method==='PUT')row=JSON.parse(init.body)
   return {ok:true,json:async()=>init.method?row:{p1:row}}
  }
  for(let humans=1;humans<=8;humans++){
   assert.deepEqual([1,2,3,4].map(rank=>podiumPoints(rank,humans,true)),[3,2,1,0])
   const res=await api.award({rank:1,humans,finished:true,name:'Snow'})
   assert.equal(res.saved,true)
   assert.equal(res.total,humans*3)
  }
  await api.award({rank:1,humans:1,finished:false,name:'Snow'})
  const [record]=await api.leaderboard()
  assert.equal(record.points,24);assert.equal(record.w1,8)
 }finally{globalThis.fetch=savedFetch}
 console.log("Mock account awards for 1–8 participants, cumulative rank and DNF: PASS")
}
{
 const home=makeTrack('home'),snow=makeTrack('snow')
 assert.equal(snow.length,2520);assert.equal(home.length,1800)
 assert.ok(home.route.props.filter(v=>v[3]!=="cookie").every(v=>Math.abs(v[1])>v[2]+2))
 assert.equal(snow.route.props.length,0)
 for(const id of ['snow','home']){
 const solo=createRace(id,[{id:'p',name:'P'}],1,1,'normal',123)
 setInput(solo,'p',{gas:1})
 for(let i=0;i<9000&&solo.phase!=='results';i++)step(solo,1/60)
 assert.equal(solo.winner,"p")
 assert.ok(solo.racers[0].finish>0)
 assert.equal(solo.racers[0].rank,1)
 assert.equal(solo.events.filter(e=>e.type==='finish').length,1)
 console.log(id,'solo finish',solo.racers[0].finish)
 }
}
