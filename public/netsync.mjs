// Smooth online play for guests (non-host players).
//  · other karts / hazards: snapshot interpolation (rendered ~100 ms in the past → no stutter, even with packet loss)
//  · my own kart, P2P (owner mode): simulated only here. The host follows my reported state and sends me the effects
//    it decides (hits, shield, item boosts). No correction → no pulling back.
//  · my own kart, LAN server mode: client-side prediction gently corrected toward the server's state.
import { makeTrack, step, angleDiff, stateOf, applyFx } from "./core.mjs?v=0.14.0";

const RELAY = new Set(["jump", "land", "pad", "wall", "instant", "respawn", "reset", "fall", "escape", "bump"]);
const GHOST_KEYS = ["id", "kart", "x", "z", "y", "heading", "yaw", "speed", "progress", "finish", "fall", "air", "s"];

const DELAY = 0.1; // seconds of interpolation buffer
const TIMERS = ["boost", "shield", "stun", "spin", "trap", "shrink", "ink", "magnet", "inv"];
const lerp = (a, b, t) => a + (b - a) * t;
const lerpAngle = (a, b, t) => a + angleDiff(b, a) * t;

export class NetSync {
  /**
   * @param first  first full snapshot
   * @param myId   my racer id
   * @param opts   { rtt: () => seconds, now: () => ms, events: shared events array (P2P) }
   */
  constructor(first, myId, opts = {}) {
    this.myId = myId;
    this.now = opts.now || (() => performance.now());
    this.rtt = opts.rtt || (() => 0.1);
    this.eventsRef = opts.events || null;
    this.owner = !!opts.owner;
    this.pendingFx = [];
    this.relayOut = [];
    this.gaugeOut = 0;
    this.ghosts = new Map();
    this.track = makeTrack(first.map);
    this.buf = [];
    this.offs = [];
    this.pred = null;
    this.acc = 0;
    this.push(first);
  }
  push(snap) {
    const now = this.now();
    if (this.latest && snap.time <= this.latest.time) return; // late / duplicate packet
    this.offs.push(now - snap.time * 1000);
    if (this.offs.length > 60) this.offs.shift();
    this.offset = Math.min(...this.offs); // fastest delivery ≈ true clock offset
    this.buf.push(snap);
    if (this.buf.length > 40) this.buf.shift();
    this.latest = snap;
    this.latestAt = now;
  }
  interpolated() {
    const t = (this.now() - this.offset) / 1000 - DELAY;
    const buf = this.buf;
    if (buf.length === 1 || t <= buf[0].time) return buf[0];
    for (let i = buf.length - 1; i > 0; i--) {
      const a = buf[i - 1],
        b = buf[i];
      if (t >= a.time) {
        if (t >= b.time) return ahead(b, Math.min(0.25, t - b.time)); // packets late/lost → short extrapolation
        return blend(a, b, (t - a.time) / (b.time - a.time), this.track.length);
      }
    }
    return buf.at(-1);
  }
  /** owner mode: compact state of my kart to send to the host (null when the host drives it) */
  state() {
    return this.owner && this.pred ? stateOf(this.pred) : null;
  }
  /** owner mode: an effect decided by the host (hit, shield block, booster…) */
  applyFx(fx) {
    if (this.pred) applyFx(this.mini, this.pred, fx);
    else this.pendingFx.push(fx);
  }
  /** owner mode: things to tell the host — movement events to relay and drift-gauge boosters earned */
  takeOutbound() {
    const out = { ev: this.relayOut, gauge: this.gaugeOut };
    this.relayOut = [];
    this.gaugeOut = 0;
    return out;
  }
  ownerFrame(input, dt) {
    const L = this.latest;
    const base = this.interpolated();
    const out = { ...base, events: this.eventsRef || L.events || [], localEvents: [], phase: L.phase, winner: L.winner, finishDeadline: L.finishDeadline };
    const H = L.racers.find((r) => r.id === this.myId);
    if (!H) return out;
    const active = L.phase === "racing" && L.time > 0 && H.finish === null && !H.ai;
    if (!active) {
      this.pred = null;
      out.racers = base.racers.map((r) => (r.id === this.myId ? H : r));
      return out;
    }
    if (!this.pred) {
      const p = JSON.parse(JSON.stringify(H));
      Object.assign(p, { driftTime: 0, ibWindow: 0, padCd: 0, wallCd: 0, gasPrev: +input.gas || 0, steerPrev: 0, startDone: true, onRamp: false, wrongT: 0, ghost: false, remote: false });
      p.last = { use: 0, use2: 0, swap: 0, reset: +input.reset || 0, ib: +input.ib || 0 };
      this.pred = p;
      this.mini = { track: this.track, racers: [p], boxes: [], hazards: [], events: [], time: L.time, laps: 99, phase: "racing", winner: null, finishDeadline: null, random: () => 0.5, seq: 0 };
      for (const fx of this.pendingFx.splice(0)) applyFx(this.mini, p, fx);
    }
    const p = this.pred,
      mini = this.mini;
    // other karts (as I see them) — for bumping and the magnet
    const ghosts = [];
    for (const r of base.racers) {
      if (r.id === this.myId) continue;
      let gk = this.ghosts.get(r.id);
      if (!gk) this.ghosts.set(r.id, (gk = { ghost: true, items: [], rank: 0 }));
      for (const k of GHOST_KEYS) gk[k] = r[k];
      ghosts.push(gk);
    }
    mini.racers = [p, ...ghosts];
    p.items = H.items.slice();
    p.input = { gas: +input.gas || 0, brake: +input.brake || 0, steer: +input.steer || 0, drift: !!input.drift, use: 0, use2: 0, swap: 0, reset: +input.reset || 0, ib: +input.ib || 0 };
    mini.time = L.time + (this.now() - this.latestAt) / 1000;
    mini.phase = "racing";
    this.acc += dt;
    while (this.acc >= 1 / 60) {
      step(mini, 1 / 60);
      mini.phase = "racing";
      p.finish = null; // the host decides the finish
      this.acc -= 1 / 60;
    }
    if (!Number.isFinite(p.x + p.z + p.y + p.speed + p.progress)) {
      this.pred = null;
      return this.ownerFrame(input, 0);
    }
    for (const e of mini.events) {
      if (e.player !== this.myId) continue;
      if (e.type === "pickup" && e.gauge) this.gaugeOut++;
      else if (RELAY.has(e.type)) {
        out.localEvents.push(e);
        const c = { type: e.type };
        for (const k of ["x", "y", "z", "power", "speed"]) if (typeof e[k] === "number") c[k] = Math.round(e[k] * 100) / 100;
        this.relayOut.push(c);
      }
    }
    mini.events.length = 0;
    if (this.relayOut.length > 24) this.relayOut.splice(0, this.relayOut.length - 24);
    const me = { ...H, ...p, id: H.id, name: H.name, color: H.color, kart: H.kart, items: H.items, rank: H.rank, finish: H.finish, ai: false };
    delete me.input;
    delete me.last;
    delete me.ghost;
    me.lap = Math.max(1, Math.min(L.laps, Math.floor(Math.max(0, p.progress) / this.track.length) + 1));
    out.racers = base.racers.map((r) => (r.id === this.myId ? me : r));
    return out;
  }
  /** call every frame; returns the snapshot to render */
  frame(input, dt) {
    if (this.owner) return this.ownerFrame(input, dt);
    const L = this.latest;
    const base = this.interpolated();
    const out = { ...base, events: this.eventsRef || L.events || [], phase: L.phase, winner: L.winner, finishDeadline: L.finishDeadline };
    const H = L.racers.find((r) => r.id === this.myId);
    if (!H) return out;
    const usePrediction = L.phase === "racing" && L.time > 0 && H.finish === null && H.fall <= 0 && !H.ai;
    if (!usePrediction) {
      this.pred = null;
      out.racers = base.racers.map((r) => (r.id === this.myId ? H : r));
      return out;
    }
    const age = (this.now() - this.latestAt) / 1000;
    const lag = Math.min(0.6, age + this.rtt()); // host state lags my inputs by ≈ RTT + packet age
    if (!this.pred) this.pred = extrapolated(H, lag);
    const p = this.pred;
    // authoritative fields from the host
    for (const k of TIMERS) p[k] = Math.max(p[k] || 0, H[k] || 0);
    Object.assign(p, { items: H.items, rank: H.rank, charge: H.charge, magnetTarget: H.magnetTarget, finish: null, ai: false });
    if (!p.boost) p.boostKind = "";
    else if (H.boostKind) p.boostKind = H.boostKind;
    // local physics with my own inputs
    p.input = { gas: +input.gas || 0, brake: +input.brake || 0, steer: +input.steer || 0, drift: !!input.drift, use: 0, use2: 0, swap: 0, reset: 0 };
    p.last = { use: 0, use2: 0, swap: 0, reset: 0 };
    const mini = { track: this.track, racers: [p], boxes: [], hazards: [], events: [], time: Math.max(0.01, L.time), laps: L.laps, phase: "racing", winner: null, finishDeadline: null, random: () => 0.5, seq: 0 };
    this.acc += dt;
    while (this.acc >= 1 / 60) {
      step(mini, 1 / 60);
      mini.phase = "racing";
      p.finish = null;
      this.acc -= 1 / 60;
    }
    if (!Number.isFinite(p.x + p.z + p.y + p.speed)) Object.assign(p, extrapolated(H, lag));
    // reconcile toward the host (extrapolated to "now")
    const target = extrapolated(H, lag);
    const ex = target.x - p.x,
      ez = target.z - p.z,
      err = Math.hypot(ex, ez);
    if (err > 7 || Math.abs(target.y - p.y) > 6) {
      this.pred = Object.assign(target, { input: p.input, last: p.last });
    } else {
      const k = Math.min(1, dt * (err > 2.5 ? 6 : 2.5));
      p.x += ex * k;
      p.z += ez * k;
      p.speed += (H.speed - p.speed) * Math.min(1, dt * 1.5);
      p.progress += (target.progress - p.progress) * Math.min(1, dt * 2);
      if (Math.abs(angleDiff(target.heading, p.heading)) > 1.2) p.heading = p.yaw = target.heading;
    }
    const me = { ...H, ...this.pred, id: H.id, name: H.name, color: H.color, items: H.items, rank: H.rank, finish: H.finish, lap: H.lap };
    delete me.input;
    delete me.last;
    out.racers = base.racers.map((r) => (r.id === this.myId ? me : r));
    return out;
  }
}

function extrapolated(H, dt) {
  const r = JSON.parse(JSON.stringify(H));
  if (!r.air && r.trap <= 0 && r.stun <= 0) {
    r.x += Math.sin(r.heading) * r.speed * dt;
    r.z += Math.cos(r.heading) * r.speed * dt;
    r.progress += r.speed * dt;
  }
  return r;
}

function ahead(b, dt) {
  if (dt <= 0) return b;
  return {
    ...b,
    racers: b.racers.map((r) =>
      r.air || r.trap > 0 || r.stun > 0 || r.fall > 0 ? r : { ...r, x: r.x + Math.sin(r.heading) * r.speed * dt, z: r.z + Math.cos(r.heading) * r.speed * dt, progress: r.progress + r.speed * dt },
    ),
  };
}

function blend(a, b, t, trackLen) {
  const racers = b.racers.map((rb, i) => {
    const ra = a.racers[i];
    if (!ra || ra.id !== rb.id || Math.hypot(rb.x - ra.x, rb.z - ra.z) > 12) return rb; // teleport (respawn) → no smear
    return {
      ...rb,
      x: lerp(ra.x, rb.x, t),
      z: lerp(ra.z, rb.z, t),
      y: lerp(ra.y, rb.y, t),
      yaw: lerpAngle(ra.yaw, rb.yaw, t),
      heading: lerpAngle(ra.heading, rb.heading, t),
      speed: lerp(ra.speed, rb.speed, t),
      progress: lerp(ra.progress, rb.progress, t),
      s: Math.abs(rb.s - ra.s) > trackLen / 2 ? rb.s : lerp(ra.s, rb.s, t),
    };
  });
  const prevH = new Map(a.hazards.map((h) => [h.id, h]));
  const hazards = b.hazards.map((hb) => {
    const ha = prevH.get(hb.id);
    if (!ha || hb.x === undefined) return hb;
    return { ...hb, x: lerp(ha.x, hb.x, t), y: lerp(ha.y, hb.y, t), z: lerp(ha.z, hb.z, t), age: lerp(ha.age, hb.age, t) };
  });
  return { ...b, time: lerp(a.time, b.time, t), racers, hazards };
}
